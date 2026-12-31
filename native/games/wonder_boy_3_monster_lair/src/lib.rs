// SPDX-License-Identifier: GPL-3.0-only
//! Wonder Boy III: Monster Lair (Westone, 1991).

pub mod added;
mod buttons;
pub mod game;
mod look;
mod map;
pub mod pages;
mod things;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(widescreen::Wide::<wideview::Land>::default()),
    view: || Box::<pages::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&buttons::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: false },
    open: |with| with.show(pages::Pages::default()),
    earlier: None,
};

impl Follows for pages::Pages {}
