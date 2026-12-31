// SPDX-License-Identifier: GPL-3.0-only
//! Comix Zone (Sega, 1995), the US, Europe and Japan releases. The game has no widescreen: its panels are the picture.

pub mod added;
pub mod art;
pub mod card;
pub mod comic;
pub mod game;
pub mod hints;
pub mod items;
mod look;
pub mod memory;
pub mod pages;
pub mod view;

use mdengine::renderer::Renderer;
use shared::follow::Follow;
use shared::pages::{Follows, Pages, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(Renderer::new()),
    view: || Box::<view::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&items::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept).with_rom(with.rom);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {
    fn follow(&mut self) -> Option<&mut dyn Follow> {
        Some(self)
    }
}
