// SPDX-License-Identifier: GPL-3.0-only
//! Things of the level that the game has not started yet, for the picture beside the console's.
//!
//! $06D6B4 unpacks a room's list to $FFCA00: a word (where the groups start), the grid's width and height in squares of 128
//! pixels, one group number a square, then the groups. A group is a count and nine bytes a thing: the modes that leave it
//! out and its pool (bits 7 and 6), kind, variant, started, how many are left (counted down when bit 5 is set), y and x.
//!
//! $06D52A starts the things of a square when the camera crosses a square's edge: those of the column 384 to 511 pixels right
//! of the camera, or of the one that begins up to 127 pixels left of it. Going right, most things are there before the wide
//! edge shows them; going left, none are. The same goes for rows. A few things stand in another square than the one that
//! lists them, are started too far away to stay, and never appear. $1C94 marks a thing as not started again when it is
//! beaten or left far behind.
//!
//! What a thing looks like at first is found by running its own start routine and the game's sprite builder on copies.

use crate::pieces::{Reach, MOST, OBJECTS, OBJECTS_END};
use crate::wideview::{CAMERA_X, CAMERA_Y, PHASE, PLAYED, ROOM, UPSIDE_DOWN};
use mdengine::state::{Keep, Stream};
use shared::twin::Twin;
use shared::Bytes;
use std::collections::HashMap;
use widescreen::Sprite;

const LIST: i32 = 0xca00;
const GRID: i32 = 0xca02;
pub const DIFFICULTY: i32 = 0xff0d;
/// Where a thing is put in the picture of the copies, so that all of it is inside.
const AT: (i32, i32) = (160, 96);
/// No sprite reaches further than this from its thing's place.
const REACH: i32 = 64;
const MICKEY_X: i32 = 0xdc10;

/// An object's own routine and the sprite builder: in the US and European release, and in the Japanese one.
const ROUTINES: [(i32, i32); 2] = [(0x1904, 0x1ab6), (0x190a, 0x1abc)];
const START: [u8; 6] = [0x0c, 0x40, 0x00, 0xc8, 0x65, 0x12];
const BUILD: [u8; 8] = [0x22, 0x68, 0x00, 0x06, 0x70, 0x00, 0x10, 0x28];
const STEPS: usize = 20000;
/// For the copies: the stack, and the sprite list they build with the variable for its end.
const STACK: i32 = 0xfe00;
const SPRITES: i32 = 0xf500;
const SPRITES_END: i32 = 0xf222;

fn put(ram: &mut [u8], at: i32, word: i32) {
    ram[at as usize..][..2].copy_from_slice(&(word as u16).to_be_bytes());
}

struct Copies {
    twin: Twin,
    start: i32,
    build: i32,
}

impl Copies {
    fn new(rom: &[u8]) -> Option<Copies> {
        let known = |at: i32, bytes: &[u8]| rom.get(at as usize..).is_some_and(|rom| rom.starts_with(bytes));
        let (start, build) = ROUTINES.into_iter().find(|&(start, build)| known(start, &START) && known(build, &BUILD))?;
        Some(Copies { twin: Twin::new(rom.to_vec()), start, build })
    }

    /// Runs a routine for an object. The return address is 0.
    fn call(&mut self, pc: i32, object: i32) -> bool {
        self.twin.ram_mut()[STACK as usize..][..4].fill(0);
        let mut r = self.twin.cpu.r;
        r[0] = self.twin.ram()[..].u16(object) as u32;
        r[8] = 0xffff_0000 | object as u32;
        r[15] = 0xffff_0000 | STACK as u32;
        self.twin.start(pc as u32, r);
        self.twin.run(0, STEPS, |_, _| {})
    }

