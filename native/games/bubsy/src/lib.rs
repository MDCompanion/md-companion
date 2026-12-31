// SPDX-License-Identifier: GPL-3.0-only
//! Bubsy in Claws Encounters of the Furred Kind (Accolade, 1993). Addresses are those of the US release.

pub mod added;
mod buttons;
mod card;
pub mod game;
mod map;
pub mod pages;
mod resting;
mod sprites;
pub mod wideview;

use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(widescreen::Wide::<wideview::Chapter>::default()),
    view: || Box::<pages::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&buttons::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[Row {
        hint: "Game (US and Europe) gives the chapter cards' letters. Their colours come once a chapter card has shown.",
        ..THEME
    }],
    squares: Squares { left: false, top: false },
    open: |mut with| {
        let mut game = pages::Pages::new(with.screen.ratio, with.run).with_rom(with.rom);
        game.choose(&with.kept);
        // A different cartridge can share the notebook. Do not dress it in a
        // previously cached face when this copy failed the chapter card checks.
        if mdpages::Game::look(&game).is_none() && with.kept.get("look").is_some() {
            let notes = std::mem::take(&mut with.kept);
            if let Some(page) = notes.get("page") {
                with.kept.set("page", page);
            }
            let mut second = with.show(game)?;
            *second.pages().kept() = notes;
            return Some(second);
        }
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}
