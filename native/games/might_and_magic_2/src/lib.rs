// SPDX-License-Identifier: GPL-3.0-only
//! Might and Magic: Gates to Another World (Electronic Arts, 1991). Addresses are those of the US and European
//! release, revision 01.
//!
//! SPOILERS: the tables name places, people, items and quest steps.
//!
//! There is no widescreen picture: the first-person window is a fixed set of pictures, with nothing beside it to
//! show.

pub mod added;
pub mod codex;
pub mod flags;
pub mod foes;
pub mod game;
pub mod gear;
pub mod layout;
pub mod mend;
pub mod pages;
pub mod panels;
pub mod places;
pub mod prices;
pub mod quests;
pub mod spells;
pub mod story;
pub mod town;
pub mod views;
pub mod visits;
pub mod walk;
pub mod walks;
pub mod watch;
pub mod world;

use shared::follow::Follow;
use shared::pages::{Follows, Pages, Squares, THEME};
use shared::{facts, Module};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::<mdengine::renderer::Renderer>::default(),
    view: || Box::<views::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    // Only the title's demonstration is recognised; anything else reports unknown.
    at_title: |m| panels::is_demo(m.ram).then_some(true),
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(with.screen.ratio).with_rom(with.rom);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {
    fn follow(&mut self) -> Option<&mut dyn Follow> {
        Some(pages::Pages::follow(self))
    }
}
