// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;
pub static GAME: Game = Game {
    id: "james-pond-2",
    title: "James Pond II: Codename RoboCod",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Stretch"), ("B", "Jump"), ("C", "Stretch"), ("X", "Stretch")]),
    touch_names: Table(&[]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: Some("Push the <b>right stick</b> down or to a side while you stand still to look round."),
    pad: Table(&[("X", &["3"])]),
    keys: Table(&[("X", &["KeyF"])]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "James Pond II: Codename RoboCod",
        codes: &["T-50296"],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "E00C9AB1F22AEED3031ED9DD985539AA6E31A7A4",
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
