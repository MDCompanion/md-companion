// SPDX-License-Identifier: GPL-3.0-only
//! Shinobi III: Return of the Ninja Master (Sega, 1993). Addresses are those of the US release.

pub mod added;
pub mod game;
pub mod level;
pub mod pages;
pub mod pieces;
pub mod status;
pub mod wideview;

use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::{facts, Module};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(widescreen::Wide::<wideview::Stage>::default()),
    view: || Box::<status::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[Row {
        hint: "Game gives the US cartridge's letters and two colours. Play a round until the status strip shows to add its thin frame.",
        ..THEME
    }],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept, with.screen.ratio, with.run).with_rom(with.rom);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}
