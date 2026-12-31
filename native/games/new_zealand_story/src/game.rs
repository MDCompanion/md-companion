// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "new-zealand-story",
    title: "The New Zealand Story",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Fire"), ("B", "Jump"), ("C", "Fire"), ("X", "Fire while held")]),
    touch_names: Table(&[("A", "Fire"), ("B", "Jump"), ("C", "Fire"), ("X", "Fire on")]),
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
        title: "The New Zealand Story",
        codes: &["T-11013"],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "07B75C12667C6C5620AA9143B4C5F35B76B15418",
                version: Some("Japan (dump)"),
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
