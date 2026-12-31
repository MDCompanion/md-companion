// SPDX-License-Identifier: GPL-3.0-only
//! Buck Rogers: Countdown to Doomsday (Strategic Simulations, 1991). Addresses are those of the release for the US and
//! Europe.
//!
//! SPOILERS: the tables name places, people and steps of the story.
//!
//! There is no widescreen picture: the first-person window is a fixed set of pictures, with nothing beside it to show.

pub mod added;
pub mod advice;
pub mod companion;
pub mod facts;
pub mod game;
pub mod goals;
pub mod guide;
mod moments;
pub mod pages;
pub mod record;
pub mod rules;
pub mod saving;
pub mod story;
pub mod watch;

use pages::{MAP, NOTES};
use shared::follow::Follow;
use shared::pages::{Follows, Pages, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::<saving::Counting>::default(),
    view: || Box::<companion::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    // Behind the title the game unpacks its saved games into the memory of play.
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME, MAP, NOTES],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept).with_rom(with.rom);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {
    fn follow(&mut self) -> Option<&mut dyn Follow> {
        Some(&mut self.reader)
    }
}
