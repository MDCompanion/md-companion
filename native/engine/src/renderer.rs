// SPDX-License-Identifier: GPL-3.0-only
//! The scanline renderer. Each line is drawn from the VDP's state at the line's start, so a change made by an H-Int
//! handler shows from the next line on.
//!
//! Mode 5 only: two scrolling planes, the window, up to 80 sprites, four palettes, the standard priority order,
//! shadow/highlight and the left-column blank. Interlace mode 1 is drawn like a progressive frame. In interlace mode 2,
//! with 448 lines in two fields, each row shows the average of its two field lines, which avoids flicker.
//!
//! Line buffers hold a byte a pixel: bit 7 priority, bits 5-0 CRAM index (0 in the low four bits: transparent). The
//! image is a byte a pixel too, an index into its row's palette; the GPU converts it to colours. A row whose sources
//! have not changed since it was drawn is not drawn again.

use crate::cells::{Cells, Part};
use crate::game::Game;
use crate::genesis::Mem;
use crate::vdp::{LineSprite, Vdp, ACTIVE_LINES, TALL_LINES};
use alloc::vec;
use alloc::vec::Vec;

pub const SCREEN_WIDTH: i32 = 320;
pub const SCREEN_HEIGHT: i32 = ACTIVE_LINES;

/// Plane width or height in cells, by its two bits in register 16.
pub const PLANE_CELLS: [i32; 4] = [32, 64, 32, 128];

/// 3-bit colour channel to 8 bits.
const LEVEL: [u32; 8] = [0, 34, 68, 102, 136, 170, 204, 238];

const BLACK: u32 = 0xff00_0000;
/// The index of black in every palette, after the console's colours.
pub const NO_DOT: u8 = 192;

/// The 64 colours at normal brightness, then shadowed (64-127), then highlighted (128-191), then black.
/// Red, green, blue, alpha in memory (red in the low byte).
pub type Palette = [u32; 256];

/// Padding at both ends of a line buffer, so that whole tiles can be written at the edges.
pub const PAD: usize = 8;

/// 1 in every byte.
const EVERY: u64 = 0x0101_0101_0101_0101;

/// A finished frame.
pub struct Image<'a> {
    pub width: usize,
    pub height: usize,
    /// A byte a pixel: an index into the row's palette.
    pub dots: &'a [u8],
    /// The other field's pixels, laid out the same: a pixel's colour is the average of both. Empty unless the frame is
    /// in interlace mode 2.
    pub second: &'a [u8],
    /// The number of each row's palette.
    pub rows: &'a [u8],
    pub palettes: &'a [Palette],
    /// False when nothing was redrawn in the frame.
    pub changed: bool,
}

impl Image<'_> {
    /// The frame in RGBA (see `Palette`), with the two fields blended.
    pub fn colours(&self) -> Vec<u32> {
        let field = |dots: &[u8]| -> Vec<u32> {
            let rows = dots.chunks_exact(self.width).zip(self.rows);
            rows.flat_map(|(row, &p)| row.iter().map(move |&d| self.palettes[p as usize][d as usize])).collect()
        };
        let mut all = field(self.dots);
        for (p, q) in all.iter_mut().zip(field(self.second)) {
            *p = ((*p ^ q) >> 1 & 0x7f7f_7f7f) + (*p & q);
        }
        all
    }
}

