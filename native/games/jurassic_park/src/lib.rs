// SPDX-License-Identifier: GPL-3.0-only
//! Jurassic Park (Sega, 1993). Addresses are offsets in work RAM, the same in the American, European and Japanese
//! cartridges, and places in the American cartridge; the other two have two bytes less near $46000.

pub mod added;
pub mod buttons;
pub mod game;
pub mod level;
pub mod memory;
pub mod pages;
pub mod pictures;
mod things;
pub mod wideview;

use mdpages::Game;
use shared::pages::{Follows, Pages, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(widescreen::Wide::<wideview::Level>::default()),
    view: || Box::<level::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&buttons::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: false },
    open: |mut with| {
        let game = pages::Pages::new(with.rom, &with.kept, with.screen.ratio, with.run);
        if game.look().is_some() || with.kept.get("look").is_none() {
            return with.show(game);
        }
        // Editions share their notes. Open the same page without applying a different cartridge's
        // cached font, then hand the original notes back untouched.
        let notes = std::mem::take(&mut with.kept);
        if let Some(page) = notes.get("page") {
            with.kept.set("page", page);
        }
        let mut second = with.show(game)?;
        *second.pages().kept() = notes;
        Some(second)
    },
    earlier: Some(pages::earlier),
};

impl Follows for pages::Pages {}
