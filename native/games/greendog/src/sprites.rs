// SPDX-License-Identifier: GPL-3.0-only
//! What stands beside the console's picture. The game starts a thing only when it is 16 pixels from the picture, ends it
//! 32 pixels outside, and lists no sprite more than 32 pixels past the right edge. Two things are done here, and the game
//! is not touched by either: the sprites it leaves out of its list are read from the same things in work RAM; and what
//! the stage's own list still holds for the places beside the picture is started on a second processor, by the game's own
//! routines on a copy of work RAM, to see how it stands there. It stands still until the game starts it.

use crate::map::{camera_x, REGIONS};
use shared::twin::Twin;
use shared::Bytes;
use widescreen::Sprite;

/// The routines: things come in from the stage's list, every thing takes its turn, the sprites are listed.
const COME_IN: u32 = 0x5b28;
const TAKE_TURNS: u32 = 0xa77a;
pub const LIST_SPRITES: u32 = 0x9890;
/// Counts the pictures; things that come by the clock look at its low bits.
const CLOCK: i32 = 0x000a;
/// The low word of the pointer to the region the list's places are in.
const LIST_REGION: i32 = 0x0884;
/// Turned over in every sprite's attributes.
const TURNED: i32 = 0x1816;
/// Set while a stage is first filled: the list of things is then asked for the whole picture.
const FILLING: i32 = 0x2086;
/// 32 things of 154 bytes; the head of their two lists: by turn (+$72), and by which stands in front (+$10).
const THINGS: i32 = 0x2190;
const THING: i32 = 154;
const COUNT: i32 = 32;
const HEAD: i32 = 0x3550;
/// In a thing's place: not 0 while there is one, its number in the stage's list, its flags.
const ALIVE: i32 = 0x5c;
const NUMBER: i32 = 0x5e;
const FLAGS: i32 = 0x22;
const HIDDEN: i32 = 0xc0;

const MOST: usize = 256;
const STEPS: usize = 60_000;
/// The game asks for the whole picture and 16 pixels each side of it: 352. Asked again this far to each side.
const SHIFT: i32 = 336;
/// Beyond this the game leaves a sprite out: from 128 pixels left of the picture to 32 right of it.
const LISTED: i32 = 0x1e0;
/// Pictures of nothing, shown while a thing has none of its own.
const NO_PICTURE: std::ops::Range<i32> = 0x9380..0x93b8;

/// The code this was read from, so that nothing is asked of another cartridge.
const CODE: [(u32, u32); 9] = [
    (COME_IN, 0x2c6d_a072),
    (TAKE_TURNS, 0x47ed_b552),
    (LIST_SPRITES, 0x3b7c_0000),
    (0x5fea, 0x206d_97ea),
    (0x60d2, 0x3c1e_3e1e),
    (0xadfc, 0x302b_0066),
    (0xaf7c, 0x41ed_b552),
    (0x45a, 0x40e7_007c),
    (0x480, 0x40e7_007c),
];

pub(super) fn same_code(rom: &[u8]) -> bool {
    rom.len() >= 0x80000 && CODE.iter().all(|&(at, code)| rom.u32(at as i32) == code)
}

/// A copy of the cartridge for the second processor.
fn asking_copy(rom: &[u8]) -> Vec<u8> {
    let mut copy = rom.to_vec();
    let mut put = |at: usize, words: &[u16]| {
        for (i, word) in words.iter().enumerate() {
            copy[at + i * 2..][..2].copy_from_slice(&word.to_be_bytes());
        }
    };
    // What comes when the player or the camera is somewhere is not of the place beside the picture: past its six words.
    for at in [0x5fea, 0x60d2] {
        put(at, &[0xdcfc, 12, 0x6000, (0x5b34 - (at as i32 + 6)) as u16]);
    }
    const RTS: u16 = 0x4e75;
    // Nothing ends for being outside the picture, and nothing is hit.
    put(0xadfc, &[RTS]);
    put(0xaf7c, &[RTS]);
    // A thing that makes a sound as it comes would wait for the sound processor, which does not run here.
    put(0x45a, &[RTS]);
    put(0x480, &[RTS]);
    copy
}

fn put(ram: &mut [u8], at: i32, word: i32) {
    ram[at as usize..][..2].copy_from_slice(&(word as u16).to_be_bytes());
}

/// The low word of the next thing's address in a list.
fn linked(ram: &[u8], at: i32) -> i32 {
    (ram.u32(at) & 0xffff) as i32
}

