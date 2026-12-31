// SPDX-License-Identifier: GPL-3.0-only
//! Aladdin (Virgin Games, 1993). Addresses are for the US release.

pub mod added;
pub mod game;
pub mod level;
pub mod pages;
pub mod sleeping;
pub mod status;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares, THEME};
use shared::{facts, Module};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Level>::default()),
    view: || Box::<level::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: true },
    open: |with| {
        let mut game = pages::Pages::new(&with.kept, with.screen.ratio, with.run);
        game.read_look(with.rom);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};

impl Follows for pages::Pages {}
