// SPDX-License-Identifier: GPL-3.0-only
//! The Humans' own pictures, read from the cartridge as the game reads them: the ground of a level (background pieces and
//! the squares of its map) and the sprites. Some sets are packed; the game's own routine unpacks them on a second processor.

use crate::level::*;
use shared::twin::Twin;
use shared::Bytes;
use std::collections::HashMap;

const WORLDS: i32 = 0x66d42;
const UNPACK: u32 = 0x51722;
const PACKED: u32 = 0x524e_4301;
/// Which worlds have a sky: one colour of the background that changes every 8 lines down the picture.
const SKIES: i32 = 0x365b0;
const SKY: u8 = 31;
const SKY_BANDS: usize = 23;
/// The background's own size in tiles: it scrolls half as far as the ground, so the whole level needs no more.
const FAR: [usize; 2] = [52, 32];
const NEAR: [usize; 2] = [LEVEL_W as usize / 8, LEVEL_H as usize / 8];
/// Squares from this number on are the starting places of people and things, not ground.
const FIRST_PLACE: u8 = 0xa9;
const HUT: u8 = 0xb9;
const HUT_DOWN: i32 = 0x37f40;
/// Sprite frames: which picture (or none) and its palette and mirroring, then the pictures.
const FRAMES: i32 = 0x31a5e;
const FRAME_COUNT: i32 = 0x11e;
const PICTURES: i32 = 0x54202;
const SMALL: i32 = 0x64942;
const SMALL_EACH: i32 = 0x600;
const SMALLEST: i32 = 0x64342;
const SMALLEST_EACH: i32 = 0x100;
/// Frames whose picture is in one packed set, by the frame's picture number.
const SET: i32 = 0x5e536;
const SET_TILE: i32 = 0x31ed6;
const SET_SIZE: i32 = 0x31fd0;
const BEASTS: i32 = 0x5f206;
const BEAST_FRAMES: i32 = 0x30662;
const FLYERS: i32 = 0x5ec06;
const FLYER_LOOKS: i32 = 0x30530;
const FLYER_FRAMES: i32 = 0x305aa;
const SPRINGS: i32 = 0x62f26;
const SPRING_EACH: i32 = 0x302;
/// The pictures of the actions, 16 x 24 each, and after them the rope.
const ICONS: i32 = 0x53242;
const ICON_BYTES: i32 = 6 * 32;
const ROPE_TILE: i32 = 0x48 + 0x1e;

fn bytes(rom: &[u8], at: i32, many: i32) -> &[u8] {
    rom.get(at as usize..(at + many) as usize).unwrap_or(&[])
}

/// The console's colour word as red, green, blue.
fn colour(word: i32) -> [u8; 4] {
    let part = |shift: i32| ((word >> shift & 7) * 0x24) as u8;
    [part(1), part(5), part(9), 255]
}

pub(super) fn world_at(rom: &[u8], world: i32, field: i32) -> i32 {
    rom.u32(rom.u32(WORLDS + (world - 1) * 4) as i32 + field) as i32
}

fn unpack(rom: &[u8], from: i32) -> Vec<u8> {
    let size = rom.u32(from + 4) as usize;
    // Its own stack and tables lie at the top of work memory; no set of the game's comes near.
    if rom.u32(from) != PACKED || size > 0xf000 {
        return Vec::new();
    }
    let mut twin = Twin::new(rom.to_vec());
    let mut r = [0; 16];
    (r[8], r[9], r[15]) = (from as u32, 0xff_0000, 0xff_fff0);
    // The return address is 0, where the cartridge's vectors are: getting there is the end.
    twin.start(UNPACK, r);
    if !twin.run(0, 4_000_000, |_, _| {}) || twin.strayed() {
        return Vec::new();
    }
    twin.ram()[..size].to_vec()
}

/// A picture of colour numbers, 0 for see through.
#[derive(Clone)]
pub struct Picture {
    pub w: usize,
    pub h: usize,
    pub px: Vec<u8>,
}

/// One 8 x 8 tile into a picture of colour numbers, with the word's palette and mirroring.
fn tile(to: &mut Picture, x: usize, y: usize, tiles: &[u8], number: i32, word: i32) {
    let Some(dots) = tiles.get(number as usize * 32..number as usize * 32 + 32) else { return };
    let palette = (word >> 9 & 0x30) as u8;
    for row in 0..8 {
        let line = if word & 0x1000 != 0 { 7 - row } else { row } * 4;
        for col in 0..8 {
            let c = if word & 0x800 != 0 { 7 - col } else { col };
            let two = dots[line + c / 2];
            let ink = if c & 1 != 0 { two & 15 } else { two >> 4 };
            if ink != 0 {
                to.px[(y + row) * to.w + x + col] = palette | ink;
            }
        }
    }
}

