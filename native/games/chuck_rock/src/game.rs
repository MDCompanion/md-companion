// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "chuck-rock",
    title: "Chuck Rock",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Does nothing in this game"),
        ("B", "Belly-butt, throw; with Down, lift"),
        ("C", "Jump"),
    ]),
    touch_names: Table(&[("B", "Butt"), ("C", "Jump")]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Chuck Rock",
        codes: &["T-70036"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "832A18EB028630E31B5BACD05F9694F4A827268B",
                version: Some("Europe (dump)"),
                crc32: None,
                region: Some("europe"),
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
