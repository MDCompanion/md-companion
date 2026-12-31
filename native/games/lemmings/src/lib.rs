// SPDX-License-Identifier: GPL-3.0-only
//! Lemmings (Sunsoft, 1992). Addresses are those of the Japan/US releases, and the Europe release keeps the same work RAM.

pub mod added;
pub mod game;
pub mod hand;
pub mod level;
mod look;
pub mod pages;
pub mod poses;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares, THEME};
use shared::Module;
use widescreen::Wide;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(Wide::<wideview::Sides>::default()),
    view: || Box::<level::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&hand::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::LevelPages::new().with_rom(with.rom);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::LevelPages {}
