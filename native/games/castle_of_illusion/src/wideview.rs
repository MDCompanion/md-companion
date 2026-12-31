// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen of Castle of Illusion: in stages that scroll, both planes drawn past the console's picture from the
//! level's map in work RAM. Everything else keeps the console's size: the title, the castle's hall, rooms of one screen, the
//! picture that folds in Toyland.
//!
//! Each plane has a record, plane A's at $FFFA80 and plane B's at $FFFAC0, read by the routine at $F872 that writes the
//! planes: +$00 camera y, +$04 camera x; +$08 the map (a byte for each block of 16 by 16 pixels), +$0E its width in blocks;
//! +$10 the blocks (four name-table words each); +$20 to +$26 the camera's least y and x, then its greatest y and x.
//!
//! The status bar is the window from line 192 on. At 50 Hz the game asks for the taller picture ($0384), with 16 empty lines
//! of the same window under the bar.
//!
//! Ten rooms scroll line by line, and there the game sets the scroll of the lines above the status bar only ($F80A, $F818).
//! Nothing under them has a true place: the extra height all goes above the picture, and what is beside and under the bar is
//! black.
//!
//! The tree that ends Stage 1 is fought in a room 512 pixels wide with the camera held 160 in: bit 15 of the start x in its
//! record ($E9DC) makes that the camera's least x ($EEC4). The forest goes on in the map before that, so it is shown.

use crate::pieces::{pieces, Reach};
use crate::waiting::Waiting;
use mdengine::game::Watches;
use mdengine::genesis::Mem;
use mdengine::state::Stream;
use shared::Bytes;
use widescreen::{
    h_scroll, is_dark, mirrored, nearest, plane_cell, plane_row, v_scroll, Bar, Grow, Layer, Line, Machine, Margins, Panel, Place, Round,
    Scene, Sprite, To, BLACK,
};

const SCREEN_WIDTH: i32 = 320;
const SCREEN_HEIGHT: i32 = 224;
/// The lines above the status bar.
pub const FIELD_LINES: i32 = 192;
/// Cells above the bar that may differ from the map.
const DIFFERENT: usize = 24;

const RECORDS: [i32; 2] = [0xfa80, 0xfac0];
pub const CAMERA_Y: i32 = RECORDS[0];
pub const CAMERA_X: i32 = RECORDS[0] + 4;
/// What the game does: 12 sets up a room, 14 plays, 16 folds the picture in Toyland.
pub const PHASE: i32 = 0xf300;
pub const PLAYED: i32 = 14;
const FOLDS: i32 = 16;
pub const ROOM: i32 = 0xff42;
/// Not 0 while plane A is written upside down, in Toyland's room 7.
pub const UPSIDE_DOWN: i32 = 0x9801;
/// Bit 0: the far picture fills one plane of 64 by 64 cells, and is not written anew ($F7B4).
const FAR_STILL: i32 = 0x9800;
/// Not 0 when the game has finished a picture; otherwise the chip keeps the last one, sprites and all.
const FINISHED: i32 = 0xf400;
/// Rooms whose map ends, under the lowest line the console shows, in rows that are not scenery: Toyland's march, the canal
/// of the Storm and the last room of the clock.
const FILLED_ROOMS: [i32; 3] = [7, 11, 26];
/// Sprites placed left of this (the chip counts from 128) hide others, and are not to be seen themselves.
const HIDDEN_LEFT_OF: i32 = 0x60;
const NOWHERE: Place = Place::Round(Sprite { x: 0, y: 0x4000, size: 0, attr: 0, bank: false });
/// Columns left out where the mirrored scenery of the first forest begins, so that the tree there is not doubled.
const APART: i32 = 2;
const FIRST_FOREST: i32 = 1;
/// Tiles of the bank for sprites cut at the milk.
const CUT_TILES: i32 = 1024;

/// POWER, TRIES, ITEMS and SCORE.
static BAR: Bar = Bar {
    lines: 32,
    border: 5,
    repeat: 16,
    pieces: &[[16, 64, 17, 58], [96, 152, 96, 152], [168, 232, 168, 226], [240, 304, 241, 304]],
};

/// Where a plane's camera can go.
#[derive(Clone, Copy)]
pub struct Bounds {
    pub min_x: i32,
    pub max_x: i32,
    pub min_y: i32,
    pub max_y: i32,
}

