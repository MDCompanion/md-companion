// SPDX-License-Identifier: GPL-3.0-only
//! What an act holds, for the pages: the things placed in it, its rings, the guardian's hits, the special stage.
//!
//! Places and formats are those of s2disasm (LevelSizeLoad, ObjectsManager, RingsManager_Setup, Obj26, Obj79, Obj2F, Obj32,
//! SSObjectsManager, Obj5A and the guardians' objects), found again in revision 01. A placed thing has 6 bytes: x, then y in
//! 12 bits under four flags of which bit 15 means that a byte in `KEPT` says whether it is gone, kind, and variant.

use crate::level::{is_act, Zones, CAMERA, GAME_MODE, LAYOUT, OBJECTS, RINGS, RINGS_END, ZONE};
use shared::chunked::Level;
use shared::facts::Table;
use shared::Bytes;

/// Per act eight bytes: the camera's least and greatest x, then y.
const SIZES: i32 = 0xc054;
/// Offsets by act to the things and the rings placed on it.
const PLACED: i32 = 0xe6800;
const PLACED_RINGS: i32 = 0xe4300;
/// A byte for each thing that keeps one: bit 7 loaded, bit 0 broken or used.
const KEPT: i32 = 0xfc02;
const KEPT_INDEX: i32 = 0x23;
const LAST_POST: i32 = 0xfe30;
pub const CLOCK_RUNS: i32 = 0xfe1e;
const LIFE_FLAGS: i32 = 0xfe1b;
pub const HELD: i32 = 0xfe20;
const RINGS_TAILS: i32 = 0xfed0;
const RINGS_LYING: i32 = 0xff40;
const EMERALDS: i32 = 0xffb1;
const EMERALD_LIST: i32 = 0xffb2;
const SUPER: i32 = 0xfe19;
const PLAYER_MODE: i32 = 0xff70;
const WATER_ON: i32 = 0xf730;
const WATER_Y: i32 = 0xf646;
/// Rings a new star post, or a jump with every emerald, asks for.
pub const RINGS_FOR_STAGE: i32 = 50;
/// Kinds of placed things.
const MONITOR: i32 = 0x26;
const POST: i32 = 0x79;
const SIGN: i32 = 0x0d;
const CAPSULE: i32 = 0x3e;
const GROUND_BREAKS: i32 = 0x2f;
const ROCK_BREAKS: i32 = 0x32;
/// What a monitor holds, by its variant.
const LIFE: i32 = 1;
const TEN_RINGS: i32 = 4;
const SHIELD: i32 = 6;
/// The zone whose liquid is its floor.
const OIL_OCEAN: i32 = 10;
const MODE_STAGE: i32 = 0x10;
const STAGE: i32 = 0xfe16;
const STAGE_PART: i32 = 0xfe17;
/// A stage is played only while this word is 0.
const STAGE_STOPPED: i32 = 0xfe00;
const STAGE_WANTS: i32 = 0xdb8c;
const STAGE_NEXT: i32 = 0xdb88;
const STAGE_RING: i32 = 0x60;
const STAGE_BLOCK_END: i32 = 0x9000;
/// A chunk's side in pixels.
pub const CHUNK: i32 = 128;
/// The monitors' contents that an act for one player uses, each with the first of the four tiles of its picture.
pub static SIGNS: Table<i32, i32> = Table(&[(1, 0x7d4), (4, 0x26a4), (5, 0x6a8), (6, 0x6ac), (7, 0x6b0)]);
/// Hits left stand at +$21 or +$32 of the guardian's first object; the parts that come with it hold 0 there.
static GUARDIANS: Table<i32, (&'static str, i32, i32, &'static str)> = Table(&[
    (0x51, ("Claws", 0x32, 8, "The sparks under him hurt. Hit him from above or from the side, never from below.")),
    (
        0x52,
        (
            "Lava boat",
            0x32,
            8,
            "He comes up out of the lava. The flame shoots out in front: hit him from behind or above before he sinks.",
        ),
    ),
    (
        0x54,
        (
            "Ring of balls",
            0x32,
            8,
            "Jump in between the balls. Each hit lets one ball go, which then bounces about. Later he fires a laser.",
        ),
    ),
    (
        0x55,
        (
            "Oil boat",
            0x32,
            8,
            "Hit him each time he comes up out of the oil. The spiked chain and the laser cannot be beaten, only dodged.",
        ),
    ),
    (
        0x56,
        (
            "Drill car",
            0x21,
            8,
            "Jump onto him from above. The drill in front hurts, and he shoots it off when one hit is left.",
        ),
    ),
    (
        0x57,
        (
            "Drills",
            0x32,
            8,
            "While he flies, the drills point up: hit him from the side. While he drives, they point ahead: jump onto him. Stones and spikes fall in between.",
        ),
    ),
    (
        0x5d,
        (
            "Slime pump",
            0x21,
            8,
            "Hit him while the pump fills the tank. Stay out from under a full tank: the slime hurts.",
        ),
    ),
    (
        0x89,
        (
            "Hammer",
            0x32,
            8,
            "A pillar he strikes shoots an arrow into the other one. Step on the arrow to reach him, on the side away from the hammer.",
        ),
    ),
    (
        0xaf,
        (
            "Silver Sonic",
            0x21,
            8,
            "Hit him while he stands or walks. While he rolls or shows his spikes, he hurts you.",
        ),
    ),
    (
        0xc5,
        (
            "Laser cage",
            0x21,
            8,
            "He can be hit only while the case is open for its laser. The small platforms carry you up, but hurt from below.",
        ),
    ),
    (
        0xc7,
        (
            "Death Egg Robot",
            0x21,
            12,
            "Hit the front of his body. His arms, his bombs and his weight hurt, and there are no rings here.",
        ),
    ),
]);

