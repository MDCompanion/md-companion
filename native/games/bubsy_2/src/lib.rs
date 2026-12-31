// SPDX-License-Identifier: GPL-3.0-only
//! Bubsy II (Accolade, 1994). Addresses are those of the US release.

pub mod added;
mod buttons;
pub mod game;
mod look;
mod map;
pub mod pages;
mod resting;
mod sprites;
pub mod wideview;

use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(widescreen::Wide::<wideview::Level>::default()),
    view: || Box::<pages::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&buttons::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[Row {
        hint: "Game gives its letters at once. Its colours come with a Next up or score page, its blue box with a wing's menu of floors.",
        ..THEME
    }],
    squares: Squares { left: false, top: false },
    open: |with| {
        let mut game = pages::Pages::new(&with.kept, with.screen.ratio, with.run).with_rom(with.rom);
        game.recall(&with.kept);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};

impl Follows for pages::Pages {}