pub fn bounds(ram: &[u8], layer: usize) -> Bounds {
    let at = RECORDS[layer];
    Bounds { min_y: ram.s16(at + 0x20), min_x: ram.s16(at + 0x22), max_y: ram.s16(at + 0x24), max_x: ram.s16(at + 0x26) }
}

fn map_width(ram: &[u8], layer: usize) -> i32 {
    ram.u16(RECORDS[layer] + 0x0e)
}

/// The room of the fight with the tree. The room's number can move on before the picture does.
fn tree_fight(ram: &[u8]) -> bool {
    let b = bounds(ram, 0);
    b.min_x == 160 && b.max_x == 192 && map_width(ram, 0) == 32
}

/// Extra columns left of the console's picture in the tree's room: the forest before the held camera, and half of what is
/// wider than the room. They do not follow the camera, or the shaking of the ground would be lost; only below 160 they do,
/// where a shake would show what is past the map.
fn tree_left(spare: i32, camera: i32) -> i32 {
    spare.min(((SCREEN_WIDTH + spare - 512).max(0) >> 1) + camera.min(160))
}

/// The first pixel across of plane A's map that may be shown.
fn first_shown(ram: &[u8]) -> i32 {
    if tree_fight(ram) { 0 } else { bounds(ram, 0).min_x }
}

/// Whether a plane's record describes a map in work RAM; for plane A one that scrolls across.
pub fn has_map(ram: &[u8], layer: usize) -> bool {
    let at = RECORDS[layer];
    let width = map_width(ram, layer);
    let b = bounds(ram, layer);
    ram.u8(at + 9) == 0xff
        && ram.u8(at + 0x11) == 0xff
        && (1..=512).contains(&width)
        && b.min_x >= 0
        && b.min_y >= 0
        && b.max_x >= b.min_x
        && b.max_y >= b.min_y
        && b.max_y < 0x4000
        && (layer == 1 || b.max_x > b.min_x && b.max_x + SCREEN_WIDTH <= width * 16 + 16)
}

/// The name-table word of a cell of a plane's map, 0 outside it. The far plane repeats across.
pub fn map_entry(ram: &[u8], layer: usize, x: i32, y: i32) -> i32 {
    let at = RECORDS[layer];
    let repeats = layer == 1 && ram.u8(FAR_STILL) & 1 != 0;
    let width = if repeats { 32 } else { map_width(ram, layer) };
    let turned = layer == 0 && ram.u8(UPSIDE_DOWN) != 0;
    let y = if turned { (FIELD_LINES >> 3) - 1 - y } else { y };
    let (mut column, mut row) = (x >> 1, y >> 1);
    if width == 0 {
        return 0;
    }
    if layer == 1 {
        column = column.rem_euclid(width);
        if repeats {
            row &= 31;
        }
    } else {
        let b = bounds(ram, 0);
        let shown = (first_shown(ram) >> 3..(b.max_x + SCREEN_WIDTH) >> 3).contains(&x)
            && (b.min_y >> 3..(b.max_y + SCREEN_HEIGHT) >> 3).contains(&y);
        if !shown || !(0..width).contains(&column) {
            return 0;
        }
    }
    if row < 0 {
        return 0;
    }
    let block = ram.u8((ram.address(at + 8).wrapping_add(row * width + column)) & 0xffff);
    let entry = ram.u16((ram.address(at + 0x10).wrapping_add(block * 8 + (y & 1) * 4 + (x & 1) * 2)) & 0xffff);
    entry ^ if turned { 0x1000 } else { 0 }
}

/// A stage that scrolls is played, with the status bar, and the game has a map of it.
pub fn in_play(m: &Machine) -> bool {
    let reg = &m.vdp.reg;
    let phase = m.ram.u16(PHASE);
    phase != FOLDS
        && (m.ram.u8(UPSIDE_DOWN) == 0 || m.ram.u16(ROOM) == 7 && phase == PLAYED)
        && reg[12] & 0x81 == 0x81
        && reg[16] & 0x33 == 0x11
        && reg[11] & 4 == 0
        && reg[18] == 0x98
        && has_map(m.ram, 0)
}

/// The place of a plane's map at the top-left of the console's picture: the camera, put on the chip's scroll.
fn shown(m: &Machine, layer: usize, line: i32) -> (i32, i32) {
    let at = RECORDS[layer];
    (nearest(m.ram.s16(at + 4), -h_scroll(m.vdp, layer, line), 512), nearest(m.ram.s16(at), v_scroll(m.vdp, layer), 512))
}

