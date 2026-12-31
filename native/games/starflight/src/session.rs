// SPDX-License-Identifier: GPL-3.0-only
//! The companion of the game that is played: it looks at work RAM, keeps the playthrough's log, and answers what the pages ask.

use crate::cartridge::Cartridge;
use crate::choosing::{room, Choice, ChoiceReader, Room};
use crate::colony::{self, Colony};
use crate::event::{Body, Context, Event, LeadState, Planet};
use crate::feed::Feed;
use crate::fight::read_aim;
use crate::goal::Goal;
use crate::leads::{manual_id, passed};
use crate::log::{Log, Shelf};
use crate::numbers::iso;
use crate::objectives::{ObjectiveView, Objectives};
use crate::orders::{DOORS, ORDERS};
use crate::pilot::{Held, Pilot, Wanted};
use crate::planner::{HomeIs, MOST_STOPS};
use crate::orders::{A, START};
use crate::point::at;
use crate::recap::Recap;
use crate::state::Class;
use crate::surface::Ground;
use crate::talk;
use crate::tracker::{plane, Heard, Tracked, Tracker};
use crate::views::Views;
use mdpages::ui::Land;
use serde_json::Value;
use shared::follow::{Around, Follow, Frame};
use shared::{Bytes, View};
use std::sync::Arc;
use widescreen::Machine;

/// Frames between two looks at work RAM, and between two at the planes with text.
const LOOK_EVERY: i64 = 4;
const PLANES_EVERY: i64 = 6;
const SAVES: &str = "saves.json";
const LONGEST_NOTE: usize = 200;
/// Lines of the journal in the views, which are compared as text. The pages have every message, from `Log::messages`.
const JOURNAL: usize = 100;

#[derive(Default)]
pub struct Companion {
    open: Option<Open>,
}

pub struct Open {
    pub cartridge: Cartridge,
    pub shelf: Shelf,
    /// The key of the playthrough on show.
    pub shown: Option<String>,
    tracker: Tracker,
    choices: ChoiceReader,
    feed: Feed,
    random: Box<dyn FnMut(&mut [u8])>,
    /// When the program was started.
    started: String,
    pub now: u64,
    frame: i64,
    /// Frames since the program was started.
    frames: i64,
    planes: [Vec<u8>; 2],
    pub state: Option<Tracked>,
    pub choice: Option<Choice>,
    pub colony: Option<Colony>,
    pub pilot: Pilot,
    pub ground: Ground,
    /// Looks taken at work RAM.
    pub looks: u32,
    /// Breaks in time so far.
    pub jumps: i32,
    /// Since a break: the room the player is in was not seen being entered, and the part saved for was not looked at.
    room_unseen: bool,
    went_back: bool,
}

fn planet_of(e: &Event) -> Option<&Planet> {
    match &e.body {
        Body::Orbited { planet } | Body::Readout { planet, .. } => Some(planet),
        _ => None,
    }
}

impl Open {
    fn new(rom: &[u8], now: u64, around: Around) -> Open {
        let cartridge = Cartridge::read(rom);
        let shelf = Shelf::new(around.notes);
        let pilot = Pilot::new(rom, cartridge.a);
        let ground = Ground::new(rom, cartridge.a);
        let feed = Feed::new(shelf.note(SAVES));
        let mut open = Open {
            choices: ChoiceReader::new(rom, cartridge.a),
            cartridge,
            shelf,
            shown: None,
            tracker: Tracker::default(),
            feed,
            random: around.random,
            started: iso(now),
            now,
            frame: 0,
            frames: 0,
            planes: Default::default(),
            state: None,
            choice: None,
            colony: None,
            pilot,
            ground,
            looks: 0,
            jumps: 0,
            room_unseen: true,
            went_back: true,
        };
        if let Some(last) = open.shelf.latest() {
            open.show(rom, &last.key, &last.label, last.tagged);
        }
        open
    }

