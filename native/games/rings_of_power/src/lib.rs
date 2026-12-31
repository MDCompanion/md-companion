// SPDX-License-Identifier: GPL-3.0-only
//! Rings of Power (Naughty Dog, 1991). Addresses are those of the release for the US and Europe.
//!
//! No widescreen: the whole play screen is on the window plane.
//!
//! SPOILERS: the tables hold every errand of the quest.

pub mod added;
pub mod figures;
pub mod game;
pub mod journey;
pub mod land;
pub mod look;
pub mod pages;
pub mod panels;
pub mod quests;

use mdengine::renderer::Renderer;
use shared::follow::Follow;
use shared::pages::{Follows, Pages, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(Renderer::new()),
    view: || Box::<journey::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(with.screen.ratio).with_rom(with.rom);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {
    fn follow(&mut self) -> Option<&mut dyn Follow> {
        Some(&mut self.reader)
    }
}
