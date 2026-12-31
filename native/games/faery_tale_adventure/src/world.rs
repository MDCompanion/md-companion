// SPDX-License-Identifier: GPL-3.0-only
//! The whole world as the cartridge holds it, as tile maps with its letters and menu pictures, and which squares belong to
//! which place.
//!
//! The world is 128 x 128 squares of 256 x 256 pixels, each a number in a map. Everything under a roof or underground is a
//! further map of the same width below it, 32 squares high. A square is 16 x 8 blocks of 16 x 32 pixels, a block is 8 tiles.
//! Which blocks and tiles a number means depends on the region, named in a file table.

use crate::places::{INSIDE, NEAR, OUTSIDE, RINGS, STONE_RING, WIDE};
use mdpages::ui::Colour;
use mdpages::ui::Land;
use shared::Bytes;
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

pub(crate) const SQUARE: i32 = 256;
const ACROSS: i32 = 128;
const OUTSIDE_ROWS: i32 = 128;
const ROWS: i32 = 160;
/// The first pixel row of the map of what is under a roof.
pub const INSIDE_Y: i32 = OUTSIDE_ROWS * SQUARE;

const FILES: i32 = 0x1ac92;
const CHARSETS: i32 = 0x1acf6;
pub const CHARSET_TABLE: i32 = 0x1ad18;
const CHARSET_COUNT: i32 = 11;
const BLOCKS: i32 = 0x1e742;
const BANK_BYTES: i32 = 0x300;
const SQUARE_TABLES: [i32; 2] = [0x21d58, 0x21f5c];
const SQUARE_BLOCKS: i32 = 128;
const MAPS: i32 = 0x30568;
const TILES: usize = 0x385b4;
/// The first tile number the regions' tiles go to in the console's video memory.
const FIRST_TILE: usize = 32;
const PALETTE: i32 = 0x13b88;
const REGIONS: usize = 10;
const PLACES: i32 = 0x1c7c0;
/// Outside and inside, the bytes a square's number is looked up in: from, to, and which place.
const INSIDE_PLACES: i32 = 0x58;
const DOORS: i32 = 0x1b0ca;
const DOOR_COUNT: i32 = 83;
const LETTERS: usize = 0x12ac2;
const ICON_TABLE: i32 = 0x1a998;
const ICON_TILES: usize = 0x13dc8;
const ICON_TILE_COUNT: usize = 274;
pub(crate) const ICON_PALETTE: i32 = 0x13be8;
/// The square the game shows where the hidden city is until it can be entered.
const SAND: u8 = 0xfe;
/// The regions under a roof: houses and caves.
const HOUSES: usize = 8;
const CAVES: usize = 9;
const BLACK: Colour = [0, 0, 0, 255];

/// Tiles as the cartridge keeps them, one after another: four ways of writing the 32 bytes, told by the first byte.
fn unpack_tiles(rom: &[u8], mut at: usize, count: usize) -> Vec<u8> {
    let mut out = vec![0; count * 32];
    for tile in out.chunks_exact_mut(32) {
        let byte = |i: usize| rom.get(i).copied().unwrap_or(0);
        match byte(at) {
            0xff => {
                (0..32).for_each(|i| tile[i] = byte(at + 1 + i));
                at += 33;
            }
            // Two colours, a bit a pixel.
            0xaa => {
                let two = [byte(at + 1) >> 4, byte(at + 1) & 15];
                for p in (0..64).step_by(2) {
                    let bits = byte(at + 2 + (p >> 3)) >> (6 - (p & 6));
                    tile[p >> 1] = two[usize::from(bits >> 1 & 1)] << 4 | two[usize::from(bits & 1)];
                }
                at += 10;
            }
            // Runs: a nibble says how many follow, or how many times the next colour stands.
            0x11 => {
                let end = at + usize::from(byte(at + 1));
                let mut n = (at + 2) * 2;
                let mut nibble = || {
                    let half = byte(n >> 1) >> if n & 1 != 0 { 0 } else { 4 };
                    n += 1;
                    half & 15
                };
                let mut p = 0;
                let mut put = |colour: u8| {
                    if p < 64 {
                        tile[p >> 1] |= if p & 1 != 0 { colour } else { colour << 4 };
                    }
                    p += 1;
                    p
                };
                let (mut filled, mut read) = (0, 0);
                while filled < 64 && read < (end - at - 2) * 2 {
                    let head = nibble();
                    read += 1;
                    if head & 8 != 0 {
                        let colour = nibble();
                        read += 1;
                        (0..17 - head).for_each(|_| filled = put(colour));
                    } else {
                        for _ in 0..=head {
                            filled = put(nibble());
                            read += 1;
                        }
                    }
                }
                at = end;
            }
            // Four colours, two bits a pixel.
            first => {
                let second = byte(at + 1);
                let four = [first >> 4, first & 15, second >> 4, second & 15];
                let of = |bits: u8| four[usize::from(bits & 3)];
                for k in 0..16 {
                    let b = byte(at + 2 + k);
                    tile[k * 2] = of(b >> 6) << 4 | of(b >> 4);
                    tile[k * 2 + 1] = of(b >> 2) << 4 | of(b);
                }
                at += 18;
            }
        }
    }
    out
}

