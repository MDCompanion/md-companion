// SPDX-License-Identifier: GPL-3.0-only
//! The Simpsons: Bart vs. the Space Mutants (Flying Edge, 1992), revision 01. Addresses were measured on the running game or
//! read in its code.

pub mod added;
pub mod game;
pub mod pages;
mod pieces;
pub mod status;
pub mod wideview;

use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Street>::default()),
    view: || Box::<status::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

const SHOP_EXIT: Row = Row {
    name: "shop-exit",
    label: "Shop exit reminder",
    choices: &[("off", "Off"), ("on", "On")],
    normal: "off",
    hint: "In Tool World, show on Status how to leave once the shop takes input, in place of the level's goal.",
};

static PAGES: Pages = Pages {
    rows: &[
        Row { hint: "Game gives its letters and colours at once; its frame comes once the item box has shown in play.", ..THEME },
        SHOP_EXIT,
    ],
    squares: Squares { left: false, top: true },
    open: |with| {
        let game = pages::Pages::new(with.screen.ratio, with.run).with_letters(with.rom, &with.kept);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}
