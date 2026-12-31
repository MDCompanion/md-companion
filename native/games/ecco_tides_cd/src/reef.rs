// SPDX-License-Identifier: GPL-3.0-only
//! The sub-CPU reads the map from Word RAM, the blocks from Program RAM
//! and the smaller pictures laid over them from Word RAM again.

use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{h_scroll, is_dark, nearest, plane_cell, v_scroll};

const WORD: i32 = 0x80000;
const BLOCKS: i32 = 0xa27c;
const PICTURES: i32 = 0xa64c;

struct Plane {
    record: i32,
    map: i32,
    columns: i32,
    rows: i32,
    end: i32,
}

const PLANES: [Plane; 2] = [
    Plane { record: 0x3daa, map: 0x8baa, columns: 32, rows: 16, end: 0x9456 },
    Plane { record: 0x3dd4, map: 0x9456, columns: 25, rows: 14, end: BLOCKS },
];

pub(super) fn matches(v: &Vdp, w: &[u8], program: &[u8], left: i32, right: i32) -> bool {
    margins(v, w, program, (left, right)) == Some((left, right))
}

/// Contiguous scenery on both planes. None if the console picture itself disagrees.
pub(super) fn margins(v: &Vdp, w: &[u8], program: &[u8], mut sides: (i32, i32)) -> Option<(i32, i32)> {
    if !layout(v, w, program) { return None; }
    for (n, plane) in PLANES.iter().enumerate() {
        sides = plane.margins(v, n, w, program, sides)?;
    }
    Some(sides)
}

fn layout(v: &Vdp, w: &[u8], program: &[u8]) -> bool {
    if w.len() != 0x40000 || program.len() != 0x80000 || is_dark(v)
        || !v.h40() || v.picture_lines != 224 || v.reg[12] & 6 != 0
        || v.reg[2] & 0x38 != 0x30 || v.reg[4] & 7 != 7 || v.reg[5] != 0x7c
        || v.reg[11] & 7 != 0 || v.reg[13] & 63 != 63 || v.reg[16] != 1
        || v.reg[17] != 0 || v.reg[18] != 0
        || w.u16(0x256c) != 6 || w.address(0x2570) != WORD + 0x3e7a
        || w.address(0x3dfe) != WORD + BLOCKS || w.address(0x2568) != WORD + PICTURES
    {
        return false;
    }
    PLANES.iter().all(|plane| plane.valid(w))
}

/// Unwrapped camera during a redraw. Only `matches` validates the scenery.
pub(super) fn camera(v: &Vdp, w: &[u8], program: &[u8]) -> Option<[i32; 2]> {
    layout(v, w, program).then(|| PLANES[0].origin(v, 0, w))
}

impl Plane {
    fn origin(&self, v: &Vdp, n: usize, w: &[u8]) -> [i32; 2] {
        [nearest(w.s16(self.record + 8), -h_scroll(v, n, 0), 512),
         nearest(w.s16(self.record + 10), v_scroll(v, n), 256)]
    }

    fn valid(&self, w: &[u8]) -> bool {
        let a = self.record;
        let bytes = 2 * self.columns * self.rows;
        w.address(a + 0x14) == WORD + self.map
            && w.u16(a + 0x1a) == self.columns && w.u16(a + 0x1c) == self.rows
            && w.address(a + 0x22) == WORD + self.map + bytes
            && w.address(a + 0x26) == WORD + self.map + 2 * bytes
    }