/// Whether plane A shows its map above the status bar.
fn agrees(m: &Machine) -> bool {
    let (_, y0) = shown(m, 0, 0);
    let (mut bad, mut drawn) = (0, false);
    let mut plane = [0; 40];
    for y in (y0 + 7) >> 3..(y0 + FIELD_LINES) >> 3 {
        let line = y * 8 - y0;
        if h_scroll(m.vdp, 0, line) != h_scroll(m.vdp, 0, line + 7) {
            continue;
        }
        let (x0, _) = shown(m, 0, line);
        let (first, end) = ((x0 + 7) >> 3, (x0 + SCREEN_WIDTH) >> 3);
        let row = &mut plane[..(end - first) as usize];
        plane_row(m.vdp, 0, first, y, row);
        drawn |= row.iter().any(|&entry| entry != 0);
        bad += (first..).zip(row).filter(|(x, entry)| **entry != map_entry(m.ram, 0, *x, y)).count();
        if bad > DIFFERENT {
            return false;
        }
    }
    drawn
}

fn map_shown(m: &Machine) -> bool {
    in_play(m) && agrees(m)
}

/// Whether the chip scrolls line by line.
fn by_lines(m: &Machine) -> bool {
    m.vdp.reg[11] & 3 != 0
}

#[derive(Default)]
pub struct Level {
    wide: Grow,
    /// The picture folded a moment ago.
    folded: bool,
    waiting: Waiting,
    /// The last completed sprite list no longer belongs to this moment.
    loaded: bool,
    /// The cells of plane A's map that may be shown: columns, then rows.
    columns: (i32, i32),
    rows: (i32, i32),
    far_from_map: bool,
}

impl Level {
    /// The first lines of a sprite, with nothing under them, as tiles of the bank.
    fn cut(m: &Machine, round: &mut Round, used: &mut i32, s: Sprite, lines: i32) -> Sprite {
        let high = s.height();
        let cells = s.width() / 8 * high / 8;
        if *used + cells > CUT_TILES {
            return s;
        }
        let first = std::mem::replace(used, *used + cells);
        let tiles = round.bank.tiles_mut();
        for (t, y) in (0..cells).flat_map(|t| (0..8).map(move |y| (t, y))) {
            let down = t * 8 % high + y;
            let line = if s.attr & 0x1000 != 0 { high - 1 - down } else { down };
            let from = ((s.attr + t) & 0x7ff) * 32 + y * 4;
            let to = &mut tiles[((first + t) * 32 + y * 4) as usize..][..4];
            if line < lines {
                to.copy_from_slice(&m.vdp.vram[from as usize..][..4]);
            } else {
                to.fill(0);
            }
        }
        Sprite { attr: s.attr & 0xf800 | first, bank: true, ..s }
    }

    fn place(&mut self, m: &Machine, round: &mut Round) {
        let table = (m.vdp.reg[5] as i32 & 0x7e) << 9;
        for (n, place) in (0..).zip(&mut round.sprites) {
            let hidden = m.vdp.vram[..].u16(table + n * 8 + 6) & 0x1ff < HIDDEN_LEFT_OF;
            *place = if hidden { NOWHERE } else { Place::Game };
        }
        let b = bounds(m.ram, 0);
        let under = if FILLED_ROOMS.contains(&m.ram.u16(ROOM)) { FIELD_LINES } else { SCREEN_HEIGHT };
        self.columns = (first_shown(m.ram) >> 3, (b.max_x + SCREEN_WIDTH) >> 3);
        self.rows = (b.min_y >> 3, (b.max_y + under) >> 3);
        self.far_from_map = has_map(m.ram, 1);
        for layer in 0..2 {
            let (x, y) = shown(m, layer, 0);
            round.layers[layer] = Layer { x, y, scroll_x: h_scroll(m.vdp, layer, 0), scroll_y: v_scroll(m.vdp, layer) };
        }
        // The slower far picture can end first above the picture, and the picture ends with it.
        if self.far_from_map && by_lines(m) {
            self.rows.0 = self.rows.0.max((round.layers[0].y - round.layers[1].y + 7) >> 3);
        }
    }
}