    /// The sprites of the thing at `p` of the list, counted from its place. None when they cannot be known.
    fn ask(&mut self, live: &[u8], p: i32) -> Option<Vec<Sprite>> {
        let ram = &mut self.twin.ram_mut()[..];
        ram.copy_from_slice(live);
        let (from, to) = match ram.u8(p) {
            flags if flags & 0x80 != 0 => (0xd000, 0xd800),
            flags if flags & 0x40 != 0 => (0xdd80, 0xe000),
            _ => (0xd400, 0xdc00),
        };
        // With all taken any will do, as they come free before the camera gets there.
        let slot = (from..to).step_by(64).find(|&at| ram.u16(at) == 0).unwrap_or(to - 64);
        let objects = || (OBJECTS..OBJECTS_END).step_by(64);
        let others: Vec<i32> = objects().filter(|&at| ram.u16(at) != 0 && at != slot).collect();
        ram[slot as usize..][..64].fill(0);
        ram[p as usize + 3] |= 1;
        ram[slot as usize + 1] = ram[p as usize + 1];
        ram[slot as usize + 0x29] = ram[p as usize + 2];
        put(ram, slot + 0x24, p + 3);
        let (y, x) = (ram.s16(p + 5), ram.s16(p + 7));
        put(ram, slot + 0x14, y);
        put(ram, slot + 0x10, x);
        // Both queues of objects to draw are empty.
        put(ram, 0xf28a, 0xe800);
        put(ram, 0xf28e, 0xe882);
        // The thing, then what it makes in a later place, in the game's order.
        for at in objects().filter(|&at| at >= slot && at != 0xdc00) {
            if self.twin.ram()[..].u16(at) != 0 && !others.contains(&at) && !self.call(self.start, at) {
                return None;
            }
        }
        let ram = &mut self.twin.ram_mut()[..];
        let queue = |start: i32, end: i32| (start..ram.u16(end)).step_by(2).map(|at| ram.u16(at));
        let queued: Vec<i32> = queue(0xe800, 0xf28a).chain(queue(0xe882, 0xf28e)).collect();
        ram[UPSIDE_DOWN as usize] = 0;
        put(ram, 0xf220, 0xffff);
        put(ram, SPRITES_END, SPRITES);
        ram[0xf401] = 0;
        ram[0xf402] = 0x49;
        put(ram, CAMERA_X, x - AT.0);
        put(ram, CAMERA_Y, y - AT.1);
        for at in queued {
            let ram = &self.twin.ram()[..];
            // One held at a fixed place of the picture is no part of the level.
            if ram.u8(at + 2) & 8 != 0 || ram.u32(at + 6) == 0 || !self.call(self.build, at) {
                return None;
            }
        }
        let ram = &self.twin.ram()[..];
        let sprite = |at: i32| {
            let (x, y) = (ram.u16(at + 6) - 128 - AT.0, ram.u16(at) - 128 - AT.1);
            Sprite { x, y, size: ram.u8(at + 2), attr: ram.u16(at + 4), bank: false }
        };
        Some((SPRITES..ram.u16(SPRITES_END) - 7).step_by(8).map(sprite).collect())
    }
}

pub struct Waiting {
    /// By the place in the list: the game has started the thing, or passed it over. Until its place is out of view again.
    held: Vec<bool>,
    poses: HashMap<(i32, bool), Vec<Sprite>>,
    room: Option<i32>,
    /// The room is being set up, or an older state lacked the history of this room.
    first: bool,
    square: (i32, i32),
    copies: Option<Copies>,
}

impl Default for Waiting {
    fn default() -> Self {
        let held = vec![false; (OBJECTS - LIST) as usize];
        Waiting { held, poses: HashMap::new(), room: None, first: true, square: (0, 0), copies: None }
    }
}

impl Waiting {
    pub fn power_on(&mut self, rom: &[u8]) {
        *self = Waiting { copies: Copies::new(rom), ..Waiting::default() };
    }

    /// The game clears the same flag for a beaten enemy and one it has yet to start. Keep the distinction, and
    /// the camera square that determines which column or row the game will ask for next, with each moment.
    pub fn keep(&mut self, s: &mut Stream) {
        let mut room = self.room.unwrap_or(-1);
        let mut square = [self.square.0, self.square.1];
        let known = s.spare_field("waiting", |s| {
            s.field("room", |s| room.keep(s));
            s.field("square", |s| square.keep(s));
            s.field("first", |s| self.first.keep(s));
            s.field("held", |s| self.held.keep(s));
        });
        if s.reading() {
            self.poses.clear();
            if known && (0..=0xffff).contains(&room) {
                self.room = Some(room);
                self.square = (square[0], square[1]);
            } else {
                // Start as for a fresh view. Never carry marks back from a later visit to the same room.
                self.room = None;
                self.first = true;
                self.square = (0, 0);
                self.held.fill(false);
            }
        }
    }

