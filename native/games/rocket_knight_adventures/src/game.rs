// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "rocket-knight-adventures",
    title: "Rocket Knight Adventures",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Sword; hold for the rocket"),
        ("B", "Jump"),
        ("C", "Sword; hold for the rocket"),
        ("X", "Hold for the rocket"),
    ]),
    touch_names: Table(&[("A", "Sword"), ("B", "Jump"), ("C", "Sword"), ("X", "Rocket")]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[("X", &["3"])]),
    keys: Table(&[("X", &["KeyF"])]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Rocket Knight Adventures",
        codes: &["T-95046", "T-95063"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "49634BB09C38FA03549577F977E6AFB6CEBAAC48",
                version: Some("US (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "CB741F868B0EBA17819A27E37CDA96F33674C342",
                version: Some("Europe (dump)"),
                crc32: None,
                region: Some("europe"),
                refused: None,
            },
            File {
                sha1: "76D33C8549CD86CB1A4D17AC6EB8DD47C2F07D03",
                version: Some("Japan (dump)"),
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
