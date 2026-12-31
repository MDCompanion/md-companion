// SPDX-License-Identifier: GPL-3.0-only
//! Herzog Zwei (Technosoft, 1989). Addresses are for the US/Europe release; the Japanese one keeps its data and its work
//! RAM at the same places.

pub mod added;
pub mod figures;
pub mod game;
pub mod menuinput;
pub mod pages;
pub mod panels;
pub mod reader;
pub mod sprites;
pub mod touch;
pub mod wideview;

use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::{facts, Module};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Battlefield>::default()),
    view: || Box::<reader::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&menuinput::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[Row {
        hint: "Game has the order menu's letters and colours. On US/Europe, open that menu with C in a battle to add its frame.",
        ..THEME
    }],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept, with.screen.ratio, with.run).with_letters(with.rom, &with.kept);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}
