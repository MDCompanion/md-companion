// SPDX-License-Identifier: GPL-3.0-only
//! Thunder Force II (Technosoft, 1989). Addresses are those of the US release. The Japanese one has the same places in
//! work RAM, and the same code 6 bytes earlier.

pub mod added;
pub mod game;
mod look;
mod ground;
mod radar;
mod removed;
mod sidemap;
mod sprites;
pub mod status;
pub mod wideview;

use shared::pages::{Pages, Row, Squares, THEME};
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

const RADAR_ENEMIES: Row = Row {
    name: "radar-enemies",
    label: "Radar enemies",
    choices: &[("off", "Off"), ("on", "On")],
    normal: "off",
    hint: "Core radar shows ground enemies in the top view, even far off the screen, and the wrecks of those you have shot.",
};

const NEAREST_CORE: Row = Row {
    name: "nearest-core",
    label: "Nearest core",
    choices: &[("off", "Off"), ("on", "On")],
    normal: "off",
    hint: "Core radar marks the core nearest your ship in the top view and names its direction, going round the edge of the stage if that is shorter.",
};

static PAGES: Pages = Pages {
    rows: &[THEME, RADAR_ENEMIES, NEAREST_CORE],
    squares: Squares { left: false, top: true },
    open: |with| {
        let panels = radar::Panels::new(with.rom, &with.kept);
        with.show(panels)
    },
    earlier: None,
};
