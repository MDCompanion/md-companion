// SPDX-License-Identifier: GPL-3.0-only
//! What an act holds, for the pages: the things placed in it, its rings, Robotnik's hits, the special stage.
//!
//! Places and formats are those of revision 01, read in its own code: the loader of placed things at $DF68, rings at $A1A4,
//! monitors at $A79A, lamp posts at $175DA, the giant ring at $A484 and the sizes of the acts at $5EE2. A placed thing has 6
//! bytes: x, then y in 12 bits under two flags, its kind, of which bit 7 means that a byte in `KEPT` says whether it is gone,
//! and its variant.

use crate::level::{is_act, GAME_MODE, LAYOUT, OBJECTS, RINGS, ZONE};
use shared::Bytes;

/// Offsets by act to the things placed in it, four bytes an act and four acts a zone.
const PLACED: i32 = 0x6b000;
/// Twelve bytes an act: a word, then the camera's least and greatest x and y, and a word.
const SIZES: i32 = 0x5f2a;
/// How far apart the rings of a row stand, two signed bytes by the upper half of the variant.
const RING_STEPS: i32 = 0xa1bc;
/// A byte for each thing that keeps one: bit 7 loaded; for a monitor bit 0 broken; for a row of rings a bit a ring taken.
const KEPT: i32 = 0xfc02;
const LAST_POST: i32 = 0xfe30;
pub const CLOCK_RUNS: i32 = 0xfe1e;
const LIFE_FLAGS: i32 = 0xfe1b;
const EMERALDS: i32 = 0xfe57;
pub const ALL_EMERALDS: i32 = 6;
const WATER_Y: i32 = 0xf646;
/// The zone of Labyrinth, which Scrap Brain 3 is a part of.
const LABYRINTH: i32 = 1;
const MODE_STAGE: i32 = 0x10;
/// Not 0 while the game plays by itself.
const DEMO: i32 = 0xfff0;
/// Rings that the giant ring asks for, and that give a continue in the special stage.
pub const RINGS_FOR_STAGE: i32 = 50;
/// Kinds of placed things.
const RING: i32 = 0x25;
const MONITOR: i32 = 0x26;
const POST: i32 = 0x79;
const SIGN: i32 = 0x0d;
const CAPSULE: i32 = 0x3e;
const GIANT_RING: i32 = 0x4b;
/// What a monitor holds, by its variant.
const LIFE: i32 = 2;
const SHIELD: i32 = 4;
const TEN_RINGS: i32 = 6;
/// The monitors' contents that do something, each with the first of the four tiles of its picture.
pub static SIGNS: [(i32, i32); 5] = [(LIFE, 0x69c), (3, 0x6a4), (SHIELD, 0x6a8), (5, 0x6ac), (TEN_RINGS, 0x6b0)];
/// A chunk's side in pixels.
pub const CHUNK: i32 = 256;
/// Robotnik in Green Hill, Marble, Spring Yard, Labyrinth, Star Light and the Final Zone. Hits left stand at +$21 of his
/// first object; the parts that come with it hold 0 there.
const BOSSES: [i32; 6] = [0x3d, 0x73, 0x75, 0x77, 0x7a, FINAL];
const FINAL: i32 = 0x85;
const HITS: i32 = 8;

/// The cartridge is the build these tables are from: the routines that read them name their places.
pub fn has_tables(rom: &[u8]) -> bool {
    rom.len() == 0x80000
        && rom.u16(0xdf86) == 0x41f9
        && rom.u32(0xdf88) == PLACED as u32
        && rom.u16(0x5ef0) == 0x41fb
        && rom.u32(RING_STEPS) == 0x1000_1800
}

/// The act's place in both tables.
fn act_index(ram: &[u8]) -> i32 {
    ram.u8(ZONE) * 4 + (ram.u8(ZONE + 1) & 3)
}

