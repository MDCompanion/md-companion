// SPDX-License-Identifier: GPL-3.0-only
//! What stands past the edges of the console's picture. The game moves everything up to 96 pixels outside it and leaves out
//! only the pieces its own picture has no room for: those are taken down as the game goes through them. What is further off
//! still waits in the room's list. Each of these is woken early on a second processor, with a copy of work memory, by the
//! game's own routines, to see how it stands; it stands still until the game wakes it.
//!
//! The game sends the tiles of a stretch of level when the player crosses a line at its start. What stands beyond such a
//! line gets its tiles from the cartridge, into the picture's own bank.

use crate::level::*;
use mdengine::m68k::M68k;
use shared::twin::Twin;
use shared::Bytes;
use std::collections::HashMap;
use widescreen::{Bank, Margins, Sprite};

/// The list of sprites is begun; the pieces of one thing (D7) are gone through, A1 at its picture; the picture is sent.
pub const BEGINS: u32 = 0x1b4ba;
pub const ONE: u32 = 0x1b5a0;
pub const SENT: u32 = 0x4926;
/// That thing's number, and its place counted from the picture's.
const NUMBER: i32 = 0x8044;
const FROM_X: i32 = 0x803e;
const FROM_Y: i32 = 0x8040;
/// 64 things: in use, their pictures, and their places in 16 and 16 bits. The first 16 are the player's and their helpers'.
pub const USED: i32 = 0x8862;
const COUNT: usize = 64;
const OWN: usize = 16;
const PICTURE: i32 = 0x8322;
pub(crate) const X: i32 = 0x8ca2;
pub(crate) const Y: i32 = 0x8da2;
/// Lines between a piece's place and the chip's.
const RISE: i32 = 11;
/// The room goes by its height, not its length ($1A7FA); the edges things are woken at ($73BC).
const TALL: i32 = 0x8080;
const AHEAD: i32 = 0x160;
const ASIDE: i32 = 0x60;
const BELOW: i32 = 0x140;
const ABOVE: i32 = 0x40;
/// Takes the entry at A0 out of the list, with its number beside; gives the thing D7 its turn.
const TAKE: u32 = 0x1a898;
const ENTRY_NUMBER: i32 = 0x80e2;
const TURN: u32 = 0x13334;
const TURN_NUMBER: i32 = 0x8065;
const TURNS: usize = 4;
const STEPS: usize = 6000;
/// Waking takes a while: this many in one frame.
const AT_ONCE: usize = 3;
/// Kinds in the lists that are no things: a mark, and the line at which tiles are sent.
const MARK: i32 = 1;
const LINE: i32 = 8;
/// The tiles under way ($1BBE8), and what each number sends: a place in video memory, one in the cartridge and a length.
const TILES: i32 = 0x8ef2;
const SENDS: i32 = 0x1bc3e;
const MAX: usize = 400;
/// Two by two tiles.
const SQUARE: i32 = 5;

/// A byte with a sign.
fn signed(rom: &[u8], at: i32) -> i32 {
    i32::from(rom.u8(at) as u8 as i8)
}

/// The chip's word for a piece: the picture's tiles lie in rows of eight pairs ($1B622).
fn word(rom: &[u8], at: i32) -> i32 {
    let both = rom.u8(at + 3) << 8 | rom.u8(at + 2);
    (both & 0xffe0) | ((both & 15) * 2)
}

/// Whether a thing's picture lies in the cartridge, with room for its pieces.
fn picture_at(rom: &[u8], picture: u32) -> Option<i32> {
    let at = (picture & 0xffffff) as usize;
    (at != 0 && at < rom.len().saturating_sub(512)).then_some(at as i32)
}

/// A piece of a thing: its place, the chip's word for it, and where the thing stands in the level.
#[derive(Clone, Copy)]
struct Piece {
    x: i32,
    y: i32,
    entry: i32,
    place: [i32; 2],
}

/// How a thing that sleeps will stand: each piece from its place, with the chip's word.
type Pose = Vec<[i32; 3]>;

#[derive(Default)]
pub struct Sprites {
    /// The pieces the game leaves out of the picture it is making, and of the one it sent last.
    making: Vec<Piece>,
    known: Vec<Piece>,
    /// The picture's place as it was last sent.
    sent: [i32; 2],
    /// The room the list and the poses belong to.
    at: Option<i32>,
    list: Vec<Thing>,
    lines: Vec<Thing>,
    poses: HashMap<i32, Option<Pose>>,
    second: Option<Twin>,
}

