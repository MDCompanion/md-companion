// SPDX-License-Identifier: GPL-3.0-only
use crate::facts::*;

pub static GAME: Game = Game {
    id: "might-and-magic-2",
    title: "Might and Magic: Gates to Another World",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Roll new character figures"),
        ("B", "Close the menu"),
        ("C", "Open the menu, or choose"),
    ]),
    touch_names: Table(&[]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: Some(Save { start: 0x200001, end: 0x203fff, lane: "odd", battery: true }),
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Might and Magic: Gates to Another World",
        codes: &["T-50166"],
        other_codes: &[],
        size: 0xc0000,
        files: &[
            File {
                sha1: "52E7ADE244D48BC282DB003D87C408E96DCB3D85",
                version: Some("US/Europe revision 01 (dump)"),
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
        id: "free-cartographer",
        label: "Cartographer",
        normal: "Bought",
        hint: "The game's own Auto-Map records every square as if a member had the Cartographer skill.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Free",
                suggest: None,
                patch: Patch {
                    id: "free-cartographer",
                    edits: &[
                        Edit { at: 0x10980, expect: &[0x67, 0x04], put: &[0x4e, 0x71] },
                        Edit { at: 0x10526, expect: &[0x67, 0x04], put: &[0x4e, 0x71] },
                        Edit { at: 0xc0, expect: &[0x00, 0x00, 0x00, 0x00], put: &[0x18, 0x93, 0x18, 0x93] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "no-natural-aging",
        label: "Natural aging",
        normal: "Normal",
        hint: "Members no longer grow a year older every 180 days. Magical aging still counts.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Off",
                suggest: None,
                patch: Patch {
                    id: "no-natural-aging",
                    edits: &[
                        Edit { at: 0x10372, expect: &[0x52, 0x30, 0x00, 0x26], put: &[0x4a, 0x30, 0x00, 0x26] },
                        Edit { at: 0xc4, expect: &[0x00, 0x00, 0x00, 0x00], put: &[0x00, 0x00, 0x08, 0x00] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "faster-messages",
        label: "Message delay",
        normal: "Normal",
        hint: "Messages stay on screen half as long. A running game changes when Delay is next chosen or on restart.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Half",
                suggest: None,
                patch: Patch {
                    id: "faster-messages",
                    edits: &[
                        Edit {
                            at: 0xbfc1a,
                            expect: &[0x2d, 0x3c, 0x4b, 0x5a, 0xb4, 0xfa],
                            put: &[0x16, 0x1e, 0x25, 0x2d, 0x5a, 0x7d],
                        },
                        Edit {
                            at: 0x4744,
                            expect: &[0x3b, 0x7c, 0x00, 0x78, 0xfb, 0x32],
                            put: &[0x3b, 0x7c, 0x00, 0x3c, 0xfb, 0x32],
                        },
                        Edit { at: 0xc8, expect: &[0x00, 0x00, 0x00, 0x00], put: &[0x26, 0x2d, 0x71, 0xd7] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
