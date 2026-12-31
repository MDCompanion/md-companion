// SPDX-License-Identifier: GPL-3.0-only
//! Shining in the Darkness (Sega, 1991). Addresses are those of the release for the US and Europe; most of them, and what
//! they mean, are from the disassembly ShiningForceCentral/SITDDISASM, and each was checked on that cartridge.
//!
//! No widescreen: the game draws its view of the labyrinth at one fixed size.

pub mod added;
pub mod battle;
pub mod companion;
pub mod compare;
pub mod game;
pub mod goals;
pub mod labyrinth;
pub mod met;
pub mod options;
pub mod pages;
pub mod panels;
pub mod tables;
pub mod typing;

use mdengine::renderer::Renderer;
use shared::pages::{Follows, Pages, Squares, HELPER, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(Renderer::new()),
    view: || Box::<companion::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&typing::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME, HELPER, options::LAYOUT, options::NAMES, options::WAY, options::WALLS, options::CHESTS, options::VIEW],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept).with_rom(with.rom);
        with.show(game)
    },
    earlier: Some(options::earlier),
};

impl Follows for pages::Pages {}
