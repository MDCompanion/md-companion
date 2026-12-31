// SPDX-License-Identifier: GPL-3.0-only
//! What stands outside the console's picture. The game keeps up to 32 creatures and 32 loose pieces of the level near the
//! camera and moves them wherever they are, and only then leaves out what its own picture does not show. Everything further
//! off waits in a list, with its place. All of it is laid out here in the game's own way, with its pictures from the cartridge.

use crate::level::*;
use shared::Bytes;
use widescreen::{Bank, Margins, Sprite};

/// The camera the next picture is made for.
const CAMERA_X: i32 = 0x8f6a;
const CAMERA_Y: i32 = 0x8f6c;
const COUNT: i32 = 32;
/// Awake creatures, 44 bytes each: kind at 1 (negative: none), place at 2 and 6, step of the movement at $18, movement at $16.
pub const CREATURES: i32 = 0x9c36;
const CREATURE: i32 = 44;
/// What the game knows of each kind, 64 bytes, and the lists of pictures of the movements.
const KINDS: i32 = 0xdb16;
const MOVEMENTS: i32 = 0xeed6;
/// The pictures of things to pick up, 128 bytes each.
const THINGS: i32 = 0x3a600;
/// What still sleeps: place and kind, six bytes each; $FFFF for a kind is awake, a negative place ends the list.
pub const ASLEEP: i32 = 0xb4f6;
pub(crate) const PLACES: i32 = 84;
/// Where the ground lies in a block, four columns to a long word.
const GROUND: i32 = 0x90b8;
const MAX: usize = 400;

#[derive(Clone, Copy)]
struct Far {
    x: i32,
    y: i32,
    /// In tiles.
    across: i32,
    down: i32,
    attr: i32,
    /// Where its pixels are in the cartridge, or none for tiles that are in video memory.
    pixels: Option<i32>,
    order: i32,
}

#[derive(Default)]
pub struct Things {
    far: Vec<Far>,
    camera: [i32; 2],
    margins: Margins,
}

impl Things {
    /// Lists what stands within `margins` of the console's picture.
    pub fn list(&mut self, rom: &[u8], ram: &[u8], margins: Margins) {
        self.margins = margins;
        self.camera = [ram.s16(CAMERA_X), ram.s16(CAMERA_Y)];
        self.far.clear();
        self.asleep(rom, ram);
        self.pieces(rom, ram);
        self.creatures(rom, ram);
        // In front as in the game's own list: the lower number, and of two the same the later one.
        self.far.reverse();
        self.far.sort_by_key(|s| s.order);
        if turned_over(ram) {
            for s in &mut self.far {
                s.y = 224 - s.y - s.down * 8;
                s.attr ^= 0x1000;
            }
        }
    }

    pub fn clear(&mut self) {
        self.far.clear();
    }

    pub fn show(&self, rom: &[u8], bank: &mut Bank, extras: &mut Vec<Sprite>) {
        extras.clear();
        for s in &self.far {
            let size = (s.across - 1) << 2 | (s.down - 1);
            let sprite = |attr, bank| Sprite { x: s.x, y: s.y, size, attr, bank };
            let Some(pixels) = s.pixels else {
                extras.push(sprite(s.attr, false));
                continue;
            };
            let length = s.across * s.down;
            let tiles = || rom.get(pixels as usize..(pixels + length * 32) as usize).map(<[u8]>::to_vec);
            if let Some(tile) = bank.place((pixels * 16 + length - 1) as u32, tiles) {
                extras.push(sprite(s.attr | tile, true));
            }
            if extras.len() == MAX {
                break;
            }
        }
    }

    /// The game itself shows a piece of this size here ($6316, $632A).
    fn shown(x: i32, y: i32, width: i32, height: i32) -> bool {
        x > -width && x < 0x150 && y > -height && y < 0xe8
    }

    fn near(&self, ram: &[u8], x: i32, y: i32, width: i32, height: i32) -> bool {
        let m = self.margins;
        let [top, bottom] = if turned_over(ram) { [m.bottom, m.top] } else { [m.top, m.bottom] };
        x < 320 + m.right && x + width > -m.left && y < 224 + bottom && y + height > -top
    }