pub struct Renderer {
    /// Margins around the console's picture in `dots`: 0 here; widescreen sets them and calls `allocate`.
    pub left: i32,
    pub right: i32,
    pub top: i32,
    pub bottom: i32,
    pub out_width: i32,
    pub out_height: i32,
    /// Height of the console's own picture.
    pub picture_height: i32,
    /// Width of the console's own picture: 320 (H40) or 256 (H32), latched at a frame's first line.
    pub width: i32,
    /// `Image::dots`, `rows` and `palettes`.
    pub dots: Vec<u8>,
    /// `Image::second`.
    second: Vec<u8>,
    /// Interlace mode 2 was on for at least one line of the frame.
    interlaced: bool,
    pub rows: Vec<u8>,
    /// The entries after `NO_DOT` hold colours that widescreen adds.
    pub palettes: Vec<Palette>,
    /// `Vdp::cram_version` of the newest palette.
    cram_seen: Option<u32>,
    pub changed: bool,
    /// Cache key of each line as last drawn: `Vdp::version` and `Vdp::picture_registers`.
    seen: [Option<(u32, [u8; 19])>; TALL_LINES as usize],
    /// See `set_sprite_limit`.
    sprite_limit: bool,
    /// See `leave_out`.
    left_out: Vec<[i32; 4]>,
    /// Line buffers, column 0 at `PAD`.
    pub plane_a: Vec<u8>,
    pub plane_b: Vec<u8>,
    /// 0 where no sprite shows.
    pub sprites: Vec<u8>,
    /// 8 by 8 cells, and the upper and lower halves of the 8 by 16 cells of interlace mode 2.
    pub cells: [Cells; 3],
}

impl Game for Renderer {
    fn render_line(&mut self, vdp: &mut Vdp, _mem: &Mem, y: i32) {
        if y == 0 {
            self.frame_size(vdp);
            self.begin(vdp);
        }
        if !self.up_to_date(vdp, y) {
            self.console_row(vdp, y, y, 0, self.out_width, true, true);
        }
    }

    fn image(&self) -> Image<'_> {
        Image {
            width: self.out_width as usize,
            height: self.out_height as usize,
            dots: &self.dots,
            second: &self.second,
            rows: &self.rows,
            palettes: &self.palettes,
            changed: self.changed,
        }
    }
}

impl Default for Renderer {
    fn default() -> Self {
        Self::new()
    }
}

impl Renderer {
    pub fn new() -> Renderer {
        let mut r = Renderer {
            left: 0,
            right: 0,
            top: 0,
            bottom: 0,
            out_width: SCREEN_WIDTH,
            out_height: SCREEN_HEIGHT,
            picture_height: SCREEN_HEIGHT,
            width: SCREEN_WIDTH,
            dots: Vec::new(),
            second: Vec::new(),
            interlaced: false,
            rows: Vec::new(),
            palettes: vec![[BLACK; 256]],
            cram_seen: None,
            changed: true,
            seen: [None; TALL_LINES as usize],
            sprite_limit: true,
            left_out: Vec::new(),
            plane_a: Vec::new(),
            plane_b: Vec::new(),
            sprites: Vec::new(),
            cells: [Part::Whole, Part::Upper, Part::Lower].map(Cells::new),
        };
        r.allocate();
        r
    }

    /// Resizes the picture to the margins and the console's width; all of it is redrawn.
    pub fn allocate(&mut self) {
        self.out_width = self.left + self.width + self.right;
        self.out_height = self.top + self.picture_height + self.bottom;
        let w = self.out_width as usize;
        self.dots = vec![NO_DOT; w * self.out_height as usize];
        self.second = Vec::new();
        self.rows = vec![0; self.out_height as usize];
        self.plane_a = vec![0; w + 2 * PAD];
        self.plane_b = vec![0; w + 2 * PAD];
        self.sprites = vec![0; w + 2 * PAD];
        self.forget();
    }

    /// Fills the image with black; all of it is redrawn.
    pub fn clear(&mut self) {
        self.dots.fill(NO_DOT);
        self.second = Vec::new();
        self.rows.fill(0);
        self.forget();
    }

    /// Invalidates every line.
    pub fn forget(&mut self) {
        self.seen = [None; TALL_LINES as usize];
        self.changed = true;
    }

    /// The console draws at most 20 sprites on a line, 16 in H32, and no more sprite pixels than the line is wide.
    /// Games that need more rotate them, which flickers. False draws them all.
    pub fn set_sprite_limit(&mut self, on: bool) {
        if on != self.sprite_limit {
            self.sprite_limit = on;
            self.forget();
        }
    }

    /// Sprites that are not drawn from the next line on: X, Y, size and attribute as in the sprite table. They still
    /// count for the console's limit and hide others as before. Not in interlace mode 2.
    pub fn leave_out(&mut self, sprites: &[[i32; 4]]) {
        if self.left_out != sprites {
            self.left_out = sprites.to_vec();
            self.forget();
        }
    }

