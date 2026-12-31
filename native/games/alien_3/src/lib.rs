// SPDX-License-Identifier: GPL-3.0-only
//! Alien 3 (Probe, 1992), both US/Europe revisions. Addresses in comments are revision 01's.

pub mod added;
pub mod game;
mod level;
pub mod pages;
mod sprites;
pub mod status;
pub mod wideview;

use shared::pages::{Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Stage>::default()),
    view: || Box::new(status::Reader::default()),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: shared::pages::Pages = shared::pages::Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept, with.screen.ratio, with.run).with_rom(with.rom);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};
