// SPDX-License-Identifier: GPL-3.0-only
//! Chuck Rock II: Son of Chuck (Core Design, 1993). Addresses are those of the US release.

pub mod added;
pub mod game;
mod look;
mod map;
pub mod pages;
mod sprites;
pub mod wideview;

/// For the disc game, whose stage card is read in the same way.
pub use look::card;

use shared::pages::{Follows, Pages, Row, Squares, THEME};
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
    rows: &[Row {
        hint: "Game picks up the stone letters and their yellow when a stage card appears. Choose Standard for the app's lettering.",
        ..THEME
    }],
    squares: Squares { left: false, top: false },
    open: |with| {
        let mut game = pages::Pages::new(&with.kept, with.screen.ratio, with.run);
        game.code_matches = map::same_code(with.rom);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};

impl Follows for pages::Pages {}
