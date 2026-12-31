// SPDX-License-Identifier: GPL-3.0-only
//! Fantastic Dizzy (Codemasters, 1991). Addresses are for the US and European release, read in the game's code or measured
//! on the running game; those of lives and stars also stand in public cheat lists (almarsguides.com).

mod actors;
pub mod added;
mod area;
mod art;
pub mod game;
mod icons;
mod items;
mod journal;
mod look;
pub mod pages;
mod pickups;
mod things;
mod told;
pub mod view;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Area>::default()),
    view: || Box::<view::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    // The lives are at the right end of the strip.
    squares: Squares { left: false, top: true },
    open: |with| {
        let game = pages::Pages::new(&with.kept, with.screen.ratio).with_rom(with.rom);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};

impl Follows for pages::Pages {}
