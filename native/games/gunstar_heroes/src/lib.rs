// SPDX-License-Identifier: GPL-3.0-only
//! Gunstar Heroes (Treasure, 1993). Addresses are for the US release.

pub mod added;
pub mod game;
pub mod guardians;
pub mod map;
pub mod pages;
pub mod status;
pub mod waiting;
pub mod weapons;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares, THEME};
use shared::{facts, Module};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Stage>::default()),
    view: || Box::<status::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&weapons::HANDS),
    slow_down: None,
    at_title: |m| wideview::at_title(m.ram),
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
