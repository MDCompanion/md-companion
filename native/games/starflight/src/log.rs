// SPDX-License-Identifier: GPL-3.0-only
//! The log of each playthrough, kept in records: `log/<name>/meta`, and `log/<name>/events/<number>` with 256 events to a
//! record, a line of JSON for each. Only a log's last record is ever written again. Everything else the pages say of a
//! playthrough is worked out from its events.

use crate::event::{Body, Context, Event};
use crate::leads::{self, Lead};
use crate::numbers::iso;
use crate::objectives::{ObjectiveView, Objectives};
use crate::planner::{self, Route};
use crate::point::Point;
use crate::recap::{recap, Recap};
use crate::stars::Star;
use crate::state::Object;
use crate::travel::{self, System};
use serde_json::{json, Value};
use shared::follow::Notes;
use std::collections::HashSet;
use std::rc::Rc;

const CHUNK: usize = 256;
/// How long after a change, in milliseconds, it is written.
const WRITE_AFTER: u64 = 1000;
/// The list of the logs: a program's records cannot be listed.
const LIST: &str = "playthroughs.json";
const MOST_LISTED: usize = 64;

/// What is known of a playthrough without its log.
#[derive(Clone, Debug, PartialEq)]
pub struct Meta {
    pub key: String,
    /// The captain's name.
    pub label: String,
    /// The key rests on the name that saved states carry, not on the captain's alone.
    pub tagged: bool,
    pub created_at: String,
    written_at: u64,
}

impl Meta {
    fn read(value: &Value) -> Option<Meta> {
        let text = |name: &str| value[name].as_str().map(String::from);
        Some(Meta {
            key: text("key")?,
            label: text("label").or(text("key"))?,
            tagged: value["tagged"] == true,
            created_at: text("createdAt")?,
            written_at: value["writtenAt"].as_u64().unwrap_or(0),
        })
    }

    fn json(&self) -> Value {
        let Meta { key, label, tagged, created_at, written_at } = self;
        json!({ "key": key, "label": label, "tagged": tagged, "createdAt": created_at, "writtenAt": written_at })
    }
}

/// One message of the game: its run of lines.
#[derive(Clone, Debug, PartialEq)]
pub struct Message {
    pub number: i64,
    pub stardate: Option<String>,
    pub galaxy: Option<Point>,
    pub lines: Vec<String>,
    /// The numbers of its first and last event.
    pub first: i32,
    pub last: i32,
}

/// Adds a line of text to the message it goes on, or as a new one.
fn hear(messages: &mut Vec<Rc<Message>>, e: &Event) {
    let Body::TextLine { message, text, .. } = &e.body else { return };
    match messages.last_mut().filter(|m| m.number == *message && m.stardate == e.at.stardate && *message != 0) {
        Some(m) => {
            let m = Rc::make_mut(m);
            m.lines.push(text.clone());
            m.last = e.seq;
        }
        None => messages.push(Rc::new(Message {
            number: *message,
            stardate: e.at.stardate.clone(),
            galaxy: e.at.galaxy,
            lines: vec![text.clone()],
            first: e.seq,
            last: e.seq,
        })),
    }
}

/// Worked out when it is asked for, until an event changes it.
struct Fresh<T>(Option<T>);

impl<T> Fresh<T> {
    fn get(&mut self, make: impl FnOnce() -> T) -> &T {
        self.0.get_or_insert_with(make)
    }
}

pub struct Log {
    pub meta: Meta,
    /// It did not exist before this session.
    pub is_new: bool,
    pub events: Vec<Event>,
    /// Every message in them, oldest first. It grows with each line, so that a long log is not read again for it.
    pub messages: Vec<Rc<Message>>,
    /// Raised by every event.
    pub serial: u32,
    ids: HashSet<String>,
    last: i32,
    /// The number of the last record and its lines, those of another version included.
    chunk: usize,
    lines: Vec<String>,
    /// Records that filled up before they were written.
    full: Vec<(usize, String)>,
    /// Something in it could not be read: it is never written over.
    damaged: bool,
    unwritten: bool,
    objectives: Objectives,
    leads: Fresh<Vec<Lead>>,
    route: Fresh<Route>,
    travel: Fresh<Vec<System>>,
}

