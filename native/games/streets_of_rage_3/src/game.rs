// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "streets-of-rage-3",
    title: "Streets of Rage 3",
    six_button: true,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Special"),
        ("B", "Attack"),
        ("C", "Jump"),
        ("X", "X"),
        ("Y", "Y attack"),
        ("Z", "Hit behind you"),
    ]),
    touch_names: Table(&[("Y", "Y"), ("Z", "Behind")]),
    right_stick: Table(&[("left", "panelPrev"), ("right", "panelNext")]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[("X", &["6"]), ("Y", &["3"]), ("Z", &["7"]), ("panelPrev", &[""]), ("panelNext", &[""])]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Streets of Rage 3",
        codes: &["MK-1539", "G-4116"],
        other_codes: &[],
        size: 0x300000,
        files: &[
            File {
                sha1: "40A33DD6F9DAB0AFF26C7525C9B8F342482C7AF6",
                version: Some("US (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "5419F5EAF12201A662F03A79298A1B661005F73A",
                version: Some("Europe, Apr 1994 (dump)"),
                crc32: None,
                region: Some("europe"),
                refused: None,
            },
            File {
                sha1: "8C0BC5B66703EFBDEEF2D6EDE5745AAD89BD8A44",
                version: Some("Europe, May 1994 (dump)"),
                crc32: None,
                region: Some("europe"),
                refused: None,
            },
            File {
                sha1: "B9B2B4A98A9D8F4C49AA1E5395E2279339517FDB",
                version: Some("Japan (Bare Knuckle III)"),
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
                    id: "seven-lives",
                    edits: &[
                        Edit {
                            at: 0x346,
                            expect: &[0x31, 0xfc, 0x00, 0x03, 0xff, 0x0a],
                            put: &[0x31, 0xfc, 0x00, 0x07, 0xff, 0x0a],
                        },
                        Edit { at: 0x2ffff0, expect: &[0xff, 0xff], put: &[0xff, 0xfb] },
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
                    id: "nine-continues-us-eu-apr",
                    edits: &[
                        Edit {
                            at: 0x13e3c,
                            expect: &[0x31, 0xfc, 0x00, 0x03, 0xdf, 0xa0, 0x31, 0xfc, 0x00, 0x03, 0xe0, 0xa0],
                            put: &[0x31, 0xfc, 0x00, 0x09, 0xdf, 0xa0, 0x31, 0xfc, 0x00, 0x09, 0xe0, 0xa0],
                        },
                        Edit { at: 0x2ffff2, expect: &[0xff, 0xff], put: &[0xff, 0xf3] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "9",
                suggest: None,
                patch: Patch {
                    id: "nine-continues-eu-may",
                    edits: &[
                        Edit {
                            at: 0x13cd8,
                            expect: &[0x31, 0xfc, 0x00, 0x03, 0xdf, 0xa0, 0x31, 0xfc, 0x00, 0x03, 0xe0, 0xa0],
                            put: &[0x31, 0xfc, 0x00, 0x09, 0xdf, 0xa0, 0x31, 0xfc, 0x00, 0x09, 0xe0, 0xa0],
                        },
                        Edit { at: 0x2ffff2, expect: &[0xff, 0xff], put: &[0xff, 0xf3] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "9",
                suggest: None,
                patch: Patch {
                    id: "nine-continues-bk3-jp",
                    edits: &[
                        Edit {
                            at: 0x14cdc,
                            expect: &[0x31, 0xfc, 0x00, 0x03, 0xdf, 0xa0, 0x31, 0xfc, 0x00, 0x03, 0xe0, 0xa0],
                            put: &[0x31, 0xfc, 0x00, 0x09, 0xdf, 0xa0, 0x31, 0xfc, 0x00, 0x09, 0xe0, 0xa0],
                        },
                        Edit { at: 0x2ffff2, expect: &[0xff, 0xff], put: &[0xff, 0xf3] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "free-specials",
        label: "Special moves",
        normal: "Uses meter / health",
        hint: "Keep the special meter full so special moves never drain your health bar.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Always free",
                suggest: None,
                patch: Patch {
                    id: "free-specials-us-eu-apr",
                    edits: &[
                        Edit {
                            at: 0xde76,
                            expect: &[0x45, 0xf8, 0xf6, 0x18, 0x42, 0x52, 0x4e, 0x75],
                            put: &[0x45, 0xf8, 0xf6, 0x18, 0x4e, 0x71, 0x4e, 0x75],
                        },
                        Edit { at: 0x2ffff4, expect: &[0xff, 0xff], put: &[0xf3, 0xe0] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "Always free",
                suggest: None,
                patch: Patch {
                    id: "free-specials-eu-may",
                    edits: &[
                        Edit {
                            at: 0xdd12,
                            expect: &[0x45, 0xf8, 0xf6, 0x18, 0x42, 0x52, 0x4e, 0x75],
                            put: &[0x45, 0xf8, 0xf6, 0x18, 0x4e, 0x71, 0x4e, 0x75],
                        },
                        Edit { at: 0x2ffff4, expect: &[0xff, 0xff], put: &[0xf3, 0xe0] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "Always free",
                suggest: None,
                patch: Patch {
                    id: "free-specials-bk3-jp",
                    edits: &[
                        Edit {
                            at: 0xdb3e,
                            expect: &[0x45, 0xf8, 0xf6, 0x18, 0x42, 0x52, 0x4e, 0x75],
                            put: &[0x45, 0xf8, 0xf6, 0x18, 0x4e, 0x71, 0x4e, 0x75],
                        },
                        Edit { at: 0x2ffff4, expect: &[0xff, 0xff], put: &[0xf3, 0xe0] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
