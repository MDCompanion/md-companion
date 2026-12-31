// SPDX-License-Identifier: GPL-3.0-only
//! The animals and objects the game has made but leaves out of its sprite list, because they are outside the console's
//! picture. They are shown in the margins, where the game's own drawing loop has them.
//!
//! Objects are records of $80 bytes in linked lists. Once a frame a loop walks the lists. For each object with a picture it
//! computes the object's middle on the console's picture, and draws it when that is within half its size of the picture. The
//! `Watch` below reads the object at that moment, because some are moved again later in the frame.
//!
//! A record names its animation (a pointer to a long, the sprite set, and a word, the animation in it) and its frame. The
//! first byte of a sprite set is its sort:
//!
//! - Sort 0: the long before the set is the address of its tiles. Byte 1 is the number of animations; from byte 2 on follows
//!   a word for each, its offset from the set. An animation is the number of its frames, then a word for each, its offset
//!   from the set. A frame is a list of pieces of 6 bytes: a word of flags (bits 11 to 14 as in the VDP's attribute; bit 0:
//!   the tiles of the piece before; bit 7: the last piece; bit 15: left out), a word with the VDP's size in the low 4 bits
//!   and half the offset of the tiles in the others, then x and y as signed bytes. The game sends the tiles to VRAM
//!   as it draws, so those of a far object come from the cartridge.
//! - A set whose tiles are in VRAM already: from byte 2 on a long for each frame, its address. A frame is a list of
//!   pieces of 8 bytes: a word y, the size, a spare byte, the VDP's attribute, a word x. The word $8000 in place of a y ends it.
//! - No set (a long 0): a small picture. The low byte of the frame is a place in the level's table: a word, the number of
//!   entries, then 6 bytes each: a word (bits 10 to 13 the VDP's size, the low 10 bits y + 128, bit 15: another piece
//!   follows), the VDP's attribute, a word x + 128. The top 5 bits of the frame change the attribute.
//!
//! The drawing routine is also given a word of flags. Its top 5 bits change every attribute, and bits 11 and 12 mirror the
//! frame.

use super::{memory, Ecco, SCREEN_HEIGHT, SCREEN_WIDTH};
use crate::{fnv, Bytes};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use std::collections::HashMap;
use widescreen::{Round, Sprite};

/// The most pieces of one object, against a damaged list, and of all shown in the margins.
const MAX_PIECES: usize = 80;
const MAX_SHOWN: usize = 160;
/// When the loop has not finished for this many frames, the game is doing something else and the objects are dropped.
const STALE_AFTER: u32 = 6;

/// Where a game has all this. `ram` addresses are offsets from $FF0000, `cartridge` addresses are whole.
pub struct Facts {
    /// The first and the last instruction of the loop.
    pub loop_start: u32,
    pub loop_end: u32,
    /// The instructions at which the record is in A2 and the object's place on the picture in the data registers `x` and `y`.
    pub placed: &'static [u32],
    pub x: usize,
    pub y: usize,
    /// The main loop waits here for VBlank, which sends the finished sprite list, and goes on at `wait_end`.
    pub wait: u32,
    pub wait_end: u32,
    /// Words of the cartridge these addresses are for. Another copy is left alone.
    pub expect: &'static [(u32, i32)],
    /// Offsets in a record.
    pub animation: i32,
    pub frame: i32,
    /// Half the object's width and height in pixels.
    pub half: fn(ram: &[u8], record: i32) -> [i32; 2],
    /// The game does not draw the object in this frame, because it blinks.
    pub hidden: fn(ram: &[u8], record: i32) -> bool,
    /// The sprite list in work RAM; its first word is 0 while the game shows no sprites.
    pub sprite_list: i32,
    /// The word of flags for the drawing routine, where the game passes one.
    pub flags: Option<i32>,
    /// The bits of the animation's number that count.
    pub animation_mask: i32,
    /// Whether a set of this sort has its tiles in VRAM.
    pub is_loaded: fn(sort: i32) -> bool,
    /// The second byte of such a set is the number of its frames.
    pub loaded_counted: bool,
    /// A long, the address of the level's small pictures.
    pub small_pictures: i32,
}

