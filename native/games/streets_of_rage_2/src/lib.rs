// SPDX-License-Identifier: GPL-3.0-only
//! Streets of Rage 2 (Sega, 1992). Addresses are those of the American copy and of the Japanese and European one, which
//! agree in work RAM.

pub mod added;
pub mod buttons;
pub mod facts;
pub mod game;
mod look;
pub mod pages;
pub mod status;
pub mod wideview;

use pages::FightPages;
use shared::pages::{Pages, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Stage>::default()),
    view: || Box::new(status::Reader::default()),
    pages: Some(&PAGES),
    hands: Some(&buttons::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: true },
    open: |with| {
        let game = FightPages::new(&with.kept).with_rom(with.rom);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};