/// The throw check ($1473A) counts kind 13 in turn order, including discs outside the picture.
/// Only report it while Greendog himself ($AF26) is on that list.
pub(super) fn discs_in_flight(ram: &[u8]) -> Option<i32> {
    let player = linked(ram, 0x17e8);
    if ram.u16(FILLING) != 0 || player == 0 || ram.u16(player + ALIVE) != 10 {
        return None;
    }
    let mut found = false;
    let mut discs = 0;
    let mut at = linked(ram, HEAD + 0x72);
    for _ in 0..COUNT {
        if at == 0 {
            break;
        }
        if !(THINGS..THINGS + COUNT * THING).contains(&at) || (at - THINGS) % THING != 0 {
            return None;
        }
        found |= at == player;
        if ram.u16(at + ALIVE) == 13 {
            discs += 1;
        }
        at = linked(ram, at + 0x72);
    }
    (found && at == 0).then_some(discs)
}

/// A thing's sprites as the game's routine lists them ($997A), before it leaves any out.
fn pieces(ram: &[u8], rom: &[u8], at: i32, out: &mut Vec<Sprite>) {
    let (x0, y0) = (ram.s16(at + 0x2c) - 128, ram.s16(at + 0x2e) - 128);
    let base = ram.u16(at + 0x0c);
    let mut add = |x: i32, y: i32, size: i32, attr: i32| {
        out.push(Sprite { x, y, size: size & 15, attr: attr & 0xffff, bank: false });
    };
    if ram.u16(at + FLAGS) & 4 != 0 {
        add(x0, y0, ram.u8(at + 0x84), base + ram.u16(at + 0x86));
        return;
    }
    let picture = (ram.u32(at + 4) & 0xff_ffff) as i32;
    if NO_PICTURE.contains(&picture) {
        return;
    }
    let bytes = if picture >= 0xff_0000 { ram } else { rom };
    let mut p = if picture >= 0xff_0000 { picture & 0xffff } else { picture };
    let (look, turned) = (ram.u16(at + 0x20), ram.u16(TURNED));
    let mut byte = || {
        p += 1;
        (bytes.u8(p - 1), p)
    };
    for _ in 0..80 {
        let (mut tile, after) = byte();
        if after + 4 >= bytes.len() as i32 || tile >= 0xf8 {
            return;
        }
        if tile >= 0xf0 {
            tile = tile << 8 | byte().0;
        }
        let [dx, dy] = [(); 2].map(|()| i32::from(byte().0 as u8 as i8));
        let shape = byte().0;
        let x = if look & 0x800 != 0 { x0 - dx - ((shape & 12) * 2 + 8) } else { x0 + dx };
        let y = if look & 0x1000 != 0 { y0 - dy - ((shape & 3) * 8 + 8) } else { y0 + dy };
        add(x, y, shape, (((base + tile) & 0x7ff) | look) ^ turned ^ ((shape << 7) & 0x7800));
    }
}

/// A thing not yet started: its left in the world, and its sprites from there.
#[derive(Clone)]
struct Waiting {
    /// Kind and starting position in the stage. A stage number alone can refer to two things.
    origin: (i32, i32, i32),
    x: i32,
    pieces: Vec<Sprite>,
}

pub struct Far {
    twin: Twin,
    /// The sprites for the picture about to be drawn: those listed in the last frame.
    pub shown: Vec<Sprite>,
    next: Vec<Sprite>,
    listed: bool,
    /// Pixels wanted beside the console's picture.
    left: i32,
    right: i32,
    /// What waits beside the picture, by its number in the stage.
    waiting: Vec<(i32, Waiting)>,
    /// What the last look was for: the camera in steps of 8, the sides and the things there were.
    asked: Option<(i32, i32, bool, bool, Vec<i32>)>,
}

impl Far {
    /// None for a cartridge whose routines are not the ones this was read from.
    pub fn new(rom: &[u8]) -> Option<Far> {
        same_code(rom).then(|| Far {
            twin: Twin::new(asking_copy(rom)),
            shown: Vec::new(),
            next: Vec::new(),
            listed: false,
            left: 0,
            right: 0,
            waiting: Vec::new(),
            asked: None,
        })
    }

    /// Before a frame of a stage: the list made in the last one is sent to the chip as this one begins.
    pub fn step(&mut self, left: i32, right: i32) {
        (self.left, self.right) = (left, right);
        if std::mem::take(&mut self.listed) {
            std::mem::swap(&mut self.shown, &mut self.next);
        }
    }

    /// No stage is on the screen, or another moment was loaded: everything is made again from the memory as it is.
    pub fn forget(&mut self) {
        (self.left, self.right, self.listed, self.asked) = (0, 0, false, None);
        self.shown.clear();
        self.waiting.clear();
    }