    fn show(&mut self, rom: &[u8], key: &str, label: &str, tagged: bool) {
        let c = &self.cartridge;
        self.shelf.open(key, label, tagged, self.now, || Objectives::new(rom, c.a, &c.stars));
        self.shown = Some(key.into());
    }

    pub fn log(&mut self) -> Option<&mut Log> {
        self.shelf.log(self.shown.as_deref()?)
    }

    fn record(&mut self, events: impl IntoIterator<Item = (Body, Context)>) {
        let (now, started) = (self.now, self.started.clone());
        // Nothing is kept before a game has begun.
        if let Some(log) = self.log() {
            for (body, context) in events {
                log.add(body, context, &started, now);
            }
        }
    }

    fn context(&self) -> Context {
        let Some(s) = &self.state else { return Context::default() };
        let date = s.now.stardate.as_ref();
        Context {
            frame: self.frame,
            stardate: date.map(|d| d.text.clone()),
            hours: date.map(|d| d.hours_elapsed),
            galaxy: s.last_galaxy,
            screen: s.now.location.screen.map(String::from),
            fuel: s.now.ship.as_ref().map(|s| s.fuel),
            money: s.now.ship.as_ref().map(|s| s.balance as i64),
        }
    }

    /// Shows the log of the playthrough that is played, or none before the captain has a name.
    fn follow_playthrough(&mut self, rom: &[u8], s: &Tracked) {
        if s.campaign.is_empty() {
            self.shown = None;
            return;
        }
        if self.shown.as_ref() == Some(&s.campaign) {
            // The log shown since the start is this one: the tracker does not know it yet.
            if self.state.is_some() {
                return;
            }
        }
        let captain = s.now.ship.as_ref().map_or("", |s| &s.captain);
        self.show(rom, &s.campaign, captain, s.campaign_tagged);
        let Some(log) = self.shelf.log(&s.campaign) else { return };
        let events = &log.events;
        let seen = events.iter().filter_map(|e| match &e.body {
            Body::SystemSeen { system, star, planets } => Some((*system, (*star, planets.clone()))),
            _ => None,
        });
        self.tracker.remember(events.iter().filter_map(planet_of).cloned(), seen);
    }

    /// What the player stands at in the starport, and which room it is where that was not seen.
    fn read_choice(&mut self, rom: &[u8], ram: &[u8], s: &mut Tracked) {
        let screen = s.now.location.screen;
        let is_port = s.now.location.class == Class::Starport;
        let in_room = is_port && screen.is_some_and(|s| s.starts_with("starport.") && s != "starport.corridor");
        let c = &self.cartridge;
        if is_port && screen != Some("starport.room") {
            self.room_unseen = false;
        } else if is_port && self.room_unseen {
            let name = |room| match room {
                Room::Yard => "starport.shipConstruction",
                Room::People => "starport.personnel",
                Room::Depot => "starport.tradeDepot",
            };
            s.now.location.screen = room(ram, c.a).map(name).or(screen);
        }
        // Elsewhere nothing is chosen, but what is aboard is still seen.
        let choice = if is_port || s.now.ship.is_some() { self.choices.read(rom, ram, c.a, c.port.as_ref(), in_room) } else { None };
        self.choice = choice.filter(|_| is_port);
    }

    /// The mark on the part saved for ends when it is aboard and no list is open to take it back. It stands again when time
    /// went back to before that.
    fn follow_goal(&mut self, s: &Tracked) {
        if s.now.ship.is_none() || s.now.location.class == Class::Title {
            return;
        }
        let Some((buy, bought)) = self.log().map(|log| log.route()).map(|r| (r.buy.clone(), r.bought.clone())) else { return };
        let settled = s.now.location.class != Class::Starport || s.now.location.screen == Some("starport.corridor") || self.choices.settled;
        let hour = s.now.stardate.as_ref().map(|d| d.hours_elapsed);
        let context = Context { hours: hour, ..self.context() };
        let done = |id: &str| self.choices.goal(self.cartridge.port.as_ref(), id).map(|g| g.done);
        if let Some(buy) = buy {
            if settled && done(&buy) == Some(true) {
                self.record([(Body::GoalBought { buy }, context)]);
            }
        } else if let Some((buy, at)) = bought.filter(|_| self.went_back) {
            let is_before = at.zip(hour).is_none_or(|(at, now)| now <= at);
            if is_before && done(&buy) == Some(false) {
                self.record([(Body::GoalSet { buy }, context)]);
            }
        }
        if settled {
            self.went_back = false;
        }
    }

