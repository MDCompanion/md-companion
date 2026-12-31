// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: Bart's figures, and the street in the game's own art with what the console shows of it.

use crate::status::{area, is_card, Reader, Seen, Status};
use crate::wideview::{in_level, shows_street, Table};
use mdpages::artmap::{Builder, Facts, Pace, Picture};
use mdpages::gamestyle::{self, StyleFacts, StyleWatch};
use mdpages::map::{Map, MapView, Open};
use mdpages::ui::{when, Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::watched::Watched;
use shared::Bytes;
use widescreen::Machine;

const STYLE: &str = "
.bart { display: flex; flex-direction: column; gap: calc(var(--mm) * 2); height: 100%; overflow: auto; font-size: calc(var(--mm) * 5); line-height: 1.25; color: #cad5e8; }
.bart h3 { font-size: calc(var(--mm) * 6); font-weight: bold; margin: 0; }
.bart strong { color: #ffffff; font-weight: bold; }
.bart .stats { display: grid; grid-template-columns: repeat(2, 1fr); gap: calc(var(--mm) * 1.2) calc(var(--mm) * 4); }
.bart .stat { min-width: 0; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: .35em; border-top: 1px solid #3a4964; padding-top: .4em; }
.bart .item { grid-column: 1 / -1; }
.bart.narrow .stats { display: flex; flex-direction: column; gap: calc(var(--mm) * .65); }
.bart.narrow .stat { padding-top: .18em; }
.bart-map { height: 100%; }
";

const LOOK: &str = "
.look .bart, .look .bart strong { color: var(--gs-text); }
.look .bart h3, .look .bart strong { font-size: var(--gs-head); }
.look .bart .stat { border-top: 1px solid var(--gs-light); }
";
/// Narrower than this many layout units, the figures stand one below the other.
const NARROW: f32 = 110.0;

/// The box of the item in the status display. Tile n is the character after n places from the space ($4D98).
const FACTS: StyleFacts = StyleFacts {
    text: 9,
    back: 5,
    frame: Some([0x6e5, 0x6e6, 0xee5, 0x6e7, 0x6e4, 0xee7, 0x16e5, 0x16e6, 0x1ee5]),
    // White on black.
    accept: |look| look.back[..3] == [0; 3] && look.text[..3] == [0xee; 3],
    ..StyleFacts::new(0, 63, |code| Some((b' ' + code as u8) as char))
};

/// The same letters in the cartridge, from the space on, and the palette line with their white and black.
const LETTERS_AT: usize = 0x69ea0;
const COLOURS_AT: usize = 0x1e8bc;

/// The street alone: what is behind it moves at speeds of its own.
#[derive(Default)]
struct Land;

impl Facts for Land {
    fn key(&mut self, c: &Console) -> String {
        area(c.ram)
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        let table = Table::of(c.ram);
        Some([table.width as usize * 8, table.height as usize * 8])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        !is_card(c.ram) && in_level(&Machine { rom: c.rom, ram: c.ram, vdp: c.vdp })
    }

    fn prepare(&mut self, c: &Console) -> bool {
        shows_street(&Machine { rom: c.rom, ram: c.ram, vdp: c.vdp })
    }

    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        if layer == 0 { Table::of(c.ram).entry(c.rom, x, y) as u16 } else { 0 }
    }
}

/// The map: dragged and pinched.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Ask;

type P<'a> = Page<'a, Act<Ask>>;

pub struct Pages {
    pub watched: Watched<Reader>,
    tool_world: bool,
    look: StyleWatch,
    land: Builder<Land>,
    view: MapView,
}

fn figures(p: &mut P, s: &Status) {
    p.el("div", &["stats"], |p| {
        let mut stat = |label: &str, value: &str| {
            p.el("div", &["stat", when(label == "Item", "item")], |p| {
                p.say("span", &[], label);
                p.say("strong", &[], value);
            });
        };
        for (label, value) in [("Goals left", s.remaining), ("Time", s.time), ("Lives", s.lives), ("Hits", s.hits), ("Score", s.score)] {
            stat(label, &value.to_string());
        }
        if s.family.is_empty() {
            stat("Rods held", &format!("{}/4", s.progress));
        } else {
            stat(s.family, &format!("{}/{}", s.progress, s.family.len()));
        }
        if !s.meter.is_empty() {
            stat("Meter", &s.meter);
        }
        stat("Item", &s.count.map_or(s.item.into(), |count| format!("{} {count}", s.item)));
    });
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(ratio: f32, run: u32) -> Pages {
        Pages {
            watched: Watched::new(Reader::default()),
            tool_world: false,
            look: StyleWatch::default(),
            land: Builder::new(Land, Pace { rows: 4, ..Pace::default() }, run),
            view: MapView::new(ratio),
        }
    }

    /// The game's letters and colours from the cartridge, worn from the first words on. The frame comes with the game's own
    /// item box, and from then on it is kept.
    pub(crate) fn with_letters(mut self, rom: &[u8], kept: &Kept) -> Pages {
        let facts = StyleFacts { frame_line: Some(1), ..FACTS };
        if let Some(mut look) = gamestyle::from_rom(&facts, rom, LETTERS_AT, COLOURS_AT) {
            gamestyle::recall_frame(&mut look, kept);
            self.look.start_with(look);
        }
        self
    }

    fn map<'a>(&'a self, p: &mut P<'a>, v: &'a Seen, made: Option<&'a Picture>, room: Room<'a>) {
        let (Some(place), Some(made)) = (&v.street, made) else {
            let words = if v.current.is_some() { "Reading terrain…" } else { "Enter a level to see its terrain." };
            return p.say("div", &["bart"], words);
        };
        p.grip(&["bart-map"], Act::Do(Ask), move |pen| {
            let (x, height) = (place.x as f32, made.land.height() as f32);
            let map = Map::new(&made.key, &made.land, Some([x + 160.0, height / 2.0]), Open::At(room.ratio));
            self.view.draw(pen, room.now, &map, |pen, at| {
                at.frame(pen, [x, 1.0, 320.0, height - 2.0], 2.0 * room.ratio, [0xff, 0xd3, 0x5b, 255]);
            });
        });
    }
}

/// Whether the reminder how to leave Tool World stands in place of the goal: the player asked for it and the shop takes
/// input.
fn leaving(ram: &[u8], kept: &Kept) -> bool {
    // Only shop phase 8 accepts Down ($3BFE). Check the first door's record and pause on every frame.
    kept.is_on(crate::SHOP_EXIT.name, false) && ram.u8(0x294) == 8 && ram.u32(0x2be) == 0x5f3a && ram.u8(4) == 0
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.0, 6.2], look: &[LOOK] };
    const STRIP: &'static str = "status";

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.look.after_frame(&FACTS, c);
        self.land.after_frame(c);
        let drawn = &mut self.watched.view.drawn;
        drawn.clear();
        drawn.push_str(self.land.picture().and_then(|made| made.key.split('#').next()).unwrap_or_default());
        self.watched.after_frame(c);
        self.tool_world = leaving(c.ram, kept);
    }

    fn look(&self) -> Option<&Look> {
        self.look.look()
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("status", "Status"), Entry::new("map", "Map")]
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(v) = self.watched.seen() else { return };
        if id == "map" {
            return self.map(p, v, self.land.picture(), room);
        }
        p.el("section", &["bart", when(room.units() < NARROW, "narrow")], |p| match &v.current {
            Some(status) => {
                p.say("h3", &[], &format!("Level {}", status.level));
                p.say("div", &[], if status.level == 1 && self.tool_world { "Press Down to leave" } else { status.goal });
                figures(p, status);
            }
            None => {
                p.say("h3", &[], "Status");
                p.say("div", &[], "Start a level to see this.");
            }
        });
    }

    fn ask(&mut self, _ask: Ask, _kept: &mut Kept) -> Option<&'static str> {
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.tool_world = false;
        self.land.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_way_out_of_the_shop_is_told_only_when_asked() {
        // The shop takes input, at the first door, not paused.
        let mut ram = vec![0; 0x10000];
        ram[0x294] = 8;
        ram[0x2be..0x2c2].copy_from_slice(&0x5f3a_u32.to_be_bytes());
        let mut kept = Kept::default();
        assert!(!leaving(&ram, &kept));
        kept.turn(crate::SHOP_EXIT.name, true);
        assert!(leaving(&ram, &kept));
        ram[4] = 1;
        assert!(!leaving(&ram, &kept));
    }
}
