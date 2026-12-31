// SPDX-License-Identifier: GPL-3.0-only
//! Light Crusader's second screen: when and where a jump lands, the floor's map, what David has, the next goal and this
//! room's puzzle, every mix of the elements; and what a choice changes, which comes forward by itself. What helps too
//! much waits for a tap.

mod jump;
mod map;
mod write;

use crate::compare::Compared;
use crate::look::Watch;
use crate::view::{Guide, Reader, Views};
use mdpages::beside::Helper;
use mdpages::compare::{draw, Scales};
use mdpages::ui::{Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style, Wanted};
use shared::added::Now;
use shared::opened::Opened;
use shared::serde_json;
use shared::watched::Watched;
use shared::writer::{Letters, Writer};
use shared::zoom::{self, Land, Zoom};
use std::cell::Cell;
use std::rc::Rc;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// The map itself.
    Map,
    /// The whole room under a jump, or only what is near.
    WholeRoom,
    How,
    Answer,
    Marks,
    Spells,
    /// Gear or life just gained is put away.
    Away,
}

/// The pages that are always there.
const ALL: [(&str, &str); 5] = [("jump", "Jump"), ("map", "Map"), ("status", "Status"), ("goals", "Goals"), ("elements", "Elements")];
const COMPARE: &str = "compare";

/// The mixes of elements cast so far, a bit each, in `Kept`.
const MIXES: &str = "mixes";

impl Opened for Guide {
    fn all(&mut self) -> Vec<(&'static str, &mut bool)> {
        vec![("how", &mut self.how), ("answer", &mut self.answer), ("marks", &mut self.marks), ("spells", &mut self.spells)]
    }
}

/// Adds what earlier versions kept.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(mixes) = record("mixes.json").and_then(|bytes| serde_json::from_slice::<i32>(&bytes).ok()) {
        kept.fill(MIXES, &mixes.to_string());
    }
    Guide::earlier(record, kept);
}

pub struct Pages {
    pub watched: Watched<Reader>,
    style: Watch,
    whole_room: bool,
    /// The map's; None for all of it.
    zoom: Option<Zoom>,
    /// How the map lay when it was drawn last, for the fingers.
    lie: Cell<Option<Land>>,
    /// The page shown last that is not a comparison.
    before: Cell<&'static str>,
    changed: bool,
}

type P<'a> = Page<'a, Act<Ask>>;

/// What a page is written from.
#[derive(Clone, Copy)]
struct Sight<'a> {
    pages: &'a Pages,
    views: &'a Views,
    guide: Guide,
    room: Room<'a>,
}

impl Pages {
    pub fn new(kept: &Kept) -> Pages {
        let mixes = kept.get(MIXES).and_then(|mixes| mixes.parse().ok()).unwrap_or(0);
        Pages {
            watched: Watched::new(Reader::new(Guide::from_kept(kept), mixes)),
            style: Watch::default(),
            whole_room: false,
            zoom: None,
            lie: Cell::new(None),
            before: Cell::new(""),
            changed: true,
        }
    }

    pub(crate) fn with_rom(mut self, rom: &[u8]) -> Self {
        self.style.start(rom);
        self
    }

    fn compared(&self) -> Option<&Compared> {
        self.watched.seen()?.compare.as_ref()
    }

    fn change(&mut self, kept: &mut Kept, one: impl FnOnce(&mut Guide)) {
        let guide = &mut self.watched.view.guide;
        one(guide);
        guide.keep(kept);
        let guide = *guide;
        // The buttons answer at once, and the rest comes with the next look at the game.
        if let Some(views) = self.watched.seen_mut().filter(|views| views.on) {
            Rc::make_mut(views).guide = Some(guide);
        }
    }
}

/// The sizes of letters and headings in the game's look, in layout units, and in the plain one.
const LETTERS: [f32; 2] = [5.0, 6.2];
const PLAIN: [f32; 2] = [5.2, 6.4];

