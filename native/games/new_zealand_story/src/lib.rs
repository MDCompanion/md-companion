// SPDX-License-Identifier: GPL-3.0-only
//! The New Zealand Story (Taito, 1990).

pub mod added;
mod buttons;
mod display;
pub mod game;
mod level;
mod look;
pub mod pages;
mod picture;
mod sprites;
mod status;
pub mod wideview;

use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(widescreen::Wide::<wideview::Maze>::default()),
    view: || Box::<pages::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&buttons::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[Row {
        hint: "The game's own letters appear once its title screen has been read. Choose Standard for the app's letters.",
        ..THEME
    }],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept, with.screen.ratio, with.run);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};

impl Follows for pages::Pages {}
