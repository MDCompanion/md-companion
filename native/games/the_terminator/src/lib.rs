// SPDX-License-Identifier: GPL-3.0-only
//! The Terminator (Virgin, 1992).

pub mod added;
pub mod buttons;
pub mod game;
pub mod pages;
pub mod stage;
pub mod status;
pub mod wideview;

use mdpages::Game;
use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(widescreen::Wide::<wideview::Stage>::default()),
    view: || Box::<status::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&buttons::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[Row {
        hint: "Game uses the European menu's letters, colours and cursor on matching copies. Standard uses the app's style.",
        ..THEME
    }],
    squares: Squares { left: false, top: false },
    open: |mut with| {
        let game = pages::Pages::new(&with.kept, with.screen.ratio, with.run).with_rom(with.rom);
        if game.look().is_some() || with.kept.get("look").is_none() {
            return with.show(game);
        }
        // Preserve the notes without opening a different cartridge in the saved theme.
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
