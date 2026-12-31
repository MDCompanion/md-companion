// SPDX-License-Identifier: GPL-3.0-only
use crate::facts::*;

pub static GAME: Game = Game {
    id: "legend-of-galahad",
    title: "The Legend of Galahad",
    six_button: true,
    speed_steps: false,
    tall_table: false,
    // "+": the app's own button, which the game never reads.
    button_names: Table(&[("A", "Sword"), ("B", "Jump"), ("C", "Not used"), ("X", "+Sword, to hold")]),
    touch_names: Table(&[("A", "Sword"), ("B", "Jump"), ("C", "C"), ("X", "Hold")]),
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
        title: "The Legend of Galahad",
        codes: &["T-50406"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "3368AF01DA1F3F9E0EA7C80783170AEB08F5C24D",
                version: Some("US, Europe (dump)"),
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
