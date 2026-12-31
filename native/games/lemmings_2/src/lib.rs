// SPDX-License-Identifier: GPL-3.0-only
//! Lemmings 2: The Tribes (Psygnosis, 1994). Addresses are those of the US release, and the Europe release keeps the same work RAM.

pub mod added;
pub mod game;
pub mod hand;
pub mod level;
mod look;
pub mod pages;
pub mod skills;

use mdengine::renderer::Renderer;
use mdpages::Game;
use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(Renderer::new()),
    view: || Box::<level::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&hand::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[Row {
        hint: "Game uses the skill bar's letters, colours and frame on copies matching the US layout. Otherwise the pages use Standard.",
        ..THEME
    }],
    squares: Squares { left: false, top: false },
    open: |mut with| {
        let game = pages::LevelPages::new().with_rom(with.rom);
        if game.look().is_some() || with.kept.get("look").is_none() {
            return with.show(game);
        }
        // Editions share their notes. Don't put a cached US look on another cartridge.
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

impl Follows for pages::LevelPages {}