/// A colour of the console's palette, at the brightness the game's maps are drawn with.
fn colour(word: i32) -> Colour {
    let level = |n: i32| ((n * 255 + 7) / 14) as u8;
    [level(word & 14), level(word >> 4 & 14), level(word >> 8 & 14), 255]
}

fn is_city(col: i32, row: i32) -> bool {
    (col == 26 || col == 27) && (row == 75 || row == 76)
}

/// A picture of the game's menu.
pub struct Icon {
    pub width: usize,
    pub height: usize,
    pub pixels: Vec<Option<Colour>>,
}

#[derive(Clone)]
pub struct Place {
    /// Its first square, row by row: a number that never changes.
    pub id: i32,
    pub name: String,
    pub ring: bool,
    /// The middle of its squares in pixels of the world, or none for a wide stretch of land.
    pub middle: Option<[i32; 2]>,
}

/// The rows of a letter of the game's own font in the cartridge, eight of them with a bit for each pixel. There is no
/// capital O: the nought stands for it.
pub(crate) fn letter(rom: &[u8], code: u8) -> [u8; 8] {
    let index = match code {
        b'O' => b'0' - 32,
        80.. => code - 33,
        _ => code.saturating_sub(32),
    };
    std::array::from_fn(|row| rom.get(LETTERS + usize::from(index) + row * 90).copied().unwrap_or(0))
}

pub struct World {
    rom: Vec<u8>,
    /// By region: the tile for each of the 2048 tile numbers, if it has one.
    tile_of: Vec<Vec<Option<u16>>>,
    tiles: Vec<u8>,
    /// The squares under a roof that are caves.
    caves: HashSet<i32>,
    /// By square: the place it belongs to, worked out when first asked.
    places: RefCell<HashMap<i32, Option<Place>>>,
}

impl World {
    pub fn new(rom: &[u8]) -> World {
        let last = CHARSET_TABLE + (CHARSET_COUNT - 1) * 6;
        let count = (rom.u16(last) + rom.u16(last + 2)) as usize;
        let tile_of = (0..REGIONS as i32)
            .map(|region| {
                let mut tiles = vec![None; 2048];
                for k in 0..3 {
                    let set = rom.u8(CHARSETS + region * 3 + k);
                    if k != 0 && set == 0 {
                        continue;
                    }
                    let [from, length, to] = [0, 2, 4].map(|o| rom.u16(CHARSET_TABLE + set * 6 + o) as usize);
                    for i in 0..length {
                        if let Some(slot) = tiles.get_mut(FIRST_TILE + to + i) {
                            *slot = Some((from + i) as u16);
                        }
                    }
                }
                tiles
            })
            .collect();
        let tiles = unpack_tiles(rom, TILES, count);
        let mut world = World { rom: rom.to_vec(), tile_of, tiles, caves: HashSet::new(), places: RefCell::default() };
        world.caves = world.find_caves();
        world
    }

    /// The number of the square in a column and row of the world. Without `city` there is sand where the hidden city is.
    fn square(&self, col: i32, row: i32, city: bool) -> u8 {
        if !city && is_city(col, row) {
            return SAND;
        }
        self.rom.u8(MAPS + row * ACROSS + col) as u8
    }

    /// The blocks of a square, as the region reads them.
    fn blocks(&self, region: usize, number: u8) -> &[u8] {
        let set = self.rom.u8(FILES + region as i32 * 10 + 6) as usize;
        let table = SQUARE_TABLES[set.min(1)];
        let data = table + self.rom.u32(table) as i32;
        let at = (data + self.rom.u16(table + 4 + i32::from(number) * 2)) as usize;
        self.rom.get(at..at + SQUARE_BLOCKS as usize).unwrap_or(&[])
    }

    /// The region a square belongs to: 0 to 7 outside, then houses and caves.
    fn region(&self, col: i32, row: i32) -> usize {
        if row >= OUTSIDE_ROWS {
            if self.caves.contains(&(row * ACROSS + col)) { CAVES } else { HOUSES }
        } else {
            ((row >> 5) * 2 + (col >> 6)) as usize
        }
    }

