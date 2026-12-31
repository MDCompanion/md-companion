// SPDX-License-Identifier: GPL-3.0-only
//! What stands outside the console's picture. The game keeps up to 30 things awake, from 64 pixels to the left of its
//! picture to 24 to the right, and gives the chip those that begin left of its right edge. Everything further off waits in
//! the part's list. Both are laid out here in the game's own way, with pictures unpacked from the cartridge.

use crate::level::*;
use crate::things::{things, DOOR, STONE};
use shared::Bytes;
use std::collections::HashMap;
use widescreen::{Bank, Margins, Sprite};

/// Which of the places is taken ($FF: none), and the things there, 16 bytes each: place at 0 and 2, how it acts at 4,
/// moves at 5, kind at 6, step at 7.
const TAKEN: i32 = 0x25a;
const AWAKE: i32 = 0xe200;
const COUNT: i32 = 30;
/// Bits of a thing's byte 13: not hidden; to be taken away.
const THERE: i32 = 0x04;
const LEAVES: i32 = 0x40;
/// Two addresses for each kind: what it looks like, and the pictures of its steps ($795E). In work memory from power-on;
/// read in the cartridge.
const LOOKS: i32 = 0x9b2;
/// Where the cartridge has the first content of work memory.
pub const WORK: i32 = 0x7c000;
/// The picture of a stone in each part of each world.
const STONES: i32 = 0xd5d8;
/// The paths some things follow ($7BF4).
const PATHS: i32 = 0x8f2;
/// Where the sprite list just made lies ($8666), and what the status display at its head is made of ($1C64): only then is
/// there play.
pub const MADE: i32 = 0x1eb8;
pub const DISPLAY_Y: [i32; 2] = [0x148, 0x149];
pub const DISPLAY: i32 = 0xa000;
/// Not 0 until the interrupt has taken the picture the game has laid out ($86D4).
const WAITS: i32 = 0x1e9c;

/// Kinds that never turn round ($79EE).
const ONE_WAY: [i32; 6] = [0x10, 0x1f, 0x25, 0x26, 0x33, 0x3f];
const SPIDER: i32 = 0x2e;
const SNAKE: i32 = 0x3b;
const BUBBLE: i32 = 0x3f;
/// Acts of a thing that is not drawn, and of those that look to the left from the start.
const UNSEEN: i32 = 0x0f;
const LOOKS_LEFT: [i32; 3] = [0x0c, 0x81, 0x82];
const MAX: usize = 300;

/// The palette of a kind ($7A2E): most use the third.
fn palette(kind: i32) -> i32 {
    match kind {
        0x37 => 0,
        0x1e | 0x2c | 0x43..=0x45 => 0x2000,
        _ => 0x4000,
    }
}

#[derive(Clone, Copy)]
struct Part {
    x: i32,
    y: i32,
    /// The chip's size bits: across and down, less one.
    size: i32,
    attr: i32,
    kind: i32,
    /// The first of its tiles among those of its kind.
    tile: i32,
}

/// An address of the cartridge's own, or of work memory as it is after power-on.
fn source(at: u32) -> i32 {
    if at >> 16 == 0xff { WORK + (at & 0xffff) as i32 } else { at as i32 }
}

/// The tiles of a kind, 32 bytes each ($AB7C): as they are, or runs of one colour along the rows or down the columns.
fn kind_tiles(rom: &[u8], kind: i32) -> Vec<u8> {
    unpacked(rom, rom.u32(source(rom.u32(WORK + LOOKS + kind * 8)) + 8) as i32)
}

/// The tiles packed at this place of the cartridge.
pub fn unpacked(rom: &[u8], at: i32) -> Vec<u8> {
    let mut tiles = Vec::new();
    let mut at = at as usize;
    let byte = |at: &mut usize| {
        *at += 1;
        rom.get(*at - 1).copied().unwrap_or(0)
    };
    while at < rom.len() && rom[at] != 0 && tiles.len() < 0x10000 {
        let packed = byte(&mut at);
        if packed == 2 {
            tiles.extend((0..32).map(|_| byte(&mut at)));
            continue;
        }
        let mut pixels = Vec::new();
        loop {
            let run = byte(&mut at);
            pixels.extend(std::iter::repeat_n(run & 15, usize::from(run >> 4)));
            if rom.get(at).is_none_or(|&next| next & 0xf0 == 0) {
                break;
            }
        }
        let pixel = |i: usize| pixels.get(if packed == 4 { (i & 7) * 8 + (i >> 3) } else { i }).copied().unwrap_or(0);
        tiles.extend((0..64).step_by(2).map(|i| pixel(i) << 4 | pixel(i + 1)));
    }
    tiles
}

