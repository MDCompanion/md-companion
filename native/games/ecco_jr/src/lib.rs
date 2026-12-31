// SPDX-License-Identifier: GPL-3.0-only
//! Ecco Jr. (Novotrade and Sega, 1995). Addresses are for the US release.
//!
//! The game has no air and no health, and nothing can hurt the dolphin, so there is no status display and there are no
//! Tweaks.

pub mod added;
pub mod boxes;
pub mod game;
pub mod level;
pub mod look;
pub mod pages;
pub mod tasks;

use shared::ecco::wideview;
use shared::pages::{Follows, Pages, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(widescreen::Wide::<wideview::Level<level::Jr>>::default()),
    view: || Box::<tasks::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(with.screen.ratio);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}
