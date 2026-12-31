// SPDX-License-Identifier: GPL-3.0-only
//! Landstalker (Climax, 1992). Work RAM is the same in the US and the French release, and most of the cartridge's tables.

pub mod added;
pub mod area;
pub mod game;
pub mod look;
pub mod mark;
pub mod pages;
pub mod status;
pub mod steps;
pub mod story;
pub mod tables;
pub mod view;
pub mod wideview;
pub mod world;

use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::<mark::Marked>::default(),
    view: || Box::<view::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[
        Row {
            name: pages::HEIGHTS,
            label: "Map heights",
            choices: &[("room", "The room's"), ("nigel", "From Nigel")],
            normal: "room",
            hint: "In the room view, lighter ground is higher. From Nigel uses teal for level, green for up to one jump higher, dark for too high and blue for lower. Check the distance too.",
        },
        THEME,
    ],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept).with_rom(with.rom);
        with.show(game)
    },
    earlier: Some(<view::Guide as shared::opened::Opened>::earlier),
};

impl Follows for pages::Pages {}
