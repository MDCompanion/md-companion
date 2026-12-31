// SPDX-License-Identifier: GPL-3.0-only
//! Crack Down (Sega, 1990), the US release.

pub mod added;
pub mod game;
pub mod pages;
pub mod status;
mod things;
pub mod wideview;

use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Act>::default()),
    view: || Box::<status::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[Row { hint: "Game gives its letters and colours at once; the frame of its counter boxes comes once you start an act.", ..THEME }],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(with.screen.ratio, with.run).with_letters(with.rom, &with.kept).with_choice(&with.kept);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}
