// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "jungle-strike",
    title: "Jungle Strike",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Fire Hellfire in helicopter"),
        ("B", "Fire Hydras in helicopter"),
        ("C", "Fire the gun in helicopter"),
        ("Start", "Open the map"),
    ]),
    touch_names: Table(&[]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: Some("In the helicopter, <b>A</b> with a direction also jinks."),
    pad: Table(&[]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Jungle Strike",
        codes: &["T-50576"],
        other_codes: &[],
        size: 0x200000,
        files: &[
            File {
                sha1: "7A7568E39341B1BB218280EE05C2B37C273317B5",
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
        id: "fuel",
        label: "Fuel",
        normal: "Normal",
        hint: "The helicopter uses no fuel.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Infinite",
                suggest: None,
                patch: Patch {
                    id: "infinite-fuel",
                    edits: &[
                        Edit {
                            at: 0x3c62c,
                            expect: &[0x91, 0x79, 0x00, 0xff, 0x10, 0xc6],
                            put: &[0x4a, 0x79, 0x00, 0xff, 0x10, 0xc6],
                        },
                        Edit { at: 0xc0, expect: &[0xff, 0xff, 0xff, 0xff], put: &[0x46, 0xff, 0xff, 0xff] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "lives",
        label: "Lives",
        normal: "Normal",
        hint: "Losing a helicopter does not cost a life.",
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
                            at: 0x3c7a0,
                            expect: &[0x53, 0x79, 0x00, 0xff, 0x10, 0xce],
                            put: &[0x4a, 0x79, 0x00, 0xff, 0x10, 0xce],
                        },
                        Edit { at: 0xc4, expect: &[0xff, 0xff, 0xff, 0xff], put: &[0x08, 0xff, 0xff, 0xff] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "armour",
        label: "Armour",
        normal: "Normal (1,000)",
        hint: "The helicopter starts with 2,000 armour instead of 1,000, from the next campaign started.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Doubled (2,000)",
                suggest: None,
                patch: Patch {
                    id: "more-armour",
                    edits: &[
                        Edit { at: 0x18c818, expect: &[0x00, 0x00, 0x03, 0xe8], put: &[0x00, 0x00, 0x07, 0xd0] },
                        Edit { at: 0xc8, expect: &[0xff, 0xff, 0xff, 0xff], put: &[0xff, 0xff, 0xfc, 0x17] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
