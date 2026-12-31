// SPDX-License-Identifier: GPL-3.0-only
//! Crusader of Centy, also Soleil (Nextech, 1994).

pub mod added;
pub mod animals;
pub mod game;
pub mod pages;
pub mod places;
pub mod story;
pub mod view;
pub mod wideview;

use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::<widescreen::Wide<wideview::Area>>::default(),
    view: || Box::<view::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

const ROOM_INFO: Row = Row {
    name: "room-info",
    label: "Small room summary",
    choices: &[("off", "Off"), ("on", "On")],
    normal: "off",
    hint: "In rooms that fit on one screen, show equipped animals and any effect shown in Partners below the map. Otherwise show apples and money bags found.",
};

const AUTO_PARTNERS: Row = Row {
    name: "auto-partners",
    label: "Auto-show Partners",
    choices: &[("off", "Off"), ("on", "On")],
    normal: "on",
    hint: "Bring Partners forward in the animal menu when you have companions. Turn off to keep your chosen panel and open Partners yourself.",
};

static PAGES: Pages = Pages {
    rows: &[THEME, ROOM_INFO, AUTO_PARTNERS],
    squares: Squares { left: false, top: false },
    open: |with| {
        let mut game = pages::Pages::new(&with.kept, with.screen.ratio, with.run);
        game.prepare_look(with.rom);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};

impl Follows for pages::Pages {}
