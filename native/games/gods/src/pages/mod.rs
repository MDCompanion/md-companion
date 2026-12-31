// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: the figures, the level's map with what it waits for, hints by world, and the shop.

mod map;
mod shop;
mod style;

use crate::area;
use crate::status::{Reader, Seen};
use mdpages::artmap::{Builder, Facts, Pace};
use mdpages::console::is_dark;
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::map::MapView;
use mdpages::ui::{contrast, when, Gesture, Look, Page, Tap};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Shelf, Style, Wanted};
use shared::watched::Watched;
use shared::{Bytes, View};
use std::cell::Cell;
use widescreen::Machine;

/// The frame's tiles of the shop's message box. The counters overwrite the font there, so it is taken from the
/// cartridge: the capitals and digits of the box, from tile $781 on.
const BOX_TILES: usize = 0xbed94;
const FIRST_TILE: usize = 0x781;
const AFTER_TILE: usize = 0x7ce;

const fn facts(line: usize) -> StyleFacts {
    StyleFacts {
        text: 14,
        back: 1,
        edges: &[10, 11, 12],
        shadows: &[8, 9, 13, 15],
        frame: Some([0x781, 0x782, 0x78a, 0x78b, 0x79a, 0x78d, 0x790, 0x791, 0x799]),
        frame_line: Some(line),
        capitals: true,
        ..StyleFacts::new(0x7a9, 36, letter)
    }
}

/// The box as a level shows it, and as a shop does.
const LEVEL_FACTS: StyleFacts = facts(1);
const SHOP_FACTS: StyleFacts = facts(3);

// The frame precedes the alphabet. Read both together, even before the game has opened a box.
fn box_look(rom: &[u8], cram: &[u16; 64], facts: &StyleFacts) -> Option<Look> {
    let tiles = rom.get(BOX_TILES..BOX_TILES + 32 * (AFTER_TILE - FIRST_TILE))?;
    let mut vram = vec![0; 0x10000];
    vram[32 * FIRST_TILE..][..tiles.len()].copy_from_slice(tiles);
    read_from(facts, &Source { vram: &vram, cram, reg: &[0; 24] })
        .filter(|look| contrast(look.text, look.back) >= 4.5)
}

fn shop_look(rom: &[u8]) -> Option<Look> {
    let mut cram = [0; 64];
    for (colour, pair) in cram[48..].iter_mut().zip(rom.get(0xaa2..0xac2)?.chunks_exact(2)) {
        *colour = u16::from_be_bytes([pair[0], pair[1]]);
    }
    box_look(rom, &cram, &SHOP_FACTS)
}

fn letter(code: usize) -> Option<char> {
    let code = code as u8;
    match code {
        1..=10 => Some((b'0' + code - 1) as char),
        11..=36 => Some((b'A' + code - 11) as char),
        _ => None,
    }
}

/// The front layer alone: the other one moves on its own.
struct Land;

impl Facts for Land {
    fn key(&mut self, c: &Console) -> String {
        format!("gods-{}", area::level(c.ram))
    }

    fn size(&mut self, _c: &Console) -> Option<[usize; 2]> {
        Some([4096, 1024])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        area::in_play(c.ram, c.vdp) && !is_dark(c.vdp) && c.ram.u16(0xef3c) > 0
    }

    fn prepare(&mut self, c: &Console) -> bool {
        area::matches(c.rom, c.ram, c.vdp)
    }

    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        area::entry(c.rom, c.ram, 0, x, y) as u16
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// The map: dragged, pinched and tapped.
    Map,
    Puzzles,
    Secrets,
    Whole,
    /// A thing of the shop's list.
    Look(i32),
    /// The hint for a world of the level, from 0.
    World(usize),
    Replay,
}

type P<'a> = Page<'a, Act<Ask>>;

/// The hints on show.
#[derive(Clone, Copy, Default, PartialEq)]
enum Hints {
    #[default]
    None,
    World(usize),
    All,
}

pub struct Pages {
    pub watched: Watched<Reader>,
    /// The last look read, and the one before it is used only when the next reading gives it again.
    look: Option<Look>,
    read: Option<Look>,
    land: Builder<Land>,
    view: MapView,
    /// Foreground scroll sampled with the hero, independent of any widescreen margins.
    original: Option<[i32; 2]>,
    /// The whole level instead of the part round the hero.
    whole: bool,
    /// The mark the player tapped and which of its spots.
    picked: Option<([i32; 2], usize)>,
    /// How far a tap may miss a mark, in pixels of the level, as the map was drawn last.
    reach: Cell<f32>,
    /// The hints on show, the level they belong to and the last frame seen.
    hints: Hints,
    hinted: (i32, u64),
    /// The cartridge has the shop's tables where they are read from.
    tables: bool,
}

const PUZZLES: &str = "puzzles";
const SECRETS: &str = "secrets";

