// SPDX-License-Identifier: GPL-3.0-only
use crate::facts::*;

pub static GAME: Game = Game {
    id: "chakan",
    title: "Chakan: The Forever Man",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("B", "Attack"), ("C", "Jump"), ("Start", "Open alchemy, and pause")]),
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
        title: "Chakan: The Forever Man",
        codes: &[],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "7EAE088F0B15E4BCD9A6A38849DF5A20446BE548",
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
