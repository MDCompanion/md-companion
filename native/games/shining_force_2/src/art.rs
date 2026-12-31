// SPDX-License-Identifier: GPL-3.0-only
//! The game's portraits, map sprites and item icons from the player's cartridge. The packed ones are unpacked by the game's
//! own routines, run on a processor of their own with a blank work RAM.
//!
//! Where things are (the public disassembly SF2DISASM names them):
//!   portraits      a table of 56 longs ($1C8000 points at it). Each: a count and that many longs for the eyes, the same for
//!                  the mouth, 16 colours, then 64 tiles packed ("stack")
//!   map sprites    a table of longs at $C8000, three to a sprite (up, side, down). Each: two poses of nine tiles, column by
//!                  column, packed ("basic"), in the window palette
//!   great enemies  a table of longs at $25BFC, from map sprite 255 down. Each: 16 colours, then two poses of 6 x 6 tiles
//!                  packed ("stack")
//!   icons          items then spells, 2 x 3 tiles each, not packed ($1D8000 points at them)

use mdengine::m68k::{Bus, M68k};
use mdpages::console::colour;
use mdpages::ui::Colour;
use shared::Bytes;

const PORTRAITS: i32 = 0x1c8000;
const SPRITES: i32 = 0xc8000;
const GREAT_SPRITES: i32 = 0x25bfc;
const ICONS: i32 = 0x1d8000;
const WINDOW_PALETTE: i32 = 0x309e;
const UNPACK_BASIC: i32 = 0x1a84;
const UNPACK_STACK: i32 = 0x1e48;
const ALLY_SPRITES: i32 = 0x44a5e;
const ENEMY_SPRITES: i32 = 0x44aa4;
const ENEMY_TYPES: i32 = 103;
/// Icons: 128 items, then the spells.
pub const SPELL_ICONS: i32 = 128;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Art {
    Portrait(i32),
    /// Facing the player, in the first of its two poses.
    Sprite(i32),
    Icon(i32),
}

impl Art {
    /// Width and height in pixels as the pages lay it out; a great enemy is twice as large and is drawn at half its size.
    pub fn size(self) -> (i32, i32) {
        match self {
            Art::Portrait(_) => (48, 64),
            Art::Sprite(_) => (24, 24),
            Art::Icon(_) => (16, 24),
        }
    }

    pub fn name(self) -> String {
        match self {
            Art::Portrait(n) => format!("p{n}"),
            Art::Sprite(n) => format!("s{n}"),
            Art::Icon(n) => format!("i{n}"),
        }
    }
}

pub struct Picture {
    pub width: usize,
    pub height: usize,
    /// Transparent where the game shows what is behind.
    pub dots: Vec<Colour>,
}

/// Whether the routines and tables are where this file expects them.
fn fits(rom: &[u8]) -> bool {
    rom.len() >= 0x1e0000
        && rom.u32(UNPACK_BASIC) == 0x48e760f0
        && rom.u32(UNPACK_STACK) == 0x48e77ffc
        && rom.address(PORTRAITS) == PORTRAITS + 4
        && rom.address(ICONS) == ICONS + 4
}

/// The cartridge and a blank work RAM, nothing else.
struct Bench {
    rom: Vec<u8>,
    ram: Vec<u8>,
}

impl Bus for Bench {
    fn read8(&mut self, _: &mut M68k, at: u32) -> u32 {
        let at = at as usize & 0xff_ffff;
        u32::from(if at >= 0xff_0000 { self.ram[at & 0xffff] } else { self.rom.get(at).copied().unwrap_or(0) })
    }
    fn read16(&mut self, cpu: &mut M68k, at: u32) -> u32 {
        self.read8(cpu, at) << 8 | self.read8(cpu, at + 1)
    }
    fn write8(&mut self, _: &mut M68k, at: u32, value: u32) {
        if at & 0xff_0000 == 0xff_0000 {
            self.ram[at as usize & 0xffff] = value as u8;
        }
    }
    fn write16(&mut self, cpu: &mut M68k, at: u32, value: u32) {
        self.write8(cpu, at, value >> 8);
        self.write8(cpu, at + 1, value & 0xff);
    }
}

/// Runs an unpacking routine, which takes its source in A0 and its destination in A1.
fn unpack(rom: &[u8], routine: i32, from: i32) -> Option<Vec<u8>> {
    let mut bench = Bench { rom: rom.into(), ram: vec![0; 0x10000] };
    let mut cpu = M68k::new();
    cpu.set_sr(0x2700);
    cpu.r[8] = from as u32;
    cpu.r[9] = 0xffff_0000;
    // The return address on the blank stack is 0.
    cpu.r[15] = 0xffff_f000;
    cpu.pc = routine as u32;
    for _ in 0..400_000 {
        if cpu.pc == 0 || cpu.halted {
            break;
        }
        cpu.step(&mut bench);
    }
    (cpu.pc == 0).then_some(bench.ram)
}

