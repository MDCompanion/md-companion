// SPDX-License-Identifier: GPL-3.0-only
use crate::facts::*;

pub static GAME: Game = Game {
    id: "aladdin",
    title: "Aladdin",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Throw an apple"),
        ("B", "Swing the sword"),
        ("C", "Jump"),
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
        title: "Aladdin",
        codes: &["MK-1058"],
        other_codes: &[],
        size: 0x200000,
        files: &[
            File {
                sha1: "D21C085B8429EDC2C5092CD74EF3C36D01BF987F",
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
                    edits: &[Edit { at: 0x1a90be, expect: &[0x53, 0x00], put: &[0x4e, 0x71] }],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "apples",
        label: "Apples",
        normal: "Normal",
        hint: "Throwing an apple does not use one up.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Infinite",
                suggest: None,
                patch: Patch {
                    id: "infinite-apples",
                    edits: &[
                        Edit {
                            at: 0x1b036a,
                            expect: &[0x53, 0x39, 0x00, 0xff, 0xef, 0xe1],
                            put: &[0x4a, 0x39, 0x00, 0xff, 0xef, 0xe1],
                        },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "health",
        label: "Health",
        normal: "Normal",
        hint: "A hit still knocks Aladdin back but takes no health.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "No damage",
                suggest: None,
                patch: Patch {
                    id: "infinite-health",
                    edits: &[
                        Edit {
                            at: 0x1b041a,
                            expect: &[0x53, 0x39, 0x00, 0xff, 0xef, 0xfa],
                            put: &[0x4a, 0x39, 0x00, 0xff, 0xef, 0xfa],
                        },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "continues",
        label: "Continues",
        normal: "Normal",
        hint: "Continuing after the game is over does not use one up.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Infinite",
                suggest: None,
                patch: Patch {
                    id: "infinite-continues",
                    edits: &[
                        Edit {
                            at: 0x1b0a1c,
                            expect: &[0x53, 0x39, 0x00, 0xff, 0x7e, 0x3f],
                            put: &[0x4a, 0x39, 0x00, 0xff, 0x7e, 0x3f],
                        },
                    ],
                },
                moves: false,
            },
        ],
    },
];
