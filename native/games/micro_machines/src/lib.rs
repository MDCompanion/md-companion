// SPDX-License-Identifier: GPL-3.0-only
//! Micro Machines (Codemasters, 1993).

pub mod added;
pub mod game;
pub mod hand;
pub mod look;
pub mod pages;
pub mod status;
pub mod track;
pub mod wideview;

use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::Module;
use widescreen::Wide;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::<Wide<wideview::Track>>::default(),
    view: || Box::<status::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&hand::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[Row {
        hint: "Game gives the menu's tall letters (black-menu edition). Reach SELECT GAME to colour your car and the drivers who are out.",
        ..THEME
    }],
    squares: Squares { left: false, top: false },
    open: |with| {
        let mut game = pages::RacePages::new(with.rom, with.screen.ratio, with.run).with_rom(with.rom);
        game.recall(&with.kept);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::RacePages {}
