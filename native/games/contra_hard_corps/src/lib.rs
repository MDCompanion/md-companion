// SPDX-License-Identifier: GPL-3.0-only
//! Contra: Hard Corps (Konami, 1994). Addresses in work RAM are the same in the US build and in the European one,
//! Probotector.

pub mod added;
pub mod buttons;
pub mod facts;
pub mod game;
mod look;
pub mod pages;
pub mod status;

use mdengine::renderer::Renderer;
use pages::ContraPages;
use shared::pages::{Pages, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(Renderer::new()),
    view: || Box::new(status::Reader::default()),
    pages: Some(&PAGES),
    hands: Some(&buttons::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: true },
    open: |with| {
        let game = ContraPages::new(&with.kept).with_rom(with.rom);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};
