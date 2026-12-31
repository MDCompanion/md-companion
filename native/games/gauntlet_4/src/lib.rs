// SPDX-License-Identifier: GPL-3.0-only
//! Gauntlet IV (Tengen, 1993). Addresses are those of the US/Europe release.

pub mod added;
pub mod game;
pub mod maze;
pub mod pages;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares, THEME};
use shared::{facts, Module, View};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Maze>::default()),
    view: || Box::new(Reader),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept, with.screen.ratio, with.run).with_rom(with.rom, &with.kept);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}

struct Reader;

impl View for Reader {
    type Seen = pages::Views;

    fn read(&mut self, _rom: &[u8], ram: &[u8], _frame: u64) -> pages::Views {
        pages::Views::read(ram)
    }
}
