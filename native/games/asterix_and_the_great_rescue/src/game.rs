// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "asterix-and-the-great-rescue",
    title: "Asterix and the Great Rescue",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Jump"), ("B", "Punch"), ("C", "Use the special")]),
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
        title: "Asterix and the Great Rescue",
        codes: &["MK-1532", "MK 1532"],
        other_codes: &[],
        size: 0x200000,
        files: &[
            File {
                sha1: "6D73F37FA31DBCC6A8E9E1590F552E084346088C",
                version: Some("US (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "E6353362BA261F1F8EFB31E624250E74E1CA0DA1",
                version: Some("Europe (dump)"),
                crc32: None,
                region: Some("europe"),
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
        hint: "Start a new game or continue with nine lives instead of three.",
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
                            at: 0x5bc,
                            expect: &[0x31, 0xfc, 0x00, 0x03, 0xaa, 0xc6],
                            put: &[0x31, 0xfc, 0x00, 0x09, 0xaa, 0xc6],
                        },
                        Edit {
                            at: 0x6ae,
                            expect: &[0x31, 0xfc, 0x00, 0x03, 0xaa, 0xc6],
                            put: &[0x31, 0xfc, 0x00, 0x09, 0xaa, 0xc6],
                        },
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
                            at: 0x5ba,
                            expect: &[0x31, 0xfc, 0x00, 0x03, 0xaa, 0xc6],
                            put: &[0x31, 0xfc, 0x00, 0x09, 0xaa, 0xc6],
                        },
                        Edit {
                            at: 0x6a6,
                            expect: &[0x31, 0xfc, 0x00, 0x03, 0xaa, 0xc6],
                            put: &[0x31, 0xfc, 0x00, 0x09, 0xaa, 0xc6],
                        },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "timer",
        label: "Stage timer",
        normal: "Normal",
        hint: "The stage clock runs at half speed.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Half speed",
                suggest: None,
                patch: Patch {
                    id: "slow-timer",
                    edits: &[Edit { at: 0x60b6, expect: &[0xb0, 0x78, 0xab, 0xb2], put: &[0x0c, 0x40, 0x00, 0x78] }],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "Half speed",
                suggest: None,
                patch: Patch {
                    id: "slow-timer",
                    edits: &[Edit { at: 0x6026, expect: &[0xb0, 0x78, 0xab, 0xb0], put: &[0x0c, 0x40, 0x00, 0x64] }],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "food",
        label: "Food healing",
        normal: "+2",
        hint: "Every food pickup restores all six energy segments instead of two.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Full",
                suggest: None,
                patch: Patch {
                    id: "full-food",
                    edits: &[Edit { at: 0x1f56, expect: &[0x54, 0x78, 0xaa, 0xc8], put: &[0x5c, 0x78, 0xaa, 0xc8] }],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "Full",
                suggest: None,
                patch: Patch {
                    id: "full-food",
                    edits: &[Edit { at: 0x1f48, expect: &[0x54, 0x78, 0xaa, 0xc8], put: &[0x5c, 0x78, 0xaa, 0xc8] }],
                },
                moves: false,
            },
        ],
    },
];
