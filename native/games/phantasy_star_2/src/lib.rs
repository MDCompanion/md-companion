// SPDX-License-Identifier: GPL-3.0-only
//! Phantasy Star II (Sega, 1989). Addresses are those of revision 02 for the US and Europe.

pub mod added;
pub mod game;
mod land;
pub mod pages;
mod ram;
mod sprites;
mod wideview;

use shared::blockmap::Field;
use shared::pages::{Pages, Row, Squares, THEME};
use shared::{Module, View};
use widescreen::Wide;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(Wide::<Field<wideview::Field>>::default()),
    view: || Box::new(Nothing),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[
        THEME,
        Row {
            name: "guidance",
            label: "Guidance",
            choices: &[("off", "Off"), ("next", "Next goal")],
            normal: "off",
            hint: "Show the next story step above the map. Tap it for the full hint.",
        },
    ],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept, with.screen.ratio, with.run).with_rom(with.rom);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};

/// An empty view: the pages have a reader of their own.
struct Nothing;

impl View for Nothing {
    type Seen = ();

    fn read(&mut self, _rom: &[u8], _ram: &[u8], _frame: u64) {}
}
