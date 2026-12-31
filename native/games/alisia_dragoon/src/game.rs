// SPDX-License-Identifier: GPL-3.0-only
use crate::facts::*;

pub static GAME: Game = Game {
    id: "alisia-dragoon",
    title: "Alisia Dragoon",
    six_button: true,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Choose a beast"),
        ("B", "Thunder"),
        ("C", "Jump"),
        // "+": the app's own button, which the game never reads.
        ("X", "+Dragon Frye"),
        ("Y", "+Ball O’ Fire"),
        ("Z", "+Thunder Raven"),
        ("Mode", "+Boomerang Lizard"),
    ]),
    touch_names: Table(&[
        ("A", "A"),
        ("B", "B"),
        ("C", "C"),
        ("X", "Frye"),
        ("Y", "Fire"),
        ("Z", "Raven"),
        ("Mode", "Lizard"),
    ]),
    right_stick: Table(&[("left", "X"), ("up", "Y"), ("right", "Z"), ("down", "Mode")]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[("X", &["3"])]),
    keys: Table(&[("Mode", &["KeyF"])]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Alisia Dragoon",
        codes: &[],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "69BF7A9EBCB851E0D571F93B26D785CA87621B01",
                version: Some("US (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "C8A3667631FDBD4D0073E42ADA9F7199D09C0CFA",
                version: Some("Europe (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "04CF02A0004F2EBA16AF781DD55B946176BB9DBF",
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
