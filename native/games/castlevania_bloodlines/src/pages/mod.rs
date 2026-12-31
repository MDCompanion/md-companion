// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Castlevania: Bloodlines: the status, which comes forward with a guardian, the whole part of the
//! stage as a map, the special items, and the two hunters, who come forward at the choice. What a player may want to find
//! alone, what candles and walls hold and how a guardian is beaten, shows only after a tap.

mod art;
mod map;
mod status;
mod style;

use crate::arms::{hunter_table, keeps_jewels, weapon_table};
use crate::map::Reader;
use crate::sprites::has_sprite_layout;
use art::Land;
use mdpages::artmap::{Builder, Pace};
use mdpages::compare::{draw, Scales};
use mdpages::map::MapView;
use mdpages::ui::{when, Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wanted};
use shared::comparetable::CompareTable;
use shared::watched::Watched;
use shared::View;
use widescreen::Machine;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// The whole part, or what is round the hunter.
    Whole,
    /// What candles and walls hold.
    Secrets,
    /// How a guardian is beaten.
    How,
}

/// Names in `Kept`: what the player chose to see.
const SECRETS: &str = "secrets";
const HOW: &str = "how";

pub struct Pages {
    pub watched: Watched<Reader>,
    look: Option<Look>,
    land: Builder<Land>,
    view: MapView,
    whole: bool,
    keeps_jewels: bool,
    /// Whether the copy has the routines the map needs; not known before the first frame.
    layout: Option<bool>,
    secrets: bool,
    how: bool,
}

type P<'a> = Page<'a, Act<Ask>>;

pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(&[secrets, how, ..]) = record("castlevania-bloodlines-shown.bin").as_deref() {
        for (name, on) in [(SECRETS, secrets), (HOW, how)] {
            kept.fill(name, if on != 0 { "on" } else { "off" });
        }
    }
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        Pages {
            watched: Watched::new(Reader::default()),
            look: None,
            land: Builder::new(Land::default(), Pace { rows: 8, ..Pace::default() }, run),
            view: MapView::new(ratio),
            whole: false,
            keeps_jewels: false,
            layout: None,
            secrets: kept.is_on(SECRETS, false),
            how: kept.is_on(HOW, false),
        }
    }

    /// The game's look from its cartridge, so that already the first words wear it.
    pub fn with_rom(mut self, rom: &[u8]) -> Pages {
        self.look = art::look(rom);
        self
    }
}

fn empty(p: &mut P, words: &str) {
    p.say("div", &["cv-empty"], words);
}

/// A button under a page. `on`: what it shows is there.
fn tap(p: &mut P, words: &str, on: bool, ask: Ask) {
    p.button(&["cv-tap", when(on, "on")], Act::Do(ask), |p| p.text(words));
}

fn secrets_tap(p: &mut P, on: bool) {
    tap(p, if on { "Hide secrets" } else { "Show secrets" }, on, Ask::Secrets);
}

fn table<'a>(p: &mut P<'a>, table: &CompareTable, room: Room<'a>) {
    let table = table.table();
    let back = room.look.map_or([0x14, 0x18, 0x21, 255], |l| l.back);
    let [body, head] = if room.look.is_some() { Pages::STYLE.letters } else { [5.2, 6.4] };
    let scales = Scales::of(room.unit, body, head);
    p.drawing(&["table"], move |pen| draw(&table, scales, pen, back, None, 1.0));
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[style::STYLE], letters: [5.0, 6.2], look: &[style::LOOK] };
    const STRIP: &'static str = "status";
    const FIRST: &'static str = "map";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.layout.get_or_insert_with(|| has_sprite_layout(c.rom));
        self.land.after_frame(c);
        View::after_frame(&mut self.watched.view, &Machine { rom: c.rom, ram: c.ram, vdp: c.vdp });
        if self.watched.after_frame(c) {
            self.keeps_jewels = keeps_jewels(c.rom);
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        let chosen = |on: bool| Now::Chosen(if on { "On" } else { "Off" }.into());
        match key {
            "panel-map" | "secrets" | "whole-map" | "map-return" if self.layout != Some(true) => Now::Absent,
            "secrets" => chosen(self.secrets),
            "how" => chosen(self.how),
            "whole-map" => chosen(self.whole),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        [("status", "Status"), ("map", "Map"), ("weapons", "Weapons"), ("hunters", "Hunters")].map(|(id, title)| Entry::new(id, title)).into()
    }

    /// The hunters at the choice, a guardian's strength in its fight, then the map again.
    fn wanted(&self) -> Option<Wanted> {
        self.watched.seen()?.wants.map(|page| Wanted { page, scene: "" })
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(v) = self.watched.seen() else { return };
        match id {
            "map" => self.map(p, v, room),
            "weapons" if !v.status.on => empty(p, "Enter a stage to see weapons and special items."),
            "weapons" => p.el("div", &["cv-table"], |p| {
                table(p, &weapon_table(&v.arms, self.secrets, self.keeps_jewels), room);
                p.el("div", &["cv-taps"], |p| secrets_tap(p, self.secrets));
            }),
            "hunters" => p.el("div", &["cv-table"], |p| table(p, &hunter_table(v.hunter), room)),
            _ => status::status(p, v, self.how, room.units() < 55.0),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Map => {}
            Ask::Whole => self.whole = !self.whole,
            Ask::Secrets => self.secrets = !self.secrets,
            Ask::How => self.how = !self.how,
        }
        kept.turn(SECRETS, self.secrets);
        kept.turn(HOW, self.how);
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.land.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
