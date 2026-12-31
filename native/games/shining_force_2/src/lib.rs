// SPDX-License-Identifier: GPL-3.0-only
//! Shining Force II (Sonic! Software Planning, 1993). Addresses are for the US release; most of them, and what the tables of
//! the cartridge mean, come from the public disassembly SF2DISASM and were checked in the running game.

pub mod added;
pub mod art;
pub mod companion;
pub mod decode;
pub mod ear;
pub mod forecast;
pub mod game;
pub mod guide;
pub mod log;
pub mod mapcopy;
pub mod model;
pub mod names;
pub mod pages;
pub mod portraits;
pub mod ram;
pub mod romdata;
pub mod scene;
pub mod seen;
pub mod story;
pub mod text;
pub mod tracker;
mod unread;
pub mod wideview;

use shared::follow::Follow;
use shared::pages::{Follows, Pages, Squares, THEME};
use shared::{Module, View};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Field>::default()),
    view: || Box::<Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&ear::HANDS),
    slow_down: None,
    at_title: |_| {
        let (scene, _, fresh) = ear::scene();
        fresh.then(|| scene.is_title())
    },
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    // The windows of a battle stand at the top and bottom edges of the bigger picture.
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(with.screen.ratio).with_rom(with.rom);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {
    fn follow(&mut self) -> Option<&mut dyn Follow> {
        Some(pages::Pages::follow(self))
    }
}

/// For a program without pages: only the log is kept.
#[derive(Default)]
struct Reader(companion::Reader);

impl View for Reader {
    type Seen = ();

    fn read(&mut self, _rom: &[u8], _ram: &[u8], _frame: u64) {}

    fn follow(&mut self) -> Option<&mut dyn Follow> {
        Some(&mut self.0)
    }
}
