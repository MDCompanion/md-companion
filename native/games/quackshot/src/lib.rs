// SPDX-License-Identifier: GPL-3.0-only
//! QuackShot Starring Donald Duck (Sega, 1991), revision 00. Addresses are from the public notes of a port to the PC
//! (github.com/Darhkfox/MickeyAndDonaldCollection), confirmed on the running game, or read in its code.

pub mod added;
pub mod game;
mod objects;
pub mod pages;
pub mod status;
pub mod wideview;

use shared::pages::{Follows, Pages, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Area>::default()),
    view: || Box::<status::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: true },
    open: |with| {
        let game = pages::Pages::new(&with.kept, with.screen.ratio, with.run).with_rom(with.rom);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {}
