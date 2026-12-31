// SPDX-License-Identifier: GPL-3.0-only
//! Chuck Rock (Virgin, 1991). Addresses are those of the European release.

pub mod added;
pub mod game;
mod look;
mod map;
pub mod pages;
mod sprites;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(widescreen::Wide::<wideview::Stage>::default()),
    view: || Box::<pages::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: false },
    open: |with| {
        let mut game = pages::Pages::new(with.screen.ratio, with.run);
        game.code_matches = map::same_code(with.rom);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}
