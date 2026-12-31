// SPDX-License-Identifier: GPL-3.0-only
//! What the Map page tells of a round: the player, the kiwi in its cage, the hidden way, the letters, the clock and the air.

use crate::level::{camera_at, loaded_round, maze_size, HEIGHT, ROUNDS, WIDTH};
use shared::Bytes;

/// Things: 145 places of 44 bytes. The pointers name the player and the kiwi in its cage.
pub const THINGS: i32 = 0x9454;
pub const THING: i32 = 0x2c;
pub const COUNT: i32 = 0x91;
const PLAYER: i32 = 0x93b4;
const KIWI: i32 = 0x93ba;
const ROUND: i32 = 0x8000;
const OUTCOME: i32 = 0x8002;
const DOOR_ROUND: i32 = 12; // 4-1
/// In a thing's place: flags and kind, its routine, its place in the maze in pixels.
const ROUTINE: i32 = 0x02;
pub const DOWN: i32 = 0x12;
pub const ACROSS: i32 = 0x14;
const SIZE: i32 = 0x16;
// The two pools meet here. Actors are allocated from either end of the first ($BC78, $BCDC).
const MOUNTS: i32 = 0xa4d4;
const MOUNTS_END: i32 = 0xaa54;
/// The six letters are things of these kinds, from E to D ($A5CC); the ones the player has, a byte each. All six give a
/// life ($A776).
const LETTER: i32 = 0x44;
pub const LETTERS: [&str; 6] = ["E", "X", "T", "E", "N", "D"];
const LETTERS_HELD: i32 = 0x9402;
const LYING: u32 = 0xa6f0;
/// A way to another place: hidden until it has been shot ($50, eight times) or open from the start ($51); where it leads
/// ($ABAA).
const WARP: i32 = 0x50;
const WARP_OPEN: i32 = 0x51;
const WAITING_FOR_SHOTS: u32 = 0xabd6;
const READY_TO_ENTER: u32 = 0xabf6;
/// Shots a thing still takes.
const SHOTS: i32 = 0x19;
const LEADS_ROUND: i32 = 0x943d;
const LEADS_Y: i32 = 0x9442;
const LEADS_X: i32 = 0x9444;
/// Frames until the chaser comes ($5568); 0 once it has.
const CLOCK: i32 = 0x8006;
const LIVES: i32 = 0x8003;
/// The air used up, 256 a step and full at 38 steps; 10 go a frame under water ($A9E4), 15 come back a frame above it.
const AIR: i32 = 0x9438;
const AIR_FULL: i32 = 0x2600;
const AIR_USED: i32 = 10;
const SECOND: i32 = 60;

#[derive(Clone, Copy)]
pub struct Point {
    pub x: i32,
    pub y: i32,
}
say::fields!(Point { x, y });

pub struct Warp {
    pub x: i32,
    pub y: i32,
    /// Shots until it opens.
    pub shots: i32,
    /// The round it leads to, and where it comes out.
    pub to: i32,
    pub out: Point,
}
say::fields!(Warp { x, y, shots, to, out });

pub struct Letter {
    pub x: i32,
    pub y: i32,
    pub letter: &'static str,
    /// The pickup increments the counter at kind minus $44 ($A744). Each E has its own counter.
    pub slot: usize,
}
say::fields!(Letter { x, y, letter });

pub struct Status {
    /// 0 to 13.
    pub round: i32,
    pub lives: i32,
    /// Seconds until the chaser comes, 0 once it is there.
    pub seconds: i32,
    /// Seconds of air left while any has been used; none with full lungs.
    pub air: Option<i32>,
    pub you: Point,
    /// The kiwi in its cage; round 4-1 has none, there the way out is a door ($51).
    pub kiwi: Option<Point>,
    pub warp: Option<Warp>,
    /// Letters that still lie in the maze.
    pub letters: Vec<Letter>,
    /// Which of the six the player has.
    pub held: Vec<bool>,
}
say::fields!(Status { round, lives, seconds, air, you, kiwi, warp, letters, held });

impl Status {
    /// Shooting a shortcut open doesn't opt the player into seeing its destination.
    pub fn shown_warp(&self, secrets: bool) -> Option<&Warp> {
        self.warp.as_ref().filter(|_| secrets || self.round == DOOR_ROUND)
    }
}

/// The middle of a thing 16 pixels wide and high.
fn middle(ram: &[u8], at: i32) -> Point {
    Point { x: ram.s16(at + ACROSS) + 8, y: ram.s16(at + DOWN) + 8 }
}

// A rider can lose its mount before its next turn. The game links the two at $ADE4 and $AE24,
// breaking the link at $B086 or $B0B4. Never show an empty mount or a rider on a reused slot.
fn mounted(ram: &[u8], at: i32) -> bool {
    let mount = ram.u16(at + 0x0c);
    (MOUNTS..MOUNTS_END).contains(&mount)
        && (mount - MOUNTS) % THING == 0
        && ram.u16(mount) != 0
        && ram.u8(mount + SHOTS) != 0
        && ram.u32(mount + ROUTINE) == 0xae2c
        && ram.u16(mount + 6) == at
}