    /// Follow the list even while the picture is waiting to grow. Build sprites only when it is shown.
    pub fn add(&mut self, ram: &[u8], see: Reach, mut out: Option<&mut Vec<Sprite>>) {
        let phase = ram.u16(PHASE);
        let first = self.first;
        let room = Some(ram.u16(ROOM));
        // 12: a room is being set up.
        if phase == 12 || room != self.room {
            self.held.fill(false);
            self.poses.clear();
            (self.room, self.first) = (room, true);
        }
        // 16, Toyland's fold, leaves everything as it was.
        if phase != PLAYED {
            return;
        }
        self.first = false;
        let (width, height) = (ram.u8(GRID), ram.u8(GRID + 1));
        let groups = LIST + ram.u16(LIST);
        if width == 0 || height == 0 || groups < GRID + 2 + width * height || groups >= OBJECTS {
            return;
        }
        let camera = (ram.s16(CAMERA_X), ram.s16(CAMERA_Y));
        let square = (camera.0 >> 7, camera.1 >> 7);
        let from = std::mem::replace(&mut self.square, square);
        let turned = ram.u8(UPSIDE_DOWN) != 0;
        for (column, row) in (0..height).flat_map(|row| (0..width).map(move |column| (column, row))) {
            let id = ram.u8(GRID + 2 + row * width + column);
            let group = groups + ram.u16(groups + id * 2 - 2);
            if id == 0 || group >= OBJECTS {
                continue;
            }
            // When the camera enters another square, the game asks for everything here.
            let near = ((square.0 - 1..=square.0 + 3).contains(&column), (square.1 - 1..=square.1 + 3).contains(&row));
            let entered = |now: i32, before: i32, at: i32| now != before && at == if now > before { now + 3 } else { now };
            let asked = if first {
                near.0 && near.1
            } else {
                near.1 && entered(square.0, from.0, column) || near.0 && entered(square.1, from.1, row)
            };
            // What is still to be asked for on the way there, and will be near its square when it is.
            let (ahead, behind) = (column > square.0 + 3, column < square.0);
            let above = !ahead && !behind && row < square.1;
            for p in (0..=ram.u8(group)).map(|k| group + 1 + k * 9).take_while(|p| p + 9 <= OBJECTS) {
                let (x, y) = (ram.u16(p + 7) - camera.0, ram.u16(p + 5) - camera.1);
                let in_view = (see.left - REACH + 1..see.right + REACH).contains(&x) && (see.top - REACH + 1..see.bottom + REACH).contains(&y);
                let born = ram.u8(p + 3) & 1 != 0;
                let held = &mut self.held[(p - LIST) as usize];
                *held = born || asked || *held && in_view;
                if !in_view {
                    continue;
                }
                let Some(out) = out.as_deref_mut() else { continue };
                if born {
                    if !unborn(ram, p) {
                        continue;
                    }
                } else {
                    let (in_x, in_y) = (ram.u16(p + 7) - column * 128, ram.u16(p + 5) - row * 128);
                    let comes = if x > 160 {
                        ahead && (-80..128).contains(&in_x)
                    } else if behind {
                        (0..136).contains(&in_x)
                    } else {
                        above && (0..136).contains(&in_y)
                    };
                    if *held || !comes {
                        continue;
                    }
                }
                let flags = ram.u8(p);
                if flags >> (ram.u8(DIFFICULTY) & 31) & 1 != 0 || flags & 0x20 != 0 && ram.u8(p + 4) == 0 {
                    continue;
                }
                // Some things look towards Mickey.
                let key = (p, ram.s16(MICKEY_X) >= ram.u16(p + 7));
                let copies = &mut self.copies;
                let pose = self.poses.entry(key).or_insert_with(|| copies.as_mut().and_then(|c| c.ask(ram, p)).unwrap_or_default());
                for s in pose.iter().take(MOST.saturating_sub(out.len())) {
                    let top = y + s.y;
                    let (y, turn) = if turned { (192 - top - s.height(), 0x1000) } else { (top, 0) };
                    out.push(Sprite { x: x + s.x, y, attr: s.attr ^ turn, ..*s });
                }
            }
        }
    }
}

/// Whether the game has made the object of a started thing but has not run it yet.
fn unborn(ram: &[u8], p: i32) -> bool {
    let object = (OBJECTS..OBJECTS_END).step_by(64).find(|&at| ram.u16(at) != 0 && ram.u16(at + 0x24) == p + 3);
    object.is_some_and(|at| ram.u32(at + 6) == 0)
}
