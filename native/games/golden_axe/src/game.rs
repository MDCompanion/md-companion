// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "golden-axe",
    title: "Golden Axe",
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
        title: "Golden Axe",
        codes: &["00054018"],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "564E51F6B7FE5281F281D5FCB66767AB83ECF7B9",
                version: Some("World (Rev 00)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "2CE17105CA916FBBE3AC9AE3A2086E66B07996DD",
                version: Some("World (Rev 01)"),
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
        hint: "Start Arcade mode with nine continues instead of three.",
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
                        Edit { at: 0x3990, expect: &[0x70, 0x04], put: &[0x70, 0x0a] },
                        Edit { at: 0x399e, expect: &[0x70, 0x04], put: &[0x70, 0x0a] },
                        Edit { at: 0x7fff0, expect: &[0xff, 0xff], put: &[0xff, 0xf3] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "9",
                suggest: None,
                patch: Patch {
                    id: "nine-continues",
                    edits: &[
                        Edit { at: 0x3b1e, expect: &[0x70, 0x04], put: &[0x70, 0x0a] },
                        Edit { at: 0x3b2c, expect: &[0x70, 0x04], put: &[0x70, 0x0a] },
                        Edit { at: 0x7fff0, expect: &[0xff, 0xff], put: &[0xff, 0xf3] },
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
                            at: 0x40b0,
                            expect: &[0x31, 0xfc, 0x03, 0x00, 0xfe, 0x7c],
                            put: &[0x31, 0xfc, 0x05, 0x00, 0xfe, 0x7c],
                        },
                        Edit {
                            at: 0x21e6,
                            expect: &[0x31, 0xfc, 0x03, 0x00, 0xfe, 0x7c],
                            put: &[0x31, 0xfc, 0x05, 0x00, 0xfe, 0x7c],
                        },
                        Edit { at: 0x7fff2, expect: &[0xff, 0xff], put: &[0xfb, 0xff] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "5",
                suggest: None,
                patch: Patch {
                    id: "five-lives",
                    edits: &[
                        Edit {
                            at: 0x4258,
                            expect: &[0x31, 0xfc, 0x03, 0x00, 0xfe, 0x7c],
                            put: &[0x31, 0xfc, 0x05, 0x00, 0xfe, 0x7c],
                        },
                        Edit {
                            at: 0x232c,
                            expect: &[0x31, 0xfc, 0x03, 0x00, 0xfe, 0x7c],
                            put: &[0x31, 0xfc, 0x05, 0x00, 0xfe, 0x7c],
                        },
                        Edit { at: 0x7fff2, expect: &[0xff, 0xff], put: &[0xfb, 0xff] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "magic-pots",
        label: "Starting magic pots",
        normal: "1",
        hint: "Begin Stage 1 with three magic pots instead of one.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "3",
                suggest: None,
                patch: Patch {
                    id: "three-pots",
                    edits: &[
                        Edit {
                            at: 0x40b6,
                            expect: &[0x31, 0xfc, 0x01, 0x00, 0xfe, 0x80],
                            put: &[0x31, 0xfc, 0x03, 0x00, 0xfe, 0x80],
                        },
                        Edit { at: 0x7fff4, expect: &[0xff, 0xff], put: &[0xfd, 0xff] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "3",
                suggest: None,
                patch: Patch {
                    id: "three-pots",
                    edits: &[
                        Edit {
                            at: 0x425e,
                            expect: &[0x31, 0xfc, 0x01, 0x00, 0xfe, 0x80],
                            put: &[0x31, 0xfc, 0x03, 0x00, 0xfe, 0x80],
                        },
                        Edit { at: 0x7fff4, expect: &[0xff, 0xff], put: &[0xfd, 0xff] },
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
