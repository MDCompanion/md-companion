// SPDX-License-Identifier: GPL-3.0-only
//! Wonder Boy in Monster World (Westone, 1991). Addresses are those of the US/Europe build unless a `Build` says otherwise.

pub mod added;
pub mod builds;
pub mod game;
pub mod guide;
pub mod layer;
pub mod pages;
pub mod status;
pub mod story;
pub mod view;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares, THEME};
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
    rows: &[THEME],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept, with.screen.ratio, with.run).with_rom(with.rom);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};

impl Follows for pages::Pages {}
