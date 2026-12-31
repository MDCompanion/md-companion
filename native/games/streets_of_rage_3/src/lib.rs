// SPDX-License-Identifier: GPL-3.0-only
//! Streets of Rage 3 and Bare Knuckle III (Sega, 1994). Addresses in work RAM are those of all four releases.

pub mod added;
pub mod facts;
pub mod game;
mod look;
pub mod wideview;

use shared::pages::{Pages, Squares, THEME};
use shared::streetpages::{Reader, StreetPages};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Stage>::default()),
    view: || Box::new(Reader::new(facts::READS)),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: true },
    open: |with| {
        let mut game = pages().with_look(look::from_rom(with.rom));
        if !facts::american(with.rom) {
            game = game.lacking(added::US_ONLY);
        }
        with.show(game)
    },
    earlier: None,
};

pub fn pages() -> StreetPages {
    StreetPages::new(facts::READS, &facts::SHEET)
}
