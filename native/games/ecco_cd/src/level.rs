// SPDX-License-Identifier: GPL-3.0-only
//! Every level as one map, with Ecco, the console's picture and the clues he heard.
//!
//! The CD's second processor runs the cartridge game's own program: the level, Ecco and the messages have the same layout
//! at other addresses, in Word RAM, with the blocks and the texts in Program RAM. $A0xx to $A2D8 fills a column of a plane
//! as ROM $216E does on the cartridge. The map is shown only while both planes hold what it says, cell for cell.

use super::{Ask, AIR_FULL, HEALTH_FULL};
use mdpages::ui::Page;
use mdpages::{Act, Console, Room};
use shared::ecco::chart::{part, Status};
use shared::ecco::heard::{Heard, Numbers, Speech};
use shared::ecco::objects::Facts;
use shared::ecco::whole::Whole;
use shared::ecco::{is_set_for_a_level, memory_from, Ecco, BLOCK, WORD};
use shared::Bytes;
use widescreen::{Machine, Round};

const WORD_BYTES: i32 = 0x4_0000;
const PROGRAM_BYTES: usize = 0x8_0000;

/// The two planes' records, and what each holds, as on the cartridge.
const PLANES: [i32; 2] = [0x4484, 0x45a8];
const POSITION: i32 = 0x08;
const MAP: i32 = 0x18;
const SIZE: i32 = 0x1c;
const STRIDE: i32 = 0x1e;
const BLOCKS: i32 = 0x24;
/// The block of a map byte of $FF ($A1F6).
const EMPTY_BLOCK: i32 = 0x363f8;
/// The level's number. The names at $398AC go by it; below 0 no level is played.
const LEVEL: i32 = 0x4b0e;
/// Ecco's record is at $84B60: his place, two longs in 1/1024 of a pixel, is at +$D8.
const PLACE: i32 = 0x4c38;

const SPEECH: Speech = Speech {
    number: 0x4d15,
    speaker: 0x4d16,
    texts: 0x39b58,
    messages: 73,
    record: |address| {
        let record = (address & 0xff_ffff) as i32 - WORD;
        (0..=WORD_BYTES - 0x80).contains(&record).then_some(record)
    },
};

static NAMES: [&str; 34] = [
    "Home Bay",
    "Undercaves",
    "The Vents",
    "The Lagoon",
    "Island Zone",
    "Ridge Water",
    "Deep Water",
    "Medusa Bay",
    "Open Ocean",
    "",
    "",
    "",
    "Open Ocean",
    "Jurassic Beach",
    "Pteranodon Pond",
    "Origin Beach",
    "Trilobite Circle",
    "Dark Water",
    "Welcome to the Machine",
    "The Tube",
    "",
    "Deep City",
    "The Marble Sea",
    "The Library",
    "City of Forever",
    "Cold Water",
    "Hard Water",
    "Ice Zone",
    "The Last Fight",
    "Ship Grave Sea",
    "Wreck Trap",
    "Deep Gate",
    "The Sea of Silence",
    "Volcanic Reef",
];

/// The game on the CD. `rom` is Program RAM and `ram` is Word RAM.
pub(super) struct Disc;

impl Ecco for Disc {
    const FACTS: Facts = Facts::NONE;
    const FACING: i32 = 0x4be0;

    fn blocks(ram: &[u8], plane: usize) -> Option<[i32; 2]> {
        let (size, stride) = (ram.u16(PLANES[plane] + SIZE), ram.u16(PLANES[plane] + STRIDE));
        (stride != 0 && size != 0 && size % stride == 0).then(|| [stride, size / stride])
    }

    fn position(ram: &[u8], plane: usize) -> [i32; 2] {
        [0, 2].map(|at| ram.s16(PLANES[plane] + POSITION + at))
    }

    fn block_row(rom: &[u8], ram: &[u8], plane: usize, column: i32, row: i32) -> [i32; BLOCK as usize] {
        let own = PLANES[plane];
        let at = (row / BLOCK * ram.u16(own + STRIDE) + column) as u32;
        let empty = [0; BLOCK as usize];
        let Some((map, at)) = memory_from(WORD, rom, ram, ram.u32(own + MAP).wrapping_add(at), 1) else { return empty };
        let (block, mirrored, upside_down) = match map.u8(at) {
            0xff => (EMPTY_BLOCK as u32, false, false),
            b => (ram.u32(own + BLOCKS + (b & 0x3f) * 4), b & 0x80 != 0, b & 0x40 != 0),
        };
        let Some((block, at)) = memory_from(WORD, rom, ram, block, 0x200) else { return empty };
        let row = if upside_down { 15 - row % BLOCK } else { row % BLOCK };
        let flips = (mirrored as i32) << 11 | (upside_down as i32) << 12;
        std::array::from_fn(|x| {
            let x = if mirrored { 15 - x as i32 } else { x as i32 };
            block.u16(at + (row * BLOCK + x) * 2) ^ flips
        })
    }

