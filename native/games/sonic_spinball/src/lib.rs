// SPDX-License-Identifier: GPL-3.0-only
//! Sonic the Hedgehog Spinball (Sega, 1993), US release. Addresses in work RAM and in the cartridge.

pub mod added;
mod far;
pub mod flippers;
pub mod game;
mod look;
pub mod pages;
pub mod status;
pub mod table;
pub mod wideview;

use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Pinball>::default()),
    view: || Box::new(status::Reader),
    pages: Some(&PAGES),
    hands: Some(&flippers::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[Row { hint: "The game's letters and colours, once a table has been played; Standard is the app's own look.", ..THEME }],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(with.screen.ratio, with.run);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}
