// SPDX-License-Identifier: GPL-3.0-only
//! Golden Axe III's widescreen: in scrolling stages both planes, A (the ground) and B (the backdrop), are continued past the
//! console's picture from the stage's maps in the cartridge. The title, the menus, the choice of a hero, the map of the
//! world, the forks of the road, the bonus stages and the ending keep the console's size.
//!
//! A map is a grid of chunks, 160 x 224 pixels each; a chunk is 10 x 14 blocks of 16 x 16 pixels, a byte each; a block is
//! four name-table entries. Work RAM has a record of 32 bytes for each plane ($DC9A plane A, $DCBA plane B):
//!   +$02 the plane's vertical scroll, signed, independent of the world's height;
//!   +$04 chunk and cell of the column drawn last, 6 cells left of the screen;
//!   +$06 chunk and cell of the row at the top of the screen;
//!   +$0A the camera's x plus 256, +$0C the world's height plus 256;
//!   +$12 the grid's width with the empty columns at both ends;
//!   +$14 the grid, a byte for each chunk (0: empty);
//!   +$18 the chunks' addresses; their highest four bits choose the set of blocks;
//!   +$1C the sets, 6 bytes each: the blocks' address and what is added to every entry.
//!
//! Four things are not in those maps, and the sides take them from where the game keeps them:
//!   - a backdrop, or rows of one, that the game scrolls without drawing new columns (`STILL_BACKDROP`, `STILL_ROWS`):
//!     plane B itself, which repeats every 64 cells;
//!   - the wagon's wheels and cloth in Stage 1, redrawn as they move (`MOVING_PARTS`);
//!   - a spell, drawn on plane B in place of the backdrop (`SPELL_STEP`);
//!   - the row beside the map that a shake uncovers: the plane's own.
//!
//! The camera stops at or just before the map's end, so on a stage's last screen, the boss of Stage 1 included, the picture
//! stops at the map's edge and the extra width shows the stage behind it. The same at a stage's start.

use mdengine::state::Stream;
use shared::Bytes;
use std::collections::BTreeSet;
use widescreen::{
    before, h_scroll, is_dark, nearest, plane_cell, plane_row, v_scroll, Grow, Layer, Line, Machine, Margins, Place, Round, Scene, Sprite,
    BLACK,
};

const SCREEN_WIDTH: i32 = 320;
const SCREEN_HEIGHT: i32 = 224;
/// Cells of plane A on the console's picture that may differ from the map.
const MISMATCH_LIMIT: i32 = 24;
/// A chunk in cells.
const CHUNK_W: i32 = 20;
const CHUNK_H: i32 = 28;
/// The records of plane A and plane B.
const RECORDS: [i32; 2] = [0xdc9a, 0xdcba];
/// The game's scene (stage layout, then its part), and its table of the scroll routine for each.
const SCENE: i32 = 0xc778;
const SCROLL_ROUTINES: i32 = 0xcab2;
/// The scroll routine that rolls plane B on for ever and never draws new columns: the whole backdrop is in the plane.
const STILL_BACKDROP: i32 = 0xcbf2;
/// 6A's: no new columns either, but it stops before the plane's end, and the map says what lies beyond.
const SHORT_BACKDROP: i32 = 0xcd18;
/// Two rows above the screen's top and down: 1 for the rows of plane B (sky, water) that no new columns are drawn in.
const STILL_ROWS: i32 = 0xdf56;
/// Nonzero while the game redraws a whole plane row by row, counting the record's row on as it goes.
const REDRAWING: i32 = 0xc47c;
/// How far a spell has come. From 5 to 7 and at 10, plane B is the spell's and not the backdrop.
const SPELL_STEP: i32 = 0xdc4a;
/// The wagon's five moving parts: 18 bytes each, chunk and cell of the map, then the art's address, a list of steps and
/// the base entry.
const WAGON_GRID: i32 = 0x2ce2c;
const MOVING_PARTS: i32 = 0x818e;
/// Plane A's map origin in cells after the wagon leaves. The first origin is one chunk in.
const AFTER_WAGON: i32 = 104;
/// That scene's last screen ends here. The map goes on with a piece of wall the camera never reaches.
const WAGON_END: i32 = 14 * CHUNK_W;
/// Stage 7 repeats one chunk across an arena that stands still.
const ARENA_GRID: i32 = 0x2db3a;

