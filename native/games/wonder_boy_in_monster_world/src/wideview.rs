// SPDX-License-Identifier: GPL-3.0-only
//! Widescreen: in play the room goes on past the console's picture from its layers in work RAM, and the status bar goes
//! to the corners. Not on the title or in menus.
//!
//! The camera words lead the chip by a frame while the camera moves, so the position drawn comes from the chip's own
//! scroll, and the camera only says which plane-sized window it lies in.
//!
//! The game builds no sprites that lie outside its picture. Its sprite routine is run once more beside the console, with
//! the window it clips to opened wide, on the work RAM the game is about to build from. What that list has and the game's
//! own has not goes into the margins.

use crate::builds::{self, Build};
use crate::layer::{self, record, Which, CAMERA_ORIGIN};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use shared::figures::NOWHERE;
use shared::Bytes;
use std::rc::Rc;
use widescreen::{h_scroll, is_dark, nearest, plane_cell, Corners, Ends, Machine, Margins, Panel, Place, Round, Scene, Sprite, To, BLACK};

/// Lit frames in which the room must match before the picture grows.
const GROW_AFTER: i32 = 30;
/// Lines of the status bar, and the column where its left boxes end and its right ones begin.
const BAR: i32 = 64;
const SPLIT: i32 = 160;
/// Rows of the window while a strip with a message is under the bar.
const MESSAGE_ROWS: i32 = 11;

/// In work RAM, `moved` higher in the Japanese build: the sprite list, the number of sprites in it, the top of the window
/// the routine clips to, and the pair of sprites that hides others behind the status bar.
const LIST: i32 = 0x2800;
const COUNT: i32 = 0x8b30;
const WINDOW_TOP: i32 = 0x8b28;
const MASK_PAIR: usize = 0x8ae4;
/// Sprites drawn in the margins at most.
const MOST: usize = 96;
const STEPS: usize = 200_000;
/// The window the routine keeps sprites inside, as immediates of the US/Europe routine: right, top, bottom, left and how
/// many. The copy gets limits that no sprite passes.
const WINDOW: [(usize, &[u8], &[u8]); 5] = [
    (0x541a, &[0x01, 0x80], &[0xff, 0xff]),
    (0x5420, &[0x00, 0x80], &[0x00, 0x00]),
    (0x5426, &[0x01, 0x60], &[0xff, 0xff]),
    (0x5532, &[0x00, 0x80], &[0x00, 0x00]),
    (0x5433, &[0x40], &[0x7f]),
];

/// The cartridge with the sprite routine's window opened wide.
fn opened_wide(build: &Build, rom: &[u8]) -> Option<Rc<[u8]>> {
    // The main loop's call, a bsr.w.
    let back = build.sprites_done;
    if rom.u16(back - 4) != 0x6100 || back - 2 + rom.u16(back - 2) != build.sprites {
        return None;
    }
    let mut copy = rom.to_vec();
    let shift = build.sprites - builds::WESTERN.sprites;
    for (at, was, put) in WINDOW {
        let bytes = copy.get_mut((at as i32 + shift) as usize..)?.get_mut(..was.len())?;
        if bytes != was {
            return None;
        }
        bytes.copy_from_slice(put);
    }
    Some(copy.into())
}

/// One of the masking pair: attribute 0, one cell by four, at x 16 or 0.
fn is_mask(list: &[u8], at: i32) -> bool {
    list.u16(at + 4) == 0 && list.u8(at + 2) & 15 == 3 && [16, 0].contains(&list.u16(at + 6))
}

/// The sprites the game left out: the list built wide (`all`) is walked beside the game's own, and what `all` holds
/// between the game's entries was dropped. None when the two do not agree.
fn left_out(build: &Build, all: &[u8], own: &[u8]) -> Option<Vec<Sprite>> {
    let total = all.u8(COUNT + build.moved);
    let mine = own.u8(COUNT + build.moved);
    let top = own.u16(WINDOW_TOP + build.moved);
    let mut next = 0;
    let skip_masks = |next: &mut i32| {
        while *next < mine && is_mask(own, LIST + *next * 8) {
            *next += 1;
        }
    };
    let mut found = Vec::new();
    for n in 0..total {
        skip_masks(&mut next);
        let (at, to) = (LIST + n * 8, LIST + next * 8);
        let kept = next < mine
            && [0, 4, 6].iter().all(|&word| all.u16(at + word) == own.u16(to + word))
            && (all.u8(at + 2) ^ own.u8(to + 2)) & 15 == 0;
        if kept {
            next += 1;
            continue;
        }
        let (y, x, size) = (all.u16(at), all.u16(at + 6), all.u8(at + 2));
        let sprite = Sprite { x: all.s16(at + 6) - 128, y: all.s16(at) - 128, size: size & 15, attr: all.u16(at + 4), bank: false };
        // One the game would have kept is a disagreement.
        if x < 0x180 && x + sprite.width() > 0x80 && y < 0x160 && y + sprite.height() > top {
            return None;
        }
        if found.len() < MOST {
            found.push(sprite);
        }
    }
    skip_masks(&mut next);
    (next == mine || total >= 0x7f).then_some(found)
}