    /// At a frame's first line: takes the size from the mode the frame starts in.
    fn frame_size(&mut self, vdp: &Vdp) {
        let size = (if vdp.h40() { 320 } else { 256 }, vdp.picture_lines);
        if size != (self.width, self.picture_height) {
            (self.width, self.picture_height) = size;
            self.allocate();
        }
    }

    /// Must be called before a frame's first line.
    pub fn begin(&mut self, vdp: &Vdp) {
        self.changed = !self.second.is_empty() && !self.interlaced;
        if self.changed {
            self.second = Vec::new();
        }
        self.interlaced = false;
        // New colours also mean a new `Vdp::version`: every row is redrawn, and none still needs the old palettes.
        if self.cram_seen != Some(vdp.cram_version) {
            self.cram_seen = None;
            self.palettes.clear();
        } else if self.palettes.len() > 1 {
            // Films that load colours for every line may load none between two pictures. Only rows with the last palette are
            // not redrawn.
            self.palettes.drain(..self.palettes.len() - 1);
            self.rows.fill(0);
        }
    }

    /// Whether console line `y` is unchanged since it was drawn. If not, records it as drawn.
    pub fn up_to_date(&mut self, vdp: &Vdp, y: i32) -> bool {
        self.interlaced |= interlaced(vdp);
        let now = Some((vdp.version, vdp.picture_registers()));
        let seen = &mut self.seen[y as usize];
        if *seen == now {
            return true;
        }
        *seen = now;
        self.changed = true;
        false
    }

    /// Assigns the current palette to image row `row`.
    pub fn colour_row(&mut self, vdp: &Vdp, row: i32) {
        if self.cram_seen != Some(vdp.cram_version) {
            self.cram_seen = Some(vdp.cram_version);
            if self.palettes.len() == 256 {
                self.palettes.pop();
            }
            self.palettes.push(palette(vdp));
        }
        self.rows[row as usize] = (self.palettes.len() - 1) as u8;
    }

    /// Draws console line `y` into image row `row`, output columns `from` to `to`. With `black_rest` the other columns
    /// become black, otherwise they are left alone. `blank_left`: the left-column blank applies.
    #[allow(clippy::too_many_arguments)]
    pub fn console_row(&mut self, vdp: &Vdp, y: i32, row: i32, from: i32, to: i32, black_rest: bool, blank_left: bool) {
        self.colour_row(vdp, row);
        let whole = (row * self.out_width) as usize..((row + 1) * self.out_width) as usize;
        if !interlaced(vdp) {
            self.field_row(vdp, y, row, from, to, black_rest, blank_left, None);
            if !self.second.is_empty() {
                self.second[whole.clone()].copy_from_slice(&self.dots[whole]);
            }
            return;
        }
        if self.second.is_empty() {
            self.second = self.dots.clone();
        }
        for field in [1, 0] {
            self.field_row(vdp, y, row, from, to, black_rest, blank_left, Some(2 * y + field));
            if field == 1 {
                self.second[whole.clone()].copy_from_slice(&self.dots[whole.clone()]);
            }
        }
    }

    /// `console_row` for one field: `line` is its line of the frame pair (0 to 447) in interlace mode 2.
    #[allow(clippy::too_many_arguments)]
    fn field_row(&mut self, vdp: &Vdp, y: i32, row: i32, from: i32, to: i32, black_rest: bool, blank_left: bool, line: Option<i32>) {
        let reg = &vdp.reg;
        let width = self.width.min(if vdp.h40() { 320 } else { 256 });
        let backdrop = reg[7] & 0x3f;
        let out_width = self.out_width;
        let base = row * out_width;
        // A line narrower than the frame leaves the columns after it black.
        let to = to.min(out_width.min(self.left + width + self.right));
        if black_rest {
            fill(&mut self.dots, base, base + from, NO_DOT);
            fill(&mut self.dots, base + to, base + out_width, NO_DOT);
        }
        if to <= from {
            return;
        }
        if reg[1] & 0x40 == 0 {
            fill(&mut self.dots, base + from, base + to, backdrop);
            return;
        }
        draw_plane(vdp, &mut self.cells, self.left, &mut self.plane_b, y, line, name_table_b(vdp), 1, from, to);
        self.draw_plane_a_or_window(vdp, y, line, width, from, to);
        match line {
            Some(line) => self.draw_interlaced_sprites(vdp, line, width, from, to),
            None => self.draw_sprites(vdp, y, from, to),
        }
        self.compose(vdp, base, from, to);
        // Register 0 bit 5: the first eight columns of the console's picture show the backdrop.
        if blank_left && reg[0] & 0x20 != 0 {
            fill(&mut self.dots, base + from.max(self.left), base + to.min(self.left + 8), backdrop);
        }
    }