    /// The four quarters of a block that has come loose; its tiles are in video memory like the level's.
    fn block(&mut self, rom: &[u8], ram: &[u8], word: i32, [x, y]: [i32; 2], order: i32) {
        let (x, y) = (x - self.camera[0], y - self.camera[1]);
        if Self::shown(x, y, 16, 16) || !self.near(ram, x, y, 16, 16) {
            return;
        }
        for n in 0..4 {
            let attr = block_cell(rom, ram, word & 0x1ff, n >> 1, n & 1);
            self.far.push(Far { x: x + (n >> 1) * 8, y: y + (n & 1) * 8, across: 1, down: 1, attr, pixels: None, order });
        }
    }

    fn thing(&mut self, ram: &[u8], kind: i32, x: i32, y: i32, awake: bool) {
        let (x, y) = (x - self.camera[0], y - self.camera[1]);
        if (awake && Self::shown(x, y, 16, 16)) || !self.near(ram, x, y, 16, 16) {
            return;
        }
        self.far.push(Far { x, y, across: 2, down: 2, attr: 0, pixels: Some(THINGS + (kind & 0xff) * 128), order: 4 });
    }

    fn pieces(&mut self, rom: &[u8], ram: &[u8]) {
        for n in 0..LOOSE_COUNT {
            let at = LOOSE + n * LOOSE_SIZE;
            let what = ram.u16(at);
            if what == 0 {
                continue;
            }
            let (x, y) = (ram.s16(at + 2), ram.s16(at + 6));
            if what >= 0xe000 {
                self.thing(ram, what, x, y + ram.s16(at + 0x22), true);
                continue;
            }
            // Two by two, a row, or a column ($8DA2).
            let shape = ram.u8(at + 0x1f);
            let order = if what >= 0xd000 && what & 0x800 == 0 { 4 } else { 0 };
            for i in 0..if shape == 1 { 8 } else { 4 } {
                let word = ram.u16(at + 10 + i * 2);
                if word == 0 {
                    break;
                }
                let dx = match shape {
                    1 => i,
                    0 => i & 1,
                    _ => 0,
                };
                let dy = match shape {
                    1 => 0,
                    0 => i >> 1,
                    _ => i,
                };
                self.block(rom, ram, word, [x + dx * 16, y + dy * 16], order);
            }
        }
    }

    fn creatures(&mut self, rom: &[u8], ram: &[u8]) {
        let from = self.camera[0] & !15;
        for n in 0..COUNT {
            let at = CREATURES + n * CREATURE;
            if ram.u8(at + 1) & 0x80 != 0 {
                continue;
            }
            let kind = KINDS + ram.u8(at + 1) * 64;
            // Beaten, or sent home; a guardian stays while it falls to pieces.
            if ram.u8(at + 11) & 0x80 != 0 && rom.u8(kind + 0x3e) == 0 {
                continue;
            }
            let (x, y) = (ram.s16(at + 2), ram.s16(at + 6));
            let down = y - self.camera[1];
            let whole = x - from > -rom.u16(kind + 0x1e) && x - from <= 0x150 && down > -rom.u16(kind + 0x20) && down <= 0xe8;
            let blink = ram.u8(at + 12);
            let creature = Creature {
                kind,
                x,
                y,
                movement: ram.u8(at + 0x16),
                step: ram.u8(at + 0x18),
                round: ram.u8(at + 0x2a) & 8 != 0,
                blink: blink != 0 && blink & 8 == 0,
                shown: whole,
            };
            self.creature(rom, ram, creature);
        }
    }

    fn creature(&mut self, rom: &[u8], ram: &[u8], c: Creature) {
        let list = MOVEMENTS + rom.u16(c.kind + 0x14 + c.movement * 2);
        let mut next = rom.u16(list + c.step);
        if next == 0xffff {
            next = rom.u16(list);
        }
        if next & 0x8000 != 0 {
            return;
        }
        let mut part = list + next;
        let mut order = rom.s16(c.kind + 0x22);
        let signed = |at: i32| i32::from(rom.u8(at) as u8 as i8);
        for _ in 0..16 {
            if rom.u16(part) & 0x8000 != 0 {
                break;
            }
            if rom.u16(part + 20) & 0x8000 == 0 {
                order = 3;
            }
            let units = signed(part + 18).max(1);
            let height = rom.u8(part + 19);
            let turned = rom.u32(part + 8) as i32;
            let dx = signed(part + 16);
            let swap = c.round && turned != 0;
            let pixels = if swap { turned } else { rom.u32(part) as i32 };
            let x = if swap { c.x + rom.u16(c.kind + 0x1e) - units * 16 - dx } else { c.x + dx } - self.camera[0];
            let y = c.y + signed(part + 17) - self.camera[1];
            if !(c.shown && Self::shown(x, y, units * 16, height)) && self.near(ram, x, y, units * 16, height) {
                let flip = |bit: i32, attr: i32| if pixels >> 24 & bit != 0 { attr } else { 0 };
                let attr = if c.blink { 0x4000 } else { rom.u8(part + 4) << 8 } ^ flip(1, 0x800) ^ flip(2, 0x1000);
                self.picture(pixels & 0xffffff, attr, [x, y], units, height, order & 15);
            }
            part += 20;
        }
    }

