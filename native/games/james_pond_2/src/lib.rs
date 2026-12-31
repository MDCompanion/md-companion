// SPDX-License-Identifier: GPL-3.0-only
//! James Pond II: Codename RoboCod (Millennium, 1991): widescreen, a map of each level and of the factory's doors, the right
//! stick to look round, and a fourth button to stretch.

pub mod added;
pub mod buttons;
pub mod game;
pub mod level;
pub mod pages;
pub mod things;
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
        hint: "Game uses the opening letters and colours on copies matching the US/European layout. Other copies use Standard.",
        ..THEME
    }],
    squares: Squares { left: false, top: false },
    open: |mut with| {
        let game = pages::Pages::new(&with.kept, with.screen.ratio, with.run).with_rom(with.rom);
        if game.look().is_some() || with.kept.get("look").is_none() {
            return with.show(game);
        }
        // A different layout can share these notes. Open without its cached letters,
        // then hand back all the original preferences, including the marks on the map.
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
