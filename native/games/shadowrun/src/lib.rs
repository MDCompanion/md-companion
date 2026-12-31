// SPDX-License-Identifier: GPL-3.0-only
//! Shadowrun (BlueSky, 1994). Addresses are those of the US release.

pub mod added;
pub mod areamap;
pub mod display;
pub mod game;
pub mod goals;
pub mod guide;
pub mod look;
pub mod map;
pub mod names;
pub mod notebook;
pub mod objects;
pub mod offer;
pub mod pages;
pub mod party;
pub mod runs;
pub mod shops;
pub mod views;
pub mod wideview;

use shared::follow::Follow;
use shared::pages::{Follows, Pages, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Area>::default()),
    view: || Box::<views::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    // The party's panel is at the right edge.
    squares: Squares { left: true, top: false },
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