/// What earlier versions kept in a record of their own: whether the map tells of puzzles and of secrets.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    let Some(guide) = record("gods-guide.bin").filter(|g| g.len() == 2) else { return };
    for (name, on) in [(PUZZLES, guide[0]), (SECRETS, guide[1])] {
        kept.fill(name, if on != 0 { "on" } else { "off" });
    }
}

impl Pages {
    pub(crate) fn with_rom(mut self, rom: &[u8]) -> Self {
        self.look = shop_look(rom);
        self.tables = crate::shop::known(rom);
        self
    }

    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        let mut reader = Reader::default();
        reader.guide.puzzles = kept.is_on(PUZZLES, false);
        reader.guide.secrets = kept.is_on(SECRETS, false);
        Pages {
            watched: Watched::new(reader),
            look: None,
            read: None,
            land: Builder::new(Land, Pace::default(), run),
            view: MapView::new(ratio),
            original: None,
            whole: false,
            picked: None,
            reach: Cell::new(40.0),
            hints: Hints::None,
            hinted: (0, 0),
            tables: false,
        }
    }

    /// Reads the game's look from the box's tiles in the cartridge and the colours of the moment.
    fn read_look(&mut self, c: &Console) {
        let buying = self.watched.view.shopping();
        if c.frame % 20 != 0 || !buying && area::level(c.ram) == 0 {
            return;
        }
        let facts = if buying { &SHOP_FACTS } else { &LEVEL_FACTS };
        let read = box_look(c.rom, &c.vdp.cram, facts);
        if read.is_some() && read == self.read {
            self.look.clone_from(&read);
        }
        self.read = read;
    }

    fn status<'a>(&'a self, p: &mut P<'a>, v: &'a Seen, room: Room<'a>) {
        p.el("div", &["gods"], |p| {
            if v.shop {
                p.say("strong", &[], "Shop");
                p.say("div", &[], &format!("Gold {}", v.gold));
                if let Some(price) = v.price {
                    let (gold, price) = (i64::from(v.gold), i64::from(price));
                    p.say("div", &[], &format!("Price {price}"));
                    let left = if price > gold { format!("Need {}", price - gold) } else { format!("Left {}", gold - price) };
                    p.say("b", &[], &left);
                }
                return;
            }
            if v.level == 0 {
                return p.say("div", &[], "Start a level to see this.");
            }
            p.say("strong", &[], &format!("Level {}", v.level));
            p.say("div", &[], &format!("Energy {} / {}", v.energy, crate::shop::FULL));
            let share = (v.energy as f32 / crate::shop::FULL as f32).min(1.0);
            let look = room.look.map(|l| (l.back, l.text));
            p.drawing(&["meter"], move |pen| {
                let (w, h) = (pen.width, pen.height);
                let Some((back, text)) = look else {
                    pen.fill(0.0, 0.0, w, h, [0x29, 0x2b, 0x38, 255]);
                    pen.fill(0.0, 0.0, (w * share).round(), h, [0xee, 0xb5, 0x52, 255]);
                    return;
                };
                // A line round the empty part, on the ground of the game's box.
                let line = (h / 8.0).round().max(1.0);
                pen.fill(0.0, 0.0, w, h, text);
                pen.fill(line, line, w - 2.0 * line, h - 2.0 * line, back);
                pen.fill(0.0, 0.0, (w * share).round(), h, text);
            });
            p.say("div", &[], &format!("Spare lives {}", v.lives));
            p.say("div", &[], &format!("Score {}", v.score));
            p.say("b", &[], &format!("Gold {}", v.gold));
            p.say("div", &[], &format!("Carried {} / 4", v.carried));
        });
    }

    fn goals<'a>(&'a self, p: &mut P<'a>, v: &'a Seen) {
        p.el("div", &["gods"], |p| {
            let Some(tips) = HINTS.get((v.level - 1) as usize).filter(|_| v.level > 0) else {
                return p.say("div", &[], "Start a level to see this.");
            };
            let all = self.hints == Hints::All;
            let name = |n: usize| format!("World {}-{}", v.level, n + 1);
            if !all {
                p.say("strong", &[], "Choose a world for a hint");
                p.el("div", &["worlds"], |p| {
                    for n in 0..tips.len() {
                        let names = ["goal", when(self.hints == Hints::World(n), "on")];
                        p.button(&names, Act::Do(Ask::World(n)), |p| p.text(&name(n)));
                    }
                });
            }
            let replay = if all { "Hide replay hints" } else { "Show all for replay" };
            p.button(&["goal", when(all, "on")], Act::Do(Ask::Replay), |p| p.text(replay));
            for (n, tip) in tips.iter().enumerate() {
                if all || self.hints == Hints::World(n) {
                    p.say("strong", &[], &name(n));
                    p.say("div", &[], tip);
                }
            }
        });
    }
}

