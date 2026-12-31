// SPDX-License-Identifier: GPL-3.0-only
//! Castle of Illusion Starring Mickey Mouse (Sega, 1990). Work RAM is laid out the same in the US and European release and
//! in the Japanese one; addresses in the cartridge are given for the first, where nothing else is said.

pub mod added;
pub mod game;
mod look;
pub mod pages;
mod pieces;
pub mod place;
mod waiting;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Level>::default()),
    view: || Box::<place::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: true },
    open: |with| {
        let game = pages::Pages::new(with.screen.ratio, with.run).with_rom(with.rom);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}
