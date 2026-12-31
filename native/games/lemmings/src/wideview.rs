// SPDX-License-Identifier: GPL-3.0-only
//! Widescreen for a one-player level of the Japan/US revision 01: the ground, the entrances, exits and traps, and the
//! lemmings on both sides of the game's 240 columns. The sides are only to look at: the hand stays inside the 240, and a
//! lighter line on each side shows where they end.
//!
//! What does not look right is not shown. At each step the poses are compared with the game's own picture of the lemmings
//! inside its columns; while a dot differs, the picture is the console's. A lemming that does something not yet seen to
//! agree (`Sides::met`) is left out at the sides.
//!
//! The console's picture stays in the middle, without the 8 columns at each edge that the game hides behind sprites.
//!
//! How the sides keep time with it, read in the game's code:
//! - A step of the game takes four or five frames. At `STEP` it has moved and painted the lemmings; here they are painted
//!   too, for the whole level, and the ground is copied.
//! - Its picture of the lemmings goes to video memory in three bands of 56, 56 and 48 rows, one a frame, below the field.
//!   The sides change a band where the game notes that it has sent it (`BANDS`).
//! - The ground scrolls with plane B, whose scroll is minus the view, but only on the lines of the field. The game writes
//!   both scrolls below the field ($2E2E, $349C) for the next picture; a line interrupt ($2A46) puts plane B back to 0 for
//!   the bar. So the view is read as each line is drawn, never between two frames.
//! - When the view moves, plane A, which still holds the lemmings of the old view, is shifted by as much. Once a band is
//!   sent, the picture begins without the shift, and a line interrupt ($2A20) brings it back below that band. This scroll
//!   too is read as each line is drawn.
//! - Changes of the ground, the list of sprites and a new scroll are sent together, and `SENT` ends that.
//!
//! The map of plane A was read where the game writes it: $C080 in video memory. That the chip shows plane A from there is
//! inferred; `shows_level` looks through the chip's own register and keeps the console's picture if it is not so. Also
//! inferred, and not looked at while the game runs: that all pictures of traps stay in video memory, and that no hole is
//! dug between `STEP` and `SENT`.

use crate::level::{self, FIELD, LEVEL_H, LEVEL_W, PLANES, PLANE_BYTES, VIEW_W};
use crate::poses::{doing, inside, paint, unequal, Dots};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::renderer::{sprite_row, sprite_table, word, PAD};
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use shared::Bytes;
use std::sync::Arc;
use widescreen::{front, h_scroll, is_dark, plane_cell, v_scroll, Grow, Line, Machine, Margins, Round, Scene, Sprite, BLACK};

const SCREEN_WIDTH: i32 = 256;
const SCREEN_HEIGHT: i32 = 224;

/// The lemmings have been painted, and are not yet turned into tiles.
pub const STEP: u32 = 0x2118;
/// The list of sprites has been made for this step.
const LISTED: u32 = 0x20f6;
/// Each band of the lemmings has been sent.
const BANDS: [u32; 3] = [0x32e8, 0x3384, 0x3420];
const BAND_ROWS: i32 = 56;
/// The ground's changes and the sprites have been sent.
const SENT: u32 = 0x31d0;

/// The first tile of the lemmings on plane A, with priority and palette line 2: 32 cells on each of 20 rows.
const LEMMING_CELL: i32 = 0xc26d;
/// The same priority and palette for a dot.
const LEMMING_DOT: u8 = 0xa0;
/// Entrances, exits and traps: 32 records of 10 bytes, x, y, first tile, and the address of the picture.
const OBJECTS: i32 = 0xf168;
/// What lemmings did in the scripted run whose poses all agreed with the game's (`tests/sides.rs`): walk, fall, blow up
/// and two more, a bit each.
const AGREED: u32 = 0b11_1011;
/// Makes a colour of the picture its highlighted one: the line at each end of the 240 columns.
const EDGE: u8 = 0x80;

#[derive(Default)]
pub struct Sides {
    /// The cartridge is revision 01.
    known: bool,
    /// At the last step the poses agreed with the game's own picture.
    agrees: bool,
    /// Beside `AGREED`, what lemmings inside the 240 columns did in such a step.
    met: u32,
    grow: Grow,
    /// The lemmings of the last step, and those of each band on the screen.
    painted: Option<Arc<Dots>>,
    bands: [Option<Arc<Dots>>; 3],
    /// The ground's three planes, at the last step and on the screen; empty when not known.
    ground_now: Vec<u8>,
    ground: Vec<u8>,
    objects_now: Vec<Sprite>,
    objects: Vec<Sprite>,
    /// The view, and how far the lemmings were shifted to the right, on the last line of the field drawn.
    pub view: i32,
    pub shift: i32,
    /// Counts the changes of all these.
    version: u64,
}

