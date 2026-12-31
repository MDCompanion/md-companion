// SPDX-License-Identifier: GPL-3.0-only
//! Creatures and other moving things outside the console's picture. At $9B54 the game visits up to 40 records of 58 bytes
//! from $FFB1B6 on. Most of their routines move the thing and then leave out its sprite when it lies outside the picture;
//! some, such as the spider's, do not even move it. The same pass runs once more on a copy, with those limits wider.

use crate::area::{AREA, CAMERA_X};
use mdengine::m68k::M68k;
use shared::twin::Twin;
use shared::Bytes;
use widescreen::Sprite;

pub const PASS: u32 = 0x9b54;
/// The tests after the camera is taken off: `cmp.w #-width,d0`, `blt.s`, `cmp.w #320,d0`, `bge.s`. The one at $BA5A is
/// for a sound and stays.
const LIMITS: [usize; 15] =
    [0xaa2c, 0xab54, 0xabfc, 0xacc0, 0xae86, 0xb0c2, 0xb216, 0xb332, 0xb452, 0xb708, 0xb86c, 0xb9ec, 0xbb0c, 0xbbd6, 0xbce2];
/// The routine that adds a sprite to the list, and the place where it is complete.
const ADD: u32 = 0x2388;
const ADDED: u32 = 0x23b8;
/// The number of the next sprite, and where in the list it goes.
const NEXT: usize = 0x8028;
const LIST: i32 = 0xccca;
const STEPS: usize = 40000;
const MOST: usize = 160;

/// The cartridge with wide limits; None where its code is another.
fn widened(rom: &[u8]) -> Option<Vec<u8>> {
    if rom.len() != 0x80000 || rom.u16(PASS as i32) != 0x45f9 {
        return None;
    }
    let mut rom = rom.to_vec();
    for at in LIMITS {
        let code = &mut rom[at - 2..at + 12];
        let known = code[..4] == [0x80, 0x44, 0xb0, 0x7c] && code[4] & 0x80 != 0 && code[6] == 0x6d;
        if !known || code[8..13] != [0xb0, 0x7c, 0x01, 0x40, 0x6c] {
            return None;
        }
        code[4..6].copy_from_slice(&[0x80, 0]);
        code[10..12].copy_from_slice(&[0x7f, 0xff]);
    }
    Some(rom)
}

pub struct Actors {
    twin: Twin,
    /// The sprites of the pass that ran last, and the area and camera it ran with.
    drawn: Vec<Sprite>,
    at: [i32; 2],
}

fn place(ram: &[u8]) -> [i32; 2] {
    [AREA, CAMERA_X].map(|at| ram.u16(at))
}

impl Actors {
    pub fn new(rom: &[u8]) -> Option<Actors> {
        Some(Actors { twin: Twin::new(widened(rom)?), drawn: Vec::new(), at: [0; 2] })
    }

    pub fn discard(&mut self) {
        self.drawn.clear();
    }

    /// The game is about to run its pass.
    pub fn draw(&mut self, live: &M68k, ram: &[u8; 0x10000]) {
        self.discard();
        self.at = place(&ram[..]);
        let stack = live.r[15] as usize & 0xffff;
        if stack > 0xfffc {
            return;
        }
        let copy = self.twin.ram_mut();
        copy.copy_from_slice(ram);
        // The way back is to address 0.
        copy[stack..stack + 4].fill(0);
        self.twin.start(PASS, live.r);
        let drawn = &mut self.drawn;
        let done = self.twin.run(0, STEPS, |cpu, ram| match cpu.pc {
            // Each goes to the list's first place: the list never fills, and a long web never runs past its end.
            ADD => ram[NEXT..NEXT + 4].copy_from_slice(&[0xff, 0xff, 0xcc, 0xca]),
            ADDED if drawn.len() < MOST => {
                let ram = &ram[..];
                let (x, y) = (ram.s16(LIST + 6) - 128, ram.s16(LIST) - 128);
                drawn.push(Sprite { x, y, size: ram.u8(LIST + 2), attr: ram.u16(LIST + 4), bank: false });
            }
            _ => {}
        });
        if !done {
            drawn.clear();
        }
    }

    /// Those that lie outside the console's picture, wholly or in part; none is given twice.
    pub fn take(&mut self, ram: &[u8]) -> impl Iterator<Item = Sprite> + '_ {
        if self.at != place(ram) {
            self.discard();
        }
        self.drawn.drain(..).filter(|s| s.x < 0 || s.x + s.width() > 320)
    }
}
