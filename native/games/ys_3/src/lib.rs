// SPDX-License-Identifier: GPL-3.0-only
//! Ys III: Wanderers from Ys (Falcom, 1991), US release and the fan retranslation.

pub mod added;
mod areas;
mod art;
mod cart;
mod foes;
pub mod game;
mod level;
mod look;
pub mod pages;
mod pieces;
mod shop;
mod story;
pub mod view;
pub mod wideview;

use shared::pages::{Pages, Squares, HELPER, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::<widescreen::Wide<wideview::Sides>>::default(),
    view: || Box::<view::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME, HELPER],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept, with.screen.ratio, with.run).with_rom(with.rom);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};
