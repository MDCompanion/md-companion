// SPDX-License-Identifier: GPL-3.0-only
//! Fantastic Dizzy's widescreen: in play, the area to the left and right of the console's picture. The title, the story
//! card, the menu of the challenges and area 44, whose layout is not known, keep the console's size.
//!
//! Plane A is read from the tables in work RAM that the game's own column routine ($EB0) reads: the layout at $FF0100, and
//! the cells at $FF0B00. All tiles they name are in video memory while the area runs. Plane B is one picture that repeats
//! every 32 cells and scrolls half as fast. An area is no higher than the console's picture, so there is black above it
//! and below.
//!
//! Under the area's 192 lines is a strip with score, items and lives. It is widened to the whole picture. Where the screen
//! shows fewer lines than the console has, those at the area's top are cut off and never the ground or the strip.

use crate::actors::{Actors, PASS};
use crate::area::{self, AREA, CAMERA_X, IN_PLAY, LOADED_WIDTH, ROWS, TILES_HIGH};
use crate::game::FAR_OBJECTS;
use crate::pickups::{is_left_out, pickups, placed, sprite, Pickup};
use crate::things;
use crate::told;
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{h_scroll, is_dark, nearest, plane_cell, plane_row, v_scroll, Layer, Line, Machine, Margins, Round, Scene, BLACK};

const SCREEN_WIDTH: i32 = 320;
const SCREEN_HEIGHT: i32 = 224;
const LAYOUT: i32 = 0x0100;
const CELLS: i32 = 0x0b00;
const UNKNOWN_AREA: i32 = 44;
/// Frames after which the picture changes its size on a lit screen, either way.
const SETTLE: i32 = 60;

/// The strip's columns: up to 104 the frame with the score, from 232 on the one with the lives. Between them lie the items,
/// which stay in the middle. The 8 columns before 104 are the wood that fills the rest.
const SCORE: usize = 104;
const LIVES: usize = 232;
const WOOD: usize = 8;

#[derive(Default)]
pub struct Area {
    on: bool,
    waited: i32,
    /// The console shows an area whose tables are loaded.
    good: bool,
    /// The area's width in tiles.
    width: i32,
    /// Both halves of plane B are the same picture. Otherwise it is left out around the console's.
    far_repeats: bool,
    actors: Option<Actors>,
    /// The stars and fruit of the area with this number.
    pickups: (i32, Vec<Pickup>),
    /// The far objects are wanted.
    far: bool,
}

/// The tables are those of the area in play, and the chip is set as in play.
fn is_loaded(m: &Machine) -> bool {
    let reg = &m.vdp.reg;
    m.ram.u8(IN_PLAY) == 1
        && area::loaded(m.rom, m.ram).is_some_and(|(area, _)| area != UNKNOWN_AREA)
        && reg[11] & 7 == 0
        && reg[12] & 0x81 == 0x81
        && reg[16] & 0x33 == 1
}

impl Area {
    fn entry(&self, ram: &[u8], x: i32, y: i32) -> i32 {
        if !(0..self.width).contains(&x) || !(0..TILES_HIGH).contains(&y) {
            return 0;
        }
        let cell = ram.u8(LAYOUT + (x >> 2) * ROWS + (y >> 2));
        ram.u16(CELLS + cell * 32 + ((x & 3) * 4 + (y & 3)) * 2)
    }

    /// Whether plane A shows the area wherever the console's picture has whole tiles, with that picture's corner at `x`, `y`.
    fn shows(&self, m: &Machine, [x, y]: [i32; 2]) -> bool {
        let scroll = [h_scroll(m.vdp, 0, 0), v_scroll(m.vdp, 0)];
        let (left, top) = (-(x + scroll[0]) >> 3, (scroll[1] - y) >> 3);
        ((y + 7) >> 3..(y + SCREEN_HEIGHT) >> 3).all(|row| {
            ((x + 7) >> 3..(x + SCREEN_WIDTH) >> 3).all(|column| plane_cell(m.vdp, 0, column + left, row + top) == self.entry(m.ram, column, row))
        })
    }

    fn layers(&mut self, m: &Machine) -> [Layer; 2] {
        self.width = m.ram.u16(LOADED_WIDTH) * 4;
        let [a, b] = [0, 1].map(|plane| (h_scroll(m.vdp, plane, 0), v_scroll(m.vdp, plane)));
        self.far_repeats = repeats(m.vdp);
        [
            Layer { x: nearest(m.ram.u16(CAMERA_X) + 1, -a.0, 512), y: a.1 & 0xff, scroll_x: a.0, scroll_y: a.1 },
            Layer { x: -b.0 & 511, y: b.1 & 0xff, scroll_x: b.0, scroll_y: b.1 },
        ]
    }

