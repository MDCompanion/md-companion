// SPDX-License-Identifier: GPL-3.0-only
//! Hook (Sony Imagesoft, 1992): widescreen with the status bar parted into the corners, a map of each room with how far the
//! player can fly, and flying in one press.

pub mod added;
pub mod buttons;
pub mod game;
pub mod level;
pub mod look;
pub mod pages;
pub mod sprites;
pub mod view;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares};
use shared::Module;
use widescreen::Wide;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(Wide::<wideview::Level>::default()),
    view: || Box::new(view::Reader),
    pages: Some(&PAGES),
    hands: Some(&buttons::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[shared::pages::THEME],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept, with.screen.ratio, with.run).with_rom(with.rom);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};

impl Follows for pages::Pages {}
