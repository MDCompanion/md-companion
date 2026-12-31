// SPDX-License-Identifier: GPL-3.0-only
//! The interface between the console and hardware on its bus that has processors and memory of its own: the 32X
//! (`../../addon32x`) and the Sega CD (`../../addoncd`). Without any the console pays nothing for it on its fast paths.
//!
//! `now` is the time within the frame in master clocks, as the console has it at the access. An address below $E00000 that
//! the add-on answers is not passed on to the console.

use crate::state::Stream;
use core::any::Any;

pub trait AddOn: Any + Send {
    /// 50 Hz or 60 Hz, before anything runs and after a state was read.
    fn set_pal(&mut self, pal: bool);

    /// The start of a scanline. `vblank`: it is the first one of the vertical blanking.
    fn begin_line(&mut self, now: i64, line: i32, vblank: bool);

    /// The end of a frame of that many master clocks.
    fn end_frame(&mut self, length: i64);

    /// A word that only the 68000 itself can change: the cartridge where the add-on puts it, and its vectors.
    fn rom16(&self, a: u32) -> Option<u32>;

    /// Any other word. It may change at any time.
    fn read16(&mut self, now: i64, a: u32) -> Option<u32>;

    /// The place in the cartridge that is seen at `a`, where the add-on moves it. Its save memory moves along.
    fn cartridge(&self, _a: u32) -> Option<u32> {
        None
    }

    /// What the VDP gets when it copies the word at `a` by itself.
    fn dma16(&mut self, now: i64, a: u32) -> Option<u32> {
        self.rom16(a).or_else(|| self.read16(now, a))
    }

    /// False when the address is not the add-on's.
    fn write16(&mut self, now: i64, a: u32, v: u32) -> bool;
    fn write8(&mut self, now: i64, a: u32, v: u32) -> bool;

    /// Active line `y` of its picture: 15-bit colours, red in the lowest five bits. None while it shows nothing. Otherwise
    /// whether it is in front of the console's planes and sprites; bit 15 of a colour says the opposite for that dot.
    fn line(&self, _y: usize, _line: &mut [u16; 320]) -> Option<bool> {
        None
    }

    /// Adds its sound to the console's.
    fn mix(&mut self, left: &mut [f32], right: &mut [f32]);

    fn keep(&mut self, s: &mut Stream);

    /// Whether it can go on from a state just read. Times of the console's frame are at most `FAR` away from its start.
    fn fits(&self) -> bool;

    /// Whether it sits in the expansion port at the side, which the console can tell.
    fn at_the_side(&self) -> bool {
        false
    }

    /// Its battery RAM, if it has one. The console has the same bytes as its own save.
    fn battery(&self) -> &[u8] {
        &[]
    }

    /// Bytes as `battery` gave them once.
    fn set_battery(&mut self, _bytes: &[u8]) {}

    /// True once after its battery RAM was changed.
    fn battery_changed(&mut self) -> bool {
        false
    }

    /// The console was switched off and on: takes what outlasts that from the add-on as it was.
    fn take_over(&mut self, _before: &mut dyn AddOn) {}
}
