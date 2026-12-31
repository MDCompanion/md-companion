// SPDX-License-Identifier: GPL-3.0-only
//! Ys III's second screen: Status, Map, Foes, Rings and Goals, and the comparison that comes forward at a shop's list, on
//! the Equipment page, at a piece found and at a level gained. `view.rs` reads what they show.

mod map;
mod sheets;

use crate::art::{Ground, Portraits};
use crate::cart::POWER;
use crate::look::Watch;
use crate::shop::{Compare, Kind, Place};
use crate::view::{Guide, Reader, Views};
use mdpages::artmap::{Builder, Pace};
use mdpages::beside::{Helper, Note, Rect};
use mdpages::map::MapView;
use mdpages::ui::{Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wanted};
use shared::opened::Opened;
use shared::pages::Follows;
use shared::watched::Watched;
use shared::writer::{Letters, Writer};
use shared::Bytes;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    Marks,
    /// A tall place shown whole instead of large.
    Whole,
    How,
    Missed,
    Rings,
    /// The table of a piece found or a level gained is put away.
    Seen,
}

pub type P<'a> = Page<'a, Act<Ask>>;

/// Plain letters and headings, in layout units.
const LETTERS: [f32; 2] = [5.0, 6.2];

const STYLE: &str = "
.ys { width: 100%; height: 100%; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.1); overflow: hidden; font-size: calc(var(--mm) * 5); line-height: 1.2; color: #ffffff; }
.ys > * { flex: none; }
.ys > .sheet, .ys > .room { flex: 1; min-height: 0; width: 100%; }
.ys .name { font-size: calc(var(--mm) * 6.2); }
.ys .pair { display: flex; justify-content: space-between; gap: 1em; }
.ys .list { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--mm) * 0.7) 1em; }
.ys .entry { display: flex; gap: 0.3em; }
.ys .way { color: #ffe25b; }
.ys .shut { color: #ff8a7a; }
.ys .chest, .ys .next { color: #5dff8a; }
.ys .bar { display: flex; gap: calc(var(--mm) * 1.5); }
.ys button { min-height: calc(var(--mm) * 12); padding: 0 calc(var(--mm) * 2); align-items: center; justify-content: center; color: #ffffff; background: #0b3a2c; border: 2px solid #ffffff; border-radius: calc(var(--mm) * 1); white-space: nowrap; }
.ys.status { font-size: calc(var(--mm) * 4.5); line-height: 1.5; }
";

const LOOK: &str = "
.look .ys { color: var(--gs-text); font-size: var(--gs-body); }
.look .ys .name { font-size: var(--gs-head); }
.look .ys button { background: var(--gs-back); color: var(--gs-text); border-color: transparent; frame: var(--gs-button-fw); }
";

pub struct Pages {
    watched: Watched<Reader>,
    last: Option<Views>,
    art: Builder<Ground>,
    portraits: Portraits,
    style: Watch,
    /// The key of the art map last shown.
    drawn: String,
    view: MapView,
    differs: bool,
}

impl Follows for Pages {}

/// What a page is drawn from.
#[derive(Clone, Copy)]
pub struct Sight<'a> {
    pages: &'a Pages,
    v: &'a Views,
    room: Room<'a>,
}

impl Pages {
    /// `ratio` is that of the screen, `run` differs each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        let mut reader = Reader::default();
        reader.guide = Guide::from_kept(kept);
        Pages {
            watched: Watched::new(reader),
            last: None,
            art: Builder::new(Ground::default(), Pace::default(), run),
            portraits: Portraits::default(),
            style: Watch::default(),
            drawn: String::new(),
            view: MapView::new(ratio),
            differs: true,
        }
    }

    /// The game's look from its cartridge, so that already the first words wear it.
    pub fn with_rom(mut self, rom: &[u8]) -> Pages {
        self.style.start_with(rom);
        self
    }

    pub fn watched(&self) -> &Watched<Reader> {
        &self.watched
    }

    fn compare(&self) -> Option<&Compare> {
        self.watched.seen()?.compare.as_ref()
    }
}

/// Keeps what was opened between plays, as earlier versions did.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    Guide::earlier(record, kept);
}

/// A button for something that a tap opens or puts away.
fn guide_button(p: &mut P, ask: Ask, on: bool, [show, hide]: [&str; 2]) {
    p.button(&[], Act::Do(ask), |p| p.text(if on { hide } else { show }));
}

fn note(p: &mut P, words: &str) {
    p.el("div", &["ys"], |p| p.say("div", &[], words));
}

fn status<'a>(p: &mut P<'a>, v: &'a Views) {
    let Some(status) = &v.status else { return note(p, "Start a game.") };
    p.el("div", &["ys status"], |p| {
        p.say("div", &["name"], &format!("Adol, level {}", status.level));
        let next = v.to_next.map(|to_next| (format!("To level {}", status.level + 1), to_next.to_string()));
        let rows = [("HP".into(), format!("{} / {}", status.hp, status.max)), ("Experience".into(), status.experience.to_string())]
            .into_iter()
            .chain(next)
            .chain([
                ("Gold".into(), status.gold.to_string()),
                ("Ring".into(), status.ring.to_string()),
                ("Ring power".to_string(), status.power.to_string()),
            ]);
        for (label, value) in rows {
            p.el("div", &["pair"], |p| {
                p.say("div", &[], &label);
                p.say("div", &[], &value);
            });
        }
    });
}

