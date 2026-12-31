// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "toejam-and-earl",
    title: "ToeJam & Earl",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Use the chosen present"),
        ("B", "Open or close the presents"),
        ("C", "Open or close the map"),
        ("Start", "Pause"),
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
        title: "ToeJam & Earl",
        codes: &[],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "7F82D8B57FFF88BDCA5D8AFF85B01E231DC1239A",
                version: Some("US revision 00 (dump)"),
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
        label: "Walking",
        normal: "Normal",
        hint: "Both players walk faster on foot.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Faster",
                suggest: None,
                patch: Patch {
                    id: "walk-faster",
                    edits: &[
                        Edit { at: 0xf006, expect: &[0x3a, 0x3c, 0x01, 0x40], put: &[0x3a, 0x3c, 0x01, 0xe0] },
                        Edit { at: 0xf00a, expect: &[0x3c, 0x3c, 0x00, 0xf0], put: &[0x3c, 0x3c, 0x01, 0x68] },
                        Edit { at: 0xffff0, expect: &[0xff, 0xff], put: &[0xfe, 0xe7] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "present-duration",
        label: "Present duration",
        normal: "Normal",
        hint: "Timed presents (sneakers, wings, skates, tubes and packs) last twice as long for both players.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Twice as long",
                suggest: None,
                patch: Patch {
                    id: "longer-presents",
                    edits: &[
                        Edit {
                            at: 0x17302,
                            expect: &[0x37, 0xbc, 0x03, 0xe8, 0x08, 0x00],
                            put: &[0x37, 0xbc, 0x07, 0xd0, 0x08, 0x00],
                        },
                        Edit {
                            at: 0x173cc,
                            expect: &[0x37, 0xbc, 0x02, 0xee, 0x08, 0x00],
                            put: &[0x37, 0xbc, 0x05, 0xdc, 0x08, 0x00],
                        },
                        Edit { at: 0xffff2, expect: &[0xff, 0xff], put: &[0xf9, 0x29] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "lives",
        label: "Starting lives",
        normal: "3",
        hint: "Each active player starts a new game with five lives instead of three.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "5",
                suggest: None,
                patch: Patch {
                    id: "five-lives",
                    edits: &[
                        Edit { at: 0xbb92, expect: &[0x10, 0xbc, 0x00, 0x03], put: &[0x10, 0xbc, 0x00, 0x05] },
                        Edit {
                            at: 0xbbb4,
                            expect: &[0x11, 0x7c, 0x00, 0x03, 0x00, 0x01],
                            put: &[0x11, 0x7c, 0x00, 0x05, 0x00, 0x01],
                        },
                        Edit { at: 0xffff4, expect: &[0xff, 0xff], put: &[0xff, 0xfb] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