    fn is_loaded(m: &Machine) -> bool {
        m.ram.len() == WORD_BYTES as usize
            && m.rom.len() == PROGRAM_BYTES
            && (0..NAMES.len() as i32).contains(&m.ram.u8(LEVEL))
            && m.vdp.reg[11] & 7 == 0
            && is_set_for_a_level(m)
            && (0..2).all(|plane| Self::blocks(m.ram, plane).is_some())
    }

    fn place(ram: &[u8]) -> [i32; 2] {
        [0, 4].map(|at| ram.u32(PLACE + at) as i32 >> 10)
    }

    fn level_key(ram: &[u8]) -> Vec<u32> {
        let mut key = vec![ram.u8(LEVEL) as u32];
        for own in PLANES {
            key.extend([ram.u32(own + MAP), ram.u16(own + SIZE) as u32, ram.u16(own + STRIDE) as u32]);
            key.extend((0..64).map(|n| ram.u32(own + BLOCKS + n * 4)));
        }
        key
    }

    fn move_display(_: &Machine, _: &mut Round) {}
}

fn status(_: &[u8], ram: &[u8]) -> Status {
    let level = ram.u8(LEVEL);
    let name = NAMES.get(level as usize).copied().unwrap_or_default();
    Status { level, name: name.into(), air: part(ram.u16(0x4b86), AIR_FULL), health: part(ram.u16(0x4b84), HEALTH_FULL) }
}

pub(super) struct Level {
    pub(super) whole: Whole<Disc>,
    pub(super) heard: Heard,
    frame: u64,
}

impl Level {
    pub(super) fn new(ratio: f32) -> Self {
        Level { whole: Whole::new(ratio, status), heard: Heard::default(), frame: 0 }
    }

    /// A state was loaded.
    pub(super) fn forget(&mut self) {
        self.whole.forget();
        self.heard.forget();
    }

    /// `swims`: Ecco's meters are on the screen. True when the page may have changed.
    pub(super) fn observe(&mut self, c: &Console, swims: bool) -> bool {
        let fresh = self.whole.after_frame(c);
        let level = c.ram.u8(LEVEL);
        if c.frame < self.frame || level >= 0x80 {
            self.heard.forget();
        }
        self.frame = c.frame;
        if swims && (level as usize) < NAMES.len() {
            self.heard.follow(&SPEECH, c.more, c.ram, level);
        }
        fresh
    }

    /// False when there is no map to show.
    pub(super) fn page<'a>(&'a self, squares: bool, log: bool, numbers: Option<Numbers<'a>>, room: Room<'a>, p: &mut Page<'a, Act<Ask>>) -> bool {
        self.whole.page_with_numbers(Ask::Pan, squares.then_some(&self.heard), log, numbers, room, p)
    }
}

#[test]
fn a_block_can_lie_in_either_memory() {
    let (mut program, mut word) = (vec![0; PROGRAM_BYTES], vec![0; WORD_BYTES as usize]);
    let own = PLANES[0] as usize;
    let mut long = |at: usize, value: u32| word[at..at + 4].copy_from_slice(&value.to_be_bytes());
    long(own + MAP as usize, 0x1_0000);
    long(own + BLOCKS as usize, 0x2_0000);
    long(own + BLOCKS as usize + 4, 0x8_8000);
    word[own + SIZE as usize + 1] = 4;
    word[own + STRIDE as usize + 1] = 2;
    // Two blocks above two: one of Program RAM, one of Word RAM mirrored, the fixed one, and the first upside down.
    program[0x1_0000..0x1_0004].copy_from_slice(&[0, 0x81, 0xff, 0x40]);
    program[0x2_0001] = 7;
    word[0x8001] = 9;
    program[EMPTY_BLOCK as usize] = 0x80;
    assert_eq!(Disc::blocks(&word, 0), Some([2, 2]));
    assert_eq!(Disc::block_row(&program, &word, 0, 0, 0)[0], 7);
    assert_eq!(Disc::block_row(&program, &word, 0, 1, 0)[15], 9 ^ 0x800);
    assert_eq!(Disc::block_row(&program, &word, 0, 0, 16)[0], 0x8000);
    assert_eq!(Disc::block_row(&program, &word, 0, 1, 31)[0], 7 ^ 0x1000);
}
