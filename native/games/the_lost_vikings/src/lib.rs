// SPDX-License-Identifier: GPL-3.0-only
//! The Lost Vikings (Silicon & Synapse, 1993), US and European releases.

pub mod added;
mod far;
pub mod game;
mod level;
mod look;
pub mod pages;
pub mod wideview;

use shared::follow::Follow;
use shared::pages::{Follows, Pages, Squares, THEME};
use shared::{Module, View};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Level>::default()),
    view: || Box::new(Nothing),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    // Clear of the bags at the top.
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(with.screen.ratio, with.run).with_rom(with.rom).with_kept(&with.kept);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {
    fn follow(&mut self) -> Option<&mut dyn Follow> {
        Some(self)
    }
}

struct Nothing;

impl View for Nothing {
    type Seen = ();

    fn read(&mut self, _rom: &[u8], _ram: &[u8], _frame: u64) {}
}
