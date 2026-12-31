// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "ristar",
    title: "Ristar",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Jump"),
        ("B", "Grab, hold to pull"),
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
        title: "Ristar",
        codes: &["MK-1555", "G-4126"],
        other_codes: &[],
        size: 0x200000,
        files: &[
            File {
                sha1: "1D15FF596DD4F3B2C1212A2E0C6E2B72F62C001E",
                version: Some("US/Europe (Steam)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "A4DD8DC0B673AFE7372BA9C05C8D6090302DCF4E",
                version: Some("Japan/Korea (dump)"),
                crc32: None,
                region: Some("japan"),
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
