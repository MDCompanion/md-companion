// SPDX-License-Identifier: GPL-3.0-only
//! Alisia Dragoon (Game Arts, Sega 1992).

pub mod added;
pub mod caller;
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
    hands: Some(&caller::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[Row {
        hint: "Game takes the capitals of the START and OPTIONS menu once it has shown, on the US release. Choose Standard for the app's lettering.",
        ..THEME
    }],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept, with.rom);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}
