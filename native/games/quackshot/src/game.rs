// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "quackshot",
    title: "QuackShot Starring Donald Duck",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Walk fast while held"),
        ("B", "Shoot"),
        ("C", "Jump"),
        ("Start", "Open the weapons and items"),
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
        title: "QuackShot Starring Donald Duck",
        codes: &["00004054"],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "3ACACAC6C20D9B5F9DDEACB82B82B3039C4E2485",
                version: Some("World (dump)"),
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
                        Edit { at: 0x481e, expect: &[0x53, 0x78, 0x8f, 0x98], put: &[0x4a, 0x78, 0x8f, 0x98] },
                        Edit { at: 0x7fff0, expect: &[0xff, 0xff], put: &[0x08, 0xff] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "all-places",
        label: "Places on the map",
        normal: "Three at first",
        hint: "The plane's map shows every place and route from the start.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "All from the start",
                suggest: None,
                patch: Patch {
                    id: "all-places",
                    edits: &[
                        Edit { at: 0x9c88, expect: &[0x67, 0x1c], put: &[0x4e, 0x71] },
                        Edit { at: 0x9f26, expect: &[0x67, 0x06], put: &[0x4e, 0x71] },
                        Edit { at: 0x7fff2, expect: &[0xff, 0xff], put: &[0x31, 0x3f] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "plunger",
        label: "Plunger",
        normal: "Normal",
        hint: "Donald always holds the green plunger.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Green from the start",
                suggest: None,
                patch: Patch {
                    id: "green-plunger",
                    edits: &[
                        Edit { at: 0x5058, expect: &[0x67, 0x04], put: &[0x4e, 0x71] },
                        Edit { at: 0x7fff4, expect: &[0xff, 0xff], put: &[0x18, 0x92] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
