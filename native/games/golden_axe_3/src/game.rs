// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "golden-axe-3",
    title: "Golden Axe III",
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
    buttons_help: Some("The game's own options can change these buttons."),
    pad: Table(&[]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Golden Axe III",
        codes: &["00004093"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "CD9ECC1DF4E01D69AF9BEBCF45BBD944F1B17F9F",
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
        id: "continues",
        label: "Starting continues",
        normal: "4",
        hint: "Start a game with nine continues instead of four.",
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
                            at: 0x3b6,
                            expect: &[0x11, 0xfc, 0x00, 0x04, 0xc7, 0x7c],
                            put: &[0x11, 0xfc, 0x00, 0x09, 0xc7, 0x7c],
                        },
                        Edit { at: 0x117fa, expect: &[0xff, 0xff], put: &[0xff, 0xfa] },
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
                            at: 0xe420,
                            expect: &[0x11, 0x7c, 0x00, 0x02, 0x01, 0x3c],
                            put: &[0x11, 0x7c, 0x00, 0x04, 0x01, 0x3c],
                        },
                        Edit {
                            at: 0xe6e8,
                            expect: &[0x11, 0x7c, 0x00, 0x02, 0x01, 0x3c],
                            put: &[0x11, 0x7c, 0x00, 0x04, 0x01, 0x3c],
                        },
                        Edit { at: 0x117fc, expect: &[0xff, 0xff], put: &[0xff, 0xfb] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "magic",
        label: "Starting magic",
        normal: "1 pot",
        hint: "Start each life with three magic pots instead of one.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "3 pots",
                suggest: None,
                patch: Patch {
                    id: "three-magic",
                    edits: &[
                        Edit {
                            at: 0xe47c,
                            expect: &[0x11, 0x7c, 0x00, 0x01, 0x01, 0x40],
                            put: &[0x11, 0x7c, 0x00, 0x03, 0x01, 0x40],
                        },
                        Edit { at: 0x117fe, expect: &[0xff, 0xff], put: &[0xff, 0xfd] },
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
