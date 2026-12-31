// SPDX-License-Identifier: GPL-3.0-only
//! Rolo to the Rescue (Vectordean, 1992). Addresses were measured on the running game or read in its code.

pub mod added;
pub mod game;
mod look;
pub mod pages;
mod pieces;
pub mod status;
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
        let game = pages::Pages::new(with.rom);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}