// The round's kind indexes the table at $BE5A. Once spawned, the same byte can be a movement
// state. Match the live routines instead, with the size and hit counter their constructors set.
fn live_enemy(ram: &[u8], at: i32) -> bool {
    // The game's own search ($B86E) requires bits 1 and 7. Bit 4 hides the sprite ($BAB0).
    if ram.u8(at) & 0x92 != 0x82 {
        return false;
    }
    let (size, rider) = match ram.u32(at + ROUTINE) {
        0xc242 => (0x1810, false),
        0xe4e8 | 0xf28c | 0xf518 => (0x1010, false),
        0xc5ae => (0x1810, true),
        0xc828 | 0xcbc6 | 0xcf58 | 0xd352 | 0xd766 | 0xdb24 | 0xe7d8 | 0xeb3c => (0x2010, true),
        0xddd8 => (0x1010, true),
        0xe166 => (0x2020, true),
        // The chaser is made only when the clock runs out ($5568, $F084).
        0xf0f4 => return ram.u16(CLOCK) == 0 && ram.u16(at + SIZE) == 0x2020 && ram.u8(at + SHOTS) == 0xff,
        _ => return false,
    };
    ram.u16(at + SIZE) == size && ram.u8(at + SHOTS) == 1 && (!rider || mounted(ram, at))
}

/// Only the enemies currently in the console's picture. The rest of the maze can contain sleeping actors.
pub fn enemies(ram: &[u8], round: i32, out: &mut Vec<Point>) {
    out.clear();
    let you = ram.u16(PLAYER);
    let kiwi = ram.u16(KIWI);
    // The player is allocated after a reserved slot ($8152). On entering a warp the player
    // changes state before the round outcome changes ($82EE, $8348).
    if loaded_round(ram) != Some(round)
        || ram.u16(ROUND) != round
        || ram.u8(OUTCOME) != 0
        || !(THINGS..MOUNTS).contains(&you)
        || (you - THINGS) % THING != 0
        || ram.u16(you) == 0
        || ram.u32(you + ROUTINE) != 0x8282
        || ram.u8(you + 1) == 0x18
    {
        return;
    }
    let [width, height] = maze_size(ram);
    let [left, top] = camera_at(ram);
    for at in (THINGS..MOUNTS).step_by(THING as usize) {
        if at == you || at == kiwi || !live_enemy(ram, at) {
            continue;
        }
        let (w, h) = (ram.u8(at + SIZE + 1), ram.u8(at + SIZE));
        let (x, y) = (ram.s16(at + ACROSS), ram.s16(at + DOWN));
        if x + w <= left || x >= left + WIDTH || y + h <= top || y >= top + HEIGHT {
            continue;
        }
        let (x, y) = (x + w / 2, y + h / 2);
        if (0..width).contains(&x) && (0..height).contains(&y) {
            out.push(Point { x, y });
        }
    }
}

pub fn read(ram: &[u8]) -> Option<Status> {
    let round = loaded_round(ram)?;
    let you = ram.u16(PLAYER);
    let outcome = ram.u8(OUTCOME);
    // A rescue (2) or a warp (3) ends play before the new maze replaces the old one.
    if ram.u16(ROUND) != round || matches!(outcome, 2 | 3) || you < THINGS || ram.u16(you) == 0 {
        return None;
    }
    let kiwi = if round == DOOR_ROUND {
        None
    } else {
        let at = ram.u16(KIWI);
        if at < THINGS || ram.u16(at) == 0 || ram.s16(at + ACROSS) < 0 {
            return None;
        }
        Some(middle(ram, at))
    };
    let [width, height] = maze_size(ram);
    let mut letters = Vec::new();
    let mut warp = None;
    let warp_kind = if round == DOOR_ROUND { WARP_OPEN } else { WARP };
    for at in (0..COUNT).map(|i| THINGS + i * THING) {
        let kind = ram.u8(at + 1);
        let routine = ram.u32(at + ROUTINE);
        // The game clears the kind on collection or expiry, but leaves the routine behind.
        if outcome == 0 && routine == LYING && (LETTER..LETTER + LETTERS.len() as i32).contains(&kind) {
            let Point { x, y } = middle(ram, at);
            if (0..width).contains(&x) && (0..height).contains(&y) {
                let slot = (kind - LETTER) as usize;
                letters.push(Letter { x, y, letter: LETTERS[slot], slot });
            }
        }
        // A cage of 32 x 32; bit 6 marks a thing that can be shot ($AB70).
        if kind == warp_kind && ram.u8(at) & 0x40 != 0 && ram.u8(LEADS_ROUND) < ROUNDS {
            // Both kinds run the same routine when open. On entry it changes again ($AC0A).
            let shots = match (routine, ram.u8(at + SHOTS)) {
                (WAITING_FOR_SHOTS, count @ 1..=8) if kind == WARP => count,
                (READY_TO_ENTER, _) => 0,
                _ => continue,
            };
            let Point { x, y } = middle(ram, at);
            warp = Some(Warp {
                x: x + 8,
                y: y + 8,
                shots,
                to: ram.u8(LEADS_ROUND),
                out: Point { x: (ram.u16(LEADS_X) >> 5) + 8, y: (ram.u16(LEADS_Y) >> 5) + 8 },
            });
        }
    }
    if round == DOOR_ROUND && warp.is_none() {
        return None;
    }
    let air = (AIR_FULL - ram.s16(AIR) >= 0x100).then(|| {
        let step = AIR_USED * SECOND;
        ((ram.s16(AIR) + step - 1).div_euclid(step)).max(0)
    });
    Some(Status {
        round,
        lives: ram.u8(LIVES),
        seconds: (ram.u16(CLOCK) + SECOND - 1) / SECOND,
        air,
        you: middle(ram, you),
        kiwi,
        warp,
        letters,
        held: (0..LETTERS.len() as i32).map(|i| ram.u8(LETTERS_HELD + i) != 0).collect(),
    })
}
