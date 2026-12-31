// SPDX-License-Identifier: GPL-3.0-only
//! Jungle Strike (Electronic Arts, 1993), which shares its code with Desert Strike. Addresses are for the US release.

pub mod added;
pub mod facts;
pub mod game;
pub mod tactics;

use desert_strike::facts::Strike;
use desert_strike::tactics::TacticsFacts;
use desert_strike::{pages, view, wideview};
use shared::pages::{Pages, Row, Squares, THEME};
use shared::Module;

#[derive(Default)]
pub struct Jungle;

impl wideview::Game for Jungle {
    const STRIKE: &'static Strike = &facts::STRIKE;
    const TACTICS: &'static TacticsFacts = &tactics::TACTICS;
    const SHOTS: bool = false;
}

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Flight<Jungle>>::default()),
    view: || Box::<view::Reader<Jungle>>::default(),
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
        // The US/Europe cartridge stores the pause alphabet just after its palette and header.
        let game = pages::Pages::<Jungle>::new(with.rom, &with.kept, with.screen.ratio)
            .with_font(with.rom, 0x1bbe84, 0x1bbde4, &with.kept);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};
