// SPDX-License-Identifier: GPL-3.0-only
//! The level being played, from work RAM. A level is 512 x 160 pixels; the console shows 240 of them, from 8 pixels
//! inside its 256 x 224 picture.

use shared::{Bytes, View};
use std::rc::Rc;

pub const LEVEL_W: i32 = 512;
pub const LEVEL_H: i32 = 160;
pub const VIEW_W: i32 = 240;
/// Where the level starts in the console's picture, across and down.
pub const FIELD: i32 = 8;
/// The furthest right the view goes.
pub const VIEW_MAX: i32 = 0x10f;

// The first player's record.
const VIEW: i32 = 0xf46a;
const HAND_X: i32 = 0xf46c;
const HAND_Y: i32 = 0xf46e;
pub const PAD_READ: i32 = 0xf47a;
pub const POINTED: i32 = 0xf485;
pub const JOB: i32 = 0xf488;
pub const JOB_COUNTS: i32 = 0xf48a;
pub const HELD_FOR: i32 = 0xf493;
// The level's record.
const BOMBED: i32 = 0xf4cd;
const TWO_PLAYERS: i32 = 0xf4d3;
const PAUSED: i32 = 0xf4d9;
const SAVED_PERCENT: i32 = 0xf4df;
const NEEDED_PERCENT: i32 = 0xf4e0;
const OUT_SO_FAR: i32 = 0xf4e2;
const RATE_LEAST: i32 = 0xf4e3;
const RATE: i32 = 0xf4e6;
const MINUTES: i32 = 0xf4e7;
const SECONDS: i32 = 0xf4e8;
// The hand's sprite, as the game sends it to the video chip.
const HAND_SPRITE_Y: i32 = 0xfb80;
const HAND_SPRITE_X: i32 = 0xfb86;
/// The game's copy of the video register that chooses 256 or 320 pixels a line.
const WIDTH_REGISTER: i32 = 0xfa5d;
/// One record of 16 bytes for each lemming.
const LEMMINGS: i32 = 0xe6b4;
pub(crate) const RECORD: usize = 16;
/// Four places (x, y) where lemmings come in, one repeated where there are fewer.
const ENTRANCES: i32 = 0xf4fe;
/// What each square of 4 x 4 pixels does to a lemming: two squares a byte, 64 bytes a row.
const SQUARES: i32 = 0x7800;
const SQUARE_EXIT: i32 = 1;
/// Five trap animations, 12 bytes each. Bit 1 is set while the trap is busy.
const TRAPS: i32 = 0xf12c;
/// The ground as it is now, in three planes of one bit a pixel, 64 bytes a row; and its eight colours.
pub const PLANES: [usize; 3] = [0x0000, 0x2800, 0x5000];
pub const PLANE_BYTES: usize = 0x2800;
const COLOURS: i32 = 0xfb00;
/// More than this many at once and the records would run into the next ones: not a level.
const MOST: i32 = 100;