    /// Merges the line buffers into the image by the VDP's priority rules, for output columns `from` to `to`.
    pub fn compose(&mut self, vdp: &Vdp, base: i32, from: i32, to: i32) {
        if to <= from {
            return;
        }
        let backdrop = vdp.reg[7] & 0x3f;
        let columns = from as usize + PAD..to as usize + PAD;
        let (a, b, s) = (&self.plane_a[columns.clone()], &self.plane_b[columns.clone()], &self.sprites[columns]);
        let out = &mut self.dots[(base + from) as usize..(base + to) as usize];
        if vdp.reg[12] & 0x08 != 0 {
            for (((out, &a), &b), &s) in out.iter_mut().zip(a).zip(b).zip(s) {
                *out = sh_index(s, a, b, backdrop as i32) as u8;
            }
            return;
        }
        for (((out, &a), &b), &s) in out.iter_mut().zip(a).zip(b).zip(s) {
            // A pixel covers one behind it that has priority only if it has priority itself. Transparent ones are 0
            // here.
            let a = if a & 0x0f != 0 { a } else { 0 };
            let c = if b & 0x0f != 0 { b } else { backdrop };
            let c = if a > c & 0x80 { a } else { c };
            let c = if s > c & 0x80 { s } else { c };
            *out = c & 0x3f;
        }
    }

    /// Draws plane A into its line buffer for output columns `from` to `to`, with the window where it applies. `line`
    /// as in `draw_plane`.
    #[allow(clippy::too_many_arguments)]
    pub fn draw_plane_a_or_window(&mut self, vdp: &Vdp, y: i32, line: Option<i32>, width: i32, from: i32, to: i32) {
        let left = self.left;
        let (cells, dst) = (&mut self.cells, &mut self.plane_a);
        let name_a = name_table_a(vdp);
        let (win_from, win_to) = window_columns(vdp, y, width);
        if win_to <= win_from {
            draw_plane(vdp, cells, left, dst, y, line, name_a, 0, from, to);
            return;
        }
        draw_plane(vdp, cells, left, dst, y, line, name_a, 0, from, to.min(left + win_from));
        draw_plane(vdp, cells, left, dst, y, line, name_a, 0, from.max(left + win_to), to);
        let (from, to) = (from.max(left + win_from), to.min(left + win_to));
        if from < to {
            let dst = &mut dst[from as usize + PAD..to as usize + PAD];
            let (cells, fine_y) = lines_of(cells, line, y);
            let row_cells = if width == 320 { 64 } else { 32 };
            cells.copy(vdp, window_row(vdp, y, width), row_cells, fine_y, from - left, dst);
        }
    }

    /// Draws the current line's sprites into the sprite line buffer, for output columns `from` to `to`.
    fn draw_sprites(&mut self, vdp: &Vdp, y: i32, from: i32, to: i32) {
        self.sprites[from as usize + PAD..to as usize + PAD].fill(0);
        let left_out = &self.left_out;
        let mut draw = |s: &LineSprite| {
            if left_out.contains(&[s.x, y + 128 - s.row, s.size, s.attr]) {
                return;
            }
            // The position has nine bits, so a sprite far to the right wraps around.
            let x = s.x - 128 + self.left;
            sprite_row(&mut self.sprites, &vdp.vram, x, from, to, s.row, s.size, s.attr, s.cells, 0);
        };
        if self.sprite_limit {
            vdp.line_sprites().iter().for_each(draw);
        } else {
            every_sprite(vdp, y, &mut draw);
        }
    }

