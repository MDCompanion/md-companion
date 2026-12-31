// SPDX-License-Identifier: GPL-3.0-only
//! Golden Axe II (Sega, 1991). Addresses are those of the World release.

pub mod added;
pub mod buttons;
pub mod game;
pub mod look;
pub mod status;
pub mod wideview;

use shared::axepages::{AxePages, FOE_MARKS, FORECAST};
use shared::pages::{Pages, Row, Squares, THEME};
use shared::{facts, Module};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Stage>::default()),
    view: || Box::new(status::Reader::default()),
    pages: Some(&PAGES),
    hands: Some(&buttons::HANDS),
    slow_down: None,
    at_title: |_| None,
};

const BOOK_FORECAST: Row = Row {
    hint: "Magic assumes you use all your books. See damage per foe and when more books help. Unverified copies may differ.",
    ..FORECAST
};

static PAGES: Pages = Pages {
    rows: &[THEME, BOOK_FORECAST, FOE_MARKS],
    squares: Squares { left: false, top: true },
    open: |with| {
        let game = pages().with_look(look::from_rom(with.rom)).with_choices(&with.kept);
        with.show(game)
    },
    earlier: None,
};

pub fn pages() -> AxePages<status::Reader> {
    AxePages::new(status::Reader::default(), "Magic books")
}
