// SPDX-License-Identifier: GPL-3.0-only
//! The Mega Drive / Genesis console. Everything specific to one game lives in that game's own crate, which the engine
//! calls through `game::Game`. `no_std`, with an allocator.
#![no_std]

extern crate alloc;

pub mod addon;
pub mod cartridge;
pub mod cells;
pub mod div_timing;
pub mod eeprom;
pub mod game;
pub mod genesis;
pub mod iochip;
pub mod m68k;
pub mod patch;
pub mod psg;
pub mod renderer;
pub mod sound;
pub mod state;
pub mod timing;
pub mod vdp;
pub mod ym2612;
pub mod z80;
