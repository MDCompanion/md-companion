// SPDX-License-Identifier: GPL-3.0-only
//! RoboCop Versus The Terminator (Virgin, 1993), the US cartridge and the European one with the same code.

pub mod added;
pub mod buttons;
pub mod game;
pub mod memory;
pub mod pages;
pub mod sprites;
pub mod status;
pub mod wideview;

use mdpages::Game;
use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(widescreen::Wide::<wideview::Level>::default()),
    view: || Box::<status::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&buttons::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[Row {
        hint: "US cartridge: Game gives its capitals, white at first. Reach the mission text for their green and white colours.",
        ..THEME
    }],
    squares: Squares { left: false, top: false },
    open: |mut with| {
        let mut game = pages::Pages::new(&with.kept).with_rom(with.rom);
        game.recall(&with.kept);
        if game.look().is_some() || with.kept.get("look").is_none() {
            return with.show(game);
        }
        // A copy without the letters stays plain: keep the notes without wearing a look saved by another copy.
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
