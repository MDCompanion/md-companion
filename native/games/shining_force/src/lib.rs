// SPDX-License-Identifier: GPL-3.0-only
//! Shining Force (Climax and Sonic! Software Planning, 1992). Addresses are for the US release; most of them, and what the
//! tables of the cartridge mean, come from the public disassembly SF1DISASM and were checked in the running game.

pub mod added;
pub mod ear;
pub mod facts;
pub mod field;
pub mod game;
pub mod ground;
pub mod pages;
pub mod reader;
pub mod story;
pub mod tables;
pub mod units;
pub mod wideview;

use shared::pages::{Follows, Squares, THEME};
use shared::{Module, View};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Field>::default()),
    view: || Box::new(Nothing),
    pages: Some(&PAGES),
    hands: Some(&ear::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: shared::pages::Pages = shared::pages::Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept, with.screen.ratio).with_rom(with.rom);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};

impl Follows for pages::Pages {}

/// The pages have a reader of their own.
struct Nothing;

impl View for Nothing {
    type Seen = ();
    fn read(&mut self, _rom: &[u8], _ram: &[u8], _frame: u64) {}
}