/// Lines the window covers from the top.
fn bar_lines(reg: &[u8]) -> i32 {
    if reg[18] & 0x80 != 0 {
        0
    } else {
        i32::from(reg[18] & 0x1f) * 8
    }
}

/// Whether the window stands in place of this cell of the console's picture.
fn is_window(reg: &[u8], x: i32, y: i32) -> bool {
    let row = i32::from(reg[18] & 0x1f) * 8;
    if if reg[18] & 0x80 != 0 { y * 8 >= row } else { y * 8 < row } {
        return true;
    }
    let column = i32::from(reg[17] & 0x1f) * 16;
    if reg[17] & 0x80 != 0 {
        x * 8 >= column
    } else {
        x * 8 < column
    }
}

/// Where a layer lies under the console's picture, when all its playfield lines share one scroll.
fn origin(build: &Build, m: &Machine, which: Which) -> Option<widescreen::Layer> {
    let plane = which as usize;
    let top = bar_lines(&m.vdp.reg);
    let scroll_x = h_scroll(m.vdp, plane, top);
    if (top + 1..224).any(|line| h_scroll(m.vdp, plane, line) != scroll_x) {
        return None;
    }
    let scroll_y = m.vdp.vsram[plane] as i32 & 0x3ff;
    let size = |bits: u8| [32, 64, 32, 128][usize::from(bits & 3)] * 8;
    let record = record(build, which);
    let x = m.ram.s16(record + 4) - CAMERA_ORIGIN;
    let y = m.ram.s16(record + 6) - CAMERA_ORIGIN - top;
    let x = nearest(x, -scroll_x, size(m.vdp.reg[16]));
    let y = nearest(y, scroll_y, size(m.vdp.reg[16] >> 4));
    Some(widescreen::Layer { x, y, scroll_x, scroll_y })
}

/// Whether a plane's playfield is what its layer says, cell for cell.
fn matches(build: &Build, m: &Machine, which: Which) -> bool {
    let Some(at) = origin(build, m, which) else { return false };
    let reg = &m.vdp.reg;
    let (columns, rows) = (if reg[12] & 1 != 0 { 40 } else { 32 }, if reg[1] & 8 != 0 { 30 } else { 28 });
    let first_column = (-at.scroll_x & 0x3ff) >> 3;
    let mut seen = false;
    for y in 0..rows {
        for x in 0..columns {
            if is_window(reg, x, y) {
                continue;
            }
            seen = true;
            let built = layer::entry(build, m.rom, m.ram, which, (at.x + x * 8) >> 3, (at.y + y * 8) >> 3);
            let shown = plane_cell(m.vdp, which as usize, first_column + x, (at.scroll_y >> 3) + y);
            if built != shown {
                return false;
            }
        }
    }
    seen
}

/// The room is loaded and it is what the playfield shows.
pub fn is_in_play(build: &Build, m: &Machine) -> bool {
    let reg = &m.vdp.reg;
    reg[12] & 6 == 0 && reg[11] & 4 == 0 && m.ram.u16(record(build, Which::Room) + 0x22) != 0 && matches(build, m, Which::Room)
}

#[derive(Default)]
pub struct Rooms {
    build: Option<&'static Build>,
    /// The cartridge the sprite routine is run on beside the console.
    wide_rom: Option<Rc<[u8]>>,
    on: bool,
    waited: i32,
    /// The far layer is what plane B shows, so it is drawn around the picture.
    far: bool,
    /// The window's rows before this frame, and whether it grew as the pause screen does.
    window_rows: i32,
    paused: bool,
    /// The wide list being built in this frame, and the one the game has finished.
    building: Option<Vec<u8>>,
    built: Option<Vec<u8>>,
    extras: Vec<Sprite>,
}