/// Tiles as the console draws a sprite: down first, then across.
fn sprite(tiles: &[u8], first: i32, across: usize, down: usize, word: i32) -> Picture {
    let mut to = Picture { w: across * 8, h: down * 8, px: vec![0; across * down * 64] };
    for col in 0..across {
        let x = if word & 0x800 != 0 { across - 1 - col } else { col } * 8;
        for row in 0..down {
            tile(&mut to, x, row * 8, tiles, first + (col * down + row) as i32, word);
        }
    }
    to
}

/// Two sprites of 32 x 24 side by side.
fn pair(tiles: &[u8], look: i32) -> Picture {
    let mut parts = [sprite(tiles, 0, 4, 3, look), sprite(tiles, 12, 4, 3, look)];
    if look & 0x800 != 0 {
        parts.reverse();
    }
    let px = (0..24).flat_map(|y| parts.iter().flat_map(move |one| one.px[y * 32..][..32].to_vec())).collect();
    Picture { w: 64, h: 24, px }
}

/// A walking dinosaur's 24 tiles at a step, and how the game shows them; from the fifteenth step on it looks the other way.
pub fn beast(rom: &[u8], step: i32) -> Option<(&[u8], i32)> {
    let at = BEASTS + rom.u16(BEAST_FRAMES + step.rem_euclid(14) * 2);
    (0..28).contains(&step).then(|| (bytes(rom, at, 24 * 32), if step >= 14 { 0x6800 } else { 0x6000 }))
}

/// The pictures of one world, each read once.
pub struct Art {
    pub world: i32,
    pub colours: Vec<[u8; 4]>,
    set: Vec<u8>,
    tiles: Vec<u8>,
    /// The first tile of the background's set.
    second: i32,
    /// By what `Figure` calls it, and "icon" for the actions.
    pub sprites: HashMap<(&'static str, i32), Picture>,
    /// The ground, and the map it was made from.
    pub ground: Vec<[u8; 4]>,
    pub map: Vec<u8>,
    /// Another number whenever the ground changed.
    pub drawn: u32,
}

impl Art {
    pub fn new(rom: &[u8], world: i32) -> Art {
        let mut tiles = unpack(rom, world_at(rom, world, 0));
        let second = (tiles.len() / 32) as i32;
        tiles.extend(unpack(rom, world_at(rom, world, 4)));
        let palette = world_at(rom, world, 0x1c);
        let mut art = Art {
            world,
            colours: (0..64).map(|i| colour(rom.u16(palette + i * 2))).collect(),
            set: unpack(rom, SET),
            tiles,
            second,
            sprites: HashMap::new(),
            ground: Vec::new(),
            map: Vec::new(),
            drawn: 0,
        };
        for n in action::LADDER..=action::ROPE {
            art.sprites.insert(("icon", n), sprite(bytes(rom, ICONS + (n - 1) * ICON_BYTES, ICON_BYTES), 0, 2, 3, 0x6000));
        }
        art
    }

    /// Reads the picture of a figure, if it has one.
    pub fn make(&mut self, rom: &[u8], art: &'static str, n: i32) {
        if self.sprites.contains_key(&(art, n)) {
            return;
        }
        let springs = SPRINGS + (self.world - 1) * SPRING_EACH;
        let one = match art {
            "frame" => self.frame(rom, n),
            "beast" => beast(rom, n).map(|(tiles, word)| pair(tiles, word)),
            // By the beat of its wings.
            "flyer" => (0..12).contains(&n).then(|| {
                let look = rom.u8(FLYER_LOOKS + n);
                let at = FLYERS + rom.u16(FLYER_FRAMES + (look & 3) * 2);
                sprite(bytes(rom, at, 12 * 32), 0, 4, 3, if look & 0x80 != 0 { 0x6800 } else { 0x6000 })
            }),
            "spring" => Some(pair(bytes(rom, springs + 2, 24 * 32), rom.u16(springs))),
            "rope" => Some(sprite(bytes(rom, ICONS + ROPE_TILE * 32, 64), 0, 1, 2, 0x6000)),
            _ => None,
        };
        if let Some(one) = one {
            self.sprites.insert((art, n), one);
        }
    }

