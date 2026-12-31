// SPDX-License-Identifier: GPL-3.0-only
//! ToeJam & Earl (Johnson Voorsanger, 1991). Addresses are those of the US release, revision 00.

pub mod added;
mod far;
pub mod game;
mod level;
pub mod pages;
mod sprites;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares, THEME};
use shared::{Module, View};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Island>::default()),
    view: || Box::new(Nothing),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    // Clear of the status bar in the bottom corners.
    squares: Squares { left: false, top: true },
    open: |with| {
        let game = pages::Pages::new(with.rom, &with.kept, with.screen.ratio);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};

impl Follows for pages::Pages {}

struct Nothing;

impl View for Nothing {
    type Seen = ();

    fn read(&mut self, _rom: &[u8], _ram: &[u8], _frame: u64) {}
}
