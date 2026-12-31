// SPDX-License-Identifier: GPL-3.0-only
//! Ghouls 'n Ghosts (Capcom, Sega 1989).

pub mod added;
pub mod buttons;
pub mod code;
pub mod game;
pub mod journey;
pub mod map;
pub mod pages;
pub mod sprites;
pub mod status;
pub mod style;
pub mod waiting;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares, THEME};
use shared::{facts, Module};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    picture: || Box::new(widescreen::Wide::<wideview::Stage>::default()),
    view: || Box::<status::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&buttons::HANDS),
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: false },
    open: |with| {
        let mut game = pages::Pages::new(&with.kept);
        game.prepare_look(with.rom);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};

impl Follows for pages::Pages {}
