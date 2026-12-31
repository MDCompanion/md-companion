// SPDX-License-Identifier: GPL-3.0-only
//! X-Men 2: Clone Wars (Sega, 1995). Addresses are for the US and European release and, with the names, those of the public
//! disassembly (xmen2disasm), confirmed on the running game. The game's variables lie at offsets below A5, which is
//! $FF0200.

pub mod added;
mod draw;
pub mod game;
pub mod heroes;
pub mod pages;
pub mod parts;
pub mod status;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares, THEME};
use shared::Module;

/// A variable's place in work RAM by its offset below A5.
pub const fn a5(offset: i32) -> i32 {
    (0x200 - offset) & 0xffff
}

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Stage>::default()),
    view: || Box::<pages::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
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
