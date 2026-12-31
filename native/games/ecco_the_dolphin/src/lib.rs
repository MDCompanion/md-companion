// SPDX-License-Identifier: GPL-3.0-only
//! Ecco the Dolphin (Novotrade and Sega, 1992). Addresses are for the US and European release.

pub mod added;
pub mod game;
mod history;
pub mod level;
pub mod pages;
pub mod status;

use shared::ecco::{chart, wideview};
use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::Module;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(widescreen::Wide::<wideview::Level<level::Dolphin>>::default()),
    view: || Box::new(chart::Swim::<level::Dolphin>::new(status::status)),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

const CLUE_LOG: Row = Row {
    name: "clue-log",
    label: "Clue log",
    choices: &[("on", "On"), ("off", "Off")],
    normal: "on",
    hint: "Reread messages Ecco has heard in this level on Status. Off hides the log without forgetting messages.",
};

const SPEAKER_SQUARES: Row = Row {
    name: "speaker-squares",
    label: "Speaker squares",
    choices: &[("on", "On"), ("off", "Off")],
    normal: "on",
    hint: "Show a square on Map where each speaker was when Ecco heard a message. Off hides the squares without forgetting their places.",
};

const CLUE_NUMBERS: Row = Row {
    name: "clue-numbers",
    label: "Clue numbers",
    choices: &[("on", "On"), ("off", "Off")],
    normal: "on",
    hint: "With Clue log and Speaker squares on, match two or more clues by number where the match is clear and space allows. Off hides only the numbers.",
};

static PAGES: Pages = Pages {
    rows: &[THEME, CLUE_LOG, SPEAKER_SQUARES, CLUE_NUMBERS],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept, with.screen.ratio).with_rom(with.rom);
        with.show(game)
    },
    earlier: None,
};

impl Follows for pages::Pages {
    fn follow(&mut self) -> Option<&mut dyn shared::follow::Follow> {
        Some(self)
    }
}