impl Facts {
    /// For a game whose objects beyond the picture are not drawn.
    pub const NONE: Facts = Facts {
        loop_start: 0,
        loop_end: 0,
        placed: &[],
        x: 0,
        y: 0,
        wait: 0,
        wait_end: 0,
        expect: &[],
        animation: 0,
        frame: 0,
        half: |_, _| [0; 2],
        hidden: |_, _| true,
        sprite_list: 0,
        flags: None,
        animation_mask: 0,
        is_loaded: |_| false,
        loaded_counted: false,
        small_pictures: 0,
    };
}

/// A piece of an object, placed on the console's picture.
#[derive(Clone, Debug, PartialEq)]
pub struct Piece {
    pub x: i32,
    pub y: i32,
    pub size: i32,
    /// As the VDP has it; for tiles in the cartridge without the tile number.
    pub attr: i32,
    /// The address of the tiles. None: they are in VRAM.
    pub tiles: Option<u32>,
}

fn across(size: i32) -> i32 {
    (size >> 2 & 3) * 8 + 8
}

fn down(size: i32) -> i32 {
    (size & 3) * 8 + 8
}

/// One frame of an animation.
#[derive(Clone, Copy, Default)]
pub struct Picture {
    /// The address of the sprite set.
    pub set: u32,
    pub animation: i32,
    pub frame: i32,
    pub flags: i32,
}

impl Picture {
    /// The picture named by a pointer in a record.
    pub fn of(rom: &[u8], ram: &[u8], pointer: i32, frame: i32, flags: i32) -> Option<Picture> {
        let (bytes, at) = memory(rom, ram, ram.u32(pointer), 6)?;
        Some(Picture { set: bytes.u32(at), animation: bytes.u16(at + 4), frame, flags })
    }

    /// Adds its pieces for an object at `x`, `y`.
    pub fn pieces(&self, facts: &Facts, rom: &[u8], ram: &[u8], [x, y]: [i32; 2], out: &mut Vec<Piece>) {
        let from = out.len();
        if self.set & 0xff_ffff == 0 {
            self.small(facts, rom, ram, out);
        } else {
            self.large(facts, rom, ram, out);
        }
        for piece in &mut out[from..] {
            (piece.x, piece.y) = (x + piece.x, y + piece.y);
        }
    }

    fn small(&self, facts: &Facts, rom: &[u8], ram: &[u8], out: &mut Vec<Piece>) {
        let Some((bytes, table)) = memory(rom, ram, ram.u32(facts.small_pictures), 2) else { return };
        for n in (self.frame & 0xff..bytes.u16(table)).take(MAX_PIECES) {
            let at = table + 2 + n * 6;
            let first = bytes.u16(at);
            out.push(Piece {
                x: bytes.s16(at + 4) - 128,
                y: (first & 0x3ff) - 128,
                size: first >> 10 & 15,
                attr: (bytes.u16(at + 2) ^ self.frame & 0xf800) | self.flags,
                tiles: None,
            });
            if first & 0x8000 == 0 {
                break;
            }
        }
    }