/// A plane's map in the cartridge, as its record says. Cells are counted from the first chunk of the grid.
struct Map<'a> {
    rom: &'a [u8],
    grid: i32,
    width: i32,
    chunks: i32,
    sets: i32,
    /// The entry of an empty cell inside the stage. Its blank tile still carries the layer's palette.
    empty: i32,
}

impl<'a> Map<'a> {
    fn of(m: &Machine<'a>, layer: usize) -> Self {
        let (rom, ram, record) = (m.rom, m.ram, RECORDS[layer]);
        let (chunks, sets) = (ram.address(record + 0x18), ram.address(record + 0x1c));
        // Empty chunks are one in work RAM.
        let in_ram = rom.u32(chunks) & 0xff_ffff >= 0xff_0000;
        let empty = if in_ram { rom.u16(sets + 4) } else { 0 };
        Map { rom, grid: ram.address(record + 0x14), width: ram.u16(record + 0x12), chunks, sets, empty }
    }

    fn row(&self, x: i32, y: i32, row: &mut [i32]) {
        let rom = self.rom;
        let (chunk_y, line) = (y.div_euclid(CHUNK_H), y.rem_euclid(CHUNK_H));
        let mut shown = None;
        // The blocks of the chunk's line, the entries they stand for, and what is added to those.
        let (mut blocks, mut entries, mut base) = (0, 0, 0);
        for (x, cell) in (x..).zip(row) {
            let chunk_x = x.div_euclid(CHUNK_W);
            if shown != Some(chunk_x) {
                shown = Some(chunk_x);
                let inside = (0..self.width).contains(&chunk_x) && (0..=16).contains(&chunk_y);
                let number = if inside { rom.u8(self.grid + chunk_y * self.width + chunk_x) } else { 0 };
                let pointer = rom.u32(self.chunks + number * 4);
                let set = self.sets + (pointer >> 28) as i32 * 6;
                blocks = if number == 0 { 0 } else { (pointer & 0xff_ffff) as i32 + (line >> 1) * CHUNK_W / 2 };
                (entries, base) = (rom.address(set), rom.u16(set + 4));
            }
            *cell = if blocks == 0 {
                self.empty
            } else {
                let block = rom.u8(blocks + (x.rem_euclid(CHUNK_W) >> 1));
                (rom.u16(entries + block * 8 + (line & 1) * 4 + (x & 1) * 2) + base) & 0xffff
            };
        }
    }

    /// The map's rows of cells: from the first chunk row to the end of the last one with anything in it.
    fn rows(&self) -> (i32, i32) {
        let mut rows = 0;
        // A clear row after the ground ends the grid. Stage 6A has clear sky before its first ground row as well.
        for row in 1..16 {
            let at = self.grid + row * self.width;
            if at + self.width > self.chunks {
                break;
            }
            if (at..at + self.width).any(|at| self.rom.u8(at) != 0) {
                rows = row;
            } else if rows != 0 {
                break;
            }
        }
        (CHUNK_H, CHUNK_H + rows * CHUNK_H)
    }
}

/// Whether a plane's record is that of a scrolling stage.
fn sane(m: &Machine, layer: usize) -> bool {
    let (ram, record) = (m.ram, RECORDS[layer]);
    let map = Map::of(m, layer);
    let (x, y) = (ram.u16(record + 10), ram.u16(record + 12));
    let inside = |at: i32, bytes: i32| at >= 0x200 && at + bytes < m.rom.len() as i32;
    // Plane B's place grows without end where the backdrop moves by itself.
    (4..=64).contains(&map.width)
        && (layer == 1 || (256..=map.width * 160 + 256).contains(&x))
        && (160..=16 * 224 + 256).contains(&y)
        && ram.u8(record + 5) < CHUNK_W
        && ram.u8(record + 7) < CHUNK_H
        && inside(map.grid, map.width * 2)
        && inside(map.chunks, 8)
        && inside(map.sets, 6)
        && (map.chunks | map.sets) & 1 == 0
}