impl Sprites {
    /// The picture before this one belongs to another moment.
    pub fn forget(&mut self, ram: &[u8]) {
        self.making.clear();
        self.known.clear();
        self.sent = [ram.u16(CAMERA_X), ram.u16(CAMERA_Y)];
    }

    pub fn begins(&mut self) {
        self.making.clear();
    }

    /// The game's own sum for each piece of a thing, for those it leaves out ($1B5A8).
    pub fn take(&mut self, cpu: &M68k, rom: &[u8], ram: &[u8]) {
        let Some(picture) = picture_at(rom, cpu.r[9]) else { return };
        let from = [ram.s16(FROM_X), ram.s16(FROM_Y)];
        let number = ram.u8(NUMBER);
        let place = [ram.u16(X + number * 4), ram.u16(Y + number * 4)];
        for n in 0..rom.u8(picture) {
            let at = picture + 1 + n * 4;
            let (y, x) = (from[1] + signed(rom, at), from[0] + signed(rom, at + 1));
            if !(-16..=0xef).contains(&y) || !(-16..=0x10f).contains(&x) {
                self.making.push(Piece { x, y: y - RISE, entry: word(rom, at), place });
            }
        }
    }

    pub fn sent(&mut self, ram: &[u8]) {
        self.known.clone_from(&self.making);
        self.sent = [ram.u16(CAMERA_X), ram.u16(CAMERA_Y)];
    }

    /// Lays out what the picture being drawn leaves out, as far as it reaches into the margins.
    pub fn show(&mut self, rom: &[u8], ram: &[u8], margins: Margins, bank: &mut Bank, extras: &mut Vec<Sprite>) {
        extras.clear();
        if margins == Margins::default() {
            return;
        }
        self.enter(rom, ram);
        let sending = Sending { rom, ram, margins, lines: &self.lines };
        for p in &self.known {
            sending.add([p.x, p.y], p.entry, p.place, bank, extras);
        }
        // What the game has not taken out of the list yet, as it will stand once it has.
        let tall = ram.u8(TALL) != 0;
        let mut woken = 0;
        for t in &self.list {
            if ram.u8(TAKEN + t.index) != 0 {
                continue;
            }
            let (x, y) = (t.x - self.sent[0], t.y - self.sent[1]);
            if x > 256 + margins.right + 64 || x < -margins.left - 64 || y > 224 + margins.bottom + 64 || y < -margins.top - 64 {
                continue;
            }
            // Nearer than the game's own edge it is gone for now: it walked away.
            let near = if tall { (-ABOVE..BELOW).contains(&y) } else { (-ASIDE..AHEAD).contains(&x) };
            if near {
                continue;
            }
            if !self.poses.contains_key(&t.index) {
                if woken == AT_ONCE {
                    return;
                }
                woken += 1;
                let pose = wake(&mut self.second, rom, ram, t);
                self.poses.insert(t.index, pose);
            }
            for &[dx, dy, entry] in self.poses[&t.index].iter().flatten() {
                sending.add([x + dx, y + dy], entry, [t.x, t.y], bank, extras);
            }
        }
    }

    /// A new room has its own list.
    fn enter(&mut self, rom: &[u8], ram: &[u8]) {
        let tall = ram.u8(TALL);
        let at = ram.u16(LEVEL) * 256 + tall;
        if self.at == Some(at) {
            return;
        }
        self.at = Some(at);
        let all = things(rom, ram.u8(LEVEL), ram.u8(ROOM));
        self.list = all.iter().filter(|t| t.kind != MARK && t.kind != LINE).copied().collect();
        // Most lines stand upright; in a tall room most lie flat.
        self.lines = all.into_iter().filter(|t| t.kind == LINE && (t.value == 1) == (tall != 0)).collect();
        self.poses.clear();
    }
}

struct Sending<'a> {
    rom: &'a [u8],
    ram: &'a [u8],
    margins: Margins,
    lines: &'a [Thing],
}

