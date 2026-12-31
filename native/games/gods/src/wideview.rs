// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen picture: both layers from the level's blocks, what the game clips at the console's edges, and the
//! four status rows along the bottom moved apart.

use crate::area;
use crate::pieces::{Pieces, WATCHED};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use shared::Bytes;
use widescreen::{h_scroll, is_dark, v_scroll, Change, Layer, Line, Machine, Margins, Round, Scene, BLACK};

/// The console's picture, and the line its window of four rows begins on.
pub(crate) const WIDTH: i32 = 320;
const HEIGHT: i32 = 224;
pub(crate) const WINDOW: i32 = 192;
/// In the window: the slots on each side that go to the edges, and the stone divider beside them that is repeated.
const SIDE: usize = 96;
const DIVIDER: usize = 8;

#[derive(Default)]
pub struct Level {
    size: Change,
    pieces: Pieces,
}

impl Scene for Level {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let want = round.asked.width > WIDTH && area::matches(m.rom, m.ram, m.vdp);
        if !self.size.step(want, is_dark(m.vdp), false) || round.asked.width <= WIDTH {
            return None;
        }
        round.layers = [0, 1].map(|l| {
            let [x, y] = area::corner(m.ram, m.vdp, l);
            Layer { x, y, scroll_x: h_scroll(m.vdp, l, 0), scroll_y: v_scroll(m.vdp, l) }
        });
        // All the further rows lie above, so that the window stays on the bottom edge.
        let spare = round.asked.width - WIDTH;
        Some(Margins { left: spare >> 1, right: spare - (spare >> 1), top: (round.asked.height - HEIGHT).max(0), bottom: 0 })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        // As the first line is drawn, when the chip holds the sprite list this picture shows.
        round.extras.clear();
        self.pieces.put(m.rom, &mut round.bank, &mut round.extras);
        !is_dark(m.vdp) && area::matches(m.rom, m.ram, m.vdp)
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        (x..).zip(row).for_each(|(x, cell)| *cell = area::entry(m.rom, m.ram, layer, x, y));
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        for (x, cell) in (x..).zip(row) {
            if !(0..512).contains(&x) || !(0..128).contains(&y) {
                *cell = BLACK;
            }
        }
    }

    fn lines(&self, _m: &Machine) -> Option<u64> {
        Some(0)
    }

    fn line(&mut self, m: &Machine, round: &Round, y: i32, line: &mut Line) {
        let left = round.margins.left as usize;
        let whole = line.dots.len();
        // How much of each side the screen cuts off.
        let cut = (whole as i32 - round.asked.seen_width).max(0) as usize / 2;
        // A hint takes the whole window, and its lines of text are never split.
        let status = m.vdp.vram.u16(0xdc00) == 0x8781 && m.vdp.vram.u16(0xdc4e) == 0x879c;
        if !(WINDOW..HEIGHT).contains(&y) || !status || m.vdp.reg[18] != 0x98 || !round.asked.displays_at_edges || left <= cut {
            return;
        }
        let width = WIDTH as usize;
        let dots = &mut *line.dots;
        dots.copy_within(left..left + SIDE, cut);
        dots.copy_within(left + width - SIDE..left + width, whole - cut - SIDE);
        // The divider's own pixels lie between the slots and the middle ones, which stay.
        for x in cut + SIDE..left + SIDE {
            dots[x] = dots[left + SIDE + x % DIVIDER];
        }
        for x in left + width - SIDE..whole - cut - SIDE {
            dots[x] = dots[left + width - SIDE - DIVIDER + (x - left) % DIVIDER];
        }
    }

    fn power_on(&mut self, _mem: &Mem, watches: &mut Watches) {
        *self = Level::default();
        WATCHED.iter().for_each(|&at| watches.code(at));
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.pieces.reached(cpu, board);
    }
}
