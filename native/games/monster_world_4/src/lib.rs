// SPDX-License-Identifier: GPL-3.0-only
//! Monster World IV (Westone, 1994). Addresses are the same in all fifteen known copies: the Japanese original, the official
//! English releases and the fan translations.

pub mod added;
pub mod compare;
pub mod door;
pub mod doors;
pub mod game;
pub mod goals;
pub mod layers;
pub mod names;
pub mod pages;
pub mod rooms;
pub mod scripts;
pub mod status;
pub mod view;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares, HELPER, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::<widescreen::Wide<wideview::Rooms>>::default(),
    view: || Box::<view::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME, HELPER],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept, with.rom, with.screen.ratio, with.run);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};

impl Follows for pages::Pages {}
