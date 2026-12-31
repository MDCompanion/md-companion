// SPDX-License-Identifier: GPL-3.0-only
//! The Humans (GameTek, 1992): widescreen with the level's own ground at the sides, a page with the whole level, and taps
//! and shoulder buttons that choose a human or an action by the game's own buttons.

pub mod added;
pub mod buttons;
pub mod game;
pub mod level;
mod orders;
pub mod pages;
pub mod view;
pub mod wideview;

use mdpages::Game;
use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::Module;
use widescreen::Wide;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(Wide::<wideview::Level>::default()),
    view: || Box::new(view::Reader),
    pages: Some(&PAGES),
    hands: Some(&buttons::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[Row {
        hint: "Game uses the goal lettering, colours and carved frame on copies matching the US layout. Otherwise the pages use Standard.",
        ..THEME
    }],
    squares: Squares { left: false, top: false },
    open: |mut with| {
        let game = pages::Pages::new().with_rom(with.rom);
        if game.look().is_some() || with.kept.get("look").is_none() {
            return with.show(game);
        }
        // A copy identified by its serial can share notes without sharing the font.
        // Bypass the cached look at startup without changing those notes.
        let notes = std::mem::take(&mut with.kept);
        if let Some(page) = notes.get("page") {
            with.kept.set("page", page);
        }
        let mut second = with.show(game)?;
        *second.pages().kept() = notes;
        Some(second)
    },
    earlier: None,
};

impl Follows for pages::Pages {}
