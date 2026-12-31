// SPDX-License-Identifier: GPL-3.0-only
//! Beyond Oasis, The Story of Thor outside North America (Ancient, 1994).

pub mod added;
pub mod atlas;
pub mod bench;
pub mod builds;
pub mod ear;
pub mod game;
pub mod guide;
pub mod inventory;
pub mod look;
pub mod pages;
pub mod places;
pub mod rooms;
pub mod status;
pub mod story;
pub mod view;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares, THEME};
use shared::Module;
use widescreen::Wide;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::<Wide<wideview::Island>>::default(),
    view: || Box::<view::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&ear::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: false },
    open: |with| {
        let mut game = pages::Pages::new(&with.kept);
        game.read_look(with.rom);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};

impl Follows for pages::Pages {}
