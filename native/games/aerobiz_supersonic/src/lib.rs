// SPDX-License-Identifier: GPL-3.0-only
//! Aerobiz Supersonic (Koei, 1994). Addresses are those of the US release. No widescreen: every screen is 256 pixels
//! wide on planes one screen wide, so there is nothing beside the picture.

pub mod added;
pub mod game;
pub mod pages;
pub mod panels;
pub mod regionmap;

use mdengine::renderer::Renderer;
use shared::pages::{Follows, Pages, Squares, THEME};
use shared::{facts, Module};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(Renderer::new()),
    view: || Box::<panels::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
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

impl Follows for pages::Pages {}