/// The act in memory, as a name.
pub fn act_key(ram: &[u8]) -> String {
    format!("act {}-{}", ram.u8(ZONE), ram.u8(ZONE + 1))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Kind {
    /// In the order in which signs find their places on the map.
    Post,
    GiantRing,
    End,
    Monitor,
}

impl say::Say for Kind {
    fn say(&self, at: &str, out: &mut String) {
        ["post", "giant ring", "end", "monitor"][*self as usize].say(at, out)
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Mark {
    pub x: i32,
    pub y: i32,
    pub kind: Kind,
    /// A lamp post's number, counted from 1, or what a monitor holds.
    pub n: i32,
    /// Easily missed: an extra life or a shield. The map leaves it out.
    pub secret: bool,
    /// A lamp post passed, or one before it.
    pub used: bool,
}
say::fields!(Mark { x, y, kind, n, secret, used });

pub struct ActMap {
    /// The act's name in memory (`act_key`).
    pub key: String,
    /// The act's part of the ground, in pixels.
    pub top: i32,
    pub width: i32,
    pub height: i32,
    /// The rings not taken yet, x and y by turns.
    pub rings: Vec<i32>,
    pub marks: Vec<Mark>,
    /// Where the surface of the water is.
    pub water: Option<i32>,
}
say::fields!(ActMap { key, top, width, height, rings, marks, water });

struct Placed {
    x: i32,
    y: i32,
    kind: i32,
    variant: i32,
    /// The address of its byte in `KEPT`.
    kept: Option<i32>,
}

impl Placed {
    /// The monitor is whole. One without a byte of its own cannot be told, and is left out.
    fn is_whole(&self, ram: &[u8]) -> bool {
        self.kept.is_some_and(|at| ram.u8(at) & 1 == 0)
    }

    /// How many rings a row has.
    fn row(&self) -> i32 {
        (self.variant & 7).min(6) + 1
    }
}

fn placed(rom: &[u8], act: i32) -> Vec<Placed> {
    let from = PLACED + rom.s16(PLACED + act * 4);
    let mut index = 0;
    let read = |at: i32| {
        let kind = rom.u8(at + 4);
        index += kind >> 7;
        let kept = (kind & 0x80 != 0).then_some(KEPT + index);
        Placed { x: rom.u16(at), y: rom.u16(at + 2) & 0xfff, kind: kind & 0x7f, variant: rom.u8(at + 5), kept }
    };
    (0..600).map(|n| from + n * 6).take_while(|&at| at + 6 <= rom.len() as i32 && rom.u16(at) != 0xffff).map(read).collect()
}

/// The places of the rings that were not taken yet.
fn rings(rom: &[u8], ram: &[u8], all: &[Placed]) -> Vec<i32> {
    let mut out = Vec::new();
    for p in all.iter().filter(|p| p.kind == RING) {
        let taken = p.kept.map_or(0, |at| ram.u8(at));
        let step = RING_STEPS + (p.variant >> 4) * 2;
        let [dx, dy] = [rom.u8(step), rom.u8(step + 1)].map(|n| i32::from(n as u8 as i8));
        for n in (0..p.row()).filter(|n| taken >> n & 1 == 0) {
            out.extend([p.x + n * dx, p.y + n * dy]);
        }
    }
    out
}

/// Everything the act holds that is still there.
fn marks(ram: &[u8], all: &[Placed]) -> Vec<Mark> {
    let last = ram.u8(LAST_POST) & 0x7f;
    // The numbers in the cartridge have gaps: the only lamp post of Marble 2 is its fifth.
    let mut numbers: Vec<i32> = all.iter().filter(|p| p.kind == POST).map(|p| p.variant & 0x7f).collect();
    numbers.sort_unstable();
    let has_capsule = all.iter().any(|p| p.kind == CAPSULE);
    let hunting = ram.u8(EMERALDS) < ALL_EMERALDS;
    let mut out = Vec::new();
    for p in all {
        let mark = |kind, n| Mark { x: p.x, y: p.y, kind, n, secret: false, used: false };
        match p.kind {
            MONITOR if SIGNS.iter().any(|(holds, _)| *holds == p.variant) && p.is_whole(ram) => {
                out.push(Mark { secret: p.variant == LIFE || p.variant == SHIELD, ..mark(Kind::Monitor, p.variant) });
            }
            POST => {
                let number = p.variant & 0x7f;
                let n = numbers.iter().filter(|&&other| other <= number).count() as i32;
                out.push(Mark { used: number <= last, ..mark(Kind::Post, n) });
            }
            GIANT_RING if hunting => out.push(mark(Kind::GiantRing, 0)),
            // The capsule stands in two parts, of which the first is the capsule itself.
            CAPSULE if p.variant == 0 => out.push(mark(Kind::End, 0)),
            SIGN if !has_capsule => out.push(mark(Kind::End, 0)),
            _ => {}
        }
    }
    out
}

/// The part of the layout the act uses, as top, right and bottom.
fn part(rom: &[u8], ram: &[u8], marks: &[Mark]) -> [i32; 3] {
    let (mut columns, mut first, mut rows) = (0, 8, 0);
    for (row, column) in (0..8).flat_map(|row| (0..64).map(move |column| (row, column))) {
        if ram.u8(LAYOUT + row * 0x80 + column) != 0 {
            (columns, first, rows) = (columns.max(column + 1), first.min(row), row + 1);
        }
    }
    let far = rom.u16(SIZES + act_index(ram) * 12 + 4) + 320;
    let right = marks.iter().map(|m| m.x + 240).fold(far, i32::max).min(columns * CHUNK);
    // The camera's lowest y changes on the way, so that all rows count.
    let top = marks.iter().map(|m| m.y - 64).fold(first * CHUNK, i32::min).max(0);
    [top, right, rows * CHUNK]
}

/// The rings and emeralds of the game so far, and what the next ones give.
#[derive(Clone, Debug, PartialEq)]
pub struct Hunt {
    pub rings: i32,
    /// Rings the act was laid out with, those still lying, and those in ring monitors.
    pub laid: i32,
    pub lying: i32,
    pub boxed: i32,
    /// Rings for the next extra life; none once both are won.
    pub life: Option<i32>,
    /// Whether a giant ring is at the end of this act.
    pub giant_ring: bool,
    pub emeralds: i32,
}
say::fields!(Hunt { rings, laid, lying, boxed, life, giant_ring, emeralds });

/// The act's map and what its rings are for. `rom` only of the build whose tables are known.
pub fn read(rom: &[u8], ram: &[u8]) -> (ActMap, Hunt) {
    let all = placed(rom, act_index(ram));
    let rings = rings(rom, ram, &all);
    let marks = marks(ram, &all);
    let [top, right, bottom] = part(rom, ram, &marks);
    let ring_monitors = all.iter().filter(|p| p.kind == MONITOR && p.variant == TEN_RINGS && p.is_whole(ram));
    let won = ram.u8(LIFE_FLAGS);
    let hunt = Hunt {
        rings: ram.u16(RINGS),
        laid: all.iter().filter(|p| p.kind == RING).map(Placed::row).sum(),
        lying: rings.len() as i32 / 2,
        boxed: 10 * ring_monitors.count() as i32,
        // Both can be won anew once Sonic has lost his rings.
        life: [(2, 100), (4, 200)].into_iter().find(|(flag, _)| won & flag == 0).map(|(_, rings)| rings),
        giant_ring: all.iter().any(|p| p.kind == GIANT_RING),
        emeralds: ram.u8(EMERALDS).min(ALL_EMERALDS),
    };
    let map = ActMap {
        key: act_key(ram),
        top,
        width: right,
        height: (bottom - top).max(0),
        rings,
        marks,
        water: (ram.u8(ZONE) == LABYRINTH).then(|| ram.u16(WATER_Y)),
    };
    (map, hunt)
}

pub struct Stage {
    pub rings: i32,
    /// The continue for 50 rings was won in this stage.
    pub continued: bool,
    pub emeralds: i32,
}
say::fields!(Stage { rings, continued, emeralds });

/// The special stage under way.
pub fn special_stage(ram: &[u8]) -> Option<Stage> {
    (ram.u8(GAME_MODE) == MODE_STAGE && ram.u16(DEMO) == 0).then(|| Stage {
        rings: ram.u16(RINGS),
        continued: ram.u8(LIFE_FLAGS) & 1 != 0,
        emeralds: ram.u8(EMERALDS).min(ALL_EMERALDS),
    })
}

pub struct Boss {
    pub left: i32,
    pub all: i32,
    /// A blow would count at this moment; not known in the Final Zone, where the machine is hit in another way.
    pub open: Option<bool>,
}
say::fields!(Boss { left, all, open });

pub fn boss(ram: &[u8]) -> Option<Boss> {
    if !is_act(ram) {
        return None;
    }
    // The first record is Sonic's.
    (1..OBJECTS.count).map(|n| OBJECTS.first + n * OBJECTS.size).find_map(|record| {
        let (kind, left) = (ram.u8(record), ram.u8(record + 0x21));
        // What a touch does: 0 nothing, and bits 7 and 6 clear for a foe that can be hit.
        let touch = ram.u8(record + 0x20);
        let is_boss = BOSSES.contains(&kind) && (1..=HITS).contains(&left);
        is_boss.then(|| Boss { left, all: HITS, open: (kind != FINAL).then_some(touch != 0 && touch & 0xc0 == 0) })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn thing(kind: i32, variant: i32, kept: Option<i32>) -> Placed {
        Placed { x: 100, y: 200, kind, variant, kept }
    }

    #[test]
    fn rings_taken_leave_their_row() {
        let (mut rom, mut ram) = (vec![0; 0x80000], vec![0; 0x10000]);
        // Three rings, 24 pixels apart, of which the middle one was taken.
        rom[RING_STEPS as usize + 2] = 24;
        ram[KEPT as usize + 1] = 0x82;
        assert_eq!(rings(&rom, &ram, &[thing(RING, 0x12, Some(KEPT + 1))]), [100, 200, 148, 200]);
    }

    #[test]
    fn a_lamp_post_is_counted_by_its_place() {
        let mut ram = vec![0; 0x10000];
        ram[LAST_POST as usize] = 5;
        let found = marks(&ram, &[thing(POST, 7, None), thing(POST, 5, None)]);
        assert_eq!(found.iter().map(|m| (m.n, m.used)).collect::<Vec<_>>(), [(2, false), (1, true)]);
    }
}
