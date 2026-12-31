// SPDX-License-Identifier: GPL-3.0-only
//! More of the level on all four sides: the ground and the scenery behind it from the game's own two maps, and everything
//! the game leaves out because its own picture has no room for it. The picture stops where the room does. The status bar,
//! one torn strip of parchment, is parted into the two top corners, each part with a rolled end of its own.

use crate::level::*;
use crate::sprites::{Sprites, BEGINS, ONE, SENT};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use widescreen::{
    before, is_dark, plane_cell, Caps, Change, Corners, Ends, Layer, Machine, Margins, Panel, Round, Scene, To, BLACK,
};

pub(crate) const WIDTH: i32 = 256;
pub(crate) const LINES: i32 = 224;
/// The status bar, and where it parts: between the flying gauge and the lives.
pub(crate) const BAR: i32 = 40;
const SPLIT: i32 = 168;
/// A roll's columns, the lines it goes down to, the parchment's border at that end, and some of its columns with no words
/// on them.
const ROLL: usize = 28;
const ROLL_LINES: usize = 12;
const BORDER: usize = 15;
const PLAIN: i32 = 74;
const PLAIN_COLUMNS: usize = 6;
/// The picture is ready and waits for the interrupt ($E0A).
const WAITS: u32 = 0xe0a;
/// Cells of plane A on the picture that may differ from the map.
const DIFFERENT: i32 = 24;

/// The closing end of a part of the bar: the strip's own roll above, its border and plain parchment under it. Each column
/// says which of the bar's to copy, line by line; the last number serves all lines below.
const fn end(right: bool) -> [[i32; ROLL_LINES + 1]; ROLL] {
    let mut columns = [[0; ROLL_LINES + 1]; ROLL];
    let mut k = 0;
    while k < ROLL {
        let roll = if right { WIDTH - (ROLL - k) as i32 } else { k as i32 };
        let border = if right { k >= ROLL - BORDER } else { k < BORDER };
        columns[k] = [roll; ROLL_LINES + 1];
        columns[k][ROLL_LINES] = if border { roll } else { PLAIN + (k % PLAIN_COLUMNS) as i32 };
        k += 1;
    }
    columns
}

const fn each(columns: &'static [[i32; ROLL_LINES + 1]; ROLL]) -> [&'static [i32]; ROLL] {
    let mut each: [&[i32]; ROLL] = [&[]; ROLL];
    let mut k = 0;
    while k < ROLL {
        each[k] = &columns[k];
        k += 1;
    }
    each
}

static LEFT_END: [[i32; ROLL_LINES + 1]; ROLL] = end(true);
static RIGHT_END: [[i32; ROLL_LINES + 1]; ROLL] = end(false);
static CAPS: Caps = Caps { left: &each(&LEFT_END), right: &each(&RIGHT_END), cover: 0 };
const PARTED: Corners = Corners { split: SPLIT, below: 0, blank: 0, ends: Ends::Caps(&CAPS) };

#[derive(Default)]
pub struct Level {
    sprites: Sprites,
    size_of_picture: Change,
    part: Part,
    /// Where each map stands in pixels, and the height the chip has for it.
    at: [[i32; 3]; 2],
    margins: Margins,
    /// The next picture is ready in work memory.
    waits: bool,
    jumped: bool,
    known: bool,
}

/// Plane B's own entry where the level draws nothing behind.
fn cell(m: &Machine, layer: usize, x: i32, y: i32) -> i32 {
    if layer == 1 && m.ram[NOTHING_BEHIND as usize] != 0 { plane_cell(m.vdp, 1, x, y) } else { level_cell(m.ram, layer, x, y) }
}

/// Whether plane A holds the map where the picture sent last has it.
fn matches(m: &Machine, [x, y, _]: [i32; 3]) -> bool {
    if m.vdp.reg[11] & 7 != 0 {
        return false;
    }
    let across = widescreen::h_scroll(m.vdp, 0, 0);
    let down = widescreen::v_scroll(m.vdp, 0);
    let mut differed = 0;
    for cy in (y + 7) >> 3..(y + LINES) >> 3 {
        for cx in (x + 7) >> 3..(x + WIDTH) >> 3 {
            let shown = plane_cell(m.vdp, 0, (cx * 8 - x - across) >> 3, (cy * 8 - y + down) >> 3);
            differed += i32::from(shown != level_cell(m.ram, 0, cx, cy));
        }
    }
    differed <= DIFFERENT
}

impl Scene for Level {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        if !self.known {
            return None;
        }
        let dark = is_dark(m.vdp);
        // A loaded state may begin in the middle of a level.
        let jumped = std::mem::take(&mut self.jumped);
        if jumped {
            self.sprites.forget(m.ram);
        }
        let part = room(m.ram);
        self.part = part.unwrap_or(self.part);
        let mut fits = false;
        if part.is_some() && chip_ready(m.vdp) {
            // What the planes hold belongs to the picture sent last.
            if jumped || dark {
                self.at = places(m.ram);
            }
            fits = matches(m, self.at[0]);
        }
        self.margins = Margins::default();
        if !self.size_of_picture.step(fits, dark, jumped) || !round.asked.beyond(WIDTH, LINES) {
            return None;
        }
        let Part { left, right, top, bottom } = self.part;
        let wider = (round.asked.width - WIDTH).max(0);
        let higher = (round.asked.height - LINES).max(0);
        let now = if self.waits { places(m.ram) } else { self.at };
        let mut before_it = before(WIDTH, wider, right - left, now[0][0] - left);
        // The bar parts only where there is something on both sides: one column at least.
        if wider > 1 {
            before_it = before_it.clamp(1, wider - 1);
        }
        let above = before(LINES, higher, bottom - top, now[0][1] - top);
        self.margins = Margins { left: before_it, right: wider - before_it, top: above, bottom: higher - above };
        Some(self.margins)
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        self.waits = false;
        if room(m.ram).is_none() {
            return false;
        }
        self.at = places(m.ram);
        round.layers = self.at.map(|[x, y, high]| Layer { x, y, scroll_x: -x & 0x3ff, scroll_y: high & 0x3ff });
        // The bar stays whole in the middle where the picture has no room for both halves and their ends.
        let apart = round.asked.displays_at_edges && WIDTH + self.margins.left + self.margins.right >= WIDTH + 4 * ROLL as i32;
        round.panel = Some(Panel { lines: BAR, bottom: false, to: if apart { To::Corners(PARTED) } else { To::Middle } });
        self.sprites.show(m.rom, m.ram, self.margins, &mut round.bank, &mut round.extras);
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        for (x, entry) in (x..).zip(row) {
            *entry = cell(m, layer, x, y);
        }
    }

    /// Black past the ends of the room.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let Part { left, right, top, bottom } = self.part;
        for (_, cover) in (x..).zip(row).filter(|(x, _)| !(top..bottom).contains(&(y * 8)) || !(left..right).contains(&(x * 8))) {
            *cover = BLACK;
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        *self = Level { known: same_code(mem.rom()), ..Level::default() };
        if self.known {
            for at in [WAITS, BEGINS, ONE, SENT] {
                watches.code(at);
            }
        }
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        let ram = &board.mem.ram[..];
        match cpu.pc {
            WAITS => self.waits = true,
            BEGINS => self.sprites.begins(),
            ONE => self.sprites.take(cpu, board.mem.rom(), ram),
            _ => self.sprites.sent(ram),
        }
    }

    fn keep(&mut self, s: &mut Stream) {
        self.jumped |= s.reading();
    }
}