/// The jobs in the order of the game's bar.
pub const JOBS: [&str; 8] = ["Climber", "Floater", "Bomber", "Blocker", "Builder", "Basher", "Miner", "Digger"];

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Lemming {
    /// Its place in the game's list, from 0.
    pub at: i32,
    /// Its feet, in level pixels.
    pub x: i32,
    pub y: i32,
    /// What it is doing, the game's own number.
    pub doing: i32,
    pub climber: bool,
    pub floater: bool,
    pub blocker: bool,
    /// Counting down to blow up.
    pub fuse: bool,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Place {
    pub x: i32,
    pub y: i32,
}
say::fields!(Place { x, y });

/// Whether the level is on the screen with the hand on it: the only screen this game draws 256 wide.
pub fn in_level(ram: &[u8]) -> bool {
    ram.u8(WIDTH_REGISTER) & 1 == 0
        && ram.u16(HAND_SPRITE_X) == ram.u16(HAND_X) + 0x80
        && ram.u16(HAND_SPRITE_Y) == ram.u16(HAND_Y) + 0x80
        && ram.u16(VIEW) <= VIEW_MAX
}

pub fn two_players(ram: &[u8]) -> bool {
    ram.u8(TWO_PLAYERS) != 0
}
pub fn paused(ram: &[u8]) -> bool {
    ram.u8(PAUSED) != 0
}
pub fn bombed(ram: &[u8]) -> bool {
    ram.u8(BOMBED) != 0
}
pub fn view_x(ram: &[u8]) -> i32 {
    ram.u16(VIEW)
}
pub fn hand_at(ram: &[u8]) -> Place {
    Place { x: ram.u16(HAND_X), y: ram.u16(HAND_Y) }
}
pub fn job(ram: &[u8]) -> i32 {
    ram.u8(JOB) & 7
}
/// The rate at which lemmings come out, and the least the level allows.
pub fn rate(ram: &[u8]) -> (i32, i32) {
    (ram.u8(RATE), ram.u8(RATE_LEAST))
}

/// None for a place in the list that is empty, or a lemming saved or dead.
pub fn lemming(ram: &[u8], at: i32) -> Option<Lemming> {
    if at < 0 || at >= ram.u8(OUT_SO_FAR).min(MOST) {
        return None;
    }
    let a = LEMMINGS + at * 16;
    let flags = ram.u8(a + 5);
    (flags & 8 == 0).then(|| Lemming {
        at,
        x: ram.u16(a),
        y: ram.u8(a + 2),
        doing: ram.u8(a + 7),
        climber: flags & 2 != 0,
        floater: flags & 4 != 0,
        blocker: ram.u8(a + 7) == BLOCKING,
        fuse: ram.u8(a + 8) != 0,
    })
}
/// The records of all that came out so far, those gone included.
pub(crate) fn records(ram: &[u8]) -> &[u8] {
    &ram[LEMMINGS as usize..][..ram.u8(OUT_SO_FAR).min(MOST) as usize * RECORD]
}
pub fn lemmings(ram: &[u8]) -> impl Iterator<Item = Lemming> + '_ {
    (0..ram.u8(OUT_SO_FAR).min(MOST)).filter_map(|i| lemming(ram, i))
}

pub const BLOCKING: i32 = 0x0e;

fn entrances(ram: &[u8]) -> Vec<Place> {
    let mut all: Vec<Place> = Vec::new();
    for i in 0..4 {
        let at = Place { x: ram.u16(ENTRANCES + i * 4), y: ram.u16(ENTRANCES + i * 4 + 2) };
        if at.x < LEVEL_W && at.y < LEVEL_H && !all.contains(&at) {
            all.push(at);
        }
    }
    all
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hazard {
    /// Top left of the 4 x 4 square tested at a lemming's feet.
    pub at: Place,
    pub busy: bool,
}
say::fields!(Hazard { at, busy });

/// Limit the new marks to the Japan/US revision 01 collision routine.
pub(crate) fn known_hazards(rom: &[u8]) -> bool {
    rom.get(0x183..0x18e) == Some(b"T-15063 -01".as_slice())
        && rom.get(0x89ba..0x8b50).is_some_and(|code| shared::fnv(code.iter().copied()) == 0x2e76_1409)
}

/// The collision table at $8A24 sends 4 and 5 to fatal animations. A trap
/// ($8A6C) takes a lemming only if its own animation isn't already running.
fn level_marks(ram: &[u8], show_hazards: bool) -> (Vec<Place>, Vec<Hazard>) {
    // Left, right and bottom of each group.
    let mut all: Vec<[i32; 3]> = Vec::new();
    let mut hazards = Vec::new();
    for row in 0..LEVEL_H / 4 {
        for col in 0..LEVEL_W / 4 {
            let two = ram.u8(SQUARES + row * 64 + (col >> 1));
            let kind = if col & 1 != 0 { two & 15 } else { two >> 4 };
            if kind != SQUARE_EXIT {
                if show_hazards && matches!(kind, 4 | 5 | 11..=15) {
                    let busy = kind >= 11 && ram.u8(TRAPS + (kind - 11) * 12) & 2 != 0;
                    hazards.push(Hazard { at: Place { x: col * 4, y: row * 4 }, busy });
                }
                continue;
            }
            let (x, y) = (col * 4, row * 4 + 4);
            match all.iter_mut().find(|g| x >= g[0] - 8 && x <= g[1] + 8 && y - g[2] <= 8) {
                Some(g) => *g = [g[0].min(x), g[1].max(x + 4), g[2].max(y)],
                None => all.push([x, x + 4, y]),
            }
        }
    }
    let exits = all.iter().map(|g| Place { x: (g[0] + g[1]) >> 1, y: g[2] }).collect();
    (exits, hazards)
}

/// What the page shows of a one-player level.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct LevelView {
    /// Lemmings on the level now.
    pub out: i32,
    pub saved_percent: i32,
    pub needed_percent: i32,
    pub minutes: i32,
    pub seconds: i32,
    pub job: i32,
    pub counts: Vec<i32>,
    pub paused: bool,
    /// The level's x at the left of the game's picture.
    pub view: i32,
    /// Three numbers a lemming: x, y and 1 for a blocker, 2 for one about to blow up, else 0.
    pub lemmings: Vec<i32>,
    pub ins: Vec<Place>,
    pub outs: Vec<Place>,
    /// Absent when the map has no verified marks to show.
    pub hazards: Option<Vec<Hazard>>,
}
say::fields!(LevelView { out, saved_percent, needed_percent, minutes, seconds, job, counts, paused, view, lemmings, ins, outs, hazards });