    fn large(&self, facts: &Facts, rom: &[u8], ram: &[u8], out: &mut Vec<Piece>) {
        let Some((bytes, at)) = memory(rom, ram, self.set.wrapping_sub(4), 8) else { return };
        let set = at + 4;
        // Mirrored, the game computes with the low byte alone.
        let (mirrored, upside_down) = (self.flags & 0x800 != 0, self.flags & 0x1000 != 0);
        let byte = |n: i32| n as i8 as i32;
        let sort = bytes.u8(set);
        if (facts.is_loaded)(sort) {
            if facts.loaded_counted && self.frame >= bytes.u8(set + 1) {
                return;
            }
            let Some((bytes, frame)) = memory(rom, ram, bytes.u32(set + 2 + self.frame * 4), 2) else { return };
            for n in 0..MAX_PIECES as i32 {
                let at = frame + n * 8;
                let size = bytes.u8(at + 2) & 15;
                out.push(Piece {
                    x: if mirrored { byte(-bytes.u8(at + 7) - across(size)) } else { bytes.s16(at + 6) },
                    y: if upside_down { byte(-bytes.u8(at + 1) - down(size)) } else { bytes.s16(at) },
                    size,
                    attr: bytes.u16(at + 4) ^ self.flags & 0xf800,
                    tiles: None,
                });
                if at + 18 > bytes.len() as i32 || bytes.u16(at + 8) == 0x8000 {
                    break;
                }
            }
            return;
        }
        let animation = self.animation & facts.animation_mask;
        if sort != 0 || animation >= bytes.u8(set + 1) {
            return;
        }
        let frames = set + bytes.s16(set + 2 + animation * 2);
        if self.frame >= bytes.u16(frames) {
            return;
        }
        let first = set + bytes.s16(frames + 2 + self.frame * 2);
        let mut tiles = 0;
        for at in (first..).step_by(6).take(MAX_PIECES) {
            if at < 0 || at + 6 > bytes.len() as i32 {
                break;
            }
            let own = bytes.u16(at);
            if own & 0x8000 != 0 {
                continue;
            }
            let second = bytes.u16(at + 2);
            let size = second & 15;
            if own & 1 == 0 {
                tiles = bytes.u32(set - 4).wrapping_add((second as u32 & 0xfff0) * 2) & 0xff_ffff;
            }
            out.push(Piece {
                x: if mirrored { byte(-bytes.u8(at + 4) - across(size)) } else { byte(bytes.u8(at + 4)) },
                y: if upside_down { byte(-bytes.u8(at + 5) - down(size)) } else { byte(bytes.u8(at + 5)) },
                size,
                attr: own & 0x7800 ^ self.flags & 0xf800,
                tiles: Some(tiles),
            });
            if own & 0x80 != 0 {
                break;
            }
        }
    }
}

/// Collects the far objects as the game's loop passes them. It changes nothing in the game.
#[derive(Default)]
pub struct Watch {
    /// The cartridge is the one `Facts` is for.
    known: bool,
    /// Of the loop now running, of the last one finished, and of the picture on the screen.
    building: Vec<Piece>,
    built: Vec<Piece>,
    shown: Vec<Piece>,
    /// The same for objects of `Ecco::OTHERS`.
    others: Vec<Piece>,
    others_shown: Vec<Piece>,
    /// Tiles already placed in this picture, keyed by their source address and length.
    frame_tiles: HashMap<(u32, i32), i32>,
    /// Frames begun since the loop last finished.
    idle: u32,
    waiting: bool,
}

impl Watch {
    pub fn power_on<E: Ecco>(&mut self, mem: &Mem, watches: &mut Watches) {
        let facts = E::FACTS;
        let is = |&(at, word): &(u32, i32)| mem.rom().u16(at as i32) == word;
        self.known = facts.expect.iter().all(is);
        if !self.known {
            return;
        }
        let own = [facts.loop_start, facts.loop_end, facts.wait, facts.wait_end];
        let others = E::OTHERS.iter().filter(|o| is(o)).map(|o| o.0);
        own.into_iter().chain(facts.placed.iter().copied()).chain(others).for_each(|pc| watches.code(pc));
    }

    pub fn reached<E: Ecco>(&mut self, cpu: &M68k, board: &Board) {
        let facts = E::FACTS;
        let pc = cpu.pc;
        if pc == facts.wait {
            self.waiting = true;
        } else if pc == facts.wait_end {
            self.waiting = false;
        } else if pc == facts.loop_start {
            self.building.clear();
        } else if pc == facts.loop_end {
            std::mem::swap(&mut self.built, &mut self.building);
            self.building.clear();
            self.idle = 0;
        } else if facts.placed.contains(&pc) {
            note(&facts, &cpu.r, board.mem.rom(), &board.mem.ram[..], &mut self.building);
        } else {
            E::other(pc, &cpu.r, board.mem.rom(), &board.mem.ram[..], &mut self.others);
        }
    }

