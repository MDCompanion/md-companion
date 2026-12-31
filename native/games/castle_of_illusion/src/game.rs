// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "castle-of-illusion",
    title: "Castle of Illusion Starring Mickey Mouse",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Throw"),
        ("B", "Throw"),
        ("C", "Jump, hold to go higher"),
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
        title: "Castle of Illusion Starring Mickey Mouse",
        codes: &["00001015", "00004042"],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "4AC3687634A5ACC55AC7F156C6DE9749158713E4",
                version: Some("US/Europe (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "0679162757F375751A677FD05195C9248ABC84F0",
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
        hint: "Start a game or continue with nine lives instead of three.",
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
                        Edit {
                            at: 0x9720,
                            expect: &[0x31, 0xfc, 0x00, 0x03, 0xf3, 0x24],
                            put: &[0x31, 0xfc, 0x00, 0x09, 0xf3, 0x24],
                        },
                        Edit {
                            at: 0x9768,
                            expect: &[0x31, 0xfc, 0x00, 0x03, 0xf3, 0x24],
                            put: &[0x31, 0xfc, 0x00, 0x09, 0xf3, 0x24],
                        },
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
                    id: "nine-lives",
                    edits: &[
                        Edit {
                            at: 0x97b8,
                            expect: &[0x31, 0xfc, 0x00, 0x03, 0xf3, 0x24],
                            put: &[0x31, 0xfc, 0x00, 0x09, 0xf3, 0x24],
                        },
                        Edit {
                            at: 0x9800,
                            expect: &[0x31, 0xfc, 0x00, 0x03, 0xf3, 0x24],
                            put: &[0x31, 0xfc, 0x00, 0x09, 0xf3, 0x24],
                        },
                        Edit { at: 0x7fff0, expect: &[0xff, 0xff], put: &[0xff, 0xf3] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "power",
        label: "Starting power",
        normal: "3 stars",
        hint: "Start Normal mode with all five Power Stars instead of three.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "5 stars",
                suggest: None,
                patch: Patch {
                    id: "five-stars",
                    edits: &[
                        Edit { at: 0x972a, expect: &[0x70, 0x03], put: &[0x70, 0x05] },
                        Edit { at: 0x7fff2, expect: &[0xff, 0xff], put: &[0xff, 0xfd] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "5 stars",
                suggest: None,
                patch: Patch {
                    id: "five-stars",
                    edits: &[
                        Edit { at: 0x97c2, expect: &[0x70, 0x03], put: &[0x70, 0x05] },
                        Edit { at: 0x7fff2, expect: &[0xff, 0xff], put: &[0xff, 0xfd] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "keep-apples",
        label: "Apples between stages",
        normal: "Cleared",
        hint: "Keep collected apples and marbles when entering a new stage.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Kept",
                suggest: None,
                patch: Patch {
                    id: "keep-apples",
                    edits: &[
                        Edit { at: 0x975e, expect: &[0x42, 0x78, 0xf3, 0x20], put: &[0x4e, 0x71, 0x4e, 0x71] },
                        Edit { at: 0x7fff4, expect: &[0xff, 0xff], put: &[0x98, 0xb5] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "Kept",
                suggest: None,
                patch: Patch {
                    id: "keep-apples",
                    edits: &[
                        Edit { at: 0x97f6, expect: &[0x42, 0x78, 0xf3, 0x20], put: &[0x4e, 0x71, 0x4e, 0x71] },
                        Edit { at: 0x7fff4, expect: &[0xff, 0xff], put: &[0x98, 0xb5] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