    /// Draws the sprites of interlace mode 2 for line `line` of the frame pair (0-447). Y has ten bits and is offset by
    /// 256; cells are 16 lines tall.
    fn draw_interlaced_sprites(&mut self, vdp: &Vdp, line: i32, width: i32, from: i32, to: i32) {
        let left = self.left;
        self.sprites[from as usize + PAD..to as usize + PAD].fill(0);
        let h40 = width == 320;
        let table = sprite_table(vdp, h40);
        let max_sprites = if h40 { 80 } else { 64 };
        let (max_per_line, mut pixels_left) = if self.sprite_limit { (max_sprites / 4, width) } else { (max_sprites, i32::MAX) };
        let mut on_line = 0;
        let mut index = 0;
        let mut saw_non_zero_x = false;
        for _ in 0..max_sprites {
            let head = vdp.sprite_head(index);
            let sy = ((head >> 16) & 0x3ff) as i32 - 256;
            let cells_h = ((head >> 10) & 3) as i32 + 1;
            let cells_v = ((head >> 8) & 3) as i32 + 1;
            let link = (head & 0x7f) as i32;
            if line >= sy && line < sy + cells_v * 16 {
                let at = table + index * 8;
                let attr = word(vdp, at + 4);
                let raw_x = word(vdp, at + 6) & 0x1ff;
                // Sprite masking: one at X = 0 hides the rest of the list on this line.
                if raw_x == 0 && saw_non_zero_x {
                    break;
                }
                saw_non_zero_x |= raw_x != 0;
                on_line += 1;
                if on_line > max_per_line {
                    break;
                }
                let sprite_width = cells_h * 8;
                let cells = cells_h.min(pixels_left >> 3);
                let size = (head >> 8 & 0xff) as i32;
                sprite_cells::<true>(&mut self.sprites, &vdp.vram, raw_x - 128 + left, from, to, line - sy, size, attr, cells, 0);
                pixels_left -= sprite_width;
                if pixels_left <= 0 {
                    break;
                }
            }
            if link == 0 || link >= max_sprites {
                break;
            }
            index = link;
        }
    }
}

/// Interlace mode 2: cells are 8 by 16.
fn interlaced(vdp: &Vdp) -> bool {
    vdp.reg[12] & 6 == 6
}

/// Calls `draw` for all sprites of line `y`, including those beyond the console's limits.
fn every_sprite(vdp: &Vdp, y: i32, draw: &mut impl FnMut(&LineSprite)) {
    let h40 = vdp.h40();
    let table = sprite_table(vdp, h40);
    let max_sprites = if h40 { 80 } else { 64 };
    let mut index = 0;
    let mut saw_non_zero_x = false;
    for _ in 0..max_sprites {
        let head = vdp.sprite_head(index);
        let row = y + 128 - (head >> 16 & 0x1ff) as i32;
        let size = (head >> 8 & 0xff) as i32;
        if row >= 0 && row < (size & 3) * 8 + 8 {
            let at = table + index * 8;
            let x = word(vdp, at + 6) & 0x1ff;
            // Sprite masking: one at X = 0 hides the rest of the list on this line.
            if x == 0 && saw_non_zero_x {
                return;
            }
            saw_non_zero_x |= x != 0;
            draw(&LineSprite { x, row, size, attr: word(vdp, at + 4), cells: (size >> 2 & 3) + 1 });
        }
        index = (head & 0x7f) as i32;
        if index == 0 || index >= max_sprites {
            return;
        }
    }
}

pub fn palette(vdp: &Vdp) -> Palette {
    let mut all = [BLACK; 256];
    let half = LEVEL[7] >> 1;
    for (i, &v) in vdp.cram.iter().enumerate() {
        let r = LEVEL[((v >> 1) & 7) as usize];
        let g = LEVEL[((v >> 5) & 7) as usize];
        let b = LEVEL[((v >> 9) & 7) as usize];
        all[i] = colour(r, g, b);
        all[64 + i] = colour(r >> 1, g >> 1, b >> 1);
        all[128 + i] = colour((r >> 1) + half, (g >> 1) + half, (b >> 1) + half);
    }
    all
}

