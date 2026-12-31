// SPDX-License-Identifier: GPL-3.0-only
use crate::facts::*;

pub static GAME: Game = Game {
    id: "ghouls-n-ghosts",
    title: "Ghouls 'n Ghosts",
    six_button: true,
    speed_steps: false,
    tall_table: false,
    // "+": the app's own button, which the game never reads.
    button_names: Table(&[("A", "Jump"), ("B", "Fire"), ("C", "Jump"), ("X", "+Fire up"), ("Y", "+Fire down")]),
    touch_names: Table(&[("X", "Up"), ("Y", "Down")]),
    right_stick: Table(&[("up", "X"), ("down", "Y")]),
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
        title: "Ghouls 'n Ghosts",
        codes: &["00004013"],
        other_codes: &[],
        size: 0xa0000,
        files: &[
            File {
                sha1: "AAB6D20F01DB51576B1D7CAFAB46E613DDDF7F8A",
                version: Some("US/Europe revision 02 (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "3A3E9EB5CAAF6CFB75E99ED2843D58B3DDA7284F",
                version: Some("US/Europe revision 01 (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "A08A5764DC8651D31EF72466028CFB87FB6DD166",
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