    /// What the game leaves out of its sprite list: stars and fruit, the objects that lie about, and what moves.
    fn far_objects(&mut self, m: &Machine, round: &mut Round) {
        let (area, camera) = (m.ram.u16(AREA), m.ram.u16(CAMERA_X));
        if self.pickups.0 != area {
            self.pickups = (area, pickups(m.rom, area));
        }
        round.extras.extend(self.pickups.1.iter().filter(|p| is_left_out(p, camera)).filter_map(|p| placed(m.ram, p, camera)));
        let lying = things::lying(m.ram, area).filter(|t| !(-15..SCREEN_WIDTH).contains(&(t.x - camera)));
        round.extras.extend(lying.filter_map(|t| sprite(m.ram, things::picture(m.ram, t.index), t.x - camera, t.y)));
        if let Some(actors) = &mut self.actors {
            round.extras.extend(actors.take(m.ram));
        }
    }
}

fn repeats(vdp: &Vdp) -> bool {
    let mut row = [0; 64];
    (0..TILES_HIGH).all(|y| {
        plane_row(vdp, 1, 0, y, &mut row);
        row[..32] == row[32..]
    })
}

impl Scene for Area {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let want = round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT);
        self.good = want && is_loaded(m);
        if self.good {
            round.layers = self.layers(m);
            let [Layer { x, y, .. }, _] = round.layers;
            self.good = self.shows(m, [x, y]);
        }
        self.waited = if self.good == self.on { 0 } else { self.waited + 1 };
        if !want || self.good != self.on && (is_dark(m.vdp) || self.waited > SETTLE) {
            (self.on, self.waited) = (self.good, 0);
        }
        round.extras.clear();
        self.far = self.good && m.rom.u32(FAR_OBJECTS as i32) != 0;
        if let Some(actors) = self.actors.as_mut().filter(|_| !self.far) {
            actors.discard();
        }
        if !self.on {
            return None;
        }
        if self.far {
            self.far_objects(m, round);
        }
        let mut margins = round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT);
        if round.asked.seen_height < SCREEN_HEIGHT {
            (margins.top, margins.bottom) = (0, SCREEN_HEIGHT - round.asked.seen_height);
        }
        Some(margins)
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        self.on && self.good && !is_dark(m.vdp) && self.shows(m, [round.at[0].x, round.at[0].y])
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if layer == 0 {
            (x..).zip(row).for_each(|(x, cell)| *cell = self.entry(m.ram, x, y));
        } else if self.far_repeats && (0..TILES_HIGH).contains(&y) {
            plane_row(m.vdp, 1, x, y, row);
        }
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        for (x, cell) in (x..).zip(row) {
            if !(0..self.width).contains(&x) || !(0..TILES_HIGH).contains(&y) {
                *cell = BLACK;
            }
        }
    }

    fn lines(&self, _m: &Machine) -> Option<u64> {
        Some(0)
    }

    /// The strip across the whole picture.
    fn line(&mut self, m: &Machine, round: &Round, y: i32, line: &mut Line) {
        if y < area::HEIGHT || !round.asked.displays_at_edges || m.vdp.reg[18] != 0x98 {
            return;
        }
        let dots = &mut *line.dots;
        let (left, whole) = (round.margins.left as usize, dots.len());
        let lives = whole - (SCREEN_WIDTH as usize - LIVES);
        dots.copy_within(left..left + SCORE, 0);
        dots.copy_within(left + LIVES..left + SCREEN_WIDTH as usize, lives);
        for x in SCORE..left + SCORE {
            dots[x] = dots[SCORE - WOOD + x % WOOD];
        }
        // The frame of the lives begins with a black box, so the score's wood goes here too, mirrored.
        for x in left + LIVES..lives {
            dots[x] = dots[SCORE - 1 - (x - left - LIVES) % WOOD];
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        *self = Area { actors: Actors::new(mem.rom()), pickups: (-1, Vec::new()), ..Area::default() };
        if self.actors.is_some() {
            watches.code(PASS);
        }
        told::power_on(watches);
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        if cpu.pc != PASS {
            told::reached(cpu, &board.mem.ram[..]);
        } else if let Some(actors) = self.actors.as_mut().filter(|_| self.far) {
            actors.draw(cpu, &board.mem.ram);
        }
    }

    fn keep(&mut self, s: &mut Stream) {
        // Rewinding can leave the camera in the same place while creatures have moved.
        if let Some(actors) = self.actors.as_mut().filter(|_| s.reading()) {
            actors.discard();
        }
    }
}