    /// To be called before each frame. VBlank sends the list of the last finished loop when the game waits for it;
    /// otherwise the picture keeps its sprites, and so do these.
    pub fn before_frame<E: Ecco>(&mut self, ram: &[u8]) {
        self.idle += 1;
        if self.idle > STALE_AFTER {
            self.forget();
        } else if self.waiting {
            self.shown.clone_from(&self.built);
            self.others_shown.clear();
            std::mem::swap(&mut self.others, &mut self.others_shown);
        }
        if ram.u16(E::FACTS.sprite_list) == 0 {
            self.shown.clear();
            self.others_shown.clear();
        }
    }

    /// A saved state was loaded, or a rewind ended.
    pub fn forget(&mut self) {
        *self = Watch { known: self.known, waiting: self.waiting, ..Watch::default() };
    }

    /// Puts the pieces into the picture, the first in front as in the game's own list.
    pub fn place<E: Ecco>(&mut self, rom: &[u8], ram: &[u8], round: &mut Round) {
        round.extras.clear();
        // When these are the only banked sprites, clearing the old list frees every tile.
        // A rolling cache could wrap mid-picture and overwrite an earlier piece of a dolphin.
        let mut used = 0;
        if E::FRAME_TILES {
            self.frame_tiles.clear();
        }
        for p in self.shown.iter().chain(&self.others_shown).take(MAX_SHOWN) {
            let Some(tiles) = p.tiles else {
                round.extras.push(Sprite { x: p.x, y: p.y, size: p.size, attr: p.attr, bank: false });
                continue;
            };
            let length = across(p.size) * down(p.size) / 2;
            let Some((bytes, at)) = memory(rom, ram, tiles, length) else { continue };
            let bytes = &bytes[at as usize..][..length as usize];
            let tile = if E::FRAME_TILES {
                // Pieces can share tiles. Never wrap over a tile still in use.
                if let Some(&tile) = self.frame_tiles.get(&(tiles, length)) {
                    tile
                } else {
                    let end = used + bytes.len();
                    let Some(old) = round.bank.tiles().get(used..end) else { continue };
                    if old != bytes {
                        round.bank.tiles_mut()[used..end].copy_from_slice(bytes);
                    }
                    let tile = (used / 32) as i32;
                    self.frame_tiles.insert((tiles, length), tile);
                    used = end;
                    tile
                }
            } else {
                // Tiles in work RAM change, so their content is their name.
                let key = if tiles >= 0xff_0000 { fnv(bytes.iter().copied()) } else { tiles | (length as u32 / 32) << 24 };
                let Some(tile) = round.bank.place(key, || Some(bytes.to_vec())) else { continue };
                tile
            };
            round.extras.push(Sprite { x: p.x, y: p.y, size: p.size, attr: p.attr | tile, bank: true });
        }
    }
}

/// Whether the game draws an object of this half size itself.
pub fn is_near([x, y]: [i32; 2], [w, h]: [i32; 2]) -> bool {
    x >= -w && x <= w + SCREEN_WIDTH && y >= -h && y <= h + SCREEN_HEIGHT
}

fn note(facts: &Facts, r: &[u32; 16], rom: &[u8], ram: &[u8], out: &mut Vec<Piece>) {
    let record = (r[10] & 0xffff) as i32;
    if r[10] & 0xff_0000 != 0xff_0000 || record > 0xff80 {
        return;
    }
    let at = [r[facts.x] as i16 as i32, r[facts.y] as i16 as i32];
    if is_near(at, (facts.half)(ram, record)) || (facts.hidden)(ram, record) {
        return;
    }
    let flags = facts.flags.map_or(0, |at| ram.u16(at));
    if let Some(picture) = Picture::of(rom, ram, record + facts.animation, ram.u16(record + facts.frame), flags) {
        picture.pieces(facts, rom, ram, at, out);
    }
}
