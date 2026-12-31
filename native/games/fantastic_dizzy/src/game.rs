// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

/// Not 0 with the Tweak of that name.
pub const FAR_OBJECTS: u32 = 0x1460a;

pub static GAME: Game = Game {
    id: "fantastic-dizzy",
    title: "Fantastic Dizzy",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Open the bag"),
        ("B", "Pick up, talk or open"),
        ("C", "Jump"),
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
        title: "Fantastic Dizzy",
        codes: &[],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "DDDA3664E0E7E2999815CCE50E3C02170A8FEC52",
                version: Some("US/Europe (dump a1)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "B320174D3B43F30B477818A27B4DA30462A52003",
                version: Some("US/Europe (dump c)"),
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
        label: "Walking speed",
        normal: "Normal",
        hint: "Dizzy walks faster. Allow more room before a jump.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Brisk",
                suggest: None,
                patch: Patch {
                    id: "brisk-walk",
                    edits: &[
                        Edit { at: 0x14fe, expect: &[0x00, 0x02, 0x00, 0x00], put: &[0x00, 0x03, 0x00, 0x00] },
                        Edit { at: 0x14606, expect: &[0x00, 0x00], put: &[0xff, 0xff] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "items",
        label: "Item slide",
        normal: "Normal",
        hint: "Shorten the wait when picking up, dropping or exchanging an item.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Twice as fast",
                suggest: None,
                patch: Patch {
                    id: "quick-items",
                    edits: &[
                        Edit { at: 0x31aa, expect: &[0x53, 0x78, 0x80, 0xd0], put: &[0x55, 0x78, 0x80, 0xd0] },
                        Edit { at: 0x31b0, expect: &[0x52, 0x78, 0x80, 0xd2], put: &[0x54, 0x78, 0x80, 0xd2] },
                        Edit { at: 0x31dc, expect: &[0x53, 0x78, 0x80, 0xce], put: &[0x55, 0x78, 0x80, 0xce] },
                        Edit { at: 0x31e2, expect: &[0x52, 0x78, 0x80, 0xcc], put: &[0x54, 0x78, 0x80, 0xcc] },
                        Edit { at: 0x14608, expect: &[0x00, 0x00], put: &[0xf8, 0x00] },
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
                        Edit { at: 0x404e, expect: &[0x53, 0x78, 0x81, 0x48], put: &[0x4a, 0x78, 0x81, 0x48] },
                        Edit { at: 0x14600, expect: &[0x00, 0x00], put: &[0x09, 0x00] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "air",
        label: "Air under water",
        normal: "Normal",
        hint: "Dizzy can stay under water as long as he likes.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Infinite",
                suggest: None,
                patch: Patch {
                    id: "infinite-air",
                    edits: &[
                        Edit { at: 0x124ee, expect: &[0x53, 0x40], put: &[0x4a, 0x40] },
                        Edit { at: 0x14602, expect: &[0x00, 0x00], put: &[0x09, 0x00] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "puzzle-clock",
        label: "Puzzle clock",
        normal: "Normal",
        hint: "The clock in the puzzle never runs down.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Frozen",
                suggest: None,
                patch: Patch {
                    id: "frozen-puzzle-clock",
                    edits: &[
                        Edit { at: 0xd040, expect: &[0x52, 0x78, 0x91, 0x08], put: &[0x4a, 0x78, 0x91, 0x08] },
                        Edit { at: 0x14604, expect: &[0x00, 0x00], put: &[0x08, 0x00] },
                    ],
                },
                moves: false,
            },
        ],
    },
    // It leaves the game as it is: the picture looks for these bytes, which nothing reads, in the cartridge. Together they add
    // nothing to its sum.
    Tweak {
        id: "far-objects",
        label: "Far objects",
        normal: "Original",
        hint: "Show creatures, stars, fruit and loose items beyond the console picture in widescreen.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[Choice {
            value: "on",
            label: "Show more",
            suggest: None,
            patch: Patch { id: "far-objects", edits: &[Edit { at: FAR_OBJECTS, expect: &[0, 0, 0, 0], put: &[0, 1, 0xff, 0xff] }] },
            moves: false,
        }],
    },
];