const STYLE: &str = "
.lc { width: 100%; height: 100%; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.1); overflow: hidden; font-size: calc(var(--mm) * 5.2); line-height: 1.25; }
.lc .sheet, .lc .plan { flex: 1; min-height: 0; width: 100%; }
.lc button { min-height: calc(var(--mm) * 12); padding: 0 calc(var(--mm) * 2); color: #f2d488; background: #263348; border: 1px solid #546886; border-radius: calc(var(--mm) * 1.1); align-items: center; justify-content: center; }
.lc .bar { flex: none; display: flex; gap: calc(var(--mm) * 1.5); }
.lc .pair { flex: none; display: grid; grid-template-columns: 1fr 1fr; gap: 0 calc(var(--mm) * 1.6); }
.lc .wide { grid-column: 1 / -1; }
.lc .stat { display: flex; flex-direction: column; padding: calc(var(--mm) * 0.6) calc(var(--mm) * 1.4); border-bottom: 2px solid #2b3244; }
.lc .gold, .lc .place { color: #f2d488; }
.lc .place { flex: none; font-size: calc(var(--mm) * 6.4); }
.lc .key { flex: none; display: flex; flex-wrap: wrap; gap: 0 calc(var(--mm) * 3); }
.lc .air { color: #5ce1e6; }
.lc .up { color: #8be9a0; }
.lc .drop { color: #f0b35a; }
.lc .pit { color: #ff6b5e; }
.lc .lines { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.4); }
.lc .life { display: flex; align-items: center; gap: calc(var(--mm) * 1.8); }
.lc .meter { flex: 1; height: calc(var(--mm) * 4); background: #2a2f3c; display: flex; }
.lc .meter > div { height: 100%; background: #d84040; }
.lc .four { display: grid; grid-template-columns: repeat(4, 1fr); gap: calc(var(--mm) * 0.9); }
.lc .four .stat { text-align: center; }
";

const LOOK: &str = "
.look .lc { color: var(--gs-text); }
.look .lc .gold, .look .lc .place { color: var(--gs-gold); }
.look .lc .place { font-size: var(--gs-head); }
.look .lc .stat { border-color: var(--gs-red); }
.look .lc .air { color: var(--gs-sky); }
.look .lc .drop { color: var(--gs-orange); }
.look .lc .meter { background: #000000; border: 2px solid var(--gs-gold); }
.look .lc .meter > div { background: var(--gs-sky); }
.look .lc button { padding: 0 calc(var(--mm) * 5); background: var(--gs-back); color: var(--gs-text); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); }
";

fn waiting(id: &str) -> &'static str {
    match id {
        "jump" => "Jump help starts when David enters the castle.",
        "map" => "The map opens when David enters the castle.",
        "status" => "Status appears when David enters the castle.",
        COMPARE => "",
        _ => "Start a game.",
    }
}

/// A button for something that a tap opens or puts away.
fn guide_button(p: &mut P, ask: Ask, on: bool, show: &str, hide: &str) {
    p.button(&[], Act::Do(ask), |p| p.text(if on { hide } else { show }));
}

/// The words under a map: what each colour and sign is.
fn key<'k>(p: &mut P, words: impl IntoIterator<Item = &'k str>) {
    p.el("div", &["key"], |p| words.into_iter().for_each(|words| p.say("span", &[], words)));
}

/// A page of writing over its row of buttons.
fn written<'a>(p: &mut P<'a>, s: Sight<'a>, buttons: &[(Ask, bool, &str, &str)], write: impl Fn(&mut Writer, i32) -> bool + 'a) {
    // Capitals with nothing below the line may stand closer together.
    let letters = Letters::of(&s.room, LETTERS);
    let letters = if letters.themed { Letters { line: 0.92, ..letters } } else { letters };
    p.el("div", &["lc"], |p| {
        p.drawing(&["sheet"], move |pen| Writer::fit(pen, letters, &write));
        p.el("div", &["bar"], |p| buttons.iter().for_each(|&(ask, on, show, hide)| guide_button(p, ask, on, show, hide)));
    });
}

/// What a choice changes. Gear or life just gained goes with a tap.
fn compare<'a>(p: &mut P<'a>, s: Sight<'a>, v: &'a Compared) {
    let look = s.room.look;
    let back = look.map_or([0x14, 0x18, 0x21, 255], |l| l.back);
    let band = look.and_then(|l| l.accents.iter().find(|a| a.0 == "band")).map(|a| a.1);
    let [body, head] = if look.is_some() { LETTERS } else { PLAIN };
    let scales = Scales::of(s.room.unit, body, head);
    let drawing = move |p: &mut P<'a>| p.drawing(&["sheet"], move |pen| draw(&v.table, scales, pen, back, band, 0.8));
    if v.kind.is_gain() {
        p.press("div", &["lc"], Act::Do(Ask::Away), drawing);
    } else {
        p.el("div", &["lc"], drawing);
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: LETTERS, look: &[LOOK] };
    const FIRST: &'static str = "map";

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.style.after_frame(c);
        let tried = self.watched.view.tried;
        self.changed |= self.watched.after_frame(c);
        if self.watched.view.tried != tried {
            kept.set(MIXES, &self.watched.view.tried.to_string());
        }
    }

    fn look(&self) -> Option<&Look> {
        self.style.look(self.compared().is_some_and(|c| c.kind.is_deal()))
    }

    fn added_now(&self, key: &str) -> Now {
        let guide = self.watched.view.guide;
        let on = match key {
            "whole-room" => self.whole_room,
            "map-zoom" => return Now::Chosen(if self.zoom.is_some() { "Custom" } else { "Fit" }.into()),
            "marks" => guide.marks,
            "how" => guide.how,
            "answer" => guide.answer,
            "mixes" => guide.spells,
            _ => return Now::Unknown,
        };
        Now::Chosen(if on { "On" } else { "Off" }.into())
    }

    fn entries(&self) -> Vec<Entry> {
        let compare = self.compared().map(|c| (COMPARE, c.kind.title()));
        ALL.into_iter().chain(compare).map(|(id, title)| Entry::new(id, title)).collect()
    }

    /// A choice comes forward, and afterwards the page before.
    fn wanted(&self) -> Option<Wanted> {
        let page = if self.compared().is_some() { COMPARE } else { self.before.get() };
        (!page.is_empty()).then_some(Wanted { page, scene: "" })
    }

    fn helper(&self) -> Option<Helper> {
        self.compared()?.helper.clone()
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let wait = |p: &mut P| p.el("div", &["lc"], |p| p.say("div", &[], waiting(id)));
        let Some(views) = self.watched.seen() else { return wait(p) };
        if let Some((id, _)) = ALL.iter().find(|page| page.0 == id) {
            self.before.set(id);
        }
        let guide = views.guide.unwrap_or_default();
        let s = Sight { pages: self, views, guide, room };
        match (id, &**views) {
            ("jump", Views { jump: Some(v), .. }) => jump::jump(p, s, v),
            ("map", Views { floor_map: Some(v), .. }) => map::map(p, s, v),
            ("status", Views { status: Some(v), goal, .. }) => write::status(p, v, goal.unwrap_or("")),
            ("goals", Views { story: Some(v), .. }) => {
                let buttons = [(Ask::How, guide.how, "Show how", "Hide how"), (Ask::Answer, guide.answer, "Show answer", "Hide answer")];
                written(p, s, &buttons, move |w, less| write::goals(w, v, guide, less));
            }
            ("elements", Views { magic: Some(v), .. }) => {
                let buttons = [(Ask::Spells, guide.spells, "Show mixes not tried", "Hide mixes not tried")];
                written(p, s, &buttons, move |w, _| write::elements(w, v, guide));
            }
            (COMPARE, Views { compare: Some(v), .. }) => compare(p, s, v),
            _ => wait(p),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        self.changed = true;
        match ask {
            Ask::Map => {}
            Ask::WholeRoom => self.whole_room = !self.whole_room,
            Ask::How => self.change(kept, |g| g.how = !g.how),
            Ask::Answer => self.change(kept, |g| g.answer = !g.answer),
            Ask::Marks => self.change(kept, |g| g.marks = !g.marks),
            Ask::Spells => self.change(kept, |g| g.spells = !g.spells),
            Ask::Away => self.watched.view.gains.put_away(),
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, _now: f64) {
        let Some(lie) = self.lie.get() else { return };
        self.zoom = zoom::moved(|zoom| lie.plan(zoom), self.zoom, lie.room, gesture);
        self.changed = true;
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }
}
