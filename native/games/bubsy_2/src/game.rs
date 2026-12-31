// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "bubsy-2",
    title: "Bubsy II",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Jump (plane: fire)"),
        ("B", "Glide (plane: drop a pie)"),
        ("C", "Use the item"),
        ("X", "Next item"),
        ("Y", "Fire the ballzooka left"),
        ("Z", "Fire the ballzooka right"),
    ]),
    touch_names: Table(&[("A", "Jump"), ("B", "Glide"), ("C", "Item")]),
    right_stick: Table(&[("left", "Y"), ("right", "Z")]),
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
        title: "Bubsy II",
        codes: &["T-119136"],
        other_codes: &[],
        size: 0x200000,
        files: &[
            File {
                sha1: "0CFB6C619798BA47F35069DEA094FBC96F974ECB",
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
