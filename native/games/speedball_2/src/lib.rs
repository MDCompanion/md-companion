// SPDX-License-Identifier: GPL-3.0-only
//! Speedball 2: Brutal Deluxe (The Bitmap Brothers, Virgin, 1991). Addresses are those of the US cartridge.

pub mod added;
pub mod compare;
pub mod facts;
pub mod game;
pub mod pages;
pub mod rules;
pub mod screen;
pub mod view;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares, THEME};
use shared::Module;
use widescreen::Wide;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::<Wide<wideview::Pitch>>::default(),
    view: || Box::<view::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&screen::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::TeamPages::new(with.rom, with.run);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::TeamPages {}
