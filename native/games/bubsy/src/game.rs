// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "bubsy",
    title: "Bubsy in Claws Encounters of the Furred Kind",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Glide"),
        ("B", "Jump"),
        ("C", "Hold with left or right: look there"),
        ("X", "Glide"),
        ("Y", "Look left"),
        ("Z", "Look right"),
    ]),
    touch_names: Table(&[("A", "Glide"), ("B", "Jump"), ("C", "Look")]),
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
        title: "Bubsy in Claws Encounters of the Furred Kind",
        codes: &["T-119026"],
        other_codes: &[],
        size: 0x200000,
        files: &[
            File {
                sha1: "719140754763E5062947EF9E76EE748CFAD38202",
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
