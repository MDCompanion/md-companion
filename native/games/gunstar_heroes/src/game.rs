// SPDX-License-Identifier: GPL-3.0-only
use crate::facts::*;

pub static GAME: Game = Game {
    id: "gunstar-heroes",
    title: "Gunstar Heroes",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Change weapon"),
        ("B", "Fire, grab or throw"),
        ("C", "Jump"),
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
        title: "Gunstar Heroes",
        codes: &["MK-01077"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "7721E302555F16E3242AD4A47ED87A1DE1882122",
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
        id: "vitality",
        label: "Vitality",
        normal: "Normal",
        hint: "Hits, crushes and falls off the screen cost no vitality.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "No damage",
                suggest: None,
                patch: Patch {
                    id: "infinite-vitality",
                    edits: &[
                        Edit { at: 0xb520, expect: &[0x99, 0x6c, 0x00, 0x24], put: &[0x4a, 0x6c, 0x00, 0x24] },
                        Edit {
                            at: 0xf6be,
                            expect: &[0x04, 0x6d, 0x00, 0x14, 0x00, 0x24],
                            put: &[0x0c, 0x6d, 0x00, 0x00, 0x00, 0x24],
                        },
                        Edit {
                            at: 0x1119e,
                            expect: &[0x04, 0x6d, 0x00, 0x14, 0x00, 0x24],
                            put: &[0x0c, 0x6d, 0x00, 0x00, 0x00, 0x24],
                        },
                        Edit {
                            at: 0x11556,
                            expect: &[0x04, 0x6d, 0x00, 0x14, 0x00, 0x24],
                            put: &[0x0c, 0x6d, 0x00, 0x00, 0x00, 0x24],
                        },
                        Edit { at: 0xffff0, expect: &[0xff, 0xff], put: &[0x37, 0x3b] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "start-vitality",
        label: "Starting vitality",
        normal: "Normal (100 to 220)",
        hint: "Each stage starts with twice the usual vitality.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Doubled (200 to 440)",
                suggest: None,
                patch: Patch {
                    id: "double-vitality",
                    edits: &[
                        Times { at: 0xefc8, expect: &[0x00, 0x64, 0x00, 0x78, 0x00, 0x78, 0x00, 0x8c], words: 23, by: 2 },
                        Edit { at: 0xffff2, expect: &[0xff, 0xff], put: &[0xf2, 0xdf] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
