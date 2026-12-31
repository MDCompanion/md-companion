// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "desert-strike",
    title: "Desert Strike: Return to the Gulf",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Fire a Hellfire missile"),
        ("B", "Fire Hydra rockets"),
        ("C", "Fire the gun"),
        ("Start", "Open the map"),
    ]),
    touch_names: Table(&[]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: Some("In the helicopter, <b>A</b> with a direction also slides."),
    pad: Table(&[]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Desert Strike: Return to the Gulf",
        codes: &["T-50326"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "D7E7D8C358EB845B84FB08F904CC0B95D0A4053D",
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
                            at: 0x689c,
                            expect: &[0x91, 0x79, 0x00, 0xff, 0x10, 0xaa],
                            put: &[0x4a, 0x79, 0x00, 0xff, 0x10, 0xaa],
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
                            at: 0x6aa4,
                            expect: &[0x53, 0x79, 0x00, 0xff, 0x10, 0xb6],
                            put: &[0x4a, 0x79, 0x00, 0xff, 0x10, 0xb6],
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
        normal: "Normal (600)",
        hint: "Each helicopter starts with 1,200 armour instead of 600.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Doubled (1,200)",
                suggest: None,
                patch: Patch {
                    id: "more-armour",
                    edits: &[
                        Edit {
                            at: 0x49ce,
                            expect: &[0x33, 0xfc, 0x02, 0x58, 0x00, 0xff, 0x10, 0x40],
                            put: &[0x33, 0xfc, 0x04, 0xb0, 0x00, 0xff, 0x10, 0x40],
                        },
                        Edit { at: 0xc8, expect: &[0xff, 0xff, 0xff, 0xff], put: &[0xfd, 0xa7, 0xff, 0xff] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