pub struct Guardian {
    record: i32,
    kind: i32,
    pub name: &'static str,
    pub left: i32,
    pub all: i32,
    /// A blow would count at this moment.
    pub open: bool,
    pub how: &'static str,
}
say::fields!(Guardian { name, left, all, open, how });

/// The cartridge is the build these tables are from: the two routines that read them name their places.
pub fn has_tables(rom: &[u8]) -> bool {
    rom.u32(0x17ac6) == 0x000e_6800 && rom.u16(0x172ce) == 0x43f9 && rom.u16(0x172d2) == 0x4300
}

fn act_index(ram: &[u8]) -> i32 {
    ram.u8(ZONE) * 2 + (ram.u8(ZONE + 1) & 1)
}

/// The number of the last star post passed.
fn last_post(ram: &[u8]) -> i32 {
    ram.u8(LAST_POST) & 0x7f
}

/// A bit for each tile of video memory, set where at least three quarters of its dots are drawn, so that it hides what is
/// behind.
pub type Solid = Vec<bool>;

pub fn solid_tiles(vram: &[u8]) -> Solid {
    let drawn = |b: &u8| (b & 0xf0 != 0) as usize + (b & 0x0f != 0) as usize;
    vram.chunks_exact(32).map(|tile| tile.iter().map(drawn).sum::<usize>() >= 48).collect()
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Kind {
    /// In the order in which signs find their places on the map.
    Breaks,
    Post,
    End,
    Monitor,
}

impl say::Say for Kind {
    fn say(&self, at: &str, out: &mut String) {
        ["breaks", "post", "end", "monitor"][*self as usize].say(at, out)
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Mark {
    pub x: i32,
    pub y: i32,
    pub kind: Kind,
    /// A star post's number, or what a monitor holds.
    pub n: i32,
    /// Easily missed: behind the scenery, an extra life, a shield, ground that breaks. Shown once asked for.
    pub secret: bool,
    /// Wholly behind the scenery.
    pub behind: bool,
    /// A star post passed, or one before it: it no longer counts.
    pub used: bool,
}
say::fields!(Mark { x, y, kind, n, secret, behind, used });

pub struct Corner {
    pub x: i32,
    pub y: i32,
}
say::fields!(Corner { x, y });

pub struct ActMap {
    /// The act's part of the ground, in pixels.
    pub left: i32,
    pub top: i32,
    pub width: i32,
    pub height: i32,
    /// 16 rows of 128 chunk numbers.
    pub chunks: Vec<u8>,
    /// The rings lying in sight, x and y by turns, then those behind the scenery.
    pub rings: Vec<i32>,
    pub behind: Vec<i32>,
    pub marks: Vec<Mark>,
    /// Where the surface of the water is.
    pub water: Option<i32>,
    pub x: i32,
    pub y: i32,
    /// The corner of the console's picture.
    pub view: Corner,
}
say::fields!(ActMap { left, top, width, height, rings, behind, marks, water, x, y, view });

struct Placed {
    x: i32,
    y: i32,
    kind: i32,
    variant: i32,
    /// The address of its byte in `KEPT`.
    kept: Option<i32>,
}

impl Placed {
    /// It was broken or used.
    fn is_used(&self, ram: &[u8]) -> bool {
        self.kept.is_some_and(|at| ram.u8(at) & 1 != 0)
    }

    /// It was made, and none of its kind is there now.
    fn is_broken(&self, ram: &[u8]) -> bool {
        let there = |at: i32| {
            let mut records = (0..OBJECTS.count).map(|n| OBJECTS.first + n * OBJECTS.size);
            records.any(|record| ram.u8(record) == self.kind && ram.u8(record + KEPT_INDEX) == at - KEPT)
        };
        self.kept.is_some_and(|at| ram.u8(at) & 0x80 != 0 && !there(at))
    }
}

fn placed(rom: &[u8], act: i32) -> Vec<Placed> {
    let from = PLACED + rom.u16(PLACED + act * 2);
    let mut index = 0;
    let read = |at: i32| {
        let y = rom.u16(at + 2);
        index += y >> 15;
        let kept = (y & 0x8000 != 0).then_some(KEPT + index);
        Placed { x: rom.u16(at), y: y & 0xfff, kind: rom.u8(at + 4), variant: rom.u8(at + 5), kept }
    };
    (0..600).map(|n| from + n * 6).take_while(|&at| at + 6 <= rom.len() as i32 && rom.u16(at) != 0xffff).map(read).collect()
}

/// A square of `cells` by `cells` round this place is covered by ground drawn in front of everything.
fn is_covered(ram: &[u8], solid: &Solid, x: i32, y: i32, cells: usize) -> bool {
    let half = cells as i32 >> 1;
    (0..cells as i32).all(|row| {
        let mut land = [0; 4];
        let land = &mut land[..cells];
        Zones::layout(ram, 0, (x >> 3) - half, (y >> 3) - half + row, land);
        land.iter().all(|&cell| cell & 0x8000 != 0 && solid[cell as usize & 0x7ff])
    })
}

/// Everything the act holds that is still there. `rom` only of the build whose tables are known.
fn marks(rom: Option<&[u8]>, ram: &[u8], solid: &Solid) -> Vec<Mark> {
    let Some(rom) = rom else { return Vec::new() };
    let all = placed(rom, act_index(ram));
    let last = last_post(ram);
    let mut out = Vec::new();
    for p in &all {
        let mark = |kind, n| Mark { x: p.x, y: p.y, kind, n, secret: false, behind: false, used: false };
        match p.kind {
            MONITOR if SIGNS.get(p.variant).is_some() && !p.is_used(ram) => {
                let behind = is_covered(ram, solid, p.x, p.y, 4);
                out.push(Mark { behind, secret: behind || p.variant == LIFE || p.variant == SHIELD, ..mark(Kind::Monitor, p.variant) });
            }
            POST => {
                let n = p.variant & 0x7f;
                out.push(Mark { used: n <= last, ..mark(Kind::Post, n) });
            }
            GROUND_BREAKS if p.variant & 0x0f != 0 => {}
            GROUND_BREAKS | ROCK_BREAKS if !p.is_broken(ram) => out.push(Mark { secret: true, ..mark(Kind::Breaks, 0) }),
            _ => {}
        }
    }
    // An act with a guardian ends at its capsule; its signpost belongs to the race for two.
    if let Some(p) = [CAPSULE, SIGN].into_iter().find_map(|kind| all.iter().find(|p| p.kind == kind)) {
        out.push(Mark { x: p.x, y: p.y, kind: Kind::End, n: 0, secret: false, behind: false, used: false });
    }
    out
}

/// The part of the layout the act uses, as left, top, right and bottom.
fn part(rom: Option<&[u8]>, ram: &[u8], marks: &[Mark]) -> [i32; 4] {
    let (mut columns, mut first, mut rows) = (0, 16, 0);
    for (row, column) in (0..16).flat_map(|row| (0..128).map(move |column| (row, column))) {
        if ram.u8(LAYOUT + row * 0x100 + column) != 0 {
            (columns, first, rows) = (columns.max(column + 1), first.min(row), row + 1);
        }
    }
    let (right, bottom) = (columns * CHUNK, rows * CHUNK);
    let Some(rom) = rom else { return [0, 0, right, bottom] };
    let [far, from, to] = [2, 4, 6].map(|at| rom.s16(SIZES + act_index(ram) * 8 + at));
    let reach = |least: i32, place: fn(&Mark) -> i32| marks.iter().map(place).fold(least, i32::max);
    let right = right.min(reach(far + 320, |m| m.x + 240));
    let (top, bottom) = match (from, to) {
        // Above 0 the act goes round from bottom to top.
        (..0, _) => (0, 2048),
        (_, 1..) => (from, (to + 224).min(2048)),
        _ => (0, bottom),
    };
    // Without the empty sky above all of it and the empty rows below.
    let highest = marks.iter().map(|m| m.y - 64).fold(first * CHUNK, i32::min);
    [0, top.max(highest), right, bottom.min(reach(rows * CHUNK, |m| m.y + 64))]
}

pub fn act_map(rom: Option<&[u8]>, ram: &[u8], solid: &Solid) -> ActMap {
    let marks = marks(rom, ram, solid);
    let [left, top, right, bottom] = part(rom, ram, &marks);
    let (mut rings, mut behind) = (Vec::new(), Vec::new());
    for at in (RINGS + 6..RINGS_END).step_by(6) {
        let place = [ram.u16(at + 2), ram.u16(at + 4)];
        if place[0] == 0xffff {
            break;
        }
        if ram.u16(at) == 0 && place != [0, 0] {
            let list = if is_covered(ram, solid, place[0], place[1], 2) { &mut behind } else { &mut rings };
            list.extend(place);
        }
    }
    let rows = ram[LAYOUT as usize..][..0x1000].chunks_exact(0x100);
    let has_water = ram.u8(WATER_ON) != 0 && ram.u8(ZONE) != OIL_OCEAN;
    ActMap {
        left,
        top,
        width: right - left,
        height: bottom - top,
        chunks: rows.flat_map(|row| &row[..128]).copied().collect(),
        rings,
        behind,
        marks,
        water: has_water.then(|| ram.u16(WATER_Y)),
        x: ram.u16(OBJECTS.first + 8),
        y: ram.u16(OBJECTS.first + 0x0c) & 2047,
        view: Corner { x: ram.u16(CAMERA[0]), y: ram.u16(CAMERA[1]) & 2047 },
    }
}

/// The rings and emeralds of the game so far, and what the next ones give.
#[derive(Clone, Debug, PartialEq)]
pub struct Hunt {
    pub rings: i32,
    /// Rings the act was laid out with, those still lying, and those in ring monitors.
    pub laid: i32,
    pub lying: i32,
    pub boxed: i32,
    /// Rings for the next extra life; none once both are won in this act.
    pub life: Option<i32>,
    /// Star posts that can still open a special stage, and how many there are.
    pub posts: usize,
    pub all_posts: usize,
    pub emeralds: [bool; 7],
    /// Tails cannot turn super.
    pub tails: bool,
    pub is_super: bool,
}
say::fields!(Hunt { rings, laid, lying, boxed, life, posts, all_posts, emeralds, tails, is_super });

pub fn hunt(rom: Option<&[u8]>, ram: &[u8]) -> Hunt {
    let all = rom.map(|rom| placed(rom, act_index(ram))).unwrap_or_default();
    // Four bytes a row of rings: x, then their number less one in bits 14 to 12, and y.
    let laid = rom.map_or(0, |rom| {
        let from = PLACED_RINGS + rom.u16(PLACED_RINGS + act_index(ram) * 2);
        (from..).step_by(4).take_while(|&at| rom.u16(at) != 0xffff && at < rom.len() as i32).take(400).map(|at| (rom.u8(at + 2) >> 4 & 7) + 1).sum()
    });
    let posts = || all.iter().filter(|p| p.kind == POST);
    let ring_monitors = all.iter().filter(|p| p.kind == MONITOR && p.variant == TEN_RINGS && !p.is_used(ram));
    let won = ram.u8(LIFE_FLAGS);
    Hunt {
        rings: ram.u16(HELD),
        laid,
        lying: ram.u16(RINGS_LYING),
        boxed: 10 * ring_monitors.count() as i32,
        life: [(2, 100), (4, 200)].into_iter().find(|(flag, _)| won & flag == 0).map(|(_, rings)| rings),
        posts: posts().filter(|p| p.variant & 0x7f > last_post(ram)).count(),
        all_posts: posts().count(),
        emeralds: emeralds(ram).map(|had| had || ram.u8(EMERALDS) >= 7),
        tails: ram.u16(PLAYER_MODE) == 2,
        is_super: ram.u8(SUPER) != 0,
    }
}

fn emeralds(ram: &[u8]) -> [bool; 7] {
    std::array::from_fn(|n| ram.u8(EMERALD_LIST + n as i32) != 0)
}

pub struct Stage {
    /// 1 to 7, and its part, 1 to 3.
    pub stage: i32,
    pub part: i32,
    pub parts: i32,
    pub rings: i32,
    pub wants: i32,
    /// Rings of this part on the track or still to come.
    pub ahead: i32,
    pub emeralds: [bool; 7],
}
say::fields!(Stage { stage, part, parts, rings, wants, ahead, emeralds });

/// The special stage under way, once it has said what it wants. For two players it is a race.
pub fn special_stage(ram: &[u8]) -> Option<Stage> {
    let (part, wants) = (ram.u8(STAGE_PART), ram.u16(STAGE_WANTS));
    if ram.u8(GAME_MODE) != MODE_STAGE || ram.u16(STAGE_STOPPED) != 0 || !(1..=3).contains(&part) || wants == 0 {
        return None;
    }
    let mut ahead = 0;
    let mut at = ram.u16(STAGE_NEXT + 2);
    // Two bytes a ring or a bomb (bit 6); $FE is the hand that counts, $FD the emerald, $FF and $FC go on.
    while at < STAGE_BLOCK_END {
        match ram.u8(at) {
            0xfd | 0xfe => break,
            0x80.. => at += 1,
            thing => {
                ahead += (thing & 0x40 == 0) as i32;
                at += 2;
            }
        }
    }
    let on_track = |record: &i32| ram.u8(*record) == STAGE_RING && ram.u8(record + 0x24) < 6;
    ahead += (0..128).map(|n| OBJECTS.first + n * OBJECTS.size).filter(on_track).count() as i32;
    Some(Stage {
        stage: ram.u8(STAGE) + 1,
        part,
        parts: 3,
        rings: ram.u16(HELD) + ram.u16(RINGS_TAILS),
        wants,
        ahead,
        emeralds: emeralds(ram),
    })
}

pub fn guardian(ram: &[u8]) -> Option<Guardian> {
    if !is_act(ram) {
        return None;
    }
    // The first 16 records are the players' and their own.
    (16..128).find_map(|n| Guardian::read(ram, OBJECTS.first + n * OBJECTS.size))
}

impl Guardian {
    fn read(ram: &[u8], record: i32) -> Option<Self> {
        let kind = ram.u8(record);
        let &(name, at, all, how) = GUARDIANS.get(kind)?;
        let left = ram.u8(record + at);
        // What a touch does: 0 nothing, and bits 7 and 6 clear for a foe that can be hit.
        let touch = ram.u8(record + 0x20);
        (1..=all).contains(&left).then_some(Self { record, kind, name, left, all, open: touch != 0 && touch & 0xc0 == 0, how })
    }

    /// Between full reads only follow the object already on the page.
    pub(crate) fn refreshed(&self, ram: &[u8]) -> Option<Self> {
        Self::read(ram, self.record).filter(|g| g.kind == self.kind)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_special_stage_counts_what_is_to_come() {
        let mut ram = vec![0; 0x10000];
        ram[GAME_MODE as usize] = MODE_STAGE as u8;
        ram[STAGE_PART as usize] = 1;
        ram[STAGE_WANTS as usize + 1] = 40;
        ram[STAGE_NEXT as usize + 2] = 0x20;
        // A ring, a bomb, on to the next piece of the track, a ring, the hand, and a ring of the next part.
        ram[0x2000..0x200a].copy_from_slice(&[5, 0, 0x45, 0, 0xff, 5, 0, 0xfe, 5, 0]);
        // One on the track, and one taken.
        (ram[0xb040], ram[0xb080], ram[0xb0a4]) = (STAGE_RING as u8, STAGE_RING as u8, 6);
        let stage = special_stage(&ram).unwrap();
        assert_eq!((stage.stage, stage.wants, stage.ahead), (1, 40, 3));
    }
}