/// Where a layer's cell 0, 0 lies in its map: the two scroll on their own. The game's column is 6 cells left of the first
/// whole cell of the screen, in step with the scroll. A layer need not begin at a whole chunk: 6A's backdrop, and Stage 1
/// once the wagon has gone.
fn base(ram: &[u8], layer: usize) -> (i32, i32) {
    let record = RECORDS[layer];
    let x = ram.u8(record + 4) * CHUNK_W + ram.u8(record + 5) + 6 + ((256 - ram.u16(record + 10)) >> 3);
    let y = ram.u8(record + 6) * CHUNK_H + ram.u8(record + 7) - (ram.s16(record + 2) >> 3);
    (x, y)
}

/// In pixels.
fn plane_height(m: &Machine) -> i32 {
    [256, 512, 256, 1024][m.vdp.reg[16] as usize >> 4 & 3]
}

/// The game's own scroll routine for the scene.
fn scroll_routine(m: &Machine) -> i32 {
    let step = |table: i32, n: i32| table + m.rom.u16(table + 2 * n);
    step(step(SCROLL_ROUTINES, m.ram.u16(SCENE)), m.ram.u16(SCENE + 2))
}

/// Whether the video chip and work RAM are those of a scrolling stage, not of the title, a menu, a map or the ending.
fn in_play(m: &Machine) -> bool {
    let reg = &m.vdp.reg;
    // 320 wide, one vertical scroll, planes 64 cells wide.
    if reg[12] & 0x81 != 0x81 || reg[11] & 4 != 0 || reg[16] & 3 != 1 || !sane(m, 0) || Map::of(m, 0).grid == ARENA_GRID {
        return false;
    }
    let (x, y) = (m.ram.u16(RECORDS[0] + 10) - 256, m.ram.s16(RECORDS[0] + 2));
    (nearest(x, -h_scroll(m.vdp, 0, 100), 512) - x).abs() <= 16 && (nearest(y, v_scroll(m.vdp, 0), 256) - y).abs() <= 16
}

/// Whether a tile has nothing drawn in it.
fn clear(m: &Machine, entry: i32) -> bool {
    m.vdp.vram[(entry as usize & 0x7ff) * 32..][..32].iter().all(|&b| b == 0)
}

/// A part of the wagon the game redraws in place.
struct MovingPart {
    /// Its rectangle in the map, in cells.
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    /// Its entries row by row: the map's own cells first (what a redraw of the plane leaves there), then the moving pictures.
    pictures: [Vec<i32>; 3],
    /// Which of the pictures it shows.
    shown: usize,
}

impl MovingPart {
    fn all(m: &Machine) -> Vec<MovingPart> {
        let (rom, map) = (m.rom, Map::of(m, 0));
        let part = |n: i32| {
            let at = MOVING_PARTS + 18 * n;
            let (art, attr) = (rom.address(at + 8), rom.u16(at + 16));
            let size = rom.u16(art + rom.u16(art));
            let (width, height) = (size >> 8, size & 255);
            let x = rom.u16(at) * CHUNK_W + rom.u16(at + 2);
            let y = rom.u16(at + 4) * CHUNK_H + rom.u16(at + 6);
            let mut own = vec![0; (width * height) as usize];
            (y..).zip(own.chunks_exact_mut(width.max(1) as usize)).for_each(|(y, row)| map.row(x, y, row));
            let picture = |n: i32| {
                let cells = art + rom.u16(art + 2 * n) + 2;
                (0..width * height).map(|k| (rom.u16(cells + 2 * k) + attr) & 0xffff).collect()
            };
            MovingPart { x, y, width, height, pictures: [own, picture(0), picture(1)], shown: 0 }
        };
        (0..5).map(part).collect()
    }

