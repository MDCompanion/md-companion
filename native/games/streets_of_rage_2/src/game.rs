// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "streets-of-rage-2",
    title: "Streets of Rage 2",
    six_button: true,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Special"),
        ("B", "Attack"),
        ("C", "Jump"),
        // "+": the app's own button, which the game never reads.
        ("X", "+Hit behind you"),
        ("Y", "+Forward special"),
    ]),
    touch_names: Table(&[("X", "Behind"), ("Y", "Fwd special")]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[("X", &["3"])]),
    keys: Table(&[("X", &["KeyF"])]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Streets of Rage 2",
        codes: &["MK-1054"],
        other_codes: &[],
        size: 0x200000,
        files: &[
            File {
                sha1: "8B656EEC9692D88BBBB84787142AA732B44CE0BE",
                version: Some("US (Steam)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "A0D3A216278AEF5564DCBED83DF0DD59222812C8",
                version: Some("Japan/Europe (Bare Knuckle II)"),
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
        id: "lives",
        label: "Starting lives",
        normal: "3",
        hint: "Start and continue with seven lives instead of three (both players).",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "7",
                suggest: None,
                patch: Patch {
                    id: "seven-lives-us",
                    edits: &[
                        Edit {
                            at: 0x6c3a,
                            expect: &[0x35, 0x78, 0xfd, 0x06, 0x00, 0x82],
                            put: &[0x35, 0x7c, 0x00, 0x06, 0x00, 0x82],
                        },
                        Edit {
                            at: 0x6cc8,
                            expect: &[0x35, 0x78, 0xfd, 0x06, 0x00, 0x82],
                            put: &[0x35, 0x7c, 0x00, 0x06, 0x00, 0x82],
                        },
                        Edit {
                            at: 0xb600,
                            expect: &[0x35, 0x78, 0xfd, 0x06, 0x00, 0x82],
                            put: &[0x35, 0x7c, 0x00, 0x06, 0x00, 0x82],
                        },
                        Edit { at: 0x1ffff0, expect: &[0xff, 0xff], put: &[0xf6, 0xf3] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "7",
                suggest: None,
                patch: Patch {
                    id: "seven-lives-je",
                    edits: &[
                        Edit {
                            at: 0x6c4e,
                            expect: &[0x35, 0x78, 0xfd, 0x06, 0x00, 0x82],
                            put: &[0x35, 0x7c, 0x00, 0x06, 0x00, 0x82],
                        },
                        Edit {
                            at: 0x6cdc,
                            expect: &[0x35, 0x78, 0xfd, 0x06, 0x00, 0x82],
                            put: &[0x35, 0x7c, 0x00, 0x06, 0x00, 0x82],
                        },
                        Edit {
                            at: 0xb61e,
                            expect: &[0x35, 0x78, 0xfd, 0x06, 0x00, 0x82],
                            put: &[0x35, 0x7c, 0x00, 0x06, 0x00, 0x82],
                        },
                        Edit { at: 0x1ffff0, expect: &[0xff, 0xff], put: &[0xf6, 0xf3] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "continues",
        label: "Starting continues",
        normal: "3",
        hint: "Start a game with nine continues instead of three (both players).",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "9",
                suggest: None,
                patch: Patch {
                    id: "nine-continues-us",
                    edits: &[
                        Edit {
                            at: 0x6e02,
                            expect: &[0x35, 0x7c, 0x00, 0x03, 0x00, 0xa4],
                            put: &[0x35, 0x7c, 0x00, 0x09, 0x00, 0xa4],
                        },
                        Edit {
                            at: 0x6e58,
                            expect: &[0x35, 0x7c, 0x00, 0x03, 0x00, 0xa4],
                            put: &[0x35, 0x7c, 0x00, 0x09, 0x00, 0xa4],
                        },
                        Edit { at: 0x1ffff2, expect: &[0xff, 0xff], put: &[0xff, 0xf3] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "9",
                suggest: None,
                patch: Patch {
                    id: "nine-continues-je",
                    edits: &[
                        Edit {
                            at: 0x6e16,
                            expect: &[0x35, 0x7c, 0x00, 0x03, 0x00, 0xa4],
                            put: &[0x35, 0x7c, 0x00, 0x09, 0x00, 0xa4],
                        },
                        Edit {
                            at: 0x6e6c,
                            expect: &[0x35, 0x7c, 0x00, 0x03, 0x00, 0xa4],
                            put: &[0x35, 0x7c, 0x00, 0x09, 0x00, 0xa4],
                        },
                        Edit { at: 0x1ffff2, expect: &[0xff, 0xff], put: &[0xff, 0xf3] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "free-specials",
        label: "Special moves",
        normal: "Costs health",
        hint: "Special moves no longer drain your health bar (all four characters).",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "No health cost",
                suggest: None,
                patch: Patch {
                    id: "free-specials-us",
                    edits: &[
                        Edit { at: 0xaed6, expect: &[0x51, 0x6a, 0x00, 0x80], put: &[0x4e, 0x71, 0x4e, 0x71] },
                        Edit { at: 0xafaa, expect: &[0x51, 0x6a, 0x00, 0x80], put: &[0x4e, 0x71, 0x4e, 0x71] },
                        Edit { at: 0xb03e, expect: &[0x51, 0x6a, 0x00, 0x80], put: &[0x4e, 0x71, 0x4e, 0x71] },
                        Edit { at: 0xb17e, expect: &[0x51, 0x6a, 0x00, 0x80], put: &[0x4e, 0x71, 0x4e, 0x71] },
                        Edit { at: 0xb1ca, expect: &[0x51, 0x6a, 0x00, 0x80], put: &[0x4e, 0x71, 0x4e, 0x71] },
                        Edit { at: 0xb28c, expect: &[0x51, 0x6a, 0x00, 0x80], put: &[0x4e, 0x71, 0x4e, 0x71] },
                        Edit { at: 0xb2f4, expect: &[0x51, 0x6a, 0x00, 0x80], put: &[0x4e, 0x71, 0x4e, 0x71] },
                        Edit { at: 0xb3dc, expect: &[0x51, 0x6a, 0x00, 0x80], put: &[0x4e, 0x71, 0x4e, 0x71] },
                        Edit { at: 0x1ffff4, expect: &[0xff, 0xff], put: &[0xa8, 0x3f] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "No health cost",
                suggest: None,
                patch: Patch {
                    id: "free-specials-je",
                    edits: &[
                        Edit { at: 0xaef4, expect: &[0x51, 0x6a, 0x00, 0x80], put: &[0x4e, 0x71, 0x4e, 0x71] },
                        Edit { at: 0xafc8, expect: &[0x51, 0x6a, 0x00, 0x80], put: &[0x4e, 0x71, 0x4e, 0x71] },
                        Edit { at: 0xb05c, expect: &[0x51, 0x6a, 0x00, 0x80], put: &[0x4e, 0x71, 0x4e, 0x71] },
                        Edit { at: 0xb19c, expect: &[0x51, 0x6a, 0x00, 0x80], put: &[0x4e, 0x71, 0x4e, 0x71] },
                        Edit { at: 0xb1e8, expect: &[0x51, 0x6a, 0x00, 0x80], put: &[0x4e, 0x71, 0x4e, 0x71] },
                        Edit { at: 0xb2aa, expect: &[0x51, 0x6a, 0x00, 0x80], put: &[0x4e, 0x71, 0x4e, 0x71] },
                        Edit { at: 0xb312, expect: &[0x51, 0x6a, 0x00, 0x80], put: &[0x4e, 0x71, 0x4e, 0x71] },
                        Edit { at: 0xb3fa, expect: &[0x51, 0x6a, 0x00, 0x80], put: &[0x4e, 0x71, 0x4e, 0x71] },
                        Edit { at: 0x1ffff4, expect: &[0xff, 0xff], put: &[0xa8, 0x3f] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
