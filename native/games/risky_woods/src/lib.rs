// SPDX-License-Identifier: GPL-3.0-only
//! Risky Woods (Electronic Arts, 1992): widescreen with the things that stand beside the console's picture, and a map of the
//! whole stage.

pub mod added;
pub mod game;
pub mod level;
mod look;
pub mod objects;
pub mod pages;
pub mod view;
pub mod wideview;

use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::Module;
use widescreen::Wide;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(Wide::<wideview::Woods>::default()),
    view: || Box::new(view::Reader),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[Row {
        hint: "The letters of the title menu appear once that menu or the options have shown. Choose Standard for the app's lettering.",
        ..THEME
    }],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(with.screen.ratio, with.run);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}
