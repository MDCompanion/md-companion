// SPDX-License-Identifier: GPL-3.0-only
//! Sonic the Hedgehog 2 (Sega, 1992). Addresses are those of revision 01, from Sonic Retro's disassembly s2disasm.

pub mod act;
pub mod added;
pub mod game;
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
