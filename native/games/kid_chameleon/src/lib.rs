// SPDX-License-Identifier: GPL-3.0-only
//! Kid Chameleon (Sega, 1992). Addresses are for the US and European release and those of the public disassembly
//! (sonicretro/kid-chameleon-disasm), confirmed on the running game.

pub mod added;
mod far;
pub mod game;
pub mod levels;
pub mod marks;
pub mod pages;
pub mod player;
pub mod wideview;

use shared::facts::Tweak;
use shared::pages::{Follows, Pages, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[Tweak::mark("exitpointer", "Exit pointer", "Point to the level flag. A teleporter may be needed to reach it.")],
    picture: || Box::new(widescreen::Wide::<wideview::Level>::default()),
    view: || Box::<player::Reader>::default(),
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
