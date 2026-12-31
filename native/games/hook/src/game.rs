// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "hook",
    title: "Hook",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Sword, hold to run"), ("B", "Jump"), ("C", "Take off"), ("X", "Sword, hold to run")]),
    touch_names: Table(&[("A", "Sword"), ("B", "Jump"), ("C", "Fly")]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: Some("With something in the FLY bar <b>C</b> takes off in one press; <b>Jump</b> lets go."),
    pad: Table(&[("X", &["3"])]),
    keys: Table(&[("X", &["KeyF"])]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Hook",
        codes: &["T-93026"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "67031AF6EC4B771BD8D69A44C9945562A063593E",
                version: Some("US (dump)"),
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