    /// A frame of people and things, by the game's own number.
    fn frame(&self, rom: &[u8], n: i32) -> Option<Picture> {
        if !(0..FRAME_COUNT).contains(&n) {
            return None;
        }
        let (picture, look) = (rom.s16(FRAMES + n * 4), rom.u16(FRAMES + n * 4 + 2));
        let count = rom.u16(PICTURES);
        let small = |from: i32, each: i32, which: i32| sprite(bytes(rom, from + (self.world - 1) * each + which * 128, 128), 0, 2, 2, look);
        match picture {
            0x3b6.. => return Some(small(SMALLEST, SMALLEST_EACH, picture - 0x3b6)),
            0x384.. => return Some(small(SMALL, SMALL_EACH, picture - 0x384)),
            _ if picture < 0 || picture >= count => return None,
            _ => {}
        }
        let packed = rom.u8(SET_TILE + picture);
        let entry = PICTURES + 4 + picture * 4;
        let size = if packed == 0xff { rom.u8(entry) } else { rom.u8(SET_SIZE + picture) };
        let (across, down) = ((size >> 2 & 3) as usize + 1, (size & 3) as usize + 1);
        if packed != 0xff {
            return Some(sprite(&self.set, packed, across, down, look));
        }
        let at = PICTURES + 4 + count * 4 + rom.u16(entry + 2) * 32;
        Some(sprite(bytes(rom, at, (across * down * 32) as i32), 0, across, down, look))
    }

    /// Draws the ground again when the map changed: the background drawn out to the level's size, then the squares.
    pub fn draw_ground(&mut self, rom: &[u8], map: &[u8]) {
        if map == self.map {
            return;
        }
        self.map = map.to_vec();
        self.drawn += 1;
        let world = self.world;
        let mut far = vec![0; FAR[0] * FAR[1]];
        let mut near = vec![0; NEAR[0] * NEAR[1]];
        let table = world_at(rom, world, 0x10);
        let mut a = world_at(rom, world, 0x0c);
        while rom.s16(a) >= 0 {
            // The game gives places in bytes of its screen map: two a tile.
            let at = [rom.u16(a + 2) >> 1, rom.u16(a + 4) >> 1];
            lay(&mut far, FAR, rom, table, rom.u16(a), at, |word| (word + self.second) & 0x1fff | 0x2000);
            a += 6;
        }
        let squares = world_at(rom, world, 0x20);
        let place = |i: usize| [(i % COLUMNS as usize) as i32 * 2, (i / COLUMNS as usize) as i32 * 2];
        for (i, &square) in map.iter().enumerate().filter(|(_, &square)| square < FIRST_PLACE) {
            lay(&mut near, NEAR, rom, squares, i32::from(square), place(i), |word| word);
        }
        // The hut everyone comes from: the last piece of the table, by the square that marks its place.
        if let Some(hut) = map.iter().position(|&square| square == HUT) {
            let [x, y] = place(hut);
            let at = [x, y - 4 + (rom.u8(HUT_DOWN + world - 1) >> 1)];
            lay(&mut near, NEAR, rom, squares, rom.u16(squares + 2) - 1, at, |word| word);
        }
        let draw = |words: &[i32], [w, h]: [usize; 2]| {
            let mut to = Picture { w: w * 8, h: h * 8, px: vec![0; w * h * 64] };
            for (i, &word) in words.iter().enumerate() {
                tile(&mut to, i % w * 8, i / w * 8, &self.tiles, word & 0x7ff, word);
            }
            to
        };
        let (far, near) = (draw(&far, FAR), draw(&near, NEAR));
        let sky = world_at(rom, world, 0x2c);
        let has_sky = rom.u8(SKIES + world - 1) != 0;
        self.ground = (0..near.px.len())
            .map(|i| {
                let (x, y) = (i % near.w, i / near.w);
                let behind = far.px[y * far.h / near.h * far.w + x * far.w / near.w];
                match if near.px[i] != 0 { near.px[i] } else { behind } {
                    SKY if has_sky => colour(rom.u16(sky + (y * SKY_BANDS / near.h) as i32 * 2)),
                    ink => self.colours[ink as usize],
                }
            })
            .collect();
    }
}

/// One of the game's pieces, a block of tiles from a table of them, laid at a place in tiles.
fn lay(to: &mut [i32], [w, h]: [usize; 2], rom: &[u8], table: i32, n: i32, [x, y]: [i32; 2], word: impl Fn(i32) -> i32) {
    if n >= rom.u16(table + 2) {
        return;
    }
    let mut a = table + rom.u16(table + 4 + n * 2);
    let (across, down) = (rom.u16(a), rom.u16(a + 2));
    a += 4;
    for row in y..y + down {
        for col in x..x + across {
            if (0..h as i32).contains(&row) && (0..w as i32).contains(&col) {
                to[row as usize * w + col as usize] = word(rom.u16(a));
            }
            a += 2;
        }
    }
}