    /// The game lists its sprites. `stack` is its stack pointer.
    pub fn list(&mut self, rom: &[u8], ram: &[u8], stack: u32) {
        if self.left + self.right == 0 {
            return;
        }
        self.listed = true;
        self.next.clear();
        let camera = (camera_x(ram), ram.s16(REGIONS + 2) - ram.s16(REGIONS + 0x1c));
        let things = (0..COUNT).map(|i| THINGS + i * THING);
        let alive: Vec<i32> = things.filter(|&at| ram.u16(at + ALIVE) != 0).map(|at| ram.u16(at + NUMBER)).collect();
        // Looked again when the camera has gone 8 pixels or something came or went.
        let asked = Some((camera.0 >> 3, camera.1 >> 3, self.left > 0, self.right > 0, alive.clone()));
        if asked != self.asked {
            self.asked = asked;
            let before = std::mem::take(&mut self.waiting);
            // A return address of 0 on the stack, below the game's own.
            let sp = ((stack & 0xffff) as i32 - 0x104) & 0xfffe;
            for (wanted, shift) in [(self.right, SHIFT), (self.left, -SHIFT)] {
                if wanted > 0 {
                    self.look(ram, sp, shift, camera, &alive, &before);
                }
            }
            self.waiting.retain(|(_, w)| !w.pieces.is_empty());
        }
        let mut listed = Vec::new();
        let mut at = linked(ram, HEAD + 0x10);
        for _ in 0..64 {
            if at == 0 {
                break;
            }
            if ram.u16(at + FLAGS) & HIDDEN == 0 {
                pieces(ram, rom, at, &mut listed);
            }
            at = linked(ram, at + 0x10);
        }
        listed.retain(|s| (s.x + 128) & 0xffff >= LISTED);
        for (_, w) in self.waiting.iter().filter(|(number, _)| !alive.contains(number)) {
            let placed = |s: &Sprite| Sprite { x: s.x + w.x - camera.0, y: s.y - camera.1, ..*s };
            listed.extend(w.pieces.iter().map(placed));
        }
        let beside = |s: &Sprite| {
            let level = s.y > -32 && s.y < 224 && s.x > -self.left - 32 && s.x < 320 + self.right;
            level && !(0..=288).contains(&s.x)
        };
        self.next.extend(listed.into_iter().filter(beside).take(MOST));
    }

    /// Starts on the copies what the stage's list holds `shift` pixels beside the picture, and keeps how it stands.
    fn look(&mut self, live: &[u8], sp: i32, shift: i32, camera: (i32, i32), alive: &[i32], before: &[(i32, Waiting)]) {
        self.twin.ram_mut().copy_from_slice(live);
        let region = live.u16(LIST_REGION) + 0x10;
        if region < REGIONS {
            return;
        }
        let ram = &mut self.twin.ram_mut()[..];
        let place = ram.u16(region);
        put(ram, FILLING, 1);
        // Nothing that comes by the clock.
        put(ram, CLOCK, 1);
        put(ram, region, place + shift);
        if !self.call(COME_IN, sp) {
            return;
        }
        let ram = &mut self.twin.ram_mut()[..];
        put(ram, region, place);
        // Only what has just come takes a turn.
        let new = |&at: &i32| {
            let number = ram.u16(at + NUMBER);
            ram.u16(at + ALIVE) != 0 && live.u16(at + ALIVE) == 0 && !alive.contains(&number)
        };
        let come: Vec<i32> = (0..COUNT).map(|i| THINGS + i * THING).filter(new).collect();
        if come.is_empty() {
            return;
        }
        let mut last = HEAD;
        for &at in come.iter().chain(&[0]) {
            let link = if at == 0 { 0 } else { 0x00ff_0000 | at as u32 };
            ram[(last + 0x72) as usize..][..4].copy_from_slice(&link.to_be_bytes());
            last = at;
        }
        if !self.call(TAKE_TURNS, sp) {
            return;
        }
        let ram = self.twin.ram();
        for at in come {
            let kind = ram.u16(at + ALIVE);
            if kind == 0 {
                continue;
            }
            let number = ram.u16(at + NUMBER);
            // Keep an empty entry until both sides have been read so a later match cannot win by order.
            if let Some((_, held)) = self.waiting.iter_mut().find(|(n, _)| *n == number) {
                held.pieces.clear();
                continue;
            }
            let origin = (kind, ram.s16(at + 0x24), ram.s16(at + 0x28));
            let mut waiting = Waiting { origin, x: camera.0, pieces: Vec::new() };
            if ram.u16(at + FLAGS) & HIDDEN == 0 {
                if let Some((_, known)) = before.iter().find(|(n, w)| *n == number && w.origin == origin) {
                    waiting = known.clone();
                } else {
                    pieces(ram, self.twin.rom(), at, &mut waiting.pieces);
                    waiting.pieces.iter_mut().for_each(|s| s.y += camera.1);
                }
            }
            self.waiting.push((number, waiting));
        }
    }

    fn call(&mut self, pc: u32, sp: i32) -> bool {
        self.twin.ram_mut()[sp as usize..][..4].fill(0);
        let mut r = [0; 16];
        // a4, a5 and the stack: the chip's data port and the top of work RAM, as the game keeps them.
        r[12] = 0x00c0_0000;
        r[13] = 0x00ff_7ffe;
        r[15] = 0xffff_0000 | sp as u32;
        self.twin.start(pc, r);
        self.twin.run(0, STEPS, |_, _| {})
    }
}