impl Sides {
    fn forget(&mut self) {
        let grow = core::mem::take(&mut self.grow);
        *self = Sides { known: self.known, met: self.met, grow, version: self.version + 1, ..Sides::default() };
    }

    /// A whole step has been seen on its way to the screen.
    fn whole(&self) -> bool {
        !self.ground.is_empty() && self.bands.iter().all(Option::is_some)
    }
}

/// The view as the chip shows it. Only while a line of the field is drawn: the bar has a scroll of its own.
fn shown_view(vdp: &Vdp) -> i32 {
    -h_scroll(vdp, 1, FIELD) & (LEVEL_W - 1)
}

/// A one-player level is on the screen, on the planes as this view expects them. Holds between two frames too.
fn shows_level(m: &Machine) -> bool {
    let (vdp, reg) = (m.vdp, &m.vdp.reg);
    level::in_level(m.ram)
        && !level::two_players(m.ram)
        && reg[12] & 0x81 == 0
        && reg[11] & 7 == 0
        && reg[16] & 0x33 == 1
        && (0..2).all(|plane| v_scroll(vdp, plane) & 0xff == 0)
        && plane_cell(vdp, 0, 0, 1) == LEMMING_CELL
        && plane_cell(vdp, 0, 31, 20) == LEMMING_CELL + 639
}

/// The colour of the ground at a place of the level, 0 for air.
fn ground(planes: &[u8], x: i32, y: i32) -> u8 {
    let at = (y * (LEVEL_W / 8) + (x >> 3)) as usize;
    (0..PLANES.len()).fold(0, |colour, plane| colour << 1 | planes[plane * PLANE_BYTES + at] >> (7 - (x & 7)) & 1)
}

/// Every piece of the entrances, exits and traps, where the console's picture has it or would have it.
fn objects(rom: &[u8], ram: &[u8]) -> Vec<Sprite> {
    let view = level::view_x(ram);
    let mut all = Vec::new();
    for record in (0..32).map(|n| OBJECTS + n * 10).filter(|&at| ram.s16(at) >= 0) {
        let (x, y, tile) = (ram.s16(record) - view + FIELD, ram.s16(record + 2) + FIELD, ram.u16(record + 4));
        let picture = ram.address(record + 6) & 0xffffff;
        let (from, at) = if picture < 0xe00000 { (rom, picture) } else { (ram, picture & 0xffff) };
        // One less than its pieces. The game's list has no room for more than 64.
        let last = from.u16(at + 14);
        for piece in (0..=last).take(64).map(|n| at + 16 + n * 8) {
            let attr = (from.u16(piece + 6) + tile) & 0xffff;
            all.push(Sprite { x: x + from.s16(piece), y: y + from.s16(piece + 2), size: from.u8(piece + 4), attr, bank: false });
        }
    }
    all
}

/// The hand: the first sprite, which can reach over the edge of the 240 columns.
fn hand(vdp: &Vdp) -> Sprite {
    let at = sprite_table(vdp, false);
    let place = |at: i32| (word(vdp, at) & 0x1ff) - 128;
    Sprite { x: place(at + 6), y: place(at), size: word(vdp, at + 2) >> 8, attr: word(vdp, at + 4), bank: false }
}