    /// Each square under a roof is of the kind the nearest door leads to, over squares that are not empty.
    fn find_caves(&self) -> HashSet<i32> {
        // Nothing but the black of the world's last corner.
        let black: HashSet<u8> = self.blocks(HOUSES, self.square(ACROSS - 1, ROWS - 1, true)).iter().copied().collect();
        let mut kind: HashMap<i32, usize> = HashMap::new();
        let mut next = Vec::new();
        let reach = |at: i32, region: usize, kind: &mut HashMap<i32, usize>, next: &mut Vec<i32>| {
            let (col, row) = (at.rem_euclid(ACROSS), at.div_euclid(ACROSS));
            let empty = || self.blocks(HOUSES, self.square(col, row, true)).iter().all(|b| black.contains(b));
            if kind.contains_key(&at) || !(OUTSIDE_ROWS..ROWS).contains(&row) || empty() {
                return;
            }
            kind.insert(at, region);
            next.push(at);
        };
        for door in 0..DOOR_COUNT {
            let at = DOORS + door * 10;
            let [y, inside_x, inside_y] = [2, 4, 6].map(|o| self.rom.u16(at + o));
            let region = if self.rom.u8(at + 9) == 1 { HOUSES } else { CAVES };
            if y < INSIDE_Y {
                reach((inside_y >> 8) * ACROSS + (inside_x >> 8), region, &mut kind, &mut next);
            }
        }
        let mut i = 0;
        while let Some(&at) = next.get(i) {
            i += 1;
            for step in [-1, 1, -ACROSS, ACROSS] {
                reach(at + step, kind[&at], &mut kind, &mut next);
            }
        }
        kind.into_iter().filter(|&(_, region)| region == CAVES).map(|(at, _)| at).collect()
    }

    /// Which place a square is by the game's own table, 0 for none.
    fn number_of(&self, col: i32, row: i32) -> usize {
        let inside = row >= OUTSIDE_ROWS;
        let number = i32::from(self.square(col, row, true));
        let table = PLACES + if inside { INSIDE_PLACES } else { 0 };
        let found = (0..64).map(|i| table + i * 3).find(|&at| (self.rom.u8(at)..=self.rom.u8(at + 1)).contains(&number));
        let Some(place) = found.map(|at| self.rom.u8(at + 2) as usize) else { return 0 };
        if inside {
            return place;
        }
        let region = self.region(col, row);
        match place {
            // The rock of the mountains and the rock of the south are the same squares.
            4 if region & 1 != 0 => 0,
            4 if region > 3 => 5,
            15 if col >= 0x30 => 0,
            _ => place,
        }
    }

    pub fn inside_name(&self, x: i32, y: i32) -> &'static str {
        INSIDE.get(self.number_of(x >> 8, y >> 8)).unwrap_or(&INSIDE[0])
    }

    /// The place outside at a pixel of the world, or none in open country.
    pub fn place(&self, x: i32, y: i32) -> Option<Place> {
        let (col, row) = (x >> 8, y >> 8);
        if !(0..OUTSIDE_ROWS).contains(&row) || !(0..ACROSS).contains(&col) {
            return None;
        }
        let square = row * ACROSS + col;
        if let Some(known) = self.places.borrow().get(&square) {
            return known.clone();
        }
        let number = self.number_of(col, row);
        let Some(&plain) = OUTSIDE.get(number).filter(|n| !n.is_empty()) else {
            self.places.borrow_mut().insert(square, None);
            return None;
        };
        // Every square of the same place that touches this one, corners too.
        let mut all = HashSet::from([square]);
        let mut next = vec![square];
        while let Some(one) = next.pop() {
            for &[dc, dr] in NEAR {
                let (c, r) = (one % ACROSS + dc, one / ACROSS + dr);
                let to = r * ACROSS + c;
                if (0..ACROSS).contains(&c) && (0..OUTSIDE_ROWS).contains(&r) && self.number_of(c, r) == number && all.insert(to) {
                    next.push(to);
                }
            }
        }
        let ring = number as i32 == STONE_RING;
        let named = RINGS.iter().find(|&&(c, r, _)| all.contains(&(r * ACROSS + c)));
        let span = |part: fn(i32) -> i32| {
            let values = all.iter().map(|&s| part(s));
            (values.clone().min().unwrap_or(0) + values.max().unwrap_or(0) + 1) * SQUARE / 2
        };
        let place = Place {
            id: all.iter().copied().min().unwrap_or(square),
            name: match named {
                Some((_, _, name)) if ring => format!("Ring: {name}"),
                _ => plain.to_string(),
            },
            ring,
            middle: (all.len() <= WIDE as usize).then(|| [span(|s| s % ACROSS), span(|s| s / ACROSS)]),
        };
        let mut places = self.places.borrow_mut();
        for one in all {
            places.insert(one, Some(place.clone()));
        }
        Some(place)
    }

    /// The rows of a letter of the game's own font.
    pub fn letter(&self, code: u8) -> [u8; 8] {
        letter(&self.rom, code)
    }

    /// One of the pictures of the game's menu by its number there.
    pub fn icon(&self, number: i32) -> Icon {
        let (width, height): (usize, usize) = match number {
            ..=5 => (16, 24),
            ..=29 => (16, 16),
            _ => (32, 24),
        };
        let tiles = unpack_tiles(&self.rom, ICON_TILES, ICON_TILE_COUNT);
        let mut pixels = vec![None; width * height];
        for t in 0..width * height / 64 {
            let entry = ICON_TABLE + self.rom.u16(ICON_TABLE + number * 2) + t as i32 * 2;
            let start = self.rom.u16(entry) as usize * 32;
            let (left, top) = (t / (height / 8) * 8, t % (height / 8) * 8);
            for p in 0..64 {
                let pair = tiles.get(start + p / 2).copied().unwrap_or(0);
                let ink = i32::from(if p & 1 != 0 { pair & 15 } else { pair >> 4 });
                if ink != 0 {
                    pixels[(top + p / 8) * width + left + p % 8] = Some(colour(self.rom.u16(ICON_PALETTE + ink * 2)));
                }
            }
        }
        Icon { width, height, pixels }
    }
}