/// `a[from..to]` set to `value`; nothing when the range is empty.
pub fn fill<T: Copy>(a: &mut [T], from: i32, to: i32, value: T) {
    if to > from {
        a[from as usize..to as usize].fill(value);
    }
}

fn colour(r: u32, g: u32, b: u32) -> u32 {
    BLACK | (b << 16) | (g << 8) | r
}

/// Which row of the H-scroll table a line uses, by the scroll mode in register 11.
pub fn h_scroll_row(mode: i32, line: i32) -> i32 {
    match mode {
        0 => 0,
        1 => line & 7,
        2 => line & !7,
        _ => line,
    }
}

/// Address of plane A's nametable in VRAM.
pub fn name_table_a(vdp: &Vdp) -> i32 {
    ((vdp.reg[2] & 0x38) as i32) << 10
}

/// Address of plane B's nametable in VRAM.
pub fn name_table_b(vdp: &Vdp) -> i32 {
    ((vdp.reg[4] & 0x07) as i32) << 13
}

/// Address of the sprite table in VRAM.
pub fn sprite_table(vdp: &Vdp, h40: bool) -> i32 {
    ((vdp.reg[5] & if h40 { 0x7e } else { 0x7f }) as i32) << 9
}

/// The word of VRAM at an even address.
#[inline]
pub fn word(vdp: &Vdp, addr: i32) -> i32 {
    let at = (addr & 0xfffe) as usize;
    ((vdp.vram[at] as i32) << 8) | vdp.vram[at | 1] as i32
}

/// The priority and palette bits of a nametable entry or sprite attribute, in line-buffer format.
#[inline]
fn flags(entry: i32) -> u8 {
    (((entry >> 8) & 0x80) | ((entry >> 9) & 0x30)) as u8
}

/// Unpacks a tile row to eight pixels, a byte each, the leftmost in the lowest byte. `bits`: the row's four bytes, the
/// first lowest.
#[inline]
fn unpack(bits: u32, flip: bool) -> u64 {
    let mut v = bits as u64;
    v = (v | (v << 16)) & 0x0000_ffff_0000_ffff;
    v = (v | (v << 8)) & 0x00ff_00ff_00ff_00ff;
    v = (v >> 4 & 0x000f_000f_000f_000f) | (v & 0x000f_000f_000f_000f) << 8;
    if flip {
        v.swap_bytes()
    } else {
        v
    }
}

/// Row `fine_y` of a nametable entry's tile as eight line-buffer pixels, the leftmost lowest. `tiles`: VRAM,
/// or other tiles laid out like it.
#[inline]
pub fn tile_row(tiles: &[u8; 0x10000], entry: i32, fine_y: i32) -> u64 {
    let row = if entry & 0x1000 != 0 { 7 - fine_y } else { fine_y };
    let at = (((entry & 0x7ff) << 5) + (row << 2)) as usize & 0xfffc;
    let bits = u32::from_le_bytes([tiles[at], tiles[at | 1], tiles[at | 2], tiles[at | 3]]);
    unpack(bits, entry & 0x0800 != 0) | flags(entry) as u64 * EVERY
}

/// Writes eight pixels into a line buffer at column `i`, which may lie up to `PAD` outside the picture.
#[inline]
pub fn tile_whole(dst: &mut [u8], i: i32, row: u64) {
    let at = (i + PAD as i32) as usize;
    dst[at..at + 8].copy_from_slice(&row.to_le_bytes());
}

/// Bit 7 of each byte whose low four bits are not 0.
#[inline]
fn opaque(v: u64) -> u64 {
    ((v & (0x0f * EVERY)) + 0x7f * EVERY) & (0x80 * EVERY)
}

/// Extends bit 7 of each byte to all eight bits. `v` must have no other bits set.
#[inline]
fn whole(v: u64) -> u64 {
    (v << 1).wrapping_sub(v >> 7)
}