    /// The number of a map cell among its entries.
    fn place(&self, x: i32, y: i32) -> Option<usize> {
        let (x, y) = (x - self.x, y - self.y);
        ((0..self.width).contains(&x) && (0..self.height).contains(&y)).then(|| (y * self.width + x) as usize)
    }
}

/// Where a layer's map lies, as of the last frame the game was not redrawing the plane.
#[derive(Default)]
struct Held {
    base: (i32, i32),
    /// The rows the map has, in the layer's own cells.
    first: i32,
    last: i32,
    grid: i32,
    /// False for a place that may have been read half way through a redraw, as after loading a state: it is read again
    /// each frame.
    settled: bool,
}

impl Held {
    fn now(m: &Machine, layer: usize) -> Held {
        let map = Map::of(m, layer);
        Held { grid: map.grid, settled: true, ..Held::default() }.at(&map, base(m.ram, layer))
    }

    fn at(self, map: &Map, base: (i32, i32)) -> Held {
        let (first, last) = map.rows();
        Held { base, first: first - base.1, last: last - base.1, ..self }
    }
}

#[derive(Default)]
pub struct Stage {
    grow: Grow,
    held: [Held; 2],
    backdrop: bool,
    /// While the game redraws plane A for another place in its map: that place, and the rows it has done.
    next: i32,
    redrawn: BTreeSet<i32>,
    /// Plane B holds a spell in place of the backdrop.
    spell: bool,
    /// The game has redrawn the ground behind everything for a spell.
    lowered: bool,
    /// Plane B is the whole backdrop (see `STILL_BACKDROP`).
    still: bool,
    /// Plane B is 6A's (see `SHORT_BACKDROP`).
    short: bool,
    /// The wagon's moving parts, or none in other scenes.
    parts: Vec<MovingPart>,
    restored: bool,
}

impl Stage {
    /// The stage's width in cells.
    fn columns(&self, m: &Machine) -> i32 {
        if self.held[0].grid == WAGON_GRID { WAGON_END - CHUNK_W } else { (Map::of(m, 0).width - 2) * CHUNK_W }
    }

    fn place(&mut self, m: &Machine, round: &mut Round) {
        let (ram, [a, b]) = (m.ram, RECORDS);
        let (h, v) = (h_scroll(m.vdp, 0, 100), v_scroll(m.vdp, 0));
        let (x, y) = (nearest(ram.u16(a + 10) - 256, -h, 512), nearest(ram.s16(a + 2), v, plane_height(m)));
        self.backdrop = sane(m, 1);
        let routine = scroll_routine(m);
        self.still = routine == STILL_BACKDROP;
        self.short = routine == SHORT_BACKDROP;
        let redrawing = ram.u16(REDRAWING) != 0;
        let restored = std::mem::take(&mut self.restored);
        for (layer, held) in self.held.iter_mut().enumerate() {
            let map = Map::of(m, layer);
            // While the game redraws a plane its record counts through the rows: the place before that still holds.
            let mut now = base(ram, layer);
            let same = held.grid == map.grid;
            if layer == 1 && self.short && same {
                now.0 = held.base.0;
            }
            if redrawing && held.settled && same {
                // A spell's redraws leave the column alone, so it still tells a loaded state from the place shown before.
                if ram.u8(SPELL_STEP) != 0 {
                    held.base.0 = now.0;
                } else if restored && layer == 0 && map.grid == WAGON_GRID && now.0 == AFTER_WAGON {
                    // Reloading from later in the same stage can leave both origins on the new ground.
                    // While the row counts down, follow_redraw needs the old origin for rows still on the wagon.
                    held.base.0 = if (0..CHUNK_H).contains(&now.1) { CHUNK_W } else { now.0 };
                }
                continue;
            }
            // The mark stays set long after a redraw, but the row only moves during one: two readings alike are sound.
            let settled = !redrawing || same && now.1 == held.base.1;
            if layer == 0 && !same {
                self.parts = if map.grid == WAGON_GRID { MovingPart::all(m) } else { Vec::new() };
            }
            *held = Held { settled, ..Held::now(m, layer).at(&map, now) };
        }
        // Lines with a scroll of their own are placed from the record's, not from line 0's. 6A's record keeps its scroll
        // only.
        let far_x = if self.short { -ram.s16(b) } else { ram.u16(b + 10) - 256 };
        let far_v = v_scroll(m.vdp, 1);
        let far_y = if self.backdrop { nearest(ram.s16(b + 2), far_v, plane_height(m)) } else { 0 };
        round.layers = [
            Layer { x, y, scroll_x: h, scroll_y: v },
            Layer { x: far_x, y: far_y, scroll_x: -far_x & 0x3ff, scroll_y: far_v },
        ];
        if self.short && self.backdrop {
            self.find_backdrop(m, round);
        }
    }

