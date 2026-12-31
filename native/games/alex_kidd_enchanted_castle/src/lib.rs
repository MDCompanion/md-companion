// SPDX-License-Identifier: GPL-3.0-only
//! Alex Kidd in the Enchanted Castle (Sega, 1989). Addresses are those of the US release.

pub mod added;
pub mod game;
mod hands;
mod look;
mod map;
pub mod pages;
mod sprites;
pub mod wideview;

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
        hint: "On the US Steam copy, Game uses the letters and colours of the stage titles. Standard uses the app's style.",
        ..THEME
    }],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept, with.screen.ratio, with.run).with_rom(with.rom);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};

impl Follows for pages::Pages {}
