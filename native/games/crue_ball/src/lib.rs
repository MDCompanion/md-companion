// SPDX-License-Identifier: GPL-3.0-only
//! Crue Ball (NuFX, Electronic Arts, 1992). Addresses are those of the US and Europe cartridge.

pub mod added;
pub mod game;
pub mod hand;
pub mod mission;
pub mod pages;
pub mod picture;
mod scoreboard;
pub mod table;
pub mod view;
pub mod wideview;

use mdpages::Game;
use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::Module;
use widescreen::Wide;

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::<Wide<wideview::Table>>::default(),
    view: || Box::<view::Reader>::default(),
    pages: Some(&PAGES),
    hands: Some(&hand::HANDS),
    slow_down: None,
    at_title: |_| None,
};

/// What to do, in words. Off until asked for.
const STEP_GUIDE: Row = Row {
    name: "step-guide",
    label: "Step guide",
    choices: &[("off", "Off"), ("on", "On")],
    normal: "off",
    hint: "Say what opens each gate and leads to the next level, how to do each step, the way to the bonus stage, the multiplier signs, timing cues and what a step pays.",
};

const TARGET_RINGS: Row = Row {
    name: "target-rings",
    label: "Target rings",
    choices: &[("off", "Off"), ("on", "On")],
    normal: "off",
    hint: "Ring on the table what counts now: yellow for the gate or next level, blue for the bonus stage, pink for the multiplier signs.",
};

static PAGES: Pages = Pages {
    rows: &[
        Row { hint: "Game uses the score display's lettering, colours and border on the US/European cartridge only. Standard uses the app's style.", ..THEME },
        STEP_GUIDE,
        TARGET_RINGS,
    ],
    squares: Squares { left: false, top: false },
    open: |mut with| {
        let mut game = pages::TablePage::new(with.rom);
        game.choose(&with.kept);
        if game.look().is_some() || with.kept.get("look").is_none() {
            return with.show(game);
        }
        // The Japanese cartridge shares the notebook but cannot use the cached US/European look.
        let notes = std::mem::take(&mut with.kept);
        if let Some(page) = notes.get("page") {
            with.kept.set("page", page);
        }
        let mut second = with.show(game)?;
        *second.pages().kept() = notes;
        Some(second)
    },
    earlier: None,
};

impl Follows for pages::TablePage {}
