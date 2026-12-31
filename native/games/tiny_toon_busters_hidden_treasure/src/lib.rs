// SPDX-License-Identifier: GPL-3.0-only
//! Tiny Toon Adventures: Buster's Hidden Treasure (Konami, 1993). Addresses are those of the European cartridge, measured on
//! the running game or read in its code.

pub mod added;
pub mod game;
pub mod pages;
mod pieces;
pub mod status;
mod waiting;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Level>::default()),
    view: || Box::<status::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: true },
    open: |with| {
        let game = pages::Pages::new(with.screen.ratio, with.run).with_letters(with.rom);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}
