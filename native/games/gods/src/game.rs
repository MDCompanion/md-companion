// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "gods",
    title: "Gods",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Fire, or pull a lever"), ("B", "Jump"), ("C", "Pick up or drop")]),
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
        title: "Gods",
        codes: &["T87016"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "BFC84BEBA074C7DC58B0B4FCAC73FFFCF0C6B585",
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
pub static TWEAKS: &[Tweak] = &[
    Tweak {
        id: "energy",
        label: "Energy",
        normal: "Normal",
        hint: "The energy bar never runs down.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Infinite",
                suggest: None,
                patch: Patch {
                    id: "infinite-energy",
                    edits: &[Edit { at: 0x3e0e, expect: &[0x53, 0x78, 0xef, 0x3c], put: &[0x4a, 0x78, 0xef, 0x3c] }],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "lives",
        label: "Lives",
        normal: "Normal",
        hint: "You keep all your lives when you die.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Infinite",
                suggest: None,
                patch: Patch {
                    id: "infinite-lives",
                    edits: &[Edit { at: 0x2c8a, expect: &[0x53, 0x78, 0xf1, 0xcc], put: &[0x4a, 0x78, 0xf1, 0xcc] }],
                },
                moves: false,
            },
        ],
    },
];