/// Puzzle hints in our words from TheSpelunker's Genesis guide, section III and appendix IV.
const HINTS: [[&str; 3]; 4] = [
    [
        "Take the gold key up the ladder to the exit.",
        "Return a pot to the stores. Look for a second pot for a bonus.",
        "Save lightning for the guardian.",
    ],
    [
        "Give the thieves time to carry things to you.",
        "Bring the chalices to the ship room to reveal a key.",
        "Mend the mosaic and find the candle. Reset the levers for the cross.",
    ],
    [
        "Use the mace to reach the gold key. Bomb the traps.",
        "Get to the top at full energy for a key.",
        "Pull the right lever early. Take the vessels up with you.",
    ],
    [
        "Use the first switch twice. Search the trap room for the key.",
        "Bring all three tools to the hidden study for the alchemist’s key.",
        "Let the thief fetch the key from the spikes. Use the switch twice for the left door.",
    ],
];

/// The name of a thing's picture in the colours of this look.
fn picture_name(id: i32, look: &Look) -> String {
    let sum = look.palette.iter().flatten().fold(0u32, |sum, &c| sum.wrapping_mul(31).wrapping_add(c.into()));
    format!("thing-{id}-{sum:x}")
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[style::STYLE], letters: [5.2, 6.4], look: &[style::LOOK] };
    const STRIP: &'static str = "status";
    const FIRST: &'static str = "map";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.watched.view.after_frame(&Machine { rom: c.rom, ram: c.ram, vdp: c.vdp });
        self.read_look(c);
        self.land.after_frame(c);
        self.watched.view.playing = self.land.facts.in_play(c);
        let sampled = self.watched.after_frame(c);
        // Another world, or a jump in time, closes the hints.
        let level = area::level(c.ram);
        if level != self.hinted.0 || c.frame < self.hinted.1 {
            self.hints = Hints::None;
            self.original = None;
        }
        self.hinted = (level, c.frame);
        if !self.watched.view.playing || self.watched.view.shopping() {
            self.original = None;
        } else if sampled {
            self.original = Some(area::corner(c.ram, c.vdp, 0));
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        let chosen = |on: bool| Now::Chosen(if on { "On" } else { "Off" }.into());
        match key {
            // What the shop and the marks tell, and what comes forward for a shop, needs the shop's tables.
            "panel-shop" | "panel-compare" | "puzzles" | "secrets" | "look-first" | "needs" | "routes" | "ready"
            | "lying" | "warnings" | "trade-in" | "better" | "left-out" | "weak-help" | "forward"
                if !self.tables =>
            {
                Now::Absent
            }
            "puzzles" => chosen(self.watched.view.guide.puzzles),
            "secrets" => chosen(self.watched.view.guide.secrets),
            "whole-map" => chosen(self.whole),
            "replay" => chosen(self.hints == Hints::All),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        let title = self.watched.seen().and_then(|v| v.compare.as_ref()).map(|c| c.table.title.clone());
        vec![
            Entry::new("status", "Status"),
            Entry::new("map", "Map"),
            Entry::new("goals", "Goals"),
            Entry::new("shop", "Shop"),
            Entry::new("compare", "Before and after").label(title),
        ]
    }

    fn wanted(&self) -> Option<Wanted> {
        // The map comes up after a shop, and stays.
        Some(self.watched.seen()?.wants.map_or(Wanted::STAY, |page| Wanted { page, scene: "" }))
    }

    fn pictures(&self, shelf: &mut Shelf<Ask>) {
        let (Some(v), Some(look)) = (self.watched.seen(), &self.look) else { return };
        for (&id, art) in &v.art {
            shelf.add(&picture_name(id, look), art.width * 8, art.height * 8, |x, y| {
                let two = art.tiles[((x >> 3) * art.height * 8 + y) * 4 + ((x & 7) >> 1)];
                look.palette[usize::from(if x & 1 != 0 { two & 15 } else { two >> 4 })]
            });
        }
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(v) = self.watched.seen() else { return };
        match id {
            "map" => self.map(p, v, self.land.picture(), room),
            "goals" => self.goals(p, v),
            "shop" => self.shelf(p, v, room),
            "compare" => self.before(p, v, room),
            _ => self.status(p, v, room),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        let reader = &mut self.watched.view;
        match ask {
            Ask::Map => {}
            Ask::Puzzles => {
                reader.guide.puzzles = !reader.guide.puzzles;
                kept.turn(PUZZLES, reader.guide.puzzles);
            }
            Ask::Secrets => {
                reader.guide.secrets = !reader.guide.secrets;
                kept.turn(SECRETS, reader.guide.secrets);
            }
            Ask::Whole => self.whole = !self.whole,
            Ask::Look(id) => {
                reader.look_at(id);
                return Some("compare");
            }
            Ask::World(n) => self.hints = if self.hints == Hints::World(n) { Hints::None } else { Hints::World(n) },
            Ask::Replay => self.hints = if self.hints == Hints::All { Hints::None } else { Hints::All },
        }
        None
    }

    fn tapped(&mut self, ask: Ask, tap: Tap, kept: &mut Kept) -> Option<&'static str> {
        if ask != Ask::Map {
            return self.ask(ask, kept);
        }
        self.tap_map(tap);
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.land.reset();
        self.original = None;
        self.picked = None;
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