    /// Where 6A's backdrop lies in its map. The record's column stays at the one the plane was drawn from, at the stage's
    /// start or again after a spell, wherever the scroll was then. Only an exact fit will do.
    fn find_backdrop(&mut self, m: &Machine, round: &Round) {
        let held = self.held[1].base.0;
        if !self.backdrop_gone(m, round, 0) {
            return;
        }
        let record = RECORDS[1];
        let drawn = m.ram.u8(record + 4) * CHUNK_W + m.ram.u8(record + 5) + 6 + (-round.layers[1].x >> 3);
        for x in (0..=64).flat_map(|away| [drawn + away, drawn - away]) {
            self.held[1].base.0 = x;
            if !self.backdrop_gone(m, round, 0) {
                return;
            }
        }
        self.held[1].base.0 = held;
    }

    /// Whether plane B does not hold the backdrop's map where the console shows it.
    fn backdrop_gone(&self, m: &Machine, round: &Round, limit: i32) -> bool {
        let Layer { x, y, .. } = round.layers[1];
        let map = Map::of(m, 1);
        let mut bad = 0;
        for n in 0..28 {
            // These rows have moved on from the map long before.
            if m.ram.u8(STILL_ROWS + n + 2) != 0 {
                continue;
            }
            let (mut cells, mut plane) = ([0; 40], [0; 40]);
            self.from_map(&map, 1, x >> 3, (y >> 3) + n, &mut cells);
            plane_row(m.vdp, 1, x >> 3, (y >> 3) + n, &mut plane);
            bad += cells.iter().zip(&plane).filter(|(a, b)| a != b).count() as i32;
            if bad > limit {
                return true;
            }
        }
        false
    }

    /// A row of a layer's map, in the layer's own cells.
    fn from_map(&self, map: &Map, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        let (base_x, base_y) = self.held[layer].base;
        map.row(x + base_x, y + base_y, row);
    }

    /// Plane A's entries from the stage's map, with the wagon's moving parts as they stand now. `seen`: a part caught half
    /// way through a redraw may show rows of two of its pictures, and gives what the plane has.
    fn ground(&self, m: &Machine, map: &Map, x: i32, y: i32, seen: bool, row: &mut [i32]) {
        let (held_x, base_y) = self.held[0].base;
        let base_x = if self.redrawn.contains(&y) { self.next } else { held_x };
        map.row(x + base_x, y + base_y, row);
        for part in self.parts.iter().filter(|p| (p.y..p.y + p.height).contains(&(y + base_y))) {
            for (x, cell) in (x..).zip(row.iter_mut()) {
                if let Some(n) = part.place(x + base_x, y + base_y) {
                    *cell = part.pictures[part.shown][n];
                }
                let Some(n) = part.place(x + held_x, y + base_y).filter(|_| seen) else { continue };
                let entry = plane_cell(m.vdp, 0, x, y);
                let known = part.pictures.iter().any(|p| (p[n] ^ entry) & 0x7fff == 0);
                *cell = if known { entry } else { part.pictures[part.shown][n] };
            }
        }
        if self.lowered {
            row.iter_mut().for_each(|cell| *cell &= 0x7fff);
        }
    }

