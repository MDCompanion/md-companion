// SPDX-License-Identifier: GPL-3.0-only
use crate::facts::*;

pub static GAME: Game = Game {
    id: "bram-stokers-dracula",
    title: "Bram Stoker's Dracula",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    // The game's options can swap the actions. Keep the console letters on the touch buttons.
    button_names: Table(&[("A", "Use your blade"), ("B", "Jump"), ("C", "Fire missiles")]),
    touch_names: Table(&[]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: Some("You can change these in the game's options."),
    pad: Table(&[]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Bram Stoker's Dracula",
        codes: &["T-93016"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "4EDE0E75054655ACAB63F2A41B8C57E1CF137E58",
                version: Some("US (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "D1E2BB4FEBF973E3510118D2EA71B4C6594480A9",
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