fn folder(key: &str) -> String {
    let safe: String = key.chars().map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' }).collect();
    format!("log/{}", if safe.is_empty() { "_" } else { &safe })
}

fn record(key: &str, chunk: usize) -> String {
    format!("{}/events/{chunk:06}", folder(key))
}

impl Log {
    fn open(notes: &dyn Notes, wanted: Meta, objectives: Objectives) -> Log {
        let mut damaged = false;
        let mut read = |name: &str| {
            let found = notes.note(name);
            damaged |= found.is_err();
            found.ok().flatten()
        };
        let known = read(&format!("{}/meta", folder(&wanted.key)));
        let chunks: Vec<Vec<u8>> = (0..).map_while(|n| read(&record(&wanted.key, n))).collect();
        let is_new = known.is_none() && chunks.is_empty();
        let meta = known.and_then(|bytes| Meta::read(&serde_json::from_slice(&bytes).ok()?)).unwrap_or(wanted);
        let mut log = Log {
            meta,
            is_new,
            events: Vec::new(),
            messages: Vec::new(),
            serial: 0,
            ids: HashSet::new(),
            last: 0,
            chunk: chunks.len().saturating_sub(1),
            lines: Vec::new(),
            full: Vec::new(),
            damaged,
            unwritten: is_new,
            objectives,
            leads: Fresh(None),
            route: Fresh(None),
            travel: Fresh(None),
        };
        for chunk in chunks {
            log.lines = String::from_utf8_lossy(&chunk).lines().filter(|l| !l.trim().is_empty()).map(String::from).collect();
            for line in &log.lines {
                let Some(event) = Event::read(line) else {
                    // Its number and its id still count.
                    let line: Value = serde_json::from_str(line).unwrap_or_default();
                    log.last = log.last.max(line["seq"].as_i64().unwrap_or(0) as i32);
                    log.ids.extend(line["id"].as_str().map(String::from));
                    continue;
                };
                log.last = log.last.max(event.seq);
                log.ids.extend(event.id().map(String::from));
                log.objectives.push(&event);
                hear(&mut log.messages, &event);
                log.events.push(event);
            }
        }
        log
    }

    /// False for what the log holds already.
    pub fn add(&mut self, body: Body, at: Context, session: &str, now: u64) -> bool {
        if let Body::SystemSeen { system, star, planets } = &body {
            if self.system_seen(*system).is_some_and(|(s, p)| s == *star && p == *planets) {
                return false;
            }
        }
        let event = Event { seq: self.last + 1, t: Some(now as f64), session: session.into(), body, at };
        if event.id().is_some_and(|id| !self.ids.insert(id.into())) {
            return false;
        }
        self.last += 1;
        if self.lines.len() >= CHUNK {
            self.full.push((self.chunk, self.text()));
            self.lines.clear();
            self.chunk += 1;
        }
        self.lines.push(event.line(&self.meta.key));
        self.unwritten = true;
        self.serial += 1;
        self.objectives.push(&event);
        hear(&mut self.messages, &event);
        if event.body.is_for_leads() {
            self.leads.0 = None;
        }
        if event.body.is_for_plan() {
            self.route.0 = None;
        }
        if event.body.is_for_travel() {
            self.travel.0 = None;
        }
        self.events.push(event);
        true
    }

    fn text(&self) -> String {
        self.lines.join("\n") + "\n"
    }

    /// The star and the planets as the log last had them.
    fn system_seen(&self, at: Point) -> Option<(Point, Vec<Object>)> {
        self.events.iter().rev().find_map(|e| match &e.body {
            Body::SystemSeen { system, star, planets } if *system == at => Some((*star, planets.clone())),
            _ => None,
        })
    }

    pub fn leads(&mut self) -> &[Lead] {
        let events = &self.events;
        self.leads.get(|| leads::derive(events))
    }

