// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "crack-down",
    title: "Crack Down",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Change weapon"), ("B", "Fire, or punch up close"), ("C", "Use a super bomb"), ("Start", "Pause")]),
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
        title: "Crack Down",
        codes: &["T-47046"],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "949CD961A99E9C35388CF6A4DB5E866102ED27A2",
                version: Some("US (Steam)"),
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
                    edits: &[
                        Edit {
                            at: 0xd6e4,
                            expect: &[0x53, 0x79, 0x00, 0xff, 0xe0, 0x50],
                            put: &[0x4a, 0x79, 0x00, 0xff, 0xe0, 0x50],
                        },
                        Edit {
                            at: 0xd82c,
                            expect: &[0x53, 0x79, 0x00, 0xff, 0xe0, 0x60],
                            put: &[0x4a, 0x79, 0x00, 0xff, 0xe0, 0x60],
                        },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "credits",
        label: "Credits",
        normal: "Normal",
        hint: "Continuing does not use a credit.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Infinite",
                suggest: None,
                patch: Patch {
                    id: "infinite-credits",
                    edits: &[
                        Edit {
                            at: 0xdb60,
                            expect: &[0x53, 0x79, 0x00, 0xff, 0xe1, 0x60],
                            put: &[0x4a, 0x79, 0x00, 0xff, 0xe1, 0x60],
                        },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "invincible",
        label: "Hits",
        normal: "Normal",
        hint: "Enemies and their shots do not hurt the players.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "No damage",
                suggest: None,
                patch: Patch {
                    id: "invincible",
                    edits: &[
                        Edit { at: 0x6a16, expect: &[0x67, 0x00, 0x00, 0x34], put: &[0x60, 0x00, 0x00, 0x34] },
                        Edit { at: 0x6a56, expect: &[0x67, 0x00, 0x00, 0x36], put: &[0x60, 0x00, 0x00, 0x36] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "ammo",
        label: "Ammunition",
        normal: "Normal",
        hint: "Firing does not use ammunition.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Infinite",
                suggest: None,
                patch: Patch {
                    id: "infinite-ammo",
                    edits: &[Edit { at: 0x2852a, expect: &[0x53, 0x52], put: &[0x4a, 0x52] }],
                },
                moves: false,
            },
        ],
    },
];