#[derive(Clone, Debug, PartialEq)]
pub struct Ground {
    /// 0xRRGGBB; colour 0 is the empty air.
    pub colours: Vec<u32>,
    /// The three planes one after another.
    pub planes: Rc<Vec<u8>>,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Seen {
    /// None outside a one-player level.
    pub level: Option<LevelView>,
    pub ground: Option<Ground>,
}

impl say::Say for Ground {
    fn say(&self, at: &str, out: &mut String) {
        self.colours.say(&format!("{at}.colours"), out);
    }
}
say::fields!(Seen { level, ground });

fn level_view(rom: &[u8], ram: &[u8]) -> Option<LevelView> {
    if !in_level(ram) || two_players(ram) {
        return None;
    }
    let all: Vec<Lemming> = lemmings(ram).collect();
    let (outs, hazards) = level_marks(ram, known_hazards(rom));
    let mut view = LevelView {
        out: all.len() as i32,
        saved_percent: ram.u8(SAVED_PERCENT),
        needed_percent: ram.u8(NEEDED_PERCENT),
        minutes: ram.u8(MINUTES),
        seconds: ram.u8(SECONDS),
        job: job(ram),
        counts: (0..8).map(|i| ram.u8(JOB_COUNTS + i)).collect(),
        paused: paused(ram),
        view: view_x(ram),
        lemmings: Vec::new(),
        ins: entrances(ram),
        outs,
        hazards: (!hazards.is_empty()).then_some(hazards),
    };
    view.lemmings = all.iter().flat_map(|l| [l.x, l.y, if l.fuse { 2 } else { i32::from(l.blocker) }]).collect();
    Some(view)
}

#[derive(Default)]
pub struct Reader {
    /// Kept while unchanged, so that pages can tell by the pointer.
    ground: Option<Ground>,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let Some(level) = level_view(rom, ram) else { return Seen::default() };
        let colours: Vec<u32> = (0..8)
            .map(|i| {
                let c = ram.u16(COLOURS + i * 2) as u32;
                let part = |shift: u32| (c >> shift & 7) * 0x24;
                part(1) << 16 | part(5) << 8 | part(9)
            })
            .collect();
        let planes: Vec<u8> = PLANES.iter().flat_map(|&at| &ram[at..at + PLANE_BYTES]).copied().collect();
        if self.ground.as_ref().is_none_or(|g| *g.planes != planes || g.colours != colours) {
            self.ground = Some(Ground { colours, planes: Rc::new(planes) });
        }
        Seen { level: Some(level), ground: self.ground.clone() }
    }
}
