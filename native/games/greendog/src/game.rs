// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "greendog",
    title: "Greendog: The Beached Surfer Dude!",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Use a panic item"),
        ("B", "Throw"),
        ("C", "Jump"),
    ]),
    touch_names: Table(&[]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: Some("The game's own options can change these buttons."),
    pad: Table(&[]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Greendog: The Beached Surfer Dude!",
        codes: &["MK-1035"],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "FE47514E9AEECABAED954A65D7241079DFEC3D9E",
                version: Some("US/Europe (dump)"),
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