impl Scene for Rooms {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let build = self.build?;
        let reg = &m.vdp.reg;
        let width = if reg[12] & 1 != 0 { 320 } else { 256 };
        let height = if reg[1] & 8 != 0 { 240 } else { 224 };
        let wanted = round.asked.beyond(width, height);
        // During a room change the game blanks the display and rebuilds the planes one after the other.
        let lit = reg[1] & 0x40 != 0;
        if !(wanted && lit && is_in_play(build, m)) {
            self.on = false;
            // A blank fade is remembered, so that the new room is wide from its first frame.
            self.waited = if wanted && !lit && is_dark(m.vdp) { GROW_AFTER } else { 0 };
        } else if !self.on {
            self.waited += 1;
            if is_dark(m.vdp) || self.waited > GROW_AFTER {
                (self.on, self.waited) = (true, 0);
            }
        }
        // A list built in the frame just run reaches the chip at the next vertical blank: drawn with this frame.
        if let Some(all) = self.built.take() {
            self.extras = left_out(build, &all, m.ram).unwrap_or_default();
        }
        if !self.on {
            self.extras.clear();
            self.paused = false;
            self.window_rows = 0;
            round.extras.clear();
            return None;
        }
        round.extras.clone_from(&self.extras);

        for (at, which) in round.layers.iter_mut().zip([Which::Room, Which::Far]) {
            if let Some(place) = origin(build, m, which).or_else(|| origin(build, m, Which::Room)) {
                *at = place;
            }
        }
        self.far = matches(build, m, Which::Far);

        // Paused, the window grows under the bar and the menu joins its boxes: Start slides it one row of cells a frame,
        // or at a boss jumps to 10 rows. The whole window then stays in the middle. A message strip jumps from 8 to 11
        // rows and back: the bar stays in the corners and the strip's lines in the middle.
        let rows = if reg[17] == 0 && (8..0x80).contains(&reg[18]) { i32::from(reg[18] & 0x1f) } else { 0 };
        if rows <= BAR >> 3 {
            self.paused = false;
        } else if rows != MESSAGE_ROWS || rows == self.window_rows + 1 {
            self.paused = true;
        }
        self.window_rows = rows;
        let middle = !round.asked.displays_at_edges || self.paused;
        round.panel = if middle {
            (rows > 0).then_some(Panel { lines: rows * 8, bottom: false, to: To::Middle })
        } else {
            (rows >= BAR >> 3).then(|| {
                let corners = Corners { split: SPLIT, below: rows * 8 - BAR, blank: 0, ends: Ends::None };
                Panel { lines: BAR, bottom: false, to: To::Corners(corners) }
            })
        };
        Some(round.asked.centred(width, height))
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        round.sprites = [Place::Game; 80];
        // With the bar in the corners, the pair that hides sprites behind it would cut them out of the picture's top.
        if round.panel.is_some_and(|panel| panel.to != To::Middle) {
            let table = i32::from(m.vdp.reg[5] & 0x7f) << 9;
            let mut index = 0;
            for _ in 0..64 {
                let at = table + index * 8;
                if is_mask(&m.vdp.vram, at) {
                    round.sprites[index as usize] = NOWHERE;
                }
                index = m.vdp.vram[..].u8(at + 3) & 0x7f;
                if index == 0 || index >= 64 {
                    break;
                }
            }
        }
        self.on
    }

    fn cells(&mut self, m: &Machine, _round: &Round, plane: usize, x: i32, y: i32, row: &mut [i32]) {
        let Some(build) = self.build else { return };
        let which = if plane == 0 { Which::Room } else { Which::Far };
        if which == Which::Far && !self.far {
            return;
        }
        (x..).zip(row).for_each(|(x, cell)| *cell = layer::entry(build, m.rom, m.ram, which, x, y));
    }

    fn cover(&mut self, m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let Some(build) = self.build else { return };
        for (x, cell) in (x..).zip(row) {
            if layer::outside(build, m.ram, x, y) {
                *cell = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        *self = Rooms::default();
        self.build = builds::of(mem.rom());
        let Some(build) = self.build else { return };
        self.wide_rom = opened_wide(build, mem.rom());
        if self.wide_rom.is_some() {
            watches.code(build.sprites as u32);
            watches.code(build.sprites_done as u32);
        }
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        let (Some(build), Some(rom)) = (self.build, &self.wide_rom) else { return };
        if cpu.pc == build.sprites as u32 {
            self.building = self.on.then(|| {
                let mut ram = board.mem.ram.to_vec();
                let pair = MASK_PAIR + build.moved as usize;
                ram[pair..pair + 2].fill(0);
                shared::scratch::run(rom, ram, build.sprites as u32, 0, STEPS)
            }).flatten();
        } else if cpu.pc == build.sprites_done as u32 {
            self.built = self.building.take();
        }
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            // A restored message strip must not inherit a pause or a growing menu from the previous picture.
            self.paused = false;
            self.window_rows = 0;
            (self.building, self.built) = (None, None);
            self.extras.clear();
        }
    }
}
