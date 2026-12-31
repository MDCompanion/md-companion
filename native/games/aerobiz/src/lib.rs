// SPDX-License-Identifier: GPL-3.0-only
//! Aerobiz: second-screen pages for the airlines, their routes, the goal, the money, the planes and the cities, and a
//! before-and-after table while the player chooses a route, a plane or slots.
//!
//! Every screen of the game is 256 dots wide on planes one screen wide, so there is nothing to add beside it.

pub mod added;
mod compare;
mod game;
pub mod pages;
pub mod panels;
mod rules;
mod screen;

use mdengine::renderer::Renderer;
use shared::pages::{Follows, Pages, Squares, THEME};
use shared::{facts, Module};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new().with_rom(with.rom);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(Renderer::new()),
    view: || Box::<panels::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};