/// The first graphics transfer puts the packed window tiles at the start of video memory.
/// Use the portrait unpacker once, before any of the windows have been drawn.
pub(crate) fn window(rom: &[u8], facts: &mdpages::gamestyle::StyleFacts) -> Option<mdpages::ui::Look> {
    const TILES: i32 = 0x1ee028;
    if !fits(rom) || rom.len() < TILES as usize + 4 {
        return None;
    }
    let at = rom.address(TILES);
    rom.get(at as usize)?;
    let mut tiles = unpack(rom, UNPACK_STACK, at)?;
    tiles.truncate(0x2000);
    let palette = tiles.len();
    tiles.extend_from_slice(rom.get(WINDOW_PALETTE as usize..)?.get(..32)?);
    mdpages::gamestyle::from_rom(facts, &tiles, facts.font_tile * 32, palette)
}

fn colours_at(rom: &[u8], at: i32) -> [Colour; 16] {
    std::array::from_fn(|i| if i == 0 { [0; 4] } else { colour(rom.u16(at + i as i32 * 2) as u16) })
}

/// `tile_at` says which tile lies at a column and row.
fn assemble(tiles: &[u8], (wide, high): (i32, i32), colours: [Colour; 16], tile_at: impl Fn(i32, i32) -> i32) -> Picture {
    let dot = |x: i32, y: i32| {
        let two = tiles.u8(tile_at(x >> 3, y >> 3) * 32 + (y & 7) * 4 + ((x & 7) >> 1));
        colours[(if x & 1 == 0 { two >> 4 } else { two & 15 }) as usize]
    };
    let dots = (0..high * 8).flat_map(|y| (0..wide * 8).map(move |x| (x, y))).map(|(x, y)| dot(x, y)).collect();
    Picture { width: wide as usize * 8, height: high as usize * 8, dots }
}

/// 48 x 64: the last two of its eight columns of tiles hold the parts that move.
fn portrait(rom: &[u8], n: i32) -> Option<Picture> {
    let mut at = rom.address(PORTRAITS + 4 + (0..56).contains(&n).then_some(n)? * 4);
    // Past the lists for the eyes and the mouth.
    at += 2 + rom.u16(at) * 4;
    at += 2 + rom.u16(at) * 4;
    let tiles = unpack(rom, UNPACK_STACK, at + 32)?;
    Some(assemble(&tiles, (6, 8), colours_at(rom, at), |x, y| y * 8 + x))
}

fn sprite(rom: &[u8], n: i32) -> Option<Picture> {
    if n >= 240 {
        // 253 is the flying ship, larger than these. Four blocks of 3 x 3 tiles.
        let at = rom.address(GREAT_SPRITES + (255 - n) * 4);
        if n < 246 || n == 253 || at < GREAT_SPRITES || at >= rom.len() as i32 {
            return None;
        }
        let tiles = unpack(rom, UNPACK_STACK, at + 32)?;
        let tile = |x: i32, y: i32| (x / 3 * 2 + y / 3) * 9 + x % 3 * 3 + y % 3;
        return Some(assemble(&tiles, (6, 6), colours_at(rom, at), tile));
    }
    let at = rom.address(SPRITES + (n * 3 + 2) * 4);
    if n < 0 || at < SPRITES || at >= rom.len() as i32 {
        return None;
    }
    let tiles = unpack(rom, UNPACK_BASIC, at)?;
    Some(assemble(&tiles, (3, 3), colours_at(rom, WINDOW_PALETTE), |x, y| x * 3 + y))
}

pub fn picture(rom: &[u8], art: Art) -> Option<Picture> {
    if !fits(rom) {
        return None;
    }
    match art {
        Art::Portrait(n) => portrait(rom, n),
        Art::Sprite(n) => sprite(rom, n),
        Art::Icon(n) => {
            let at = ICONS + 4 + (0..=162).contains(&n).then_some(n)? * 192;
            Some(assemble(&rom[at as usize..], (2, 3), colours_at(rom, WINDOW_PALETTE), |x, y| y * 2 + x))
        }
    }
}

/// The map sprite of a member of a class, as the game picks it.
pub fn member_sprite(rom: &[u8], member: i32, class: i32) -> i32 {
    let top = rom.u8(ALLY_SPRITES + (member & 31));
    match class {
        _ if top < 2 => 0, // the table is not in this cartridge
        12 | 23.. => top,
        0 | 6..=11 => top - 1,
        ..=5 => top - 2,
        _ => top - class % 2,
    }
}

pub fn enemy_sprite(rom: &[u8], kind: i32) -> i32 {
    if (0..ENEMY_TYPES).contains(&kind) { rom.u8(ENEMY_SPRITES + kind) } else { 0 }
}
