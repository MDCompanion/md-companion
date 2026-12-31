// SPDX-License-Identifier: GPL-3.0-only
//! Desert Strike: Return to the Gulf (Electronic Arts, 1992), and what Jungle Strike shares with it. Addresses are for the
//! US release.

pub mod added;
pub mod desert;
pub mod desert_tactics;
pub mod facts;
pub mod game;
pub mod level;
pub mod map;
pub mod objects;
pub mod pages;
pub mod pause;
pub mod sprites;
pub mod status;
pub mod tactics;
pub mod view;
pub mod wideview;
pub mod words;

use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::Module;

#[derive(Default)]
pub struct Desert;

impl wideview::Game for Desert {
    const STRIKE: &'static facts::Strike = &desert::STRIKE;
    const TACTICS: &'static tactics::TacticsFacts = &desert_tactics::TACTICS;
    const SHOTS: bool = true;
}

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Flight<Desert>>::default()),
    view: || Box::<view::Reader<Desert>>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[Row {
        hint: "Game gives the cartridge's letters and colours at once. Pause once in a mission to add the box round the pages.",
        ..THEME
    }],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::<Desert>::new(with.rom, &with.kept, with.screen.ratio).with_font(with.rom, 0xab92a, 0xb098a, &with.kept);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};

impl<G: wideview::Game> Follows for pages::Pages<G> {}