/// Up to eight line-buffer pixels as one number, the first lowest; 0 for those that are missing.
#[inline]
fn eight(p: &[u8]) -> u64 {
    if let Ok(p) = <[u8; 8]>::try_from(p) {
        return u64::from_le_bytes(p);
    }
    p.iter().rev().fold(0, |v, &c| (v << 8) | c as u64)
}

/// Shadow/highlight: the colour of one pixel from its sprite, plane A and plane B line-buffer values, as an index
/// into the `Palette` (64 * shade + palette entry). `back` is the palette entry shown when nothing is opaque; with -1
/// for none the result is -1 then.
pub fn sh_index(sv: u8, av: u8, bv: u8, back: i32) -> i32 {
    let a_front = av & 0x8f > 0x80; // opaque with priority
    let b_front = bv & 0x8f > 0x80;
    let mut shade = if (av | bv) & 0x80 != 0 { 0 } else { 64 };
    let mut c = if a_front {
        av as i32
    } else if b_front {
        bv as i32
    } else if av & 0x0f != 0 {
        av as i32
    } else if bv & 0x0f != 0 {
        bv as i32
    } else {
        back
    };
    if sv & 0x0f != 0 && (sv & 0x80 != 0 || !(a_front || b_front)) {
        if sv & 0x3e == 0x3e {
            // Palette 3: colour 15 lowers the shade, 14 raises it.
            shade = match (sv & 1, shade) {
                (1, _) => 64,
                (_, 0) => 128,
                _ => 0,
            };
        } else {
            c = sv as i32;
            if sv & 0x80 != 0 || sv & 0x0f == 14 {
                shade = 0;
            }
        }
    }
    if c < 0 {
        -1
    } else {
        shade + (c & 0x3f)
    }
}

/// The cell cache for line `y` of a plane, and the line within the cell. In interlace mode 2 `line` is the plane's
/// line instead, and cells are 8 by 16.
fn lines_of(cells: &mut [Cells; 3], line: Option<i32>, y: i32) -> (&mut Cells, i32) {
    let part = line.map_or(0, |line| 1 + (line >> 3 & 1));
    (&mut cells[part as usize], line.unwrap_or(y) & 7)
}

/// Draws a scrolling plane into the line buffer `dst`, for output columns `from` to `to`; `left` is the column of the
/// console's first pixel. `which`: 0 for plane A, 1 for plane B. `line`: in interlace mode 2 the line of the frame
/// pair (0 to 447) that is drawn for picture row `y`; the vertical scroll counts those lines too.
#[allow(clippy::too_many_arguments)]
pub fn draw_plane(vdp: &Vdp, cells: &mut [Cells; 3], left: i32, dst: &mut [u8], y: i32, line: Option<i32>, name_table: i32, which: usize, from: i32, to: i32) {
    let reg = &vdp.reg;
    let plane_w = PLANE_CELLS[(reg[16] & 3) as usize];
    let plane_h = PLANE_CELLS[((reg[16] >> 4) & 3) as usize];
    let mask_x = plane_w * 8 - 1;
    let (cell_shift, scroll_bits) = if line.is_some() { (4, 0x7ff) } else { (3, 0x3ff) };
    let mask_y = (plane_h << cell_shift) - 1;
    let h_table = ((reg[13] & 0x3f) as i32) << 10;
    let h_row = h_scroll_row((reg[11] & 3) as i32, y);
    let h_scroll = word(vdp, h_table + h_row * 4 + which as i32 * 2) & 0x3ff;
    let mut draw = |v_scroll: u16, from: i32, to: i32| {
        let py = (line.unwrap_or(y) + (v_scroll & scroll_bits) as i32) & mask_y;
        let (cells, fine_y) = lines_of(cells, line.map(|_| py), py);
        let row = name_table + (((py >> cell_shift) * plane_w) << 1);
        let dst = &mut dst[from as usize + PAD..to as usize + PAD];
        cells.copy(vdp, row, plane_w, fine_y, (from - left - h_scroll) & mask_x, dst);
    };
    if reg[11] & 4 == 0 {
        if from < to {
            draw(vdp.vsram[which], from, to);
        }
        return;
    }
    // Every two cells of the screen have their own vertical scroll. A margin uses that of the column next to it.
    let mut i = from;
    while i < to {
        let x = i - left;
        let end = (i + 16 - (x & 15)).min(to);
        draw(vdp.vsram[which + ((x >> 4).clamp(0, 19) as usize) * 2], i, end);
        i = end;
    }
}

