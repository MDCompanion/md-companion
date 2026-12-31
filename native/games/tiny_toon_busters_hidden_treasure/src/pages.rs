// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: the map of the round in the game's own art, and Buster's figures.

use crate::status::{Reader, Seen, Status};
use crate::wideview::{cell_entry, known, layout, ROUND};
use mdpages::artmap::{brightness, Builder, Facts, Pace};
use mdpages::gamestyle::{self, StyleFacts, StyleWatch};
use mdpages::map::{Follow, Map, MapView, Open};
use mdpages::ui::{contrast, when, Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style};
use shared::watched::Watched;
use shared::{Bytes, View};
use widescreen::Machine;

const STYLE: &str = "
.tiny { overflow: auto; height: 100%; font-size: calc(var(--mm) * 5); line-height: 1.55; }
.tiny b { color: #ffd561; font-size: 1.15em; font-weight: bold; }
.tiny .low, .tiny-map .low { color: #ff9770; }
.tiny-map { display: flex; flex-direction: column; height: 100%; font-size: calc(var(--mm) * 5); line-height: 1.25; gap: calc(var(--mm) * 1); }
.tiny-map .row { flex: none; display: flex; justify-content: space-between; align-items: center; gap: calc(var(--mm) * 1); }
.tiny-map .counters { gap: calc(var(--mm) * .5); }
.tiny-map .place { flex: 1; min-width: 0; align-self: stretch; }
.tiny-map button { flex: 1; min-height: calc(var(--mm) * 12); background: transparent; border: 1px solid currentColor; padding: 0; }
.tiny-map button.on { background: #344c62; font-weight: bold; }
.tiny-map .room { flex: 1; min-height: 0; }
";

/// The game draws no boxes round its words.
const LOOK: &str = "
.themed .pp-nav .pp-name, .themed .pp-nav .pp-chev, .themed .pp-list button, .themed .pp-list button.on { font-size: var(--gs-body); border: 2px solid var(--gs-text); frame: none; }
.look .tiny { line-height: 1.4; }
.look .tiny b { color: var(--gs-sky); font-size: var(--gs-head); }
.look .tiny .low { color: #ff9770; }
";

/// By tile from $580 on. Zeros stand for a copyright sign and a small cross, which the pages do not use.
const LETTERS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ.,'\"\0\x000123456789?!";
/// The white capitals of the opening screen, which stay in video memory, on the black of their outline.
const FACTS: StyleFacts = StyleFacts {
    text: 2,
    back: 1,
    shadows: &[0],
    // No window: nine clear tiles.
    frame: Some([0; 9]),
    frame_line: Some(0),
    // Behind the letters on the opening screen.
    accents: &[("sky", 0, 0)],
    still_lines: &[0],
    stand_ins: &[('’', '\'')],
    accept: is_the_look,
    ..StyleFacts::new(0x57f, LETTERS.len(), |code| Some(LETTERS[code - 1] as char).filter(|&c| c != '\0'))
};

/// The same tiles packed in the cartridge, and palette line 0 of the opening screen and every round.
const LETTERS_AT: usize = 0x47032;
const COLOURS_AT: usize = 0x1fa76;

/// `size` bytes in the game's own packing: each bit of a byte before the eight, the lowest first, announces a plain byte (1)
/// or two that name a stretch: its length less one in six bits, and its place in a ring of 1 KB that is written from $3C0 on.
fn unpack(rom: &[u8], at: usize, size: usize) -> Option<Vec<u8>> {
    const RING: usize = 0x400;
    const BEGIN: usize = 0x3c0;
    let mut packed = rom.get(at..)?.iter().map(|&b| usize::from(b));
    let mut out = vec![0; BEGIN];
    while out.len() < BEGIN + size {
        let kinds = packed.next()?;
        for bit in 0..8 {
            let one = packed.next()?;
            if kinds >> bit & 1 == 1 {
                out.push(one as u8);
                continue;
            }
            let first = (one & 3) << 8 | packed.next()?;
            for place in first..=first + (one >> 2) {
                let back = (out.len() + RING - 1 - place % RING) % RING + 1;
                let byte = out.len().checked_sub(back).map_or(0, |from| out[from]);
                out.push(byte);
            }
        }
    }
    out.get(BEGIN..BEGIN + size).map(<[u8]>::to_vec)
}

/// The look from the cartridge. The tile before the letters is a clear one.
fn from_rom(rom: &[u8]) -> Option<Look> {
    let mut own = vec![0; 32];
    own.extend(unpack(rom, LETTERS_AT, LETTERS.len() * 32)?);
    let line = own.len();
    own.extend(rom.get(COLOURS_AT..)?.get(..32)?);
    gamestyle::from_rom(&FACTS, &own, 0, line)
}

/// White on black. Greys belong to a fade.
fn is_the_look(look: &Look) -> bool {
    look.back[..3] == [0; 3] && look.text[..3] == [0xee; 3] && contrast(look.text, look.back) >= 7.0
}

/// Pixels of the round across and down the page round Buster, unless all of it fits larger.
const NEAR: [f32; 2] = [480.0, 336.0];
/// Buster's dot, in layout units.
const DOT: f32 = 1.6;

/// The round's name for its map.
fn area(round: i32) -> String {
    format!("tiny-{round}")
}

/// The European cartridge uses round numbers as map keys. Routes can branch.
/// The two climbs are 18 chunks high, five across in round 18 and nine in round 21.
fn landmark(round: i32) -> Option<&'static str> {
    Some(match round {
        0..=2 => "Plains",
        5 | 9 => "Forest",
        12 | 14 => "Blue cave",
        18 => "Narrow climb",
        21 => "Wide climb",
        22 => "Pirate ship",
        23..=27 => "Snowy mountain",
        _ => return None,
    })
}

/// The foreground alone: what is behind it moves at a speed of its own.
#[derive(Default)]
struct Land {
    in_round: bool,
}

impl Facts for Land {
    fn key(&mut self, c: &Console) -> String {
        area(c.ram.u16(ROUND))
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        layout(c.rom, c.ram).map(|l| [l.width as usize * 256, l.height as usize * 256])
    }

    fn in_play(&mut self, _c: &Console) -> bool {
        self.in_round
    }

    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        if layer == 0 { cell_entry(c.rom, c.ram, x, y) as u16 } else { 0 }
    }

    /// Three colours of the last line change all the time in rounds 17 and 18.
    fn colours(&self, c: &Console) -> u32 {
        brightness(&c.vdp.cram[..48])
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// The map: dragged and pinched.
    Map,
    /// The whole round, or what is round Buster.
    Whole(bool),
}

type P<'a> = Page<'a, Act<Ask>>;

pub struct Pages {
    pub watched: Watched<Reader>,
    look: StyleWatch,
    land: Builder<Land>,
    view: MapView,
    whole: bool,
    /// The cartridge has the code that the pages read the round by.
    known: bool,
}

fn status_page(p: &mut P, v: &Seen) {
    p.el("div", &["tiny"], |p| {
        let Some(s) = &v.status else { return p.say("b", &[], "Enter a round to see Buster’s counters.") };
        p.say("b", &[when(s.hearts <= 1, "low")], &format!("Hearts {} / {}", s.hearts, s.max));
        p.say("div", &[], &format!("Lives {}", s.lives));
        if let Some(place) = landmark(s.round) {
            p.say("div", &[], place);
        }
        p.say("div", &[], &format!("Round index {}", s.round));
    });
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(ratio: f32, run: u32) -> Pages {
        let pace = Pace { rows: 16, ..Pace::default() };
        Pages {
            watched: Watched::new(Reader::default()),
            look: StyleWatch::default(),
            land: Builder::new(Land::default(), pace, run),
            view: MapView::new(ratio),
            whole: false,
            known: false,
        }
    }

    /// Looks at the cartridge: whether the pages can read it, and the game's letters and colours, worn from the first words on.
    pub(crate) fn with_letters(mut self, rom: &[u8]) -> Pages {
        self.known = known(rom);
        if let Some(look) = from_rom(rom) {
            self.look.start_with(look);
        }
        self
    }

    fn map<'a>(&'a self, p: &mut P<'a>, status: Option<&'a Status>, room: Room<'a>) {
        let Some(s) = status else { return p.say("div", &["tiny"], "The terrain appears during play.") };
        let made = self.land.picture().filter(|made| made.key.split('#').next() == Some(&area(s.round)));
        let Some(made) = made else { return p.say("div", &["tiny"], "Reading terrain…") };
        p.el("div", &["tiny-map"], |p| {
            let place = landmark(s.round);
            p.el("div", &["row", when(place.is_some(), "counters")], |p| {
                p.say("span", &[when(s.hearts <= 1, "low")], &format!("Hearts {} / {}", s.hearts, s.max));
                if let Some(place) = place {
                    // Leave both counters and the full map height intact on a narrow screen.
                    p.drawing(&["place"], move |pen| {
                        let width = pen.width_of(place, pen.size);
                        if width + pen.size * 0.5 <= pen.width {
                            let base = pen.height * 0.5 + pen.size * 0.35;
                            pen.text(place, (pen.width - width) * 0.5, base, pen.size, pen.colour);
                        }
                    });
                }
                p.say("span", &[], &format!("Lives {}", s.lives));
            });
            p.el("div", &["row"], |p| {
                for (words, whole) in [("Buster", false), ("Full round", true)] {
                    p.button(&[when(self.whole == whole, "on")], Act::Do(Ask::Whole(whole)), |p| p.text(words));
                }
            });
            p.grip(&["room"], Act::Do(Ask::Map), move |pen| {
                let all = (pen.width / made.land.width() as f32).min(pen.height / made.land.height() as f32);
                let near = (pen.width / NEAR[0]).min(pen.height / NEAR[1]);
                let (open, follow) = if self.whole { (Open::Fit, Follow::Never) } else { (Open::At(all.max(near)), Follow::Walking) };
                let map = Map { follow, ..Map::new(&made.key, &made.land, Some([s.x as f32, s.y as f32]), open) };
                self.view.draw(pen, room.now, &map, |pen, at| {
                    let Some([x, y]) = at.target.map(|t| at.to(t)) else { return };
                    let radius = DOT * room.unit;
                    for (radius, colour) in [(radius + room.ratio, [0x17, 0x12, 0x1a, 255]), (radius - room.ratio, [0xff, 0xdc, 0x56, 255])] {
                        pen.circle(x, y, radius, radius, colour);
                    }
                });
            });
        });
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[LOOK] };
    const FIRST: &'static str = "map";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.watched.view.after_frame(&Machine { rom: c.rom, ram: c.ram, vdp: c.vdp });
        let in_round = self.watched.view.in_round;
        self.land.facts.in_round = in_round;
        // Another scene begins round Buster.
        self.whole &= in_round;
        self.look.after_frame(&FACTS, c);
        self.land.after_frame(c);
        self.watched.after_frame(c);
    }

    fn look(&self) -> Option<&Look> {
        self.look.look()
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            // Without that code neither page shows anything.
            _ if !self.known => Now::Absent,
            "whole" => Now::Chosen(if self.whole { "Full round" } else { "Buster" }.into()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("status", "Status"), Entry::new("map", "Map")]
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(v) = self.watched.seen() else { return };
        if id == "map" { self.map(p, v.status.as_ref(), room) } else { status_page(p, v) }
    }

    fn ask(&mut self, ask: Ask, _kept: &mut Kept) -> Option<&'static str> {
        if let Ask::Whole(whole) = ask {
            self.whole = whole;
            self.view.zoom_to(whole);
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.land.reset();
        self.whole = false;
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_letters_are_unpacked() {
        // Two plain bytes, then two from the ring's first place; the rest of the eight is past the size asked for.
        let mut rom = vec![0b11, 5, 6, 0x07, 0xc0];
        rom.extend([0; 10]);
        assert_eq!(unpack(&rom, 0, 4), Some(vec![5, 6, 5, 6]));
        assert_eq!(unpack(&rom[..3], 0, 4), None);
    }
}
