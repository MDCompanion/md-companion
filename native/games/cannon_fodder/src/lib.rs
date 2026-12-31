// SPDX-License-Identifier: GPL-3.0-only
//! Cannon Fodder (Virgin, 1994). Addresses are those of the Europe release.

pub mod added;
pub mod game;
pub mod ground;
pub mod hand;
mod look;
pub mod pages;
pub mod phase;

use mdengine::renderer::Renderer;
use shared::pages::{Follows, Pages, Squares};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(Renderer::new()),
    view: || Box::<phase::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&hand::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[shared::pages::THEME],
    squares: Squares { left: false, top: false },
    open: |with| {
        let pages = pages::PhasePages::new().with_rom(with.rom);
        with.show(pages)
    },
    earlier: None,
};

impl Follows for pages::PhasePages {}