    /// Whether plane A shows the stage, with at most `MISMATCH_LIMIT` cells that differ in the bits of `mask`. The rows
    /// beside the map are left out: a shake shows them, and the map cannot say what they hold.
    fn ground_shown(&self, m: &Machine, mask: i32) -> bool {
        let map = Map::of(m, 0);
        let x = nearest(m.ram.u16(RECORDS[0] + 10) - 256, -h_scroll(m.vdp, 0, 100), 512) >> 3;
        let y = nearest(m.ram.s16(RECORDS[0] + 2), v_scroll(m.vdp, 0), plane_height(m)) >> 3;
        let (mut bad, mut drawn) = (0, false);
        for y in (y..y + 28).filter(|y| (self.held[0].first..self.held[0].last).contains(y)) {
            let (mut cells, mut plane) = ([0; 40], [0; 40]);
            self.ground(m, &map, x, y, true, &mut cells);
            plane_row(m.vdp, 0, x, y, &mut plane);
            drawn |= cells.iter().chain(&plane).any(|c| c & 0x7ff != 0);
            bad += cells.iter().zip(&plane).filter(|(a, b)| (*a ^ *b) & mask != 0).count() as i32;
            if bad > MISMATCH_LIMIT {
                return false;
            }
        }
        drawn
    }

    /// Once the wagon has gone the game moves the ground on to another part of its map, and takes some frames to redraw
    /// the plane. Each row is drawn from whichever place the console shows it at.
    fn follow_redraw(&mut self, m: &Machine, round: &Round) {
        let (held, base_y) = self.held[0].base;
        self.next = base(m.ram, 0).0;
        self.redrawn.clear();
        if self.next == held {
            return;
        }
        let (map, x) = (Map::of(m, 0), round.layers[0].x >> 3);
        for y in self.held[0].first..self.held[0].last {
            let (mut plane, mut after, mut now) = ([0; 40], [0; 40], [0; 40]);
            plane_row(m.vdp, 0, x, y, &mut plane);
            map.row(x + self.next, y + base_y, &mut after);
            map.row(x + held, y + base_y, &mut now);
            let same = |cells: &[i32; 40]| cells.iter().zip(&plane).filter(|(a, b)| a == b).count();
            if same(&after) > same(&now) {
                self.redrawn.insert(y);
            }
        }
    }

    /// Which picture each moving part of the wagon shows, by its cells in the plane. The plane holds from 6 cells left of
    /// the screen to 56 right of its left edge; a part past that keeps its last one.
    fn follow_parts(&mut self, m: &Machine, round: &Round) {
        let (base_x, base_y) = self.held[0].base;
        let left = round.layers[0].x >> 3;
        for part in &mut self.parts {
            let mut best = 0;
            for n in 0..part.pictures.len() {
                let same = |&(k, &entry): &(i32, &i32)| {
                    let (x, y) = (part.x - base_x + k % part.width, part.y - base_y + k / part.width);
                    (left - 6..=left + 56).contains(&x) && (plane_cell(m.vdp, 0, x, y) ^ entry) & 0x7fff == 0
                };
                let same = (0..).zip(&part.pictures[n]).filter(same).count();
                if same > best || same > 0 && same == best && n == part.shown {
                    best = same;
                    part.shown = n;
                }
            }
        }
    }