#[derive(Default)]
pub struct Sprites {
    /// Of the picture the game has laid out, and of the one the chip shows.
    parts: Vec<Part>,
    shown: Vec<Part>,
    /// The game has laid out a picture since a part began to load.
    laid: bool,
    /// The camera of the picture now shown, and of the one that waits for the interrupt.
    pub camera: [i32; 2],
    waiting: [i32; 2],
    pub margins: Margins,
    tiles: HashMap<i32, Vec<u8>>,
}

fn camera(ram: &[u8]) -> [i32; 2] {
    [ram.s16(CAMERA_X), ram.s16(CAMERA_Y)]
}

impl Sprites {
    /// The game has laid out a picture and put it by for the next interrupt.
    pub fn laid(&mut self, rom: &[u8], ram: &[u8]) {
        self.laid = true;
        self.look(rom, ram);
    }

    /// A part is about to be loaded: until its first picture is laid out, the chip shows it where the camera is.
    pub fn loads(&mut self) {
        self.laid = false;
        self.parts.clear();
    }

    /// A picture is laid out and goes up with the next interrupt.
    fn waits(&self, ram: &[u8]) -> bool {
        self.laid && ram.u16(WAITS) != 0
    }

    /// The camera of the picture on its way.
    pub fn coming(&self, ram: &[u8]) -> [i32; 2] {
        if self.waits(ram) { self.waiting } else { self.camera }
    }

    /// The camera of what the chip shows before the next interrupt, where no picture has been laid out for it.
    pub fn follow(&mut self, ram: &[u8], fresh: bool) {
        self.laid |= fresh;
        if !fresh && self.laid {
            return;
        }
        self.camera = camera(ram);
        self.waiting = self.camera;
        self.shown.clear();
    }

    /// Before each frame, which begins with the interrupt. `fresh`: the picture before this one belongs to another moment.
    pub fn step(&mut self, rom: &[u8], ram: &[u8], fresh: bool) {
        if fresh {
            self.look(rom, ram);
        } else if !self.waits(ram) {
            return;
        }
        self.camera = self.waiting;
        self.shown.clone_from(&self.parts);
    }

    fn look(&mut self, rom: &[u8], ram: &[u8]) {
        self.waiting = camera(ram);
        self.parts.clear();
        // The game shows its things not while a part comes up out of the dark, or stands still behind another screen.
        let list = (ram.u32(MADE) & 0xffff) as i32;
        let in_play = DISPLAY_Y.contains(&(ram.u16(list) & 0x1ff)) && ram.u16(list + 4) & 0xe000 == DISPLAY;
        if self.margins == Margins::default() || part_size(rom, ram).is_none() || !self.laid || !in_play {
            return;
        }
        self.awake(rom, ram);
        self.asleep(rom, ram);
    }

    fn awake(&mut self, rom: &[u8], ram: &[u8]) {
        for n in 0..COUNT {
            let at = AWAKE + n * 16;
            let flags = ram.u8(at + 13);
            if ram.u8(TAKEN + n) == 0xff || flags & THERE == 0 || flags & LEAVES != 0 {
                continue;
            }
            let act = ram.u8(at + 4) & 0x9f;
            let kind = ram.u8(at + 6);
            let x = ram.s16(at) - self.waiting[0];
            let y = ram.s16(at + 2) - self.waiting[1];
            // The rest the game gives the chip itself, also what is left of its picture.
            if kind == DOOR || act == UNSEEN || (x < 320 && y < 304) {
                continue;
            }
            let steps = source(rom.u32(WORK + LOOKS + kind * 8 + 4));
            let picture = match kind {
                BUBBLE => i32::from(ram.u16(at + 8) == 0xffff),
                _ => rom.u8(steps + ram.u8(at + 7)),
            };
            let left = looks_left(rom, ram, act, ram.u8(at + 5), ram.u8(at + 10) & 0x3f);
            self.thing(rom, ram, kind, picture, [x, y], left);
        }
    }

