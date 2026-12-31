// SPDX-License-Identifier: GPL-3.0-only
//! Light Crusader (Treasure, 1995). All four releases run the same program with the same work RAM; the code sits a few
//! bytes apart.

pub mod added;
pub mod compare;
pub mod dungeon;
pub mod floormap;
pub mod game;
pub mod jump;
pub mod look;
pub mod names;
pub mod objects;
pub mod pages;
pub mod status;
pub mod steps;
pub mod story;
pub mod tables;
pub mod view;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares, HELPER, THEME};
use shared::Module;
use widescreen::Wide;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::<Wide<wideview::Dungeon>>::default(),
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
        let game = pages::Pages::new(&with.kept).with_rom(with.rom);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};

impl Follows for pages::Pages {}
