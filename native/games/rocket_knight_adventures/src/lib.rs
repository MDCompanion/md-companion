// SPDX-License-Identifier: GPL-3.0-only
//! Rocket Knight Adventures (Konami, 1993), the European, US and Japanese releases. They share work RAM and every figure
//! of harm and strength; only the places of code and tables differ.

pub mod added;
pub mod facts;
pub mod game;
pub mod hands;
pub mod map;
pub mod pages;
pub mod status;
pub mod wideview;

use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(widescreen::Wide::<wideview::Stage>::default()),
    view: || Box::<status::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&hands::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[Row {
        hint: "Game, on the European cartridge: the first screen gives the letters, a stage's opening card the border and colours.",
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
