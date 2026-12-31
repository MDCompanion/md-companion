// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "wonder-boy-in-monster-world",
    title: "Wonder Boy in Monster World",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Use item or magic sideways"),
        ("B", "Swing the sword"),
        ("C", "Jump"),
        ("Start", "Open the gear screen"),
    ]),
    touch_names: Table(&[]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: true,
    eeprom: Some("sega"),
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Wonder Boy in Monster World",
        codes: &["G-4060"],
        other_codes: &[],
        size: 0xc0000,
        files: &[
            File {
                sha1: "87A968F773C7E807E647C0737132457B06B78276",
                version: Some("US/Europe (Steam, dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "1582F159E1969FF0541319A9BD7E6F7A53505D01",
                version: Some("Japan (Steam)"),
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
        id: "hearts",
        label: "Hearts",
        normal: "Normal",
        hint: "A hit still knocks Shion back but takes no hearts.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "No damage",
                suggest: None,
                patch: Patch {
                    id: "hearts-never-lost",
                    edits: &[
                        Edit { at: 0xe0a4, expect: &[0x91, 0x6c, 0xda, 0x00], put: &[0x4a, 0x6c, 0xda, 0x00] },
                        Edit { at: 0xbfffa, expect: &[0xff, 0xff], put: &[0x46, 0xff] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "No damage",
                suggest: None,
                patch: Patch {
                    id: "hearts-never-lost",
                    edits: &[
                        Edit { at: 0xdc44, expect: &[0x91, 0x6c, 0xda, 0x00], put: &[0x4a, 0x6c, 0xda, 0x00] },
                        Edit { at: 0x9fffa, expect: &[0xff, 0xff], put: &[0x46, 0xff] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "gold",
        label: "Gold from coins",
        normal: "Normal",
        hint: "Coins left by monsters are worth twice as much at Doubled and four times as much at Four times; chests and rewards are unchanged.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Doubled",
                suggest: None,
                patch: Patch {
                    id: "more-gold",
                    edits: &[
                        Times { at: 0xf226, expect: &[0x00, 0x01, 0x00, 0x01, 0x00, 0x03, 0x00, 0x03], words: 24, by: 2 },
                        Edit { at: 0xbfffc, expect: &[0xff, 0xff], put: &[0xee, 0x4d] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "Doubled",
                suggest: None,
                patch: Patch {
                    id: "more-gold",
                    edits: &[
                        Times { at: 0xedc0, expect: &[0x00, 0x01, 0x00, 0x01, 0x00, 0x03, 0x00, 0x03], words: 24, by: 2 },
                        Edit { at: 0x9fffc, expect: &[0xff, 0xff], put: &[0xee, 0x4d] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "x4",
                label: "Four times",
                suggest: None,
                patch: Patch {
                    id: "more-gold-x4",
                    edits: &[
                        Times { at: 0xf226, expect: &[0x00, 0x01, 0x00, 0x01, 0x00, 0x03, 0x00, 0x03], words: 24, by: 4 },
                        Edit { at: 0xbfffc, expect: &[0xff, 0xff], put: &[0xca, 0xe9] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "x4",
                label: "Four times",
                suggest: None,
                patch: Patch {
                    id: "more-gold-x4",
                    edits: &[
                        Times { at: 0xedc0, expect: &[0x00, 0x01, 0x00, 0x01, 0x00, 0x03, 0x00, 0x03], words: 24, by: 4 },
                        Edit { at: 0x9fffc, expect: &[0xff, 0xff], put: &[0xca, 0xe9] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "boots",
        label: "Walking speed",
        normal: "Normal",
        hint: "Walk up to a quarter faster from the next room, up to the best boots' speed. Jumps travel farther too.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Fast",
                suggest: None,
                patch: Patch {
                    id: "quick-boots",
                    edits: &[
                        Edit { at: 0x872a, expect: &[0x1c], put: &[0x20] },
                        Edit { at: 0x8730, expect: &[0x18], put: &[0x1e] },
                        Edit { at: 0x8736, expect: &[0x18], put: &[0x1e] },
                        Edit { at: 0x873c, expect: &[0x14], put: &[0x19] },
                        Edit { at: 0x8742, expect: &[0x14], put: &[0x19] },
                        Edit { at: 0x8748, expect: &[0x10], put: &[0x14] },
                        Edit { at: 0x874e, expect: &[0x1c], put: &[0x20] },
                        Edit { at: 0xbfffe, expect: &[0xff, 0xff], put: &[0xdd, 0xff] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "Fast",
                suggest: None,
                patch: Patch {
                    id: "quick-boots",
                    edits: &[
                        Edit { at: 0x8346, expect: &[0x1c], put: &[0x20] },
                        Edit { at: 0x834c, expect: &[0x18], put: &[0x1e] },
                        Edit { at: 0x8352, expect: &[0x18], put: &[0x1e] },
                        Edit { at: 0x8358, expect: &[0x14], put: &[0x19] },
                        Edit { at: 0x835e, expect: &[0x14], put: &[0x19] },
                        Edit { at: 0x8364, expect: &[0x10], put: &[0x14] },
                        Edit { at: 0x836a, expect: &[0x1c], put: &[0x20] },
                        Edit { at: 0x9fffe, expect: &[0xff, 0xff], put: &[0xdd, 0xff] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "messages",
        label: "Text speed",
        normal: "Normal",
        hint: "Show each page at once. Press a button to continue and choose replies as usual.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Instant",
                suggest: None,
                patch: Patch {
                    id: "quick-text",
                    edits: &[
                        Edit {
                            at: 0x1546,
                            expect: &[0x11, 0xf8, 0x8c, 0xa2, 0x8c, 0xa3],
                            put: &[0x11, 0xfc, 0x00, 0x00, 0x8c, 0xa3],
                        },
                        Edit { at: 0xbfff8, expect: &[0xff, 0xff], put: &[0x8c, 0x9d] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "Instant",
                suggest: None,
                patch: Patch {
                    id: "quick-text",
                    edits: &[
                        Edit {
                            at: 0x1546,
                            expect: &[0x11, 0xf8, 0x8c, 0xd0, 0x8c, 0xd1],
                            put: &[0x11, 0xfc, 0x00, 0x00, 0x8c, 0xd1],
                        },
                        Edit { at: 0x9fff8, expect: &[0xff, 0xff], put: &[0x8c, 0xcb] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