    /// Plane B's entries: the backdrop's map, or the plane itself where the map is not what the game shows.
    fn far(&self, m: &Machine, round: &Round, x: i32, y: i32, row: &mut [i32]) {
        if self.spell {
            // The plane once, centred on the console's picture: a wider view has nothing more of the spell, a taller one
            // only pieces.
            let line = y * 8 - round.at[1].y;
            if line > -8 && line < SCREEN_HEIGHT {
                plane_row(m.vdp, 1, x, y, row);
                let first = round.at[1].x >> 3;
                let beside = (x - first..).zip(row).filter(|(x, _)| !(-12..52).contains(x));
                beside.for_each(|(_, cell)| *cell = 0);
            }
            return;
        }
        if !self.backdrop {
            return;
        }
        let Held { first, last, .. } = self.held[1];
        if (first..last).contains(&y) {
            let n = y - (m.ram.s16(RECORDS[1] + 2) >> 3) + 2;
            if self.still || (0..32).contains(&n) && m.ram.u8(STILL_ROWS + n) != 0 {
                return plane_row(m.vdp, 1, x, y, row);
            }
        }
        let map = Map::of(m, 1);
        self.from_map(&map, 1, x, y, row);
        // Past the columns 6A ever draws, its map has stray tiles in front of everything: clear sky there, as round them.
        if self.short && row.iter().any(|cell| cell & 0x8000 != 0) {
            let mut sky = vec![0; row.len()];
            self.from_map(&map, 1, x, first, &mut sky);
            row.iter_mut().zip(sky).filter(|(cell, _)| **cell & 0x8000 != 0).for_each(|(cell, sky)| *cell = sky);
        }
    }

    /// The game updates the counters by replacing the art of three fixed sprites. Only this group is moved: other pieces
    /// near the top are dialogue and fighters.
    fn counters(&self, m: &Machine, round: &mut Round) {
        round.sprites.fill(Place::Game);
        let Margins { left, right, .. } = round.margins;
        let by = left - if round.asked.displays_at_edges { 0 } else { (left + right) >> 1 };
        if by == 0 {
            return;
        }
        let table = (m.vdp.reg[5] as i32 & 126) << 9;
        let vram = &m.vdp.vram[..];
        let sprite = |n: i32| {
            let at = table + n * 8;
            let (x, attr) = (40 + 32 * n, 0x831e + 16 * n);
            let there = (vram.u16(at), vram.u16(at + 4), vram.u16(at + 6)) == (140, attr, 128 + x);
            there.then(|| Place::Moved(Sprite { x: x - by, y: 12, size: vram.u8(at + 2), attr, bank: false }))
        };
        if let (Some(a), Some(b), Some(c)) = (sprite(0), sprite(1), sprite(2)) {
            round.sprites[..3].copy_from_slice(&[a, b, c]);
        }
    }
}

