// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "rolo-to-the-rescue",
    title: "Rolo to the Rescue",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Run while held"), ("B", "Jump, held for higher"), ("C", "Suck up and shoot"), ("Start", "Pick a friend")]),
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
        title: "Rolo to the Rescue",
        codes: &["T-50526"],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "8F27907DF777124311B7415CD52775641276CF0D",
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
                            at: 0x7834,
                            expect: &[0x53, 0x39, 0xff, 0xff, 0xc5, 0x1d],
                            put: &[0x4a, 0x39, 0xff, 0xff, 0xc5, 0x1d],
                        },
                        Edit { at: 0xc0, expect: &[0x00, 0x00, 0x10, 0x76], put: &[0x09, 0x00, 0x10, 0x76] },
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
        hint: "Touching enemies does not hurt Rolo.",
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
                        Edit { at: 0x95a8, expect: &[0x66, 0x00, 0x00, 0x1c], put: &[0x60, 0x00, 0x00, 0x1c] },
                        Edit { at: 0xc4, expect: &[0x00, 0x00, 0x10, 0x76], put: &[0x06, 0x00, 0x10, 0x76] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "start-lives",
        label: "Starting lives",
        normal: "3",
        hint: "A new game starts with 9 lives.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "9",
                suggest: None,
                patch: Patch {
                    id: "more-lives",
                    edits: &[
                        Edit {
                            at: 0x634e,
                            expect: &[0x13, 0xfc, 0x00, 0x03, 0xff, 0xff, 0xc5, 0x1d],
                            put: &[0x13, 0xfc, 0x00, 0x09, 0xff, 0xff, 0xc5, 0x1d],
                        },
                        Edit { at: 0xc8, expect: &[0x00, 0x00, 0x10, 0x76], put: &[0xff, 0xfa, 0x10, 0x76] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
