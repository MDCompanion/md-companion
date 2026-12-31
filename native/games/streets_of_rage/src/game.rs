// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "streets-of-rage",
    title: "Streets of Rage",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Call the police"),
        ("B", "Attack or pick up"),
        ("C", "Jump"),
        ("Start", "Pause"),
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
        title: "Streets of Rage",
        codes: &["00001019"],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "3D74DBC81F3472A5BDE45BF265E636A72A314667",
                version: Some("World revision 00 (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "731CDF182FE647E4977477BA4DD2E2B46B9B878A",
                version: Some("World revision 01 (dump)"),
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
        label: "Starting lives",
        normal: "3",
        hint: "Start and continue with seven lives instead of three (adds four lives to the Options setting).",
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
                        Edit { at: 0x17b2, expect: &[0x52, 0x40], put: &[0x5a, 0x40] },
                        Edit { at: 0x5684, expect: &[0x52, 0x40], put: &[0x5a, 0x40] },
                        Edit {
                            at: 0x11a06,
                            expect: &[0x11, 0xfc, 0x00, 0x03, 0xff, 0x20, 0x11, 0xfc, 0x00, 0x03, 0xff, 0x23],
                            put: &[0x11, 0xfc, 0x00, 0x07, 0xff, 0x20, 0x11, 0xfc, 0x00, 0x07, 0xff, 0x23],
                        },
                        Edit { at: 0x7fff0, expect: &[0xff, 0xff], put: &[0xef, 0xf7] },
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
        hint: "Start a game with nine continues instead of three.",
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
                        Edit { at: 0x17a2, expect: &[0x70, 0x03], put: &[0x70, 0x09] },
                        Edit {
                            at: 0x1199e,
                            expect: &[0x31, 0xfc, 0x00, 0x03, 0xff, 0x1a, 0x31, 0xfc, 0x00, 0x03, 0xff, 0x1c],
                            put: &[0x31, 0xfc, 0x00, 0x09, 0xff, 0x1a, 0x31, 0xfc, 0x00, 0x09, 0xff, 0x1c],
                        },
                        Edit { at: 0x7fff2, expect: &[0xff, 0xff], put: &[0xff, 0xed] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "specials",
        label: "Police special calls",
        normal: "1 per life",
        hint: "Begin each round and each new life with three police special calls instead of one (Rounds 1-7).",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "3 per life",
                suggest: None,
                patch: Patch {
                    id: "three-specials",
                    edits: &[
                        Edit { at: 0x1f0e, expect: &[0x52, 0x07], put: &[0x56, 0x07] },
                        Edit { at: 0x7fff4, expect: &[0xff, 0xff], put: &[0xfb, 0xff] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
