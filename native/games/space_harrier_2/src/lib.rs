// SPDX-License-Identifier: GPL-3.0-only
//! Space Harrier II (Sega, 1988): flight controls. The picture stays the console's: the floor is one plane of 512 pixels
//! whose drawing ends in steps beside the console's picture, on some lines under 20 pixels from it, and nothing further out
//! is kept.

pub mod added;
pub mod game;
mod flight;

use mdengine::renderer::Renderer;
use shared::pages::{Pages, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(Renderer::new()),
    view: || Box::new(flight::Reader),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: false },
    open: |with| {
        if !flight::known_layout(with.rom) {
            return None;
        }
        let page = flight::Flight::from_rom(with.rom);
        with.show(page)
    },
    earlier: None,
};