    fn look(&mut self, frame: i64, rom: &[u8], ram: &[u8]) {
        let (mut s, events) = self.tracker.look(frame, rom, ram, &self.cartridge);
        self.frame = frame;
        let is_break = events.iter().any(|e| matches!(e.0, Body::Broke { .. }));
        if is_break {
            self.jumps += 1;
            self.room_unseen = true;
            self.choices.forget();
        }
        self.read_choice(rom, ram, &mut s);
        let c = &self.cartridge;
        self.colony = c.colony.as_ref().filter(|_| s.now.location.in_orbit).and_then(|rule| colony::read(rom, ram, c.a, rule));
        if let (Some(combat), Some(port)) = (&mut s.now.combat, &c.port) {
            combat.aim = read_aim(ram, c.a, &port.weapons, &combat.enemies);
        }
        self.follow_playthrough(rom, &s);
        self.record(events);
        if let Some(here) = s.now.location.galaxy.filter(|_| s.now.location.class == Class::Hyperspace) {
            let over: Vec<String> = self.log().map(|log| passed(log.leads(), here).map(|l| l.id.clone()).collect()).unwrap_or_default();
            let context = self.context();
            let mark = |lead| (Body::LeadMarked { lead, state: LeadState::Visited, auto: Some("passed".into()) }, context.clone());
            self.record(over.into_iter().map(mark));
        }
        self.went_back |= is_break;
        self.follow_goal(&s);
        // Landed, and the orbit before was not seen: the last planet in the log.
        if s.now.location.class == Class::Surface && s.last_planet.is_none() {
            let orbited = |e: &Event| if let Body::Orbited { planet } = &e.body { Some(planet.clone()) } else { None };
            let last = self.log().and_then(|log| log.events.iter().rev().find_map(orbited));
            if let Some(planet) = last.filter(|p| s.now.location.galaxy == Some(p.system)) {
                self.tracker.restore_last_planet(Planet { index: None, ..planet });
            }
        }
        self.ground.look(rom, ram, self.cartridge.a, s.now.vehicle.as_ref().map(|v| v.fuel));
        self.state = Some(s);
        self.looks = self.looks.wrapping_add(1);
    }

    /// The session before this one.
    pub fn recap(&mut self) -> Option<Recap> {
        let now = self.now;
        self.log()?.recap(now)
    }

    /// The part saved for, as the ship stands now.
    pub fn goal(&mut self) -> Option<Goal> {
        self.state.as_ref()?.now.ship.as_ref()?;
        let buy = self.log()?.route().buy.clone()?;
        self.choices.goal(self.cartridge.port.as_ref(), &buy).filter(|g| !g.done)
    }