impl Scene for Level {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        if std::mem::take(&mut self.loaded) {
            round.extras.clear();
        }
        let fifty = m.vdp.lines_per_frame > 262;
        let lines = if fifty && m.vdp.reg[1] & 8 != 0 { 240 } else { SCREEN_HEIGHT };
        let want = round.asked.beyond(SCREEN_WIDTH, lines);
        let good = want && map_shown(m);
        if good {
            // At once after the fold.
            self.wide.on |= std::mem::take(&mut self.folded);
        } else {
            self.folded = want && m.ram.u16(PHASE) == FOLDS;
        }
        let finished = m.ram.u8(FINISHED) != 0;
        let wide = self.wide.step(good, is_dark(m.vdp), || true);
        if !good {
            // What the game starts is followed all the same.
            self.waiting.add(m.ram, Reach { left: 0, right: SCREEN_WIDTH, top: 0, bottom: SCREEN_HEIGHT }, None);
            return None;
        }
        // One column alone has no two sides.
        let width = if round.asked.width > SCREEN_WIDTH + 1 { round.asked.width - SCREEN_WIDTH } else { 0 };
        let height = (round.asked.height - lines).max(0);
        let left = if tree_fight(m.ram) { tree_left(width, shown(m, 0, 0).0) } else { width >> 1 };
        let top = if by_lines(m) { height } else { height >> 1 };
        let margins = Margins { left, right: width - left, top, bottom: height - top };
        let see = Reach { left: -left, right: SCREEN_WIDTH + margins.right, top: -top, bottom: lines + margins.bottom };
        if !wide {
            // A load from a menu can leave the screen narrow for a while. Keep the same marks as in uninterrupted play.
            if finished {
                self.waiting.add(m.ram, see, None);
            }
            return None;
        }
        self.place(m, round);
        if finished {
            let mut extras = std::mem::take(&mut round.extras);
            extras.clear();
            let mut used = 0;
            pieces(m.rom, m.ram, see, &mut extras, |s, lines| Level::cut(m, round, &mut used, s, lines));
            self.waiting.add(m.ram, see, Some(&mut extras));
            round.extras = extras;
        }
        Some(margins)
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        let lines = m.vdp.picture_lines - FIELD_LINES;
        round.panel = round.asked.displays_at_edges.then_some(Panel { lines, bottom: true, to: To::Bar(&BAR) });
        !is_dark(m.vdp) && map_shown(m)
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        for (x, cell) in (x..).zip(row) {
            // Before the level begins, its scenery is shown once more, mirrored.
            let first = if layer == 0 { self.columns.0 } else { 0 };
            let apart = if m.ram.u16(ROOM) == FIRST_FOREST { APART } else { 0 };
            let (x, turn) = match mirrored(x, first) {
                (x, turn) if turn != 0 && (layer == 0 || self.far_from_map) => (x + apart, turn),
                _ => (x, 0),
            };
            *cell = turn ^ if layer == 1 && !self.far_from_map { plane_cell(m.vdp, 1, x, y) } else { map_entry(m.ram, layer, x, y) };
        }
    }

    /// Black past the ends of the level, except where it is mirrored.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        for (x, cell) in (x..).zip(row) {
            if x >= self.columns.1 || !(self.rows.0..self.rows.1).contains(&y) {
                *cell = BLACK;
            }
        }
    }

    fn lines(&self, m: &Machine) -> Option<u64> {
        by_lines(m).then_some(1)
    }

    /// Nothing beside the status bar, nor where it was.
    fn line(&mut self, _m: &Machine, round: &Round, y: i32, line: &mut Line) {
        if y >= FIELD_LINES {
            let (left, right) = (round.margins.left as usize, line.dots.len() - round.margins.right as usize);
            line.dots[..left].fill(BLACK);
            line.dots[right..].fill(BLACK);
            if round.panel.is_some() && left + round.margins.right as usize > 0 {
                line.dots.fill(BLACK);
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, _watches: &mut Watches) {
        self.waiting.power_on(mem.rom());
    }

    fn keep(&mut self, s: &mut Stream) {
        self.waiting.keep(s);
        self.loaded |= s.reading();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_forest_before_the_tree_is_shown_and_a_shake_is_not_lost() {
        assert_eq!([tree_left(160, 160), tree_left(160, 170), tree_left(160, 150), tree_left(400, 160)], [160, 160, 150, 264]);
    }
}