    /// Rows of up to 32 lines, each from pieces of up to 32 pixels; turned round, the first piece is the last ($26A2,
    /// $10D2, $F26, $FE8).
    fn picture(&mut self, mut pixels: i32, attr: i32, [x, y]: [i32; 2], units: i32, height: i32, order: i32) {
        for row in (0..height).step_by(32) {
            let down = (((height - row).min(32) - 8) >> 3) + 1;
            if down <= 0 {
                return;
            }
            for unit in (0..units).step_by(2) {
                let wide = (units - unit).min(2);
                let left = if attr & 0x800 != 0 { x + (units - unit - wide) * 16 } else { x + unit * 16 };
                self.far.push(Far { x: left, y: y + row, across: wide * 2, down, attr, pixels: Some(pixels), order });
                pixels += wide * 2 * down * 32;
            }
        }
    }

    /// What the game has not woken yet, where it will stand once it has ($6452, $64E0, $927C). Pieces of the level are
    /// still in the map.
    fn asleep(&mut self, rom: &[u8], ram: &[u8]) {
        for n in 0..PLACES {
            let at = ASLEEP + n * 6;
            let kind = ram.u16(at + 4);
            if ram.u8(at) & 0x80 != 0 {
                return;
            }
            if kind == 0xffff || kind < 0xe000 {
                continue;
            }
            let (x, y) = (ram.u16(at), ram.u16(at + 2));
            if kind < 0xf000 {
                self.thing(ram, kind, x, y, false);
            } else {
                let [x, y] = home(rom, ram, kind, x, y);
                let kind = KINDS + (kind & 0xff) * 64;
                let asleep = Creature { kind, x, y, movement: 0, step: 0, round: false, blink: false, shown: false };
                self.creature(rom, ram, asleep);
            }
        }
    }
}

struct Creature {
    kind: i32,
    x: i32,
    y: i32,
    movement: i32,
    step: i32,
    /// Turned round.
    round: bool,
    blink: bool,
    /// The game draws the parts of this one that its own picture has room for.
    shown: bool,
}

/// Where a creature with this place in the list stands once it is awake.
fn home(rom: &[u8], ram: &[u8], kind: i32, mut x: i32, mut y: i32) -> [i32; 2] {
    let own = KINDS + (kind & 0xff) * 64;
    let (width, height) = (rom.u16(own + 0x1e), rom.u16(own + 0x20));
    if rom.u8(own + 0x35) & 0x80 == 0 {
        x -= (width - 16) >> 1;
        y -= height - 16;
    }
    if rom.u16(own + 0x24) != 1 {
        y = standing(ram, x + (width >> 1), y, height).unwrap_or(y);
    }
    [x, y]
}

/// The height at which something this tall stands on the ground under it ($6640).
fn standing(ram: &[u8], x: i32, y: i32, height: i32) -> Option<i32> {
    let foot = (y + height) & 0xfff0;
    if foot & 0x8000 != 0 {
        return None;
    }
    let (col, row) = (x >> 4, foot >> 4);
    let ground = |word: i32| {
        let mut line = ram.u32(GROUND + (word & 0x1ff) * 4);
        if word & 0x200 != 0 {
            line = (!line).rotate_left(16);
        }
        (((line & 0xffff) >> (!x & 12)) & 15) as i32
    };
    let (above, at) = (block_word(ram, col, row - 1), block_word(ram, col, row));
    let own = if at & 0xe000 != 0 { foot - height + ground(at) } else { 0 };
    let found = if own != 0 && above & 0xe000 != 0 {
        own
    } else {
        let under = block_word(ram, col, row + 1);
        if own == 0 && under & 0xe000 != 0 { foot - height + 16 + ground(under) } else { own }
    };
    (found != 0).then_some(found)
}
