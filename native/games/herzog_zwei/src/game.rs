// SPDX-License-Identifier: GPL-3.0-only
use crate::facts::*;

pub static GAME: Game = Game {
    id: "herzog-zwei",
    title: "Herzog Zwei",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Change form, lift or drop"), ("B", "Fire"), ("C", "Open or close the orders"), ("Start", "Pause")]),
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
        title: "Herzog Zwei",
        codes: &[],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "8F7262102C2B2334F0BC88EE6FD6B08797919176",
                version: Some("US/Europe (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "851BE7ABAD64A4FB05E4C51CE26FBE5EFE12EA42",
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
pub static TWEAKS: &[Tweak] = &[
    Tweak {
        id: "start-money",
        label: "Starting money",
        normal: "10000G",
        hint: "You start each battle with twice the money. The other side starts as normal.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "20000G",
                suggest: None,
                patch: Patch {
                    id: "start-money",
                    edits: &[
                        Edit {
                            at: 0x2d82,
                            expect: &[0x31, 0x7c, 0x03, 0xe8, 0x00, 0x54],
                            put: &[0x31, 0x7c, 0x07, 0xd0, 0x00, 0x54],
                        },
                        Edit { at: 0x9f00, expect: &[0xff, 0xff], put: &[0xfc, 0x17] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "20000G",
                suggest: None,
                patch: Patch {
                    id: "start-money",
                    edits: &[
                        Edit {
                            at: 0x2db2,
                            expect: &[0x31, 0x7c, 0x03, 0xe8, 0x00, 0x54],
                            put: &[0x31, 0x7c, 0x07, 0xd0, 0x00, 0x54],
                        },
                        Edit { at: 0x9f00, expect: &[0xff, 0xff], put: &[0xfc, 0x17] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "income",
        label: "Income",
        normal: "Normal",
        hint: "Your money grows twice as fast each second. The other side's income is unchanged.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Doubled",
                suggest: None,
                patch: Patch {
                    id: "income",
                    edits: &[
                        Edit { at: 0x83e, expect: &[0xe5, 0x48], put: &[0xe7, 0x48] },
                        Edit { at: 0x9f02, expect: &[0xff, 0xff], put: &[0xfd, 0xff] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
