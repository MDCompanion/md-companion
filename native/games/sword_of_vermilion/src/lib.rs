// SPDX-License-Identifier: GPL-3.0-only
//! Sword of Vermilion (Sega, 1989). Addresses are those of the US and European release.
//!
//! There is no widescreen picture: the road and the caves are seen in first person, through a window with nothing beside it.

pub mod added;
pub mod atlas;
pub mod automap;
pub mod books;
pub mod compare;
pub mod fight;
pub mod gains;
pub mod game;
pub mod goods;
pub mod kit;
pub mod look;
pub mod offer;
pub mod pages;
pub mod party;
pub mod story;
pub mod views;
pub mod world;

use shared::follow::Follow;
use shared::pages::{Follows, Pages, Squares, HELPER, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::<mdengine::renderer::Renderer>::default(),
    view: || Box::<views::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME, HELPER],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept, with.screen.ratio).with_rom(with.rom);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {
    fn follow(&mut self) -> Option<&mut dyn Follow> {
        Some(pages::Pages::follow(self))
    }
}
