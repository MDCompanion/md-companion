// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "risky-woods",
    title: "Risky Woods",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Throw your weapon"), ("B", "Jump"), ("C", "Work a gate's lock"), ("Start", "Pause")]),
    touch_names: Table(&[]),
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
        title: "Risky Woods",
        codes: &[],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "5664FEBF187D26274996C888778B0FF5268474F2",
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