impl Sending<'_> {
    /// Which tiles the game will have sent by the time the player gets to this place; None for those it has now.
    fn sends(&self, [x, y]: [i32; 2]) -> Option<i32> {
        let tall = self.ram.u8(TALL) != 0;
        let (to, from) = if tall { (y, self.ram.u16(PLAYER_Y)) } else { (x, self.ram.u16(PLAYER_X)) };
        let mut last: Option<(i32, i32)> = None;
        for line in self.lines {
            let at = if tall { line.y } else { line.x };
            // The last line on the way there.
            let off = if to >= from { at <= from || at > to } else { at >= from || at < to };
            if !off && last.is_none_or(|(_, far)| (at - from).abs() > far) {
                last = Some((line.flags, (at - from).abs()));
            }
        }
        last.map(|(number, _)| number).filter(|&number| number != self.ram.u8(TILES))
    }

    /// The four tiles of a piece among those a number sends.
    fn tiles(&self, tile: i32, sends: i32) -> Option<Vec<u8>> {
        let rom = self.rom;
        let mut at = rom.u32(SENDS + sends * 4) as i32;
        let mut source = None;
        while (at as usize) < rom.len() - 8 && rom.u16(at) != 0xffff {
            let from = tile * 32 - rom.u16(at);
            if from >= 0 && from < rom.u16(at + 6) {
                source = Some(rom.u32(at + 2) as usize + from as usize);
            }
            at += 8;
        }
        rom.get(source?..source? + 128).map(<[u8]>::to_vec)
    }

    fn add(&self, [x, y]: [i32; 2], entry: i32, place: [i32; 2], bank: &mut Bank, extras: &mut Vec<Sprite>) {
        let m = self.margins;
        if extras.len() >= MAX || x >= 256 + m.right || x + 16 <= -m.left || y >= 224 + m.bottom || y + 16 <= -m.top {
            return;
        }
        let tile = entry & 0x7ff;
        let own = self.sends(place).and_then(|sends| bank.place((sends * 0x800 + tile) as u32, || self.tiles(tile, sends)));
        let attr = own.map_or(entry, |own| (entry & 0xf800) | own);
        extras.push(Sprite { x, y, size: SQUARE, attr, bank: own.is_some() });
    }
}

/// Wakes a sleeping thing on the second processor and returns how it stands.
fn wake(second: &mut Option<Twin>, rom: &[u8], ram: &[u8], t: &Thing) -> Option<Pose> {
    let twin = second.get_or_insert_with(|| Twin::new(rom.to_vec()));
    let bytes = twin.ram_mut();
    bytes.copy_from_slice(ram);
    bytes[USED as usize + OWN..USED as usize + COUNT].fill(0);
    bytes[PICTURE as usize + OWN * 4..PICTURE as usize + COUNT * 4].fill(0);
    bytes[(TAKEN + t.index) as usize] = 0;
    bytes[ENTRY_NUMBER as usize] = t.index as u8;
    let mut r = [0; 16];
    r[8] = t.entry as u32;
    let call = |twin: &mut Twin, pc: u32, mut r: [u32; 16]| {
        const STACK: u32 = 0xfff0;
        twin.ram_mut()[STACK as usize..STACK as usize + 4].fill(0);
        r[15] = 0xff0000 | STACK;
        twin.start(pc, r);
        // The routine returns to address 0.
        twin.run(0, STEPS, |_, _| {}) && !twin.strayed()
    };
    let mut pose = None;
    if call(twin, TAKE, r) {
        for _ in 0..TURNS {
            twin.ram_mut()[TURN_NUMBER as usize] = OWN as u8;
            let mut r = twin.cpu.r;
            r[7] = OWN as u32;
            if !call(twin, TURN, r) {
                *second = None;
                return None;
            }
            let bytes = &twin.ram()[..];
            // Marks and things for another day take themselves off at once.
            if bytes.u8(USED + OWN as i32) == 0 {
                break;
            }
            let Some(picture) = picture_at(rom, bytes.u32(PICTURE + OWN as i32 * 4)) else { continue };
            let dx = bytes.u16(X + OWN as i32 * 4) - t.x;
            let dy = bytes.u16(Y + OWN as i32 * 4) - t.y;
            let piece = |n| {
                let at = picture + 1 + n * 4;
                [dx + signed(rom, at + 1), dy + signed(rom, at) - RISE, word(rom, at)]
            };
            pose = Some((0..rom.u8(picture)).map(piece).collect());
            break;
        }
    } else {
        *second = None;
    }
    pose
}
