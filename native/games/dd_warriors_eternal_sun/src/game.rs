// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "dd-warriors-eternal-sun",
    title: "Dungeons & Dragons: Warriors of the Eternal Sun",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Use one hand's item"),
        ("B", "Use the other hand's item"),
        ("C", "Pass a turn in a fight"),
        ("Start", "Open the camp menu"),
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
        title: "Dungeons & Dragons: Warriors of the Eternal Sun",
        codes: &["MK-1304"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "9135F7FDA03EF7DA92DFADE9C0DF75808214F693",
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
pub static TWEAKS: &[Tweak] = &[
    Tweak {
        id: "walking",
        label: "Walking speed",
        normal: "Normal",
        hint: "Fast: above ground the party walks twice as fast. With enemies about they keep the game's speed.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Fast",
                suggest: None,
                patch: Patch {
                    id: "fast-walking",
                    edits: &[
                        Edit { at: 0x6b6, expect: &[0x61, 0x00, 0x62, 0xbc], put: &[0x61, 0x00, 0x63, 0x22] },
                        Edit {
                            at: 0x69d2,
                            expect: &[0x08, 0x02, 0x00, 0x00, 0x67, 0x16, 0x72, 0x02],
                            put: &[
                                0x72, 0x00, 0x12, 0x3b, 0x20, 0x28, 0x60, 0x44, 0x61, 0x98, 0x70, 0x0f, 0xc0, 0x38,
                                0x80, 0x08, 0x67, 0x18, 0x4a, 0x78, 0xa3, 0x24, 0x66, 0x12, 0x4a, 0x38, 0x8f, 0x4c,
                                0x66, 0x04, 0x53, 0x78, 0x8c, 0xe2, 0x61, 0x00, 0x04, 0x38, 0x60, 0x00, 0xff, 0x7a,
                                0x4e, 0x75, 0x00, 0x02, 0x06, 0x02, 0x04, 0x03, 0x05, 0x03, 0x00, 0x01, 0x07, 0x01,
                                0x04, 0x03, 0x05, 0x03, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71,
                                0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71,
                            ],
                        },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "experience",
        label: "Experience",
        normal: "Normal",
        hint: "Every monster defeated gives twice the experience.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Double",
                suggest: None,
                patch: Patch {
                    id: "double-experience",
                    edits: &[
                        Edit {
                            at: 0x13dec,
                            expect: &[0xd0, 0x80, 0xd1, 0xb8, 0xa3, 0x9a],
                            put: &[0xe5, 0x88, 0xd1, 0xb8, 0xa3, 0x9a],
                        },
                    ],
                },
                moves: false,
            },
        ],
    },
];
