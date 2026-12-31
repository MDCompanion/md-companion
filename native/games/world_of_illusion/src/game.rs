// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "world-of-illusion",
    title: "World of Illusion Starring Mickey Mouse & Donald Duck",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Run, with a direction"), ("B", "Use magic"), ("C", "Jump"), ("Start", "Pause")]),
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
        title: "World of Illusion Starring Mickey Mouse & Donald Duck",
        codes: &["MK-1070", "G-4080"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "ADB0A2EDEBB6F978C3217075A2F29003A8B025C6",
                version: Some("US (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "4B7AA8DE517516EDD9EE5288124F77238FC9BA6B",
                version: Some("Europe (dump)"),
                crc32: None,
                region: Some("europe"),
                refused: None,
            },
            File {
                sha1: "C79935FDEB680A1A2E76DB1AEF2C6897E6EE8E4D",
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
        id: "lives",
        label: "Starting lives",
        normal: "3",
        hint: "Start a game with nine lives instead of three (and nine instead of six in two-player).",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "9",
                suggest: None,
                patch: Patch {
                    id: "nine-lives",
                    edits: &[
                        Edit { at: 0x1f36, expect: &[0x70, 0x03], put: &[0x70, 0x09] },
                        Edit { at: 0x1f40, expect: &[0x70, 0x06], put: &[0x70, 0x09] },
                        Edit { at: 0xffff0, expect: &[0xff, 0xff], put: &[0xff, 0xf6] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "9",
                suggest: None,
                patch: Patch {
                    id: "nine-lives",
                    edits: &[
                        Edit { at: 0x1f32, expect: &[0x70, 0x03], put: &[0x70, 0x09] },
                        Edit { at: 0x1f3c, expect: &[0x70, 0x06], put: &[0x70, 0x09] },
                        Edit { at: 0xffff0, expect: &[0xff, 0xff], put: &[0xff, 0xf6] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "9",
                suggest: None,
                patch: Patch {
                    id: "nine-lives",
                    edits: &[
                        Edit { at: 0x1f3a, expect: &[0x70, 0x03], put: &[0x70, 0x09] },
                        Edit { at: 0x1f44, expect: &[0x70, 0x06], put: &[0x70, 0x09] },
                        Edit { at: 0xffff0, expect: &[0xff, 0xff], put: &[0xff, 0xf6] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "health",
        label: "Starting health",
        normal: "5 cards",
        hint: "Start and respawn with all eight health cards instead of five.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "8 cards",
                suggest: None,
                patch: Patch {
                    id: "full-health",
                    edits: &[
                        Edit { at: 0x1f46, expect: &[0x70, 0x05], put: &[0x70, 0x08] },
                        Edit {
                            at: 0x220e,
                            expect: &[0x31, 0xfc, 0x00, 0x05, 0xa0, 0x38, 0x31, 0xfc, 0x00, 0x05, 0xa0, 0xb8],
                            put: &[0x31, 0xfc, 0x00, 0x08, 0xa0, 0x38, 0x31, 0xfc, 0x00, 0x08, 0xa0, 0xb8],
                        },
                        Edit {
                            at: 0xf148,
                            expect: &[0x11, 0xfc, 0x00, 0x05, 0xa0, 0x38],
                            put: &[0x11, 0xfc, 0x00, 0x08, 0xa0, 0x38],
                        },
                        Edit {
                            at: 0xf1ae,
                            expect: &[0x11, 0xfc, 0x00, 0x05, 0xa0, 0x38, 0x11, 0xfc, 0x00, 0x05, 0xa0, 0xb8],
                            put: &[0x11, 0xfc, 0x00, 0x08, 0xa0, 0x38, 0x11, 0xfc, 0x00, 0x08, 0xa0, 0xb8],
                        },
                        Edit {
                            at: 0xecda,
                            expect: &[0x11, 0x7c, 0x00, 0x05, 0x00, 0x38],
                            put: &[0x11, 0x7c, 0x00, 0x08, 0x00, 0x38],
                        },
                        Edit {
                            at: 0xf1f4,
                            expect: &[0x11, 0x7c, 0x00, 0x05, 0x00, 0x38],
                            put: &[0x11, 0x7c, 0x00, 0x08, 0x00, 0x38],
                        },
                        Edit { at: 0xffff2, expect: &[0xff, 0xff], put: &[0xff, 0xe7] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "8 cards",
                suggest: None,
                patch: Patch {
                    id: "full-health",
                    edits: &[
                        Edit { at: 0x1f42, expect: &[0x70, 0x05], put: &[0x70, 0x08] },
                        Edit {
                            at: 0x220a,
                            expect: &[0x31, 0xfc, 0x00, 0x05, 0xa0, 0x38, 0x31, 0xfc, 0x00, 0x05, 0xa0, 0xb8],
                            put: &[0x31, 0xfc, 0x00, 0x08, 0xa0, 0x38, 0x31, 0xfc, 0x00, 0x08, 0xa0, 0xb8],
                        },
                        Edit {
                            at: 0xf144,
                            expect: &[0x11, 0xfc, 0x00, 0x05, 0xa0, 0x38],
                            put: &[0x11, 0xfc, 0x00, 0x08, 0xa0, 0x38],
                        },
                        Edit {
                            at: 0xf1aa,
                            expect: &[0x11, 0xfc, 0x00, 0x05, 0xa0, 0x38, 0x11, 0xfc, 0x00, 0x05, 0xa0, 0xb8],
                            put: &[0x11, 0xfc, 0x00, 0x08, 0xa0, 0x38, 0x11, 0xfc, 0x00, 0x08, 0xa0, 0xb8],
                        },
                        Edit {
                            at: 0xecd6,
                            expect: &[0x11, 0x7c, 0x00, 0x05, 0x00, 0x38],
                            put: &[0x11, 0x7c, 0x00, 0x08, 0x00, 0x38],
                        },
                        Edit {
                            at: 0xf1f0,
                            expect: &[0x11, 0x7c, 0x00, 0x05, 0x00, 0x38],
                            put: &[0x11, 0x7c, 0x00, 0x08, 0x00, 0x38],
                        },
                        Edit { at: 0xffff2, expect: &[0xff, 0xff], put: &[0xff, 0xe7] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "8 cards",
                suggest: None,
                patch: Patch {
                    id: "full-health",
                    edits: &[
                        Edit { at: 0x1f4a, expect: &[0x70, 0x05], put: &[0x70, 0x08] },
                        Edit {
                            at: 0x2212,
                            expect: &[0x31, 0xfc, 0x00, 0x05, 0xa0, 0x38, 0x31, 0xfc, 0x00, 0x05, 0xa0, 0xb8],
                            put: &[0x31, 0xfc, 0x00, 0x08, 0xa0, 0x38, 0x31, 0xfc, 0x00, 0x08, 0xa0, 0xb8],
                        },
                        Edit {
                            at: 0xeede,
                            expect: &[0x11, 0xfc, 0x00, 0x05, 0xa0, 0x38],
                            put: &[0x11, 0xfc, 0x00, 0x08, 0xa0, 0x38],
                        },
                        Edit {
                            at: 0xef44,
                            expect: &[0x11, 0xfc, 0x00, 0x05, 0xa0, 0x38, 0x11, 0xfc, 0x00, 0x05, 0xa0, 0xb8],
                            put: &[0x11, 0xfc, 0x00, 0x08, 0xa0, 0x38, 0x11, 0xfc, 0x00, 0x08, 0xa0, 0xb8],
                        },
                        Edit {
                            at: 0xea70,
                            expect: &[0x11, 0x7c, 0x00, 0x05, 0x00, 0x38],
                            put: &[0x11, 0x7c, 0x00, 0x08, 0x00, 0x38],
                        },
                        Edit {
                            at: 0xef8a,
                            expect: &[0x11, 0x7c, 0x00, 0x05, 0x00, 0x38],
                            put: &[0x11, 0x7c, 0x00, 0x08, 0x00, 0x38],
                        },
                        Edit { at: 0xffff2, expect: &[0xff, 0xff], put: &[0xff, 0xe7] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "full-candy",
        label: "Candy heals",
        normal: "1 card",
        hint: "Small candy restores all eight health cards instead of one.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Full",
                suggest: None,
                patch: Patch {
                    id: "full-candy",
                    edits: &[
                        Edit { at: 0x7742, expect: &[0x52, 0x29, 0x00, 0x38], put: &[0x50, 0x29, 0x00, 0x38] },
                        Edit { at: 0xffff4, expect: &[0xff, 0xff], put: &[0x01, 0xff] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "Full",
                suggest: None,
                patch: Patch {
                    id: "full-candy",
                    edits: &[
                        Edit { at: 0x773e, expect: &[0x52, 0x29, 0x00, 0x38], put: &[0x50, 0x29, 0x00, 0x38] },
                        Edit { at: 0xffff4, expect: &[0xff, 0xff], put: &[0x01, 0xff] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "Full",
                suggest: None,
                patch: Patch {
                    id: "full-candy",
                    edits: &[
                        Edit { at: 0x74c8, expect: &[0x52, 0x29, 0x00, 0x38], put: &[0x50, 0x29, 0x00, 0x38] },
                        Edit { at: 0xffff4, expect: &[0xff, 0xff], put: &[0x01, 0xff] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
