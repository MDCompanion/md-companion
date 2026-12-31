// SPDX-License-Identifier: GPL-3.0-only
use crate::facts::*;

pub static GAME: Game = Game {
    id: "golden-axe-2",
    title: "Golden Axe II",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Use magic"),
        ("B", "Attack"),
        ("C", "Jump"),
        // "+": the app's own button, which the game never reads.
        ("X", "+Run"),
    ]),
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
        title: "Golden Axe II",
        codes: &["00001122"],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "31F12A21AF018CDF88B3F2170AF5389B84FBA7E7",
                version: Some("World (dump)"),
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
        id: "continues",
        label: "Starting continues",
        normal: "3",
        hint: "Start Normal mode with nine continues instead of three.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "9",
                suggest: None,
                patch: Patch {
                    id: "nine-continues",
                    edits: &[
                        Edit {
                            at: 0xc524,
                            expect: &[0x13, 0xfc, 0x00, 0x03, 0x00, 0xff, 0x07, 0xe8],
                            put: &[0x13, 0xfc, 0x00, 0x09, 0x00, 0xff, 0x07, 0xe8],
                        },
                        Edit { at: 0x7fffa, expect: &[0xff, 0xff], put: &[0xff, 0xf9] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "lives",
        label: "Starting lives",
        normal: "3",
        hint: "Start a game or continue with five lives instead of three.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "5",
                suggest: None,
                patch: Patch {
                    id: "five-lives",
                    edits: &[
                        Edit {
                            at: 0x36a,
                            expect: &[0x11, 0x7c, 0x00, 0x03, 0x00, 0x8c],
                            put: &[0x11, 0x7c, 0x00, 0x05, 0x00, 0x8c],
                        },
                        Edit {
                            at: 0x396,
                            expect: &[0x11, 0x7c, 0x00, 0x03, 0x00, 0x8c],
                            put: &[0x11, 0x7c, 0x00, 0x05, 0x00, 0x8c],
                        },
                        Edit {
                            at: 0xa66c,
                            expect: &[0x11, 0x7c, 0x00, 0x03, 0x00, 0x8c],
                            put: &[0x11, 0x7c, 0x00, 0x05, 0x00, 0x8c],
                        },
                        Edit { at: 0x7fffc, expect: &[0xff, 0xff], put: &[0xff, 0xf9] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "life-bars",
        label: "Starting life bars",
        normal: "3",
        hint: "Start a game or continue with five life bars instead of three.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "5",
                suggest: None,
                patch: Patch {
                    id: "five-bars",
                    edits: &[
                        Edit { at: 0x103e, expect: &[0x56, 0x00], put: &[0x5a, 0x00] },
                        Edit { at: 0x7fffe, expect: &[0xff, 0xff], put: &[0xfb, 0xff] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "one-button-run",
        label: "One-button running",
        normal: "Off",
        hint: "Choose a button for Run in Controls, then hold it with left or right. Player 1 only.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[Choice {
            value: "on",
            label: "On",
            suggest: None,
            // Only the mark that the button helper looks for.
            patch: Patch {
                id: "one-button-run",
                edits: &[Edit { at: crate::buttons::MARK as u32, expect: &[0x20, 0x20], put: &crate::buttons::ON }],
            },
            moves: false,
        }],
    },
];
