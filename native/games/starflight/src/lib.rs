// SPDX-License-Identifier: GPL-3.0-only
//! Starflight (Binary Systems and Electronic Arts, 1991). Addresses are those of revision 01; `addresses` has those of
//! revision 00 too.
//!
//! SPOILERS: the tables name places, people, items and goals.

pub mod added;
pub mod addresses;
pub mod amounts;
pub mod art;
pub mod cartridge;
pub mod choice;
pub mod choosing;
pub mod colony;
pub mod coordinates;
pub mod course;
pub mod displays;
pub mod event;
pub mod feed;
pub mod fight;
pub mod game;
pub mod goal;
pub mod leads;
pub mod log;
pub mod menuinput;
pub mod menus;
pub mod names;
pub mod numbers;
pub mod objectives;
pub mod objectives_data;
pub mod orders;
pub mod pages;
pub mod perils;
pub mod pilot;
pub mod planner;
pub mod point;
pub mod port;
pub mod recap;
pub mod screen;
pub mod session;
pub mod sites;
pub mod stars;
pub mod state;
pub mod surface;
pub mod talk;
pub mod terrain;
pub mod tracker;
pub mod trade;
pub mod travel;
pub mod views;
pub mod waits;
pub mod wideview;

use shared::{Bytes, Module};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::<wideview::Space>::default(),
    view: || Box::<session::Companion>::default(),
    pages: Some(&pages::PAGES),
    hands: Some(&menuinput::HANDS),
    slow_down: None,
    at_title: |m| Some(is_title(m.ram, addresses::addresses_of(m.rom))),
};

/// The logos, the title, its menu and the name entry. The word's high byte is $FF after a game was loaded.
fn is_title(ram: &[u8], a: &addresses::Addresses) -> bool {
    ram.u8(a.ram.location_class + 1) == 0
}
