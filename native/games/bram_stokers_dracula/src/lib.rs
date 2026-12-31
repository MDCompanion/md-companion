// SPDX-License-Identifier: GPL-3.0-only
//! Bram Stoker's Dracula (Psygnosis and Traveller's Tales for Sony Imagesoft, 1993).

pub mod added;
pub mod game;
mod look;
pub mod pages;
pub mod sprites;
pub mod stage;
pub mod status;
pub mod weapons;
pub mod wideview;

use mdpages::Game;
use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::{facts, Module};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(widescreen::Wide::<wideview::View>::default()),
    view: || Box::<status::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[Row {
        hint: "Game uses the US cartridge's lettering and colours. Standard uses the app's style. Other layouts use Standard.",
        ..THEME
    }],
    squares: Squares { left: false, top: false },
    open: |mut with| {
        let game = pages::Pages::new(&with.kept, with.screen.ratio, with.run).with_rom(with.rom);
        if game.look().is_some() || with.kept.get("look").is_none() {
            return with.show(game);
        }
        // Both editions share a notebook. Open without the cached US look, retaining all notes.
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
