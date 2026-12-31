// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "x-men-2",
    title: "X-Men 2: Clone Wars",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Use the mutant power"), ("B", "Attack"), ("C", "Jump"), ("Start", "Pause")]),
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
        title: "X-Men 2: Clone Wars",
        codes: &[],
        other_codes: &[],
        size: 0x200000,
        files: &[
            File {
                sha1: "61409E6CF6065AB67D8952B891D8EDCF47777193",
                version: Some("USA/Europe (dump)"),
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
        id: "walk",
        label: "Walking",
        normal: "Normal",
        hint: "Every X-Man walks a quarter faster. The clones met later share their records and walk faster too.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Faster",
                suggest: None,
                patch: Patch {
                    id: "faster-walking",
                    edits: &[
                        Edit { at: 0x182a32, expect: &[0x03, 0x84], put: &[0x04, 0x65] },
                        Edit { at: 0x1e2a6e, expect: &[0x03, 0x6e], put: &[0x04, 0x4a] },
                        Edit { at: 0x1cee80, expect: &[0x03, 0xbe], put: &[0x04, 0xae] },
                        Edit { at: 0x1a619c, expect: &[0x04, 0x14], put: &[0x05, 0x19] },
                        Edit { at: 0x1b901e, expect: &[0x03, 0x8c], put: &[0x04, 0x6f] },
                        Edit { at: 0x196510, expect: &[0x04, 0x00], put: &[0x05, 0x00] },
                        Edit { at: 0x1cd9b8, expect: &[0x02, 0xc2], put: &[0x03, 0x73] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "lives",
        label: "Starting lives",
        normal: "9",
        hint: "A new game starts with this many lives for each player; the first is spent as play starts.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "15",
                suggest: None,
                patch: Patch {
                    id: "starting-lives-15",
                    edits: &[
                        Edit { at: 0x5c96, expect: &[0x00, 0x09], put: &[0x00, 0x0f] },
                        Edit { at: 0x5cae, expect: &[0x00, 0x09], put: &[0x00, 0x0f] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "30",
                label: "30",
                suggest: None,
                patch: Patch {
                    id: "starting-lives-30",
                    edits: &[
                        Edit { at: 0x5c96, expect: &[0x00, 0x09], put: &[0x00, 0x1e] },
                        Edit { at: 0x5cae, expect: &[0x00, 0x09], put: &[0x00, 0x1e] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "99",
                label: "99",
                suggest: None,
                patch: Patch {
                    id: "starting-lives-99",
                    edits: &[
                        Edit { at: 0x5c96, expect: &[0x00, 0x09], put: &[0x00, 0x63] },
                        Edit { at: 0x5cae, expect: &[0x00, 0x09], put: &[0x00, 0x63] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "health",
        label: "Health each life",
        normal: "7 bars",
        hint: "Each new life starts with all nine bars of health, which also gives the stronger mutant powers.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "9 bars",
                suggest: None,
                patch: Patch {
                    id: "full-health-each-life",
                    edits: &[
                        Edit { at: 0x5d84, expect: &[0x07, 0x00], put: &[0x09, 0x00] },
                        Edit { at: 0x5db6, expect: &[0x07, 0x00], put: &[0x09, 0x00] },
                        Edit { at: 0x628a, expect: &[0x07, 0x00], put: &[0x09, 0x00] },
                        Edit { at: 0x632c, expect: &[0x07, 0x00], put: &[0x09, 0x00] },
                        Edit { at: 0x65c2c, expect: &[0x07, 0x00], put: &[0x09, 0x00] },
                        Edit { at: 0x65ce4, expect: &[0x07, 0x00], put: &[0x09, 0x00] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
