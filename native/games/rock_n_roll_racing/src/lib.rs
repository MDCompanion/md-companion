// SPDX-License-Identifier: GPL-3.0-only
//! Rock n' Roll Racing (Interplay, 1994). Addresses are those of the US release, and the Europe release keeps the same ones.

pub mod added;
pub mod figures;
pub mod game;
pub mod hand;
pub mod memory;
pub mod pages;
pub mod race;
pub mod shop;
pub mod track;
pub mod wideview;

use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::Module;
use widescreen::Wide;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::<Wide<wideview::Race>>::default(),
    view: || Box::<race::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&hand::HANDS),
    slow_down: None,
    at_title: |_| None,
};

pub(crate) const COME_FORWARD: Row = Row {
    name: "come-forward",
    label: "Panels come forward",
    choices: &[("off", "Off"), ("on", "On")],
    normal: "on",
    hint: "Switch to Race, Shop or Season when the app can read its figures. Requires the US or European layout. Off lets you choose. Race can still appear when Shop closes.",
};

static PAGES: Pages = Pages {
    rows: &[THEME, COME_FORWARD],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::RacePages::new(with.rom, with.run);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::RacePages {}
