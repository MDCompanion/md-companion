// SPDX-License-Identifier: GPL-3.0-only
//! Asterix and the Great Rescue (Core Design, 1993), the US and European releases.

pub mod added;
pub mod game;
mod look;
pub mod pages;
mod pieces;
pub mod status;
pub mod wideview;

use mdpages::Game;
use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Stage>::default()),
    view: || Box::<status::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[Row {
        hint: "Game uses the US Options alphabet and the app's numbers. Colours can follow the password screen. Other copies use Standard.",
        ..THEME
    }],
    squares: Squares { left: false, top: false },
    open: |mut with| {
        let mut game = pages::Pages::new(with.screen.ratio, with.run).with_rom(with.rom);
        game.recall(&with.kept);
        if game.look().is_some() || with.kept.get("look").is_none() {
            return with.show(game);
        }
        // Both releases share their notes. Keep a US look out of the European surface.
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