    pub fn route(&mut self) -> &Route {
        let events = &self.events;
        self.route.get(|| planner::route(events))
    }

    pub fn travel(&mut self, stars: &[Star]) -> &[System] {
        let events = &self.events;
        self.travel.get(|| travel::derive(events, stars))
    }

    pub fn objectives(&mut self) -> Vec<ObjectiveView> {
        self.leads();
        self.objectives.view(self.leads.0.as_deref().unwrap_or(&[]))
    }

    pub fn recap(&mut self, now: u64) -> Option<Recap> {
        self.leads();
        recap(&self.events, self.leads.0.as_deref().unwrap_or(&[]), now as f64)
    }
}

/// Every log of this session.
pub struct Shelf {
    notes: Box<dyn Notes>,
    known: Vec<Meta>,
    logs: Vec<Log>,
    /// When what is not written yet will be.
    due: Option<u64>,
}

impl Shelf {
    pub fn new(notes: Box<dyn Notes>) -> Shelf {
        let list = notes.note(LIST).ok().flatten().and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok());
        let known = list.as_ref().and_then(Value::as_array).into_iter().flatten().filter_map(Meta::read).collect();
        Shelf { notes, known, logs: Vec::new(), due: None }
    }

    /// The playthrough written to last.
    pub fn latest(&self) -> Option<Meta> {
        self.known.iter().max_by_key(|m| m.written_at).cloned()
    }

    /// Other playthroughs with a captain of this name.
    pub fn others(&self, meta: &Meta) -> i32 {
        self.known.iter().filter(|m| m.label == meta.label && m.key != meta.key).count() as i32
    }

    pub fn has(&self, key: &str) -> bool {
        self.logs.iter().any(|l| l.meta.key == key)
    }

    pub fn log(&mut self, key: &str) -> Option<&mut Log> {
        self.logs.iter_mut().find(|l| l.meta.key == key)
    }

    pub fn open(&mut self, key: &str, label: &str, tagged: bool, now: u64, objectives: impl FnOnce() -> Objectives) {
        if self.has(key) {
            return;
        }
        let wanted = Meta { key: key.into(), label: label.into(), tagged, created_at: iso(now), written_at: 0 };
        let log = Log::open(&*self.notes, wanted, objectives());
        if !self.known.iter().any(|m| m.key == key) {
            self.known.push(log.meta.clone());
        }
        self.logs.push(log);
    }

    pub fn note(&self, name: &str) -> Option<Value> {
        self.notes.note(name).ok().flatten().and_then(|bytes| serde_json::from_slice(&bytes).ok())
    }

    pub fn keep(&mut self, name: &str, value: &Value) {
        self.notes.keep_note(name, value.to_string().into_bytes());
    }

    /// Writes what has changed, a moment after it did, or `at_once`.
    pub fn write(&mut self, now: u64, at_once: bool) {
        if !self.logs.iter().any(|l| l.unwritten) {
            return;
        }
        if !at_once && now < *self.due.get_or_insert(now + WRITE_AFTER) {
            return;
        }
        self.due = None;
        for log in &mut self.logs {
            if !std::mem::take(&mut log.unwritten) || log.damaged {
                continue;
            }
            log.meta.written_at = now;
            if !log.lines.is_empty() {
                log.full.push((log.chunk, log.text()));
            }
            for (chunk, text) in log.full.drain(..) {
                self.notes.keep_note(&record(&log.meta.key, chunk), text.into_bytes());
            }
            self.notes.keep_note(&format!("{}/meta", folder(&log.meta.key)), log.meta.json().to_string().into_bytes());
            if let Some(known) = self.known.iter_mut().find(|m| m.key == log.meta.key) {
                *known = log.meta.clone();
            }
        }
        self.known.sort_by_key(|m| std::cmp::Reverse(m.written_at));
        self.known.truncate(MOST_LISTED);
        let list: Value = self.known.iter().map(Meta::json).collect();
        self.keep(LIST, &list);
    }
}
