// SPDX-License-Identifier: GPL-3.0-only
//! Ecco: The Tides of Time (Novotrade and Sega, 1994). Addresses are for the US release.

pub mod added;
pub mod game;
pub mod glyphs;
pub mod guide;
pub mod kept;
pub mod level;
pub mod messages;
pub mod pages;
pub mod status;
pub mod way;

use shared::ecco::wideview;
use shared::follow::Follow;
use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Level<level::Tides>>::default()),
    view: || Box::<pages::Reader>::default(),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

static PAGES: Pages = Pages {
    rows: &[THEME, MARKS],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept, with.screen.ratio).with_rom(with.rom);
        with.show(game)
    },
    earlier: None,
};

const MARKS: Row = Row {
    name: pages::MARKS,
    label: "Map marks",
    choices: &[("off", "Off"), ("met", "What Ecco has met"), ("all", "Every glyph")],
    normal: "met",
    hint: "What Ecco has met keeps glyphs you've seen, barriers hit or opened, key song sources and your mark. It shows Ecco's last breath when air runs low. Every glyph reveals all key and barrier glyphs. Off hides marks.",
};

impl Follows for pages::Pages {
    fn follow(&mut self) -> Option<&mut dyn Follow> {
        Some(&mut self.watched.view.guide)
    }
}
