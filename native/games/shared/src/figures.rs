// SPDX-License-Identifier: GPL-3.0-only
//! Whole figures in the widescreen of the three Streets of Rage games.
//!
//! Each game builds its sprite list once a frame in one routine: it goes through the figures in their order of depth, computes
//! where each piece of a figure lies, and drops the pieces outside the console's picture. In widescreen, a fighter who stands
//! across that edge would lose an arm or the head.
//!
//! That same routine is run once more, on a `Twin` with a copy of work RAM and a patched copy of the cartridge that drops
//! nothing. Its list is the game's own with the missing pieces in their places, so depth, flips, palettes,
//! blinking and hidden figures are the game's. Around the console's picture that list is drawn in place of the VDP's.
//!
//! The VDP shows a list one frame or more after it is built. So the last few are kept, and one is used only when each of
//! its pieces that the game keeps is in the VDP's sprite table, in order. With no list that fits, as for a frame or two
//! after a state was loaded, the picture is drawn from the VDP's table alone.
//!
//! Here too is what else the widescreens of the three games have in common.

use crate::twin::Twin;
use crate::Bytes;
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::vdp::Vdp;
use std::collections::VecDeque;
use std::ops::Range;
use widescreen::{h_scroll, plane_row, Line, Machine, Place, Round, Sprite, BLACK};

/// One test of the routine: its bytes in hexadecimal, and where in them the branches are that drop a piece.
pub struct Test {
    pub bytes: &'static str,
    pub branches: &'static [usize],
    /// How many of them the cartridge holds.
    pub count: usize,
}

/// Where a piece is complete but for its place across: about to be written through an address register.
pub struct Write {
    pub bytes: &'static str,
    /// From the start of `bytes` to the instruction that writes the place across.
    pub offset: usize,
    /// The data register that holds it.
    pub from: usize,
    pub count: usize,
}

/// How one of the games builds its list. The bytes are the same in every release; the places are not.
pub struct FigureCode {
    /// The routine's first bytes.
    pub start: &'static str,
    pub tests: &'static [Test],
    pub writes: &'static [Write],
    /// The address register that goes through the list.
    pub list: usize,
    /// The list in work RAM.
    pub list_at: i32,
    /// The count that ends the list at 80 pieces.
    pub room: Room,
    pub whose: Whose,
}

/// How it is known whose pieces a list has: by the figures' records in work RAM.
pub enum Whose {
    /// This address register holds the record as a piece is written at the first of `writes`; the others are sparks and
    /// shadows.
    Register(usize),
    /// Gives the records of those that the routine draws, from work RAM as it begins.
    Records(fn(ram: &[u8]) -> Vec<i32>),
}

pub struct Room {
    pub at: usize,
    pub bytes: usize,
    /// Its value for an empty list.
    pub empty: u16,
}

const PICTURE: i32 = 320;
/// Lists kept, the newest first.
const KEPT: usize = 3;
/// Pieces in one list at most. The games stop at 80.
const MOST: usize = 160;
/// The routine takes some thousands of instructions; past this many something is wrong.
const STEPS: usize = 60000;
/// A sprite so placed is not shown around the console's picture.
pub const NOWHERE: Place = Place::Round(Sprite { x: 0, y: 0x4000, size: 0, attr: 0, bank: false });

/// A piece as the sprite table has it: y, size, attribute, x.
type Piece = [i32; 4];

#[derive(Clone, Default)]
struct List {
    pieces: Vec<Piece>,
    /// The records of the figures they belong to.
    whose: Vec<i32>,
}

impl List {
    fn clear(&mut self) {
        self.pieces.clear();
        self.whose.clear();
    }
}

/// Whether every test of the three games lets a piece through.
fn is_kept([y, _, _, x]: &Piece) -> bool {
    (0x60..0x1c0).contains(x) && (0x60..0x170).contains(y)
}

/// The even addresses at which the cartridge has these bytes, given in hexadecimal.
fn find(rom: &[u8], hex: &str) -> Vec<usize> {
    let bytes: Vec<u8> = (0..hex.len()).step_by(2).filter_map(|n| u8::from_str_radix(&hex[n..n + 2], 16).ok()).collect();
    (0..rom.len().saturating_sub(bytes.len() - 1)).step_by(2).filter(|&at| rom[at..].starts_with(&bytes)).collect()
}