impl Scene for Stage {
    const ROWS_OUTSIDE: bool = true;

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.restored = true;
            // A wheel outside the plane has no match in follow_parts. Start with the map's own
            // picture until the restored plane supplies one, never a pose from another moment.
            for part in &mut self.parts {
                part.shown = 0;
            }
        }
    }

    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let playing = round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT) && in_play(m);
        // To begin with, the map alone must fit.
        let shown = || {
            let map = Stage { held: [Held::now(m, 0), Held::default()], ..Stage::default() };
            map.ground_shown(m, 0xffff)
        };
        if !self.grow.step(playing, is_dark(m.vdp), shown) {
            return None;
        }
        self.place(m, round);
        let mut margins = round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT);
        let spare = margins.left + margins.right;
        let at = round.layers[0].x + (self.held[0].base.0 - CHUNK_W) * 8;
        margins.left = before(SCREEN_WIDTH, spare, self.columns(m) * 8, at);
        margins.right = spare - margins.left;
        Some(margins)
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        self.counters(m, round);
        if is_dark(m.vdp) || !in_play(m) {
            return false;
        }
        let step = m.ram.u8(SPELL_STEP);
        let casting = (5..=7).contains(&step) || step == 10;
        // The first and last of these steps still show the backdrop, or show it again.
        self.spell = casting && if self.still { step != 7 } else { self.backdrop_gone(m, round, MISMATCH_LIMIT) };
        self.follow_parts(m, round);
        self.follow_redraw(m, round);
        self.lowered = false;
        if self.ground_shown(m, 0xffff) {
            return true;
        }
        // For a spell the game redraws the ground without its priority bits, so that the spell is in front of all of it.
        self.lowered = casting;
        self.lowered && self.ground_shown(m, 0x7fff)
    }

    fn cells(&mut self, m: &Machine, round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if layer == 1 {
            self.far(m, round, x, y, row);
        } else if (self.held[0].first..self.held[0].last).contains(&y) {
            self.ground(m, &Map::of(m, 0), x, y, false, row);
        } else {
            plane_row(m.vdp, 0, x, y, row);
        }
    }

    fn cover(&mut self, m: &Machine, round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let (base_x, _) = self.held[0].base;
        let Held { first, last, .. } = self.held[0];
        // A shake shows the row beside the map, on the console's own lines (see `line`). Past that the map ends in black.
        let line = y * 8 - round.at[0].y;
        let shaken = y == first - 1 && line > -8 || y == last && line < SCREEN_HEIGHT;
        if !(first..last).contains(&y) && !shaken {
            return row.fill(BLACK);
        }
        let columns = self.columns(m);
        for (_, cell) in (x + base_x - CHUNK_W..).zip(row.iter_mut()).filter(|(x, _)| !(0..columns).contains(x)) {
            *cell = BLACK;
        }
        // A taller view can reach below the backdrop, where its map only repeats a filler: black, where the ground lets it
        // through.
        let below = round.asked.height > SCREEN_HEIGHT && self.backdrop && line >= SCREEN_HEIGHT;
        if !shaken && below && line + round.at[1].y >= self.held[1].last * 8 {
            let mut ground = vec![0; row.len()];
            self.ground(m, &Map::of(m, 0), x, y, false, &mut ground);
            for (cell, _) in row.iter_mut().zip(ground).filter(|(_, entry)| clear(m, *entry)) {
                *cell = BLACK;
            }
        }
    }

    fn lines(&self, m: &Machine) -> Option<u64> {
        let [a, b] = &self.held;
        let all = [self.columns(m), a.base.0, a.base.1, a.first, a.last, b.first, i32::from(self.backdrop && !self.spell)];
        Some(all.iter().fold(0, |sum: u64, &n| sum.wrapping_mul(1021).wrapping_add(n as u32 as u64)))
    }

    /// Fighters past the map's ends still show, because the game keeps them in the chip's list at their real places. Above
    /// and below the picture `cover` knows whole cells only: while a shake has part of a cell on the console's picture, the
    /// lines beyond are made black here where the map has none for them.
    fn line(&mut self, m: &Machine, round: &Round, y: i32, line: &mut Line) {
        let left = round.at[0].x - round.margins.left;
        let width = line.dots.len() as i32;
        if (0..SCREEN_HEIGHT).contains(&y) {
            let start = (CHUNK_W - self.held[0].base.0) * 8 - left;
            let end = start + self.columns(m) * 8;
            for x in (0..start.min(width)).chain(end.max(0)..width) {
                let sprite = line.sprites[x as usize];
                if sprite & 15 != 0 {
                    line.dots[x as usize] = sprite & 63;
                }
            }
            return;
        }
        let ground = round.at[0].y + y;
        let past = !(self.held[0].first * 8..self.held[0].last * 8).contains(&ground);
        // Above the backdrop there is nothing behind the ground.
        let no_backdrop = y < 0 && self.backdrop && !self.spell && round.at[1].y + y < self.held[1].first * 8;
        if past {
            line.dots.fill(BLACK);
        } else if no_backdrop {
            let mut cells = vec![0; width as usize / 8 + 2];
            self.ground(m, &Map::of(m, 0), left >> 3, ground >> 3, false, &mut cells);
            for (n, _) in (0..).zip(cells).filter(|(_, entry)| clear(m, *entry)) {
                let from = n * 8 - (left & 7);
                line.dots[from.clamp(0, width) as usize..(from + 8).clamp(0, width) as usize].fill(BLACK);
            }
        }
    }
}
