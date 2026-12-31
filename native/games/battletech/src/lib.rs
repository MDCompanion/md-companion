// SPDX-License-Identifier: GPL-3.0-only
//! BattleTech: A Game of Armored Combat (Malibu, 1994). Addresses are those of the US release.

pub mod added;
pub mod game;
pub mod missions;
pub mod objects;
pub mod opening;
pub mod pages;
pub mod panels;
pub mod wideview;

use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::{facts, Module, View};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(opening::Shown::default()),
    view: || Box::new(Reader),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

const RADAR: Row = Row {
    name: "radarFull",
    label: "Whole-map radar",
    choices: &[("off", "Off"), ("on", "On")],
    normal: "off",
    hint: "With Radar selected, On shows the whole map with all marks lit. Off shows the circular sweep.",
};

static PAGES: Pages = Pages {
    rows: &[RADAR, THEME],
    squares: Squares { left: false, top: false },
    open: |with| {
        let mut game = pages::Pages::new(&with.kept, with.screen.ratio);
        game.prepare_look(with.rom);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}

struct Reader;

impl View for Reader {
    type Seen = panels::Views;

    fn read(&mut self, _rom: &[u8], ram: &[u8], _frame: u64) -> panels::Views {
        panels::Views::read(ram)
    }
}