/// The comparison, in the green of the game's own frame where its look is worn.
fn compare<'a>(p: &mut P<'a>, s: Sight<'a>, offer: &'a Compare) {
    let table = offer.table();
    let window = s.room.look.and_then(|look| look.accents.iter().find(|a| a.0 == "window")).map(|a| a.1);
    let back = s.room.look.map_or([0, 0, 0, 255], |look| look.back);
    let scales = mdpages::compare::Scales::of(s.room.unit, LETTERS[0], LETTERS[1]);
    let drawing = move |p: &mut P<'a>| {
        p.drawing(&["sheet"], move |pen| mdpages::compare::draw(&table, scales, pen, back, window, 1.0));
    };
    // A gain goes by itself; a tap sends it away sooner.
    if matches!(offer.kind, Kind::Found | Kind::Level) {
        p.press("div", &["ys"], Act::Do(Ask::Seen), drawing);
    } else {
        p.el("div", &["ys"], drawing);
    }
}

/// A page of writing over its buttons.
fn written<'a>(p: &mut P<'a>, s: Sight<'a>, buttons: &[(Ask, bool, [&'static str; 2])], write: impl Fn(&mut Writer) -> bool + 'a) {
    let letters = Letters::of(&s.room, LETTERS);
    p.el("div", &["ys"], |p| {
        p.drawing(&["sheet"], move |pen| Writer::fit(pen, letters, |w, _| write(w)));
        if !buttons.is_empty() {
            p.el("div", &["bar"], |p| buttons.iter().for_each(|&(ask, on, words)| guide_button(p, ask, on, words)));
        }
    });
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: LETTERS, look: &[LOOK] };
    const FIRST: &'static str = "map";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.differs |= self.style.after_frame(c);
        self.differs |= self.portraits.after_frame(c);
        self.art.after_frame(c);
        if let Some(picture) = self.art.picture().filter(|picture| picture.key != self.drawn) {
            self.drawn = picture.key.clone();
            self.differs = true;
        }
        let mut read = self.watched.after_frame(c);
        let guardian = self.watched.seen().and_then(|v| v.foes.as_ref()?.guardian.as_ref());
        if !read && guardian.is_some_and(|g| g.at_zero.is_some()) && c.ram.u16(POWER) == 0 {
            let foes = self.watched.view.current_foes(c.ram);
            if let Some(v) = self.watched.seen_mut() {
                v.foes = foes;
                read = true;
            }
        }
        if read && self.last.as_ref() != self.watched.seen() {
            self.last = self.watched.seen().cloned();
            self.differs = true;
        }
    }

    fn look(&self) -> Option<&Look> {
        self.style.look.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        // All but Status is drawn from the tables of a known cartridge.
        if key != "panel-status" && !self.watched.view.knows() {
            return Now::Absent;
        }
        let guide = self.watched.view.guide;
        let chosen = |on: bool| Now::Chosen(if on { "On" } else { "Off" }.into());
        match key {
            "marks" => chosen(guide.marks),
            "whole" => chosen(guide.whole),
            "how" => chosen(guide.how),
            "missed" => chosen(guide.missed),
            "all-rings" => chosen(guide.rings),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        let mut all: Vec<Entry> =
            [("status", "Status"), ("map", "Map"), ("foes", "Foes"), ("rings", "Rings"), ("goals", "Goals")]
                .map(|(id, title)| Entry::new(id, title))
                .into();
        if let Some(offer) = self.compare() {
            let label = match offer.kind {
                Kind::Buy => "Shop",
                Kind::Equip => "Equip",
                Kind::Found => "Found",
                Kind::Level => "Level",
            };
            all.push(Entry::new("compare", "Compare").label(Some(label.into())));
        }
        all
    }

    fn wanted(&self) -> Option<Wanted> {
        self.compare().map(|_| Wanted { page: "compare", scene: "" })
    }

    fn helper(&self) -> Option<Helper> {
        let offer = self.compare().filter(|offer| !offer.brief.is_empty())?;
        let Place { row, list } = offer.place?;
        let rect = |r: crate::shop::Rect| Rect::new(r.x, r.y, r.width, r.height);
        let lines = offer.brief.iter().map(|brief| {
            let note = |n: &crate::shop::Note| Note { text: n.text.clone(), dir: n.dir, arrow: n.dir != 0 };
            (brief.name.clone(), brief.notes.iter().map(note).collect())
        });
        Some(Helper { row: rect(row), clear: vec![rect(list)], lines: lines.collect() })
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(v) = self.watched.seen() else { return };
        let s = Sight { pages: self, v, room };
        let guide = v.guide;
        match (id, &v.compare) {
            ("compare", Some(offer)) => compare(p, s, offer),
            ("status", _) => status(p, v),
            ("map", _) => map::map(p, s),
            ("foes", _) => match (&v.foes, &v.rings) {
                (Some(foes), Some(rings)) => {
                    written(p, s, &[], move |w| sheets::foes(w, foes, rings.power, &self.portraits))
                }
                _ => note(p, sheets::START),
            },
            ("rings", _) => match &v.rings {
                Some(rings) => {
                    let button = (Ask::Rings, guide.rings, ["Show all rings", "Hide the rest"]);
                    written(p, s, &[button], move |w| sheets::rings(w, rings, guide));
                }
                None => note(p, sheets::START),
            },
            ("goals", _) => match &v.story {
                Some(story) => {
                    let how = (Ask::How, guide.how, ["Show how", "Hide how"]);
                    let missed = (Ask::Missed, guide.missed, ["Easily missed", "Hide missed"]);
                    written(p, s, &[how, missed], move |w| sheets::goals(w, story, guide));
                }
                None => note(p, sheets::START),
            },
            _ => note(p, sheets::START),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        self.differs = true;
        let guide = &mut self.watched.view.guide;
        match ask {
            Ask::Map => return None,
            Ask::Seen => {
                self.watched.view.gains.drop_it();
                return None;
            }
            Ask::Marks => guide.marks = !guide.marks,
            Ask::Whole => guide.whole = !guide.whole,
            Ask::How => guide.how = !guide.how,
            Ask::Missed => guide.missed = !guide.missed,
            Ask::Rings => guide.rings = !guide.rings,
        }
        guide.keep(kept);
        // The buttons answer at once, and the rest comes with the next look at the game.
        let guide = *guide;
        if let Some(v) = self.watched.seen_mut() {
            v.guide = guide;
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.differs)
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
