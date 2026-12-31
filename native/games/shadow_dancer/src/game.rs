// SPDX-License-Identifier: GPL-3.0-only
use crate::facts::*;

pub static GAME: Game = Game {
    id: "shadow-dancer",
    title: "Shadow Dancer: The Secret of Shinobi",
    six_button: true,
    speed_steps: false,
    tall_table: false,
    // "+": the app's own button, which the game never reads.
    button_names: Table(&[("A", "Ninja magic"), ("B", "Attack"), ("C", "Jump"), ("X", "+Send the dog")]),
    touch_names: Table(&[("A", "Magic"), ("B", "Attack"), ("C", "Jump"), ("X", "Dog")]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[("X", &["3"])]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Shadow Dancer: The Secret of Shinobi",
        codes: &["00001114"],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "C5F096B08470A564A737140B71247748608C32B6",
                version: Some("World (dump)"),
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
