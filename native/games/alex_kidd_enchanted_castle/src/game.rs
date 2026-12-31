// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "alex-kidd-enchanted-castle",
    title: "Alex Kidd in the Enchanted Castle",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Jump"), ("B", "Punch"), ("C", "Jump")]),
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
        title: "Alex Kidd in the Enchanted Castle",
        codes: &["00054004"],
        other_codes: &[],
        size: 0x40000,
        files: &[
            File {
                sha1: "BBB204C1EB5CA1B6D180C32722955B2C39D2C17B",
                version: Some("US (Steam)"),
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