struct Routine {
    code: &'static FigureCode,
    start: u32,
    /// By the address of the instruction that writes a piece's place across: the register that holds it, and whether it is
    /// at the first of `FigureCode::writes`.
    writes: Vec<(u32, usize, bool)>,
    twin: Twin,
}

impl Routine {
    /// Takes the tests out of a copy of the cartridge. None when it is not one of the known releases.
    fn new(rom: &[u8], code: &'static FigureCode) -> Option<Routine> {
        const NOP: [u8; 2] = [0x4e, 0x71];
        let &[start] = &find(rom, code.start)[..] else { return None };
        let mut rom = rom.to_vec();
        let mut writes = Vec::new();
        for (n, w) in code.writes.iter().enumerate() {
            let at = find(&rom, w.bytes);
            if at.len() != w.count {
                return None;
            }
            writes.extend(at.iter().map(|at| ((at + w.offset) as u32, w.from, n == 0)));
        }
        for test in code.tests {
            let at = find(&rom, test.bytes);
            if at.len() != test.count {
                return None;
            }
            for place in at.iter().flat_map(|at| test.branches.iter().map(move |b| at + b)) {
                rom[place..place + 2].copy_from_slice(&NOP);
            }
        }
        Some(Routine { code, start: start as u32, writes, twin: Twin::new(rom) })
    }

    /// The game is about to build its list: builds the whole one from the same memory into `built`.
    fn build(&mut self, live: &M68k, ram: &[u8; 0x10000], built: &mut List) {
        let Routine { code, start, writes, twin } = self;
        built.clear();
        if let Whose::Records(read) = code.whose {
            built.whose = read(ram);
        }
        twin.ram_mut().copy_from_slice(ram);
        // The way back is to address 0, from a stack below the game's.
        let stack = ((live.r[15] & 0xffff).wrapping_sub(0x40) & 0xfffe).min(0xfffc);
        twin.ram_mut()[stack as usize..][..4].fill(0);
        let mut registers = live.r;
        registers[15] = 0xffff_0000 | stack;
        twin.start(*start, registers);
        let list = 8 + code.list;
        for _ in 0..STEPS {
            if twin.cpu.pc == 0 {
                return;
            }
            if twin.cpu.halted || twin.strayed() {
                break;
            }
            if let Some(&(_, from, first)) = writes.iter().find(|(at, ..)| *at == twin.cpu.pc) {
                let at = twin.cpu.r[list] as i32 & 0xffff;
                if built.pieces.len() < MOST {
                    let ram = &twin.ram()[..];
                    built.pieces.push([ram.u16(at - 6), ram.u8(at - 4) & 15, ram.u16(at - 2), twin.cpu.r[from] as i32 & 0xffff]);
                    if let Whose::Register(n) = code.whose {
                        let record = twin.cpu.r[8 + n] as i32 & 0xffff;
                        if first && built.whose.last() != Some(&record) {
                            built.whose.push(record);
                        }
                    }
                }
                // Each piece goes over the last: the list never fills, and never runs into what follows it.
                twin.cpu.r[list] = 0xffff_0000 | (code.list_at + 6) as u32;
                let &Room { at, bytes, empty } = &code.room;
                twin.ram_mut()[at..at + bytes].copy_from_slice(&empty.to_be_bytes()[2 - bytes..]);
            }
            twin.step();
        }
        built.clear();
    }
}

/// Whether a plane shows its map below the counters, with at most 24 cells that differ. Rows that scroll in two parts are
/// left out. `y` is the map's line at the top of the picture, `x_at` the map's column at the left of a picture line, and
/// `cells` writes the map's entries as `Scene::cells` does, or says that a row is not the map's.
pub fn shows_map(
    m: &Machine,
    plane: usize,
    counters: i32,
    y: i32,
    x_at: impl Fn(i32) -> i32,
    cells: impl Fn(i32, i32, &mut [i32]) -> bool,
) -> bool {
    const MISMATCH_LIMIT: usize = 24;
    let (mut bad, mut drawn) = (0, false);
    for row in (y + counters + 7) >> 3..(y + 224) >> 3 {
        let line = row * 8 - y;
        if h_scroll(m.vdp, plane, line) != h_scroll(m.vdp, plane, line + 7) {
            continue;
        }
        let x = x_at(line);
        let first = (x + 7) >> 3;
        let count = (((x + PICTURE) >> 3) - first) as usize;
        let (mut on_map, mut on_plane) = ([0; 40], [0; 40]);
        if !cells(first, row, &mut on_map[..count]) {
            continue;
        }
        plane_row(m.vdp, plane, first, row, &mut on_plane[..count]);
        drawn |= on_plane.iter().any(|&entry| entry != 0);
        bad += on_map.iter().zip(&on_plane).filter(|(a, b)| a != b).count();
        if bad > MISMATCH_LIMIT {
            return false;
        }
    }
    drawn
}

