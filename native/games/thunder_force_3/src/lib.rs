// SPDX-License-Identifier: GPL-3.0-only
//! Thunder Force III (Technosoft, 1990). Addresses are those of the one release for Japan and the USA.

pub mod added;
pub mod game;
mod look;
mod panels;
pub mod status;
pub mod wideview;

use shared::pages::{Pages, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Stage>::default()),
    view: || Box::new(status::Reader),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME],
    squares: Squares { left: false, top: true },
    open: |with| {
        let panels = panels::Panels::new(with.rom);
        with.show(panels)
    },
    earlier: None,
};
