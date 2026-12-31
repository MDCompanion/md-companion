// SPDX-License-Identifier: GPL-3.0-only
//! Chakan: The Forever Man (Extended Play, Sega 1992).

pub mod added;
pub mod game;
mod look;
pub mod map;
pub mod pages;
pub mod sprites;
pub mod status;
pub mod wideview;

use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::{facts, Module};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(widescreen::Wide::<wideview::Stage>::default()),
    view: || Box::<status::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[Row {
        hint: "Game picks up Chakan's lettering and colours when the title menu appears. Choose Standard for the app's lettering.",
        ..THEME
    }],
    squares: Squares { left: false, top: false },
    open: |with| with.show(pages::Pages::default()),
    earlier: None,
};

impl Follows for pages::Pages {}
