// SPDX-License-Identifier: GPL-3.0-only
//! Dune: The Battle for Arrakis (Westwood Studios, 1994). Addresses are for the US release.

pub mod added;
pub mod artmap;
pub mod build;
pub mod danger;
pub mod figures;
pub mod frontend;
pub mod game;
pub mod jump;
pub mod menuinput;
pub mod mission;
pub mod pages;
pub mod panels;
pub mod sprites;
pub mod status;
pub mod tapselect;
pub mod wideview;

use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::{facts, Module};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Battlefield>::default()),
    view: || Box::<artmap::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&menuinput::HANDS),
    slow_down: Some(&danger::SLOW_DOWN),
    at_title: |m| frontend::at_title(m).then_some(true),
};

static PAGES: Pages = Pages {
    rows: &[
        Row {
            name: "map-needs-radar",
            label: "Map needs a powered Outpost",
            choices: &[("on", "On"), ("off", "Off")],
            normal: "on",
            hint: "Off shows the map even when your radar is down.",
        },
        Row {
            name: "map-look",
            label: "Map style",
            choices: &[("art", "Game art"), ("flat", "Simple")],
            normal: "art",
            hint: "Show the battlefield in the game's art or as a simple map with coloured markers.",
        },
        THEME,
    ],
    squares: Squares { left: true, top: false },
    open: |with| {
        let mut game = pages::Pages::new(&with.kept, with.screen.ratio, with.run);
        game.prepare_look(with.rom);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}