/// Sprites at x 0 hide others on the console's lines only.
pub fn hide_masks(vdp: &Vdp, round: &mut Round) {
    let table = (vdp.reg[5] as i32 & 0x7e) << 9;
    for (n, place) in (0..).zip(&mut round.sprites) {
        *place = if vdp.vram[..].u16(table + n * 8 + 6) & 0x1ff == 0 { NOWHERE } else { Place::Game };
    }
}

/// From `Scene::line`: black past the ends of a street, with the fighters there in front. `street` is counted from the
/// console's first column; without `figures`, on lines of the counters and above and below the picture, all is black.
pub fn ends(line: &mut Line, round: &Round, street: Range<i32>, figures: bool) {
    let left = round.margins.left;
    let console = 0..PICTURE;
    for (x, (dot, sprite)) in (-left..).zip(line.dots.iter_mut().zip(line.sprites)) {
        if !console.contains(&x) && !street.contains(&x) {
            *dot = if figures && sprite & 15 != 0 { sprite & 63 } else { BLACK };
        }
    }
}

#[derive(Default)]
pub struct Figures {
    routine: Option<Routine>,
    lists: VecDeque<List>,
    /// The list last shown: a game may build others before the VDP gets a new one.
    last: List,
    /// Its figures; empty while no list fits the picture.
    drawn: Vec<i32>,
    wanted: bool,
}

impl Figures {
    pub fn power_on(&mut self, mem: &Mem, watches: &mut Watches, code: &'static FigureCode) {
        self.routine = Routine::new(mem.rom(), code);
        self.lists = vec![List::default(); KEPT].into();
        self.last.clear();
        if let Some(routine) = &self.routine {
            watches.code(routine.start);
        }
    }

    /// Before every frame: whether a bigger picture wants the pieces.
    pub fn begin(&mut self, wanted: bool) {
        self.wanted = wanted;
    }

    /// A saved state was loaded, or a rewind ended: what was just built does not belong to it.
    pub fn forget(&mut self) {
        self.lists.iter_mut().for_each(List::clear);
        self.last.clear();
    }

    pub fn reached(&mut self, cpu: &M68k, board: &Board) {
        let Some(routine) = self.routine.as_mut().filter(|r| self.wanted && r.start == cpu.pc) else { return };
        let mut built = self.lists.pop_back().unwrap_or_default();
        routine.build(cpu, &board.mem.ram, &mut built);
        self.lists.push_front(built);
    }

    /// Whether `list` is the one the VDP shows: its pieces that the game keeps are all in the sprite table, in order.
    /// Gives which of the table's entries are among its pieces.
    fn shown(vdp: &Vdp, list: &[Piece]) -> Option<[bool; 80]> {
        let table = (vdp.reg[5] as i32 & 0x7e) << 9;
        let vram = &vdp.vram[..];
        let mut in_table = [false; 80];
        if list.is_empty() {
            return None;
        }
        let (mut next, mut used, mut index) = (0, 0, 0);
        while used < 80 {
            let at = table + index * 8;
            let entry = [vram.u16(at), vram.u8(at + 2) & 15, vram.u16(at + 4), vram.u16(at + 6)];
            if let Some(n) = list[next..].iter().position(|piece| *piece == entry) {
                if list[next..next + n].iter().any(is_kept) {
                    return None;
                }
                in_table[index as usize] = true;
                next += n + 1;
            }
            index = vram.u8(at + 3) & 0x7f;
            if index == 0 || index >= 80 {
                break;
            }
            used += 1;
        }
        // A full table may have left the last ones out.
        (used >= 79 || !list[next..].iter().any(is_kept)).then_some(in_table)
    }

