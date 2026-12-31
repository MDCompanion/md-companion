// SPDX-License-Identifier: GPL-3.0-only
//! Alien Soldier (Treasure, 1995), the European and Japanese cartridges. They share work RAM; their code sits at
//! different addresses.

pub mod added;
pub mod buttons;
pub mod game;
pub mod memory;
pub mod pages;
pub mod status;
pub mod wideview;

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
        hint: "Japan only. Game uses the Options lettering and colours from the start. Standard uses the app's style.",
        ..THEME
    }],
    squares: Squares { left: false, top: false },
    open: |mut with| {
        let mut game = pages::Pages::new().with_rom(with.rom);
        game.known_code = memory::known_code(with.rom);
        if game.look.is_none() && with.kept.get("look").is_some() {
            with.kept.set("look", "");
        }
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}