impl Scene for Sides {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let shows = self.known && shows_level(m);
        if !shows {
            self.forget();
        }
        let good = shows && self.agrees && self.whole() && round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT);
        // Always in the middle, also at the level's ends: the bar and the hand's field do not move about on the screen.
        self.grow.step(good, is_dark(m.vdp), || true).then(|| round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT))
    }

    fn ready(&mut self, m: &Machine, _round: &mut Round) -> bool {
        self.whole() && shows_level(m)
    }

    /// `line` draws everything.
    fn cells(&mut self, _m: &Machine, _round: &Round, _layer: usize, _x: i32, _y: i32, _row: &mut [i32]) {}

    fn lines(&self, _m: &Machine) -> Option<u64> {
        Some(self.version)
    }

    const ROWS_OUTSIDE: bool = true;

    fn line(&mut self, m: &Machine, round: &Round, y: i32, line: &mut Line) {
        let (vdp, left, row) = (m.vdp, round.margins.left, y - FIELD);
        if !(0..LEVEL_H).contains(&row) {
            // Beside the bar, and above and below the field: each side shows the backdrop where the console's outer dot
            // of that side shows it, else black. Rows outside the console's picture are black.
            let (console, [west, east]) = if (0..SCREEN_HEIGHT).contains(&y) {
                let side = |x: i32| if line.dots[(left + x) as usize] == line.backdrop { line.backdrop } else { BLACK };
                (0..SCREEN_WIDTH, [side(0), side(SCREEN_WIDTH - 1)])
            } else {
                (0..0, [BLACK; 2])
            };
            let sides = (-left..).zip(line.dots.iter_mut()).filter(|(x, _)| !console.contains(x));
            return sides.for_each(|(x, dot)| *dot = if x < 0 { west } else { east });
        }
        let width = line.dots.len();
        let mut sprites = vec![0; width + 2 * PAD];
        for s in [hand(vdp)].iter().chain(&self.objects).filter(|s| (s.y..s.y + s.height()).contains(&y)) {
            sprite_row(&mut sprites, &vdp.vram[..], left + s.x, 0, width as i32, y - s.y, s.size, s.attr, s.width() / 8, 0);
        }
        let view = shown_view(vdp);
        // How far plane A is shifted to the right.
        let shift = ((h_scroll(vdp, 0, y) + 512) & 1023) - 512;
        (self.view, self.shift) = (view, shift);
        let band = self.bands[(row / BAND_ROWS) as usize].as_deref();
        for ((x, dot), &sprite) in (-left..).zip(line.dots.iter_mut()).zip(&sprites[PAD..]) {
            if (FIELD..FIELD + VIEW_W).contains(&x) {
                continue;
            }
            let at = x - FIELD + view;
            // Past the level's ends there is only the backdrop, as in its air.
            let (mut a, mut b) = (0, 0);
            if (0..LEVEL_W).contains(&at) {
                // Plane B's map holds the whole level, a column further on: it says what stands before the entrances and exits.
                let cell = plane_cell(vdp, 1, (at >> 3) + 1, (row >> 3) + 1);
                b = ground(&self.ground, at, row) | (cell >> 8 & 0x80 | cell >> 9 & 0x30) as u8;
                a = match band.map_or(0, |dots| dots.dot(x - shift, row)) {
                    0 => 0,
                    colour => LEMMING_DOT | colour,
                };
            }
            *dot = front(sprite, a, b).unwrap_or(line.backdrop);
            if x == FIELD - 1 || x == FIELD + VIEW_W {
                *dot |= EDGE;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        self.known = level::known_hazards(mem.rom());
        if self.known {
            [LISTED, STEP, SENT].into_iter().chain(BANDS).for_each(|at| watches.code(at));
        }
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        let (rom, ram) = (board.mem.rom(), &board.mem.ram[..]);
        if level::two_players(ram) {
            return;
        }
        match cpu.pc {
            LISTED => self.objects_now = objects(rom, ram),
            STEP => {
                let (view, lemmings) = (level::view_x(ram), level::records(ram));
                self.agrees = unequal(rom, ram).0 == 0;
                if self.agrees {
                    self.met |= inside(lemmings, view);
                }
                let mut dots = Dots::new(FIELD - view, LEVEL_W);
                for lemming in lemmings.chunks_exact(level::RECORD).filter(|one| doing(one) & (AGREED | self.met) != 0) {
                    paint(rom, lemming, view, false, &mut dots);
                }
                self.painted = Some(Arc::new(dots));
                self.ground_now = PLANES.iter().flat_map(|&at| &ram[at..at + PLANE_BYTES]).copied().collect();
            }
            SENT => {
                self.objects = self.objects_now.clone();
                self.ground = self.ground_now.clone();
                self.version += 1;
            }
            pc => {
                if let Some(n) = BANDS.iter().position(|&at| at == pc) {
                    self.bands[n] = self.painted.clone();
                    self.version += 1;
                }
            }
        }
    }

    fn keep(&mut self, s: &mut Stream) {
        // It belongs to the moment before the state was loaded; the next step brings it anew.
        if s.reading() {
            self.forget();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_lighter_line_ends_the_field() {
        let (vdp, ram) = (Box::new(Vdp::new(false)), vec![0; 0x10000]);
        let m = Machine { rom: &[], ram: &ram, vdp: &vdp };
        // Ground everywhere, seen from the level's first column.
        let mut scene = Sides { ground: vec![0xff; PLANES.len() * PLANE_BYTES], ..Sides::default() };
        let mut round = Round::default();
        round.margins.left = 100;
        let mut dots = vec![5; 456];
        scene.line(&m, &round, 10, &mut Line { dots: &mut dots, plane_a: &[], plane_b: &[], sprites: &[], backdrop: 9 });
        let at = |x: i32| dots[(100 + x) as usize];
        // Past the level's end, the line, the game's own columns, the line, the ground.
        assert_eq!([at(-100), at(6), at(7), at(8), at(247), at(248), at(249)], [9, 9, 9 | EDGE, 5, 5, 7 | EDGE, 7]);
    }
}
