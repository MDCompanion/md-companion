// SPDX-License-Identifier: GPL-3.0-only
//! The Faery Tale Adventure (New World Computing, 1991): a map of the whole world, the brother and his bag, and the menu's
//! commands by a tap. The picture stays the console's.

pub mod added;
pub mod game;
pub mod items;
pub mod memory;
pub mod menu;
pub mod pages;
pub mod places;
pub mod view;
pub mod world;

use mdengine::renderer::Renderer;
use shared::pages::{Follows, Pages, Squares, THEME};
use shared::{Bytes, Module};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(Renderer::new()),
    view: || Box::<view::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&menu::HANDS),
    slow_down: None,
    at_title: |m| Some(!view::in_play(m.ram)),
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: false },
    open: |with| {
        let mut game = pages::Pages::new(with.screen.ratio);
        game.wear(with.rom);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}

/// Whether these are the addresses of the cartridge: its pages read tables of it.
fn known(rom: &[u8]) -> bool {
    game::CARTRIDGES[0].codes.iter().any(|code| rom.get(0x180..0x18e).is_some_and(|serial| serial.windows(code.len()).any(|w| w == code.as_bytes())))
        && rom.len() == game::CARTRIDGES[0].size as usize
        && rom.u16(world::CHARSET_TABLE) != 0xffff
}
