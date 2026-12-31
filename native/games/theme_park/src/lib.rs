// SPDX-License-Identifier: GPL-3.0-only
//! Theme Park (Bullfrog, 1995). Addresses are those of the US/Europe release.

pub mod added;
pub mod game;
pub mod guide;
pub mod menus;
pub mod objects;
pub mod pages;
pub mod park;
pub mod tables;
pub mod touch;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares, THEME};
use shared::{facts, Module, View};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Park>::default()),
    view: || Box::new(Reader),
    pages: Some(&PAGES),
    hands: Some(&touch::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: false },
    open: |with| {
        let mut game = pages::Pages::new(&with.kept);
        game.prepare_look(with.rom);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}

struct Reader;

impl View for Reader {
    type Seen = pages::Views;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> pages::Views {
        pages::Views { park: park::read_park(ram), guide: guide::read_guide(rom, ram) }
    }
}