    /// What the game has not brought out yet, where it will stand once it has.
    fn asleep(&mut self, rom: &[u8], ram: &[u8]) {
        for t in things(rom, ram) {
            if t.awake || t.gone || t.hidden || t.kind == DOOR || t.act == UNSEEN {
                continue;
            }
            let x = t.x - self.waiting[0];
            let y = t.y - self.waiting[1];
            // Inside its picture the game waits until nobody sees the place.
            if x > -16 && x < 320 && y > 0 && y < 224 {
                continue;
            }
            let steps = source(rom.u32(WORK + LOOKS + t.kind * 8 + 4));
            let picture = if t.kind == BUBBLE { 0 } else { rom.u8(steps) };
            let left = looks_left(rom, ram, t.act, t.moves, 0);
            self.thing(rom, ram, t.kind, picture, [x, y], left);
        }
    }

    fn thing(&mut self, rom: &[u8], ram: &[u8], kind: i32, picture: i32, [x, y]: [i32; 2], left: bool) {
        if kind >= 0x47 {
            return;
        }
        let picture = match kind {
            STONE => rom.u8(STONES + ram.u8(WORLD) * 8 + ram.u8(PART)),
            SNAKE => 0,
            _ => picture,
        };
        self.picture(rom, kind, picture, [x, y], left && !ONE_WAY.contains(&kind));
        if kind != SPIDER {
            return;
        }
        // Its leg goes up to the top of the part.
        self.picture(rom, kind, 0, [x, y], false);
        let high = y + self.waiting[1] - 16;
        for n in 0..high >> 5 {
            self.picture(rom, kind, 5, [x, y - n * 32], false);
        }
    }

    /// One picture of a kind ($83C0): its pieces, counted from its left and its foot.
    fn picture(&mut self, rom: &[u8], kind: i32, picture: i32, [x, y]: [i32; 2], turned: bool) {
        if !(-400..=720).contains(&x) || !(-400..=720).contains(&y) {
            return;
        }
        let look = source(rom.u32(WORK + LOOKS + kind * 8));
        if picture >= rom.u16(look) {
            return;
        }
        let across = rom.u16(look + 16);
        let at = source(rom.u32(look + 20 + picture * 4));
        let first = rom.u16(at + 6);
        let own = palette(kind) | if turned { 0x800 } else { 0 };
        for n in 0..rom.u16(at).min(40) {
            let at = at + 2 + n * 8;
            let size = rom.u8(at + 2) & 15;
            let entry = rom.u16(at + 4);
            let wide = ((size >> 2) + 1) * 8;
            let px = rom.s16(at + 6);
            self.parts.push(Part {
                x: if turned { x + across - px - wide } else { x + px },
                y: y - rom.s16(at),
                size,
                attr: (own + entry - (first & 0x7ff)) & 0xf800,
                kind,
                tile: entry & 0x7ff,
            });
        }
    }

    /// The pieces of the picture now shown that reach into the margins, with their tiles in the bank.
    pub fn show(&mut self, rom: &[u8], bank: &mut Bank, extras: &mut Vec<Sprite>) {
        extras.clear();
        let m = self.margins;
        for p in &self.shown {
            let (wide, high) = ((p.size >> 2) + 1, (p.size & 3) + 1);
            if p.x >= 320 + m.right || p.x + wide * 8 <= -m.left || p.y >= 224 + m.bottom || p.y + high * 8 <= -m.top {
                continue;
            }
            let tiles = &mut self.tiles;
            let load = || {
                let all = tiles.entry(p.kind).or_insert_with(|| kind_tiles(rom, p.kind));
                let mut piece = vec![0; (wide * high * 32) as usize];
                let from = &all[all.len().min(p.tile as usize * 32)..];
                let length = piece.len().min(from.len());
                piece[..length].copy_from_slice(&from[..length]);
                Some(piece)
            };
            if let Some(tile) = bank.place((p.kind << 16 | p.tile << 4 | (wide * high - 1)) as u32, load) {
                extras.push(Sprite { x: p.x, y: p.y, size: p.size, attr: p.attr | tile, bank: true });
            }
            if extras.len() == MAX {
                break;
            }
        }
    }
}

/// Which way a thing looks ($7B7E): the game's 4, to the left of how it was drawn.
fn looks_left(rom: &[u8], ram: &[u8], act: i32, moves: i32, step: i32) -> bool {
    match moves >> 6 {
        0 => LOOKS_LEFT.contains(&act),
        1 => (moves & 0x1f) >> 3 == 1,
        3 => false,
        _ => {
            let path = rom.u32(ram.u32(PATHS) as i32 + (moves & 15) * 4) as i32;
            let goes = (0..=step).rev().map(|n| rom.u16(path + n * 2)).find(|&go| go != 0x8080 && go >= 0x100);
            goes.is_some_and(|go| go & 0xff != 0 && go & 0x80 == 0)
        }
    }
}
