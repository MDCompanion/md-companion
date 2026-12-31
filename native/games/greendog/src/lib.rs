// SPDX-License-Identifier: GPL-3.0-only
//! Greendog: The Beached Surfer Dude! (Sega, 1992).

pub mod added;
pub mod game;
pub mod look;
mod map;
mod sprites;
mod status;
pub mod wideview;

use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(widescreen::Wide::<wideview::Stage>::default()),
    view: || Box::new(status::Reader),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[Row {
        hint: "Game's letters come once Continue?, Credits, Awesome or Pfooey has shown; its border once a stage shows an empty item box.",
        ..THEME
    }],
    squares: Squares { left: false, top: false },
    open: |with| {
        let mut game = status::Panel::new();
        game.recall(&with.kept);
        with.show(game)
    },
    earlier: None,
};

impl Follows for status::Panel {}
