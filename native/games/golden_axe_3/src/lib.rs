// SPDX-License-Identifier: GPL-3.0-only
//! Golden Axe III (Sega, 1993). Addresses are those of the Japanese release, the only one.

pub mod added;
pub mod buttons;
pub mod game;
pub mod look;
pub mod status;
pub mod wideview;

use shared::axepages::{AxePages, AxeReader, FOE_MARKS, FORECAST};
use shared::pages::{Pages, Row, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Stage>::default()),
    view: || Box::new(AxeReader(status::view)),
    pages: Some(&PAGES),
    hands: Some(&buttons::HANDS),
    slow_down: None,
    at_title: |_| None,
};

const POT_FORECAST: Row = Row {
    hint: "Magic shows damage per foe, pots spent and when more pots help. Unverified copies may differ.",
    ..FORECAST
};

static PAGES: Pages = Pages {
    rows: &[THEME, POT_FORECAST, FOE_MARKS],
    squares: Squares { left: false, top: true },
    open: |with| {
        let game = pages().with_look(look::from_rom(with.rom)).with_choices(&with.kept);
        with.show(game)
    },
    earlier: None,
};

pub fn pages() -> AxePages<AxeReader> {
    AxePages::new(AxeReader(status::view), "Magic pots")
}