/// The columns of the console's picture where the window replaces plane A on line `y`: from the first up to the second,
/// none when they are equal. Margins always show plane A.
fn window_columns(vdp: &Vdp, y: i32, width: i32) -> (i32, i32) {
    let reg = &vdp.reg;
    let v_pos = ((reg[18] & 0x1f) as i32) << 3;
    let full_line = if reg[18] & 0x80 != 0 { y >= v_pos } else { y < v_pos };
    if full_line {
        return (0, width);
    }
    let h_pos = (((reg[17] & 0x1f) as i32) << 4).min(width);
    if reg[17] & 0x80 != 0 {
        (h_pos, width)
    } else {
        (0, h_pos)
    }
}

/// Address of the window's nametable row for line `y`.
fn window_row(vdp: &Vdp, y: i32, width: i32) -> i32 {
    let (name_w, table_w) = if width == 320 {
        (((vdp.reg[3] & 0x3c) as i32) << 10, 64)
    } else {
        (((vdp.reg[3] & 0x3e) as i32) << 10, 32)
    };
    name_w + (((y >> 3) * table_w) << 1)
}

/// Draws row `row` of a sprite into a line buffer with its left edge at column `x`, for columns `from` to `to`: its
/// first `cells` cells, where no earlier sprite in the list has a pixel. `tiles` is VRAM or tiles laid out like it.
/// `size` and `attr` are as in the sprite table; `mark` is extra bits for its pixels.
#[allow(clippy::too_many_arguments)]
pub fn sprite_row(dst: &mut [u8], tiles: &[u8], x: i32, from: i32, to: i32, row: i32, size: i32, attr: i32, cells: i32, mark: u8) {
    sprite_cells::<false>(dst, tiles, x, from, to, row, size, attr, cells, mark);
}

/// `sprite_row`; with `TALL` for the 8 by 16 cells of interlace mode 2.
#[allow(clippy::too_many_arguments)]
#[inline]
fn sprite_cells<const TALL: bool>(dst: &mut [u8], tiles: &[u8], x: i32, from: i32, to: i32, row: i32, size: i32, attr: i32, cells: i32, mark: u8) {
    // Lines in a cell as a power of two, and the mask of the tile index.
    let (shift, tile_mask) = if TALL { (4, 0x3ff) } else { (3, 0x7ff) };
    let cells_h = ((size >> 2) & 3) + 1;
    let cells_v = (size & 3) + 1;
    let row = if attr & 0x1000 != 0 { (cells_v << shift) - 1 - row } else { row };
    let flip = attr & 0x0800 != 0;
    let flags = (flags(attr) | mark) as u64 * EVERY;
    for c in 0..cells {
        let x = x + c * 8;
        let start = from.max(x);
        let end = to.min(x + 8);
        if start >= end {
            continue;
        }
        // Sprite tiles run down each column, then across.
        let t = ((attr & tile_mask) + (if flip { cells_h - 1 - c } else { c }) * cells_v + (row >> shift)) & tile_mask;
        let at = (((t << shift) + (row & ((1 << shift) - 1))) << 2) as usize;
        let Some(bits) = tiles.get(at..at + 4) else { continue };
        let bits = u32::from_le_bytes([bits[0], bits[1], bits[2], bits[3]]);
        if bits == 0 {
            continue;
        }
        let new = unpack(bits, flip) >> ((start - x) * 8);
        let dst = &mut dst[start as usize + PAD..end as usize + PAD];
        let old = eight(dst);
        let mask = whole(opaque(new) & !opaque(old));
        let row = ((old & !mask) | ((new | flags) & mask)).to_le_bytes();
        if dst.len() == 8 {
            dst.copy_from_slice(&row);
        } else {
            dst.copy_from_slice(&row[..dst.len()]);
        }
    }
}