    /// What a page asks for, when it stands.
    fn asked(&mut self, asked: &Value) -> Option<Body> {
        let text = |name: &str| asked[name].as_str().unwrap_or("").to_string();
        let point = || {
            let whole = |name: &str| asked[name].as_i64().and_then(|n| i32::try_from(n).ok());
            Some(at(whole("x")?, whole("y")?)).filter(|p| p.is_on_galaxy())
        };
        let note = || -> String {
            let plain = text("note").split(char::is_control).filter(|part| !part.is_empty()).collect::<Vec<_>>().join(" ");
            plain.trim().chars().take(LONGEST_NOTE).collect()
        };
        let log = self.log()?;
        Some(match asked["kind"].as_str()? {
            "leadAdd" => {
                let p = point()?;
                Body::LeadAdded { lead: manual_id(p), x: p.x, y: p.y, note: note() }
            }
            "leadMark" => {
                let lead = log.leads().iter().find(|l| l.id == asked["lead"])?.id.clone();
                let states = [LeadState::New, LeadState::Visited, LeadState::Dismissed];
                Body::LeadMarked { lead, state: states.into_iter().find(|s| asked["state"] == s.name())?, auto: None }
            }
            "leadNote" => {
                let lead = log.leads().iter().find(|l| l.id == asked["lead"] && l.note != note())?.id.clone();
                Body::LeadNote { lead, note: note() }
            }
            "routeAdd" => {
                let p = point().filter(|_| log.route().stops.len() < MOST_STOPS)?;
                Body::RouteAdded { x: p.x, y: p.y }
            }
            "routeRemove" => {
                let p = point().filter(|p| log.route().stops.contains(p))?;
                Body::RouteRemoved { at: asked["at"].as_i64()? as i32, x: p.x, y: p.y }
            }
            "routeClear" if !log.route().stops.is_empty() => Body::RouteCleared {},
            "home" => {
                let p = point().filter(|&p| log.route().home != p)?;
                Body::HomeSet { x: p.x, y: p.y }
            }
            "homeReset" if log.route().home_is == HomeIs::Player => Body::HomeReset {},
            "buy" => {
                let id = text("id");
                if log.route().buy.as_deref().unwrap_or("") == id {
                    return None;
                }
                if id.is_empty() {
                    return Some(Body::GoalDropped {});
                }
                self.choices.goal(self.cartridge.port.as_ref(), &id)?;
                Body::GoalSet { buy: id }
            }
            "goalMark" => {
                let (objective, done) = (text("id"), asked["done"].as_bool()?);
                log.objectives().iter().find(|o| o.id == objective && o.done != done)?;
                Body::ObjectiveMarked { objective, done }
            }
            // One at a time, in order.
            "goalHint" => {
                let (objective, hint) = (text("id"), asked["n"].as_i64()? as i32);
                let next = |o: &&ObjectiveView| o.id == objective && o.hints.len() < o.hint_count && o.hints.len() as i32 + 1 == hint;
                log.objectives().iter().find(next)?;
                Body::ObjectiveHint { objective, hint }
            }
            _ => return None,
        })
    }
}

impl Companion {
    /// Looks for text on the screen after this frame of the console.
    pub fn look_at_planes(&mut self, vram: &[u8], number: i64) {
        let Some(o) = self.open.as_mut().filter(|_| number % PLANES_EVERY == 0) else { return };
        for (n, last) in o.planes.iter_mut().enumerate() {
            let now = plane(vram, n);
            if now != &last[..] {
                *last = now.to_vec();
                o.feed.push(number, Heard::Plane(n, now.to_vec()));
            }
        }
    }

    /// The number of the console's last frame.
    pub fn frame(&self) -> i64 {
        self.open.as_ref().map_or(0, |o| o.frame)
    }

    /// The ground of the planet the player is on.
    pub fn land(&self) -> Option<&Arc<Land>> {
        self.open.as_ref()?.ground.land()
    }

    /// None before `Follow::open`.
    pub fn now(&mut self) -> Option<&mut Open> {
        self.open.as_mut()
    }
}

/// What is asked of the pilot, if this is.
fn steered(asked: &Value) -> Option<Wanted> {
    let whole = |name: &str| asked[name].as_i64().and_then(|n| i32::try_from(n).ok());
    let id = asked["id"].as_str().unwrap_or("");
    Some(match asked["kind"].as_str()? {
        "order" => Wanted::Order(ORDERS.iter().find(|o| o.id == id)?.id),
        "door" => Wanted::Door { id: DOORS.iter().find(|d| d.id == id)?.id, fast: asked["fast"] == true },
        "fly" => Wanted::Fly { to: Some(at(whole("x")?, whole("y")?)).filter(|p| p.is_on_galaxy())?, star: asked["star"] == true },
        "planet" => Wanted::Planet(whole("index").filter(|n| (1..=11).contains(n))?),
        "leave" => Wanted::Leave,
        "stop" => Wanted::Stop,
        _ => return None,
    })
}

