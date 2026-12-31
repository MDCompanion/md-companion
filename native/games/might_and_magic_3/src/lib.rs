// SPDX-License-Identifier: GPL-3.0-only
//! Might and Magic III: Isles of Terra (New World Computing, unreleased). Addresses are those of the
//! prototype dated August 1993, the only build known.

pub mod game;
pub mod hand;
pub mod look;
pub mod pages;
pub mod party;
pub mod world;

use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::<world::World>::default(),
    view: || Box::<party::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&hand::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[Row {
        hint: "Game gives its letters, colours and frame once the party's view shows inside its stone frame; the title is not enough.",
        ..THEME
    }],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new();
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}