    /// The records of the figures around the console's picture and in it, as the last `place` found them.
    pub fn drawn(&self) -> &[i32] {
        &self.drawn
    }

    /// As a picture starts: puts the pieces into `round.extras`, the first in front, in place of the VDP's own entries
    /// around the console's picture. Without a list that fits it leaves that to the VDP.
    pub fn place(&mut self, vdp: &Vdp, round: &mut Round) {
        round.extras.clear();
        self.drawn.clear();
        let fits = |list: &List| Some((list.clone(), Self::shown(vdp, &list.pieces)?));
        let found = self.lists.iter().find_map(fits).or_else(|| fits(&self.last));
        let Some((list, in_table)) = found else { return };
        for (place, _) in round.sprites.iter_mut().zip(in_table).filter(|(_, there)| *there) {
            *place = NOWHERE;
        }
        let side = (round.asked.width - PICTURE) >> 1;
        let pieces = list.pieces.iter().map(|&[y, size, attr, x]| Sprite { x: x as i16 as i32 - 128, y: y - 128, size, attr, bank: false });
        round.extras.extend(pieces.filter(|s| s.x > -side - 32 && s.x < PICTURE + side + 1));
        self.drawn.clone_from(&list.whose);
        self.last = list;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A routine that writes one piece at the place in D0, unless that is too far left.
    static CODE: FigureCode = FigureCode {
        // move.w d1,(a2)+ ; move.w d1,(a2)+ ; move.w d1,(a2)+
        start: "34c134c134c1",
        // cmpi.w #$60,d0 ; bcs.s to the rts
        tests: &[Test { bytes: "0c4000606502", branches: &[4], count: 1 }],
        // move.w d0,(a2)+ ; rts
        writes: &[Write { bytes: "34c04e75", offset: 0, from: 0, count: 1 }],
        list: 2,
        list_at: 0xda00,
        room: Room { at: 0xfa03, bytes: 1, empty: 0x4f },
        whose: Whose::Register(0),
    };

    #[test]
    fn a_dropped_piece_is_in_the_list_too() {
        let mut rom = vec![0; 0x200];
        let program = [0x34c1, 0x34c1, 0x34c1, 0x0c40, 0x0060, 0x6502, 0x34c0, 0x4e75u16];
        rom.splice(0x100..0x110, program.into_iter().flat_map(u16::to_be_bytes));
        let mut routine = Routine::new(&rom, &CODE).unwrap();
        let mut live = M68k::new();
        (live.r[0], live.r[1], live.r[8], live.r[10], live.r[15]) = (0x20, 0x90, 0xffff_b900, 0xffff_da00, 0xffff_ff00);
        let mut built = List::default();
        routine.build(&live, &[0; 0x10000], &mut built);
        assert_eq!((&built.pieces[..], &built.whose[..]), (&[[0x90, 0, 0x90, 0x20]][..], &[0xb900][..]));
        assert!(Routine::new(&rom[..0x100], &CODE).is_none());
    }

    #[test]
    fn only_a_list_that_the_picture_shows_tells_who_is_drawn() {
        let mut vdp = Box::new(Vdp::new(false));
        // The console keeps the first piece; the second stands to the right of its picture.
        let kept = [0x100, 0, 0x90, 0x120];
        for (n, value) in kept.into_iter().enumerate() {
            vdp.vram[n * 2..][..2].copy_from_slice(&(value as u16).to_be_bytes());
        }
        let list = List { pieces: vec![kept, [0x100, 0, 0x90, 0x1d0]], whose: vec![0xb800, 0xb900] };
        let mut figures = Figures { lists: vec![list].into(), ..Figures::default() };
        let mut round = Round::default();
        round.asked = widescreen::Asked { width: 480, height: 224, ..Default::default() };
        figures.place(&vdp, &mut round);
        assert_eq!((figures.drawn(), round.extras.len()), (&[0xb800, 0xb900][..], 2));
        // The first frame after a jump shows only what the console has in its table.
        figures.forget();
        figures.place(&vdp, &mut round);
        assert_eq!((figures.drawn(), round.extras.len()), (&[][..], 0));
    }
}