/// Rows of squares worked out at a time: a whole map at once would hold up a frame.
const ROWS_A_STEP: i32 = 4;

/// The land outside, or what is under a roof, on its way to a tile map.
pub struct Making {
    pub under: bool,
    pub city: bool,
    row: i32,
    grid: Vec<u16>,
    pixels: Vec<Colour>,
    known: HashMap<(u16, usize, bool), u16>,
}

impl Making {
    pub fn new(under: bool, city: bool) -> Making {
        let rows = if under { ROWS - OUTSIDE_ROWS } else { OUTSIDE_ROWS };
        let cells = (ACROSS * SQUARE / 8) * (rows * SQUARE / 8);
        // Tile 0 of the map is all black.
        Making { under, city, row: 0, grid: vec![0; cells as usize], pixels: vec![BLACK; 64], known: HashMap::new() }
    }

    /// Works on for a few rows, and gives the map when it is whole.
    pub fn step(&mut self, world: &World) -> Option<Arc<Land>> {
        let (first, rows) = if self.under { (OUTSIDE_ROWS, ROWS - OUTSIDE_ROWS) } else { (0, OUTSIDE_ROWS) };
        let columns = (ACROSS * SQUARE / 8) as usize;
        let palette: [Colour; 32] = std::array::from_fn(|i| colour(world.rom.u16(PALETTE + i as i32 * 2)));
        for down in (self.row..rows).take(ROWS_A_STEP as usize) {
            for col in 0..ACROSS {
                let row = first + down;
                let region = world.region(col, row);
                for (b, &block) in world.blocks(region, world.square(col, row, self.city)).iter().enumerate() {
                    let bank = world.rom.u8(FILES + region as i32 * 10 + i32::from(block >> 6));
                    let at = BLOCKS + bank * BANK_BYTES + i32::from(block & 63) * 12;
                    for t in 0..8 {
                        // Twelve bits a tile: the palette's line and the tile number.
                        let [a, m, z] = [0, 1, 2].map(|o| world.rom.u8(at + (t >> 1) * 3 + o));
                        let word = if t & 1 != 0 { (m & 15) << 8 | z } else { a << 4 | m >> 4 };
                        let Some(tile) = world.tile_of[region][(word & 0x7ff) as usize] else { continue };
                        let line = if word & 0x800 != 0 { 16 } else { 0 };
                        // The caves are two dark greys on black: twice as bright here, to be told from what is not seen yet.
                        let lit = region == CAVES;
                        let number = *self.known.entry((tile, line, lit)).or_insert_with(|| {
                            let next = (self.pixels.len() / 64) as u16;
                            let start = usize::from(tile) * 32;
                            self.pixels.extend((0..64).map(|p| {
                                let pair = world.tiles.get(start + p / 2).copied().unwrap_or(0);
                                let ink = usize::from(if p & 1 != 0 { pair & 15 } else { pair >> 4 });
                                let [r, g, b, _] = palette[line + ink];
                                let twice = |v: u8| v.saturating_mul(2);
                                match ink {
                                    0 => BLACK,
                                    _ if lit => [twice(r), twice(g), twice(b), 255],
                                    _ => [r, g, b, 255],
                                }
                            }));
                            next
                        });
                        let x = col as usize * 32 + usize::from(b as u8 & 15) * 2 + (t >> 2) as usize;
                        let y = down as usize * 32 + (b >> 4) * 4 + (t & 3) as usize;
                        self.grid[y * columns + x] = number;
                    }
                }
            }
        }
        self.row += ROWS_A_STEP;
        if self.row < rows {
            return None;
        }
        Land::new(columns, std::mem::take(&mut self.grid), std::mem::take(&mut self.pixels)).map(Arc::new)
    }
}
