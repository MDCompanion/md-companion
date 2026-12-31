// SPDX-License-Identifier: GPL-3.0-only
//! The wider picture of a level, both layers from the level's own map and the things the game leaves out beside them.
//! Black past the level's ends and beside the mixing screen.

use crate::map::{Map, A, B};
use crate::sprites::Far;
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use shared::Bytes;
use widescreen::{Change, Layer, Machine, Margins, Round, Scene, BLACK};

const WIDTH: i32 = 320;
const HEIGHT: i32 = 224;
/// Set while the mixing screen is up ($BB492): the level comes back afterwards, so the picture keeps its size.
const MIXING: i32 = 0xbf56;
/// So many compared cells may differ from the map.
const DIFFERENT: i32 = 24;

/// The position nearest to `by` that agrees with `value` on a ring of `size`.
fn near(value: i32, by: i32, size: i32) -> i32 {
    by + (((value - by + size / 2) & (size - 1)) - size / 2)
}

pub struct Stage {
    maps: [Map; 2],
    far: Far,
    size: Change,
    /// The last frame was the one before this; not so after switching on or loading.
    steady: bool,
}

impl Default for Stage {
    fn default() -> Stage {
        Stage { maps: [Map::new(&A, false), Map::new(&B, true)], far: Far::default(), size: Change::default(), steady: false }
    }
}

impl Stage {
    /// The chip shows the level: plane A holds the map's cells on one line in eight. Some stages scroll the far layer
    /// line by line.
    fn matches(&mut self, m: &Machine) -> bool {
        let reg = &m.vdp.reg;
        if (reg[12] & 0x81) != 0x81 || reg[2] != 0x30 || reg[4] != 7 || !(self.maps[0].read(m) && self.maps[1].read(m)) {
            return false;
        }
        let vram = &m.vdp.vram[..];
        let front = &self.maps[0];
        let down = i32::from(m.vdp.vsram[0]);
        let y0 = near(down - front.turn_y, front.y, 256);
        let mut bad = 0;
        for line in (4..HEIGHT).step_by(8) {
            let row = if reg[11] & 3 == 0 {
                0
            } else if reg[11] & 1 != 0 {
                line
            } else {
                line & !7
            };
            let h = vram.u16(0xfc00 + row * 4);
            let x0 = near(-h - front.turn_x, front.x, 512);
            for x in (4..WIDTH).step_by(8) {
                let shown = vram.u16(0xc000 + (((down + line) >> 3) & 31) * 128 + (((x - h) >> 3) & 63) * 2);
                if shown != front.entry(m, (x0 + x) >> 3, (y0 + line) >> 3) {
                    bad += 1;
                    if bad > DIFFERENT {
                        return false;
                    }
                }
            }
        }
        true
    }
}

impl Scene for Stage {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        if !round.asked.beyond(WIDTH, HEIGHT) {
            return None;
        }
        // Between scenes the game leaves the screen on and turns every colour black.
        let dark = m.vdp.reg[1] & 0x40 == 0 || m.vdp.cram.iter().all(|c| c & 0x0eee == 0);
        let wide = self.matches(m) || (m.ram.u8(MIXING) != 0 && self.size.on);
        // A loaded state may begin in the middle of a stage.
        let jumped = !std::mem::replace(&mut self.steady, true);
        let margins = self.size.step(wide, dark, jumped).then(|| round.asked.centred(WIDTH, HEIGHT));
        (self.far.left, self.far.right) = margins.map_or((0, 0), |m| (m.left, m.right));
        margins
    }

    /// The mixing screen is the window plane, over the whole picture ($BB95E): black beside it.
    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        round.parked = Some(0);
        round.panel = None;
        round.extras.clone_from(&self.far.sent);
        if m.vdp.reg[18] == 0x80 || !self.matches(m) {
            return false;
        }
        for (layer, map) in round.layers.iter_mut().zip(&self.maps) {
            let (scroll_x, scroll_y) = (-(map.x + map.turn_x) & 0x3ff, (map.y + map.turn_y) & 0x3ff);
            *layer = Layer { x: map.x, y: map.y, scroll_x, scroll_y };
        }
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        for (x, cell) in (x..).zip(row) {
            *cell = self.maps[layer].entry(m, x, y);
        }
    }

    /// Black past the ends of the level.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let front = &self.maps[0];
        for (x, cell) in (x..).zip(row) {
            if x < 0 || y < 0 || x >= front.width * 4 || y >= front.height * 4 {
                *cell = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        self.far.forget();
        self.far.watch(mem.rom(), watches);
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.far.reached(cpu, board);
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            // Clear both lists now. The game can build and send a fresh list on frames
            // that run before the next drawn frame calls before_frame.
            self.far.forget();
            self.steady = false;
        }
    }
}
