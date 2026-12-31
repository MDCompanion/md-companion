// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "sonic-3-and-knuckles",
    title: "Sonic 3 & Knuckles",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Jump, and again for a move"), ("B", "Jump, and again for a move"), ("C", "Jump, and again for a move"), ("Start", "Pause")]),
    touch_names: Table(&[]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: Some(Save { start: 0x200001, end: 0x203fff, lane: "odd", battery: true }),
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Sonic 3 & Knuckles",
        codes: &["MK-1563"],
        other_codes: &[],
        size: 0x400000,
        files: &[
            File {
                sha1: "B711A909CCE238CA4AF3E517A2EDCA306228EFA5",
                version: Some("World (Steam)"),
                crc32: None,
                region: None,
                refused: None,
            },
        ],
        builds: &[],
        layout_of: None,
        layout_samples: &[],
        runs: "runs",
        needs: None,
    },
];
pub static TWEAKS: &[Tweak] = &[];