    fn margins(&self, v: &Vdp, n: usize, w: &[u8], program: &[u8], sides: (i32, i32)) -> Option<(i32, i32)> {
        // The camera can be a step ahead of the chip and a whole map past
        // zero. Stay inside the copy of each plane containing this picture.
        let [x, y] = self.origin(v, n, w);
        let width = self.columns * 128;
        let start = x.rem_euclid(width);
        let (y0, y1) = (y >> 3, (y + 223) >> 3);
        if start + 320 > width || y0.div_euclid(16 * self.rows) != y1.div_euclid(16 * self.rows) {
            return None;
        }
        let mut left = sides.0.min(start);
        let mut right = sides.1.min(width - start - 320);
        let (x0, x1) = ((x - left) >> 3, (x + 319 + right) >> 3);

        // A stale tile cuts off its entire column and anything beyond it.
        // Even one pixel inside the original view disqualifies the frame.
        for by in (y0 >> 4)..=(y1 >> 4) {
            for bx in (x0 >> 4)..=(x1 >> 4) {
                let index = by.rem_euclid(self.rows) * self.columns + bx.rem_euclid(self.columns);
                let block = self.block(w, program, index)?;
                for row in y0.max(by * 16)..=y1.min(by * 16 + 15) {
                    for col in x0.max(bx * 16)..=x1.min(bx * 16 + 15) {
                        let at = ((row & 15) * 16 + (col & 15)) as usize;
                        if block[at] != plane_cell(v, n, col, row) {
                            let edge = col * 8 - x;
                            if edge <= -8 {
                                left = left.min(-edge - 8);
                            } else if edge >= 320 {
                                right = right.min(edge - 320);
                            } else {
                                return None;
                            }
                        }
                    }
                }
            }
        }
        Some((left, right))
    }

    // $8158–$8228 selects a block of 16 by 16 cells, the two flips or
    // one of two empty blocks of different priority.
    fn block(&self, w: &[u8], program: &[u8], index: i32) -> Option<[i32; 256]> {
        let entry = w.u16(self.map + index * 2);
        let mut cells = [(entry & 0x0800) << 4; 256];
        if entry & 0x0400 != 0 {
            let slot = BLOCKS + 4 * (entry & 255);
            if slot >= PICTURES {
                return None;
            }
            let at = w.address(slot);
            if !(0x6a000..=0x7fe00).contains(&at) || at & 0x1ff != 0 {
                return None;
            }
            let (h, v) = (entry & 0x0200 != 0, entry & 0x0100 != 0);
            let flips = (h as i32) << 11 | (v as i32) << 12;
            let mask = (h as i32) * 15 | (v as i32) * 240;
            for (i, cell) in cells.iter_mut().enumerate() {
                *cell = program.u16(at + 2 * (i as i32 ^ mask)) ^ flips;
            }
        }
        if entry & 0x8000 == 0 {
            return Some(cells);
        }

        // $82BE–$8386 takes one overlay or a list ending in $FFFF.
        let bytes = 2 * self.columns * self.rows;
        let first = w.u16(self.map + bytes + index * 2);
        if entry & 0x4000 == 0 {
            if first != 0xffff {
                overlay(w, first, &mut cells)?;
            }
            return Some(cells);
        }
        let list = self.map + 2 * bytes + first;
        for at in (list..self.end).step_by(2).take(64) {
            let item = w.u16(at);
            if item == 0xffff {
                return Some(cells);
            }
            overlay(w, item, &mut cells)?;
        }
        None
    }
}

fn overlay(w: &[u8], item: i32, cells: &mut [i32; 256]) -> Option<()> {
    let (x, y) = ((item >> 8) & 15, item >> 12);
    let address = w.address(PICTURES + 4 * (item & 255));
    if !(WORD + PICTURES..=WORD + 0x3fffe).contains(&address) || address & 1 != 0 {
        return None;
    }
    let at = address - WORD;
    let (width, height) = (w.u8(at), w.u8(at + 1));
    if width == 0 || height == 0 || x + width > 16 || y + height > 16 || at + 2 + width * height * 2 > 0x40000 {
        return None;
    }
    for row in 0..height {
        for col in 0..width {
            cells[((y + row) * 16 + x + col) as usize] = w.u16(at + 2 + 2 * (row * width + col));
        }
    }
    Some(())
}
