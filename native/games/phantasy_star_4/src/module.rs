// SPDX-License-Identifier: GPL-3.0-only
//! What the program knows of this game.

use crate::{game, pages, PhantasyStar4};
use shared::pages::{Follows, Pages, Row, Squares, HELPER, THEME};
use shared::{Module, View};
use widescreen::{Asked, Picture, Seen, Spot};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(PhantasyStar4::new()),
    view: || Box::new(Nothing),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |m| Some(!pages::read::ram::in_game(m.ram)),
};

static PAGES: Pages = Pages {
    rows: &[
        THEME,
        HELPER,
        Row {
            name: "quests",
            label: "Quests",
            choices: &[("journal", "Journal"), ("off", "Off"), ("full", "Full list (spoilers)")],
            normal: "journal",
            hint: "Journal: the jobs you have accepted. Full list shows every job, its solution and reward.",
        },
        Row {
            name: "guidance",
            label: "Guidance",
            choices: &[("off", "Off"), ("next", "Next goal"), ("full", "Full guide")],
            normal: "off",
            hint: "Next goal: a hint above the map. Full guide: destinations, route, chest totals and item solutions.",
        },
        Row {
            name: "abilities",
            label: "Abilities",
            choices: &[("learned", "Learned"), ("ready", "Ready combos"), ("all", "All")],
            normal: "learned",
            hint: "Choose Ready combos for attacks you can combine now. All reveals future abilities, levels and every combination.",
        },
    ],
    squares: Squares { left: false, top: false },
    open: |with| {
        let game = pages::Pages::new(&with.kept, with.screen.ratio, with.run).with_rom(with.rom);
        with.show(game)
    },
    earlier: Some(pages::earlier),
};

/// An empty view: the pages have a reader of their own.
struct Nothing;

impl View for Nothing {
    type Seen = Option<i32>;

    fn read(&mut self, _rom: &[u8], _ram: &[u8], _frame: u64) -> Option<i32> {
        None
    }
}

impl Follows for pages::Pages {}

impl Picture for PhantasyStar4 {
    fn ask(&mut self, asked: Asked) {
        // A bigger picture is always asked for with a width over 320 or a height over 224.
        self.set_widescreen(asked.beyond(320, 224).then_some((asked.width, asked.height)));
        self.set_sprite_limit(asked.sprite_limit);
    }

    fn spot(&self, x: i32, y: i32) -> Spot {
        let [left, top] = self.corner();
        Spot { x: x - left, y: y - top, display: false }
    }

    fn on_world_map(&self) -> Option<bool> {
        Some(self.on_world_map())
    }

    fn hide_unseen(&mut self, seen: Option<Seen>) {
        self.hide_unseen(seen);
    }
}
