// SPDX-License-Identifier: GPL-3.0-only
//! Taz-Mania (Sega, 1992). Addresses were measured on the running game or read in its code.

pub mod added;
pub mod game;
pub mod pages;
mod pieces;
pub mod status;
mod trail;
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
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::default().with_letters(with.rom);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}
