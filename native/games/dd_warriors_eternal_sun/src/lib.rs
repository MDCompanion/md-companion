// SPDX-License-Identifier: GPL-3.0-only
//! Dungeons & Dragons: Warriors of the Eternal Sun (Westwood, 1992). Addresses are those of the release for the US and
//! Europe.
//!
//! SPOILERS: the tables name places and things of the game.

pub mod added;
pub mod companion;
pub mod compare;
pub mod game;
pub mod guide;
pub mod pages;
pub mod party;
pub mod people;
pub mod places;
pub mod record;
pub mod rules;
pub mod shop;
pub mod survey;
pub mod told;
pub mod watch;
pub mod wideview;

use pages::{MAP, NOTES};
use shared::follow::Follow;
use shared::pages::{Follows, Pages, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Land>::default()),
    view: || Box::<companion::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME, MAP, NOTES],
    // The portraits stand at the right.
    squares: Squares { left: true, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept, with.screen.ratio, with.run).with_rom(with.rom);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {
    fn follow(&mut self) -> Option<&mut dyn Follow> {
        Some(&mut self.reader)
    }
}