/// A name for a playthrough, unlike any other.
fn new_name(random: &mut dyn FnMut(&mut [u8])) -> String {
    let mut bytes = [0; 6];
    random(&mut bytes);
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

impl Follow for Companion {
    fn open(&mut self, rom: &[u8], now: u64, around: Around) {
        self.open = Some(Open::new(rom, now, around));
    }

    fn after_frame(&mut self, f: Frame) -> Option<String> {
        let o = self.open.as_mut()?;
        let number = f.number as i64;
        o.now = f.now;
        o.frames += 1;
        if number < o.frame {
            // Power off and on.
            o.feed.jumped("");
            o.planes = Default::default();
        }
        let a = o.cartridge.a;
        // The console counts a frame when it is over.
        for told in talk::told() {
            o.feed.push(number - 1, Heard::Told(told));
        }
        let before = o.feed.name.clone();
        let random = &mut o.random;
        if o.feed.after_frame(f.ram, a, || new_name(random)) {
            let saves = o.feed.saves();
            o.shelf.keep(SAVES, &saves);
        }
        o.frame = number;
        if !o.feed.is_settling() && o.frames % LOOK_EVERY == 0 {
            for (frame, heard) in o.feed.take(number) {
                let events = o.tracker.hear(frame, heard, f.rom, &o.cartridge);
                o.record(events);
            }
            o.look(number, f.rom, f.ram);
        }
        o.shelf.write(f.now, false);
        Some(o.feed.name.clone()).filter(|name| *name != before && !name.is_empty())
    }

    fn jumped(&mut self, f: Frame, name: &str) {
        let Some(o) = &mut self.open else { return };
        talk::told();
        o.pilot.reset();
        o.feed.jumped(name);
        o.frame = f.number as i64;
        o.planes = Default::default();
    }

    fn act(&mut self, action: &Value, now: u64) {
        let Some(o) = &mut self.open else { return };
        o.now = now;
        if let Some(wanted) = steered(action) {
            o.pilot.ask(wanted);
        } else if let Some(body) = o.asked(action) {
            let context = o.context();
            o.record([(body, context)]);
        }
    }

    fn pad(&mut self, ram: &[u8], held: u32, any: bool) -> u32 {
        let Some(o) = &mut self.open else { return 0 };
        let a = o.cartridge.a;
        // The title answers only to A, and to Start it plays the opening again, which looks like a reset.
        let begins = if held & START != 0 && crate::is_title(ram, a) { A } else { 0 };
        o.pilot.pad(ram, a, Held { buttons: held, any }) | begins
    }

    fn hurries(&self) -> bool {
        self.open.as_ref().is_some_and(|o| o.pilot.hurries())
    }

    fn title_ready(&self, ram: &[u8]) -> Option<bool> {
        let a = self.open.as_ref()?.cartridge.a;
        Some(crate::is_title(ram, a) && ram.address(a.ram.stack_top) == a.rom.title)
    }

    fn close(&mut self, now: u64) {
        if let Some(o) = &mut self.open {
            o.shelf.write(now, true);
        }
    }
}

impl View for Companion {
    type Seen = Views;

    fn read(&mut self, _rom: &[u8], _ram: &[u8], _frame: u64) -> Views {
        self.open.as_mut().map(Views::of).unwrap_or_default()
    }

    fn after_frame(&mut self, m: &Machine) {
        let number = self.open.as_ref().map_or(0, |o| o.frame + 1);
        self.look_at_planes(&m.vdp.vram[..], number);
    }

    fn follow(&mut self) -> Option<&mut dyn Follow> {
        Some(self)
    }
}

/// The newest lines of text, the oldest of them first.
pub fn journal(events: &[Event]) -> impl Iterator<Item = &Event> {
    let is_text = |e: &&Event| matches!(e.body, Body::TextLine { .. });
    let from = events.iter().enumerate().rev().filter(|(_, e)| is_text(e)).nth(JOURNAL - 1).map_or(0, |(n, _)| n);
    events[from..].iter().filter(is_text)
}
