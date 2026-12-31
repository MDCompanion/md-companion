// SPDX-License-Identifier: GPL-3.0-only
//! Sonic 3 & Knuckles (Sega, 1994): the two cartridges as one of 4 MB. Addresses in work RAM and record formats are from Sonic
//! Retro's disassembly skdisasm, and each was looked up in this cartridge.

pub mod act;
pub mod added;
pub mod game;
mod land;
pub mod level;
pub mod look;
pub mod pages;
pub mod status;

use shared::chunked::Act;
use shared::pages::{Follows, Pages, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<Act<level::Zones>>::default()),
    view: || Box::new(status::Reader::default()),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: false },
    open: |with| {
        let mut game = pages::Pages::new(&with.kept, with.screen.ratio, with.run);
        game.read_look(with.rom);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};

impl Follows for pages::Pages {}
