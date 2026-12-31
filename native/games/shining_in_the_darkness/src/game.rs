// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "shining-in-the-darkness",
    title: "Shining in the Darkness",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Open windows or confirm"),
        ("B", "Back out"),
        ("C", "Open windows or confirm"),
        ("Start", "Begin the game"),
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
        title: "Shining in the Darkness",
        codes: &["MK-1310"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "4E10C90199D6EDD2030A4BA1C42C7C166BF309EC",
                version: Some("US/Europe (Steam, dump)"),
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
        id: "encounters",
        label: "Random battles",
        normal: "Normal",
        hint: "Off: no random battles in the labyrinth or caves; story battles still happen. Two thirds, Half and A third keep about that share of them.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Off",
                suggest: None,
                patch: Patch {
                    id: "no-random-battles",
                    edits: &[Edit { at: 0x5d3a, expect: &[0x62, 0x02, 0x4e, 0x75], put: &[0x60, 0x02, 0x4e, 0x75] }],
                },
                moves: false,
            },
            Choice {
                value: "two-thirds",
                label: "Two thirds",
                suggest: Some(Suggest { rule: "rewards", value: "x1.5" }),
                patch: Patch {
                    id: "two-thirds-random-battles",
                    edits: &[Edit { at: 0x5d45, expect: &[0x0f, 0x19, 0x26], put: &[0x0a, 0x11, 0x19] }],
                },
                moves: false,
            },
            Choice {
                value: "half",
                label: "Half",
                suggest: Some(Suggest { rule: "rewards", value: "on" }),
                patch: Patch {
                    id: "half-random-battles",
                    edits: &[Edit { at: 0x5d45, expect: &[0x0f, 0x19, 0x26], put: &[0x08, 0x0d, 0x13] }],
                },
                moves: false,
            },
            Choice {
                value: "third",
                label: "A third",
                suggest: Some(Suggest { rule: "rewards", value: "x3" }),
                patch: Patch {
                    id: "third-random-battles",
                    edits: &[Edit { at: 0x5d45, expect: &[0x0f, 0x19, 0x26], put: &[0x05, 0x08, 0x0d] }],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "rewards",
        label: "Battle rewards",
        normal: "Normal",
        hint: "Multiplies the experience and gold from won battles, as shown. Shops, chests and story gold are unchanged.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "x2",
                suggest: None,
                patch: Patch {
                    id: "battle-rewards-x2",
                    edits: &[
                        Edit {
                            at: 0x24e00,
                            expect: &[0x23, 0xf9, 0x00, 0xff, 0x3e, 0x04, 0x00, 0xff, 0x3a, 0x54],
                            put: &[0x4e, 0xb9, 0x00, 0x0f, 0xff, 0x40, 0x4e, 0x71, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0xfff40,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[
                                0x48, 0xe7, 0xc0, 0x00, 0x20, 0x39, 0x00, 0xff, 0x3e, 0x04, 0xd0, 0x80, 0x23, 0xc0,
                                0x00, 0xff, 0x3e, 0x04, 0x20, 0x39, 0x00, 0xff, 0x3e, 0x00, 0xd0, 0x80, 0x23, 0xc0,
                                0x00, 0xff, 0x3e, 0x00, 0x4c, 0xdf, 0x00, 0x03, 0x23, 0xf9, 0x00, 0xff, 0x3e, 0x04,
                                0x00, 0xff, 0x3a, 0x54, 0x4e, 0x75,
                            ],
                        },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "x1.5",
                label: "x1.5",
                suggest: None,
                patch: Patch {
                    id: "battle-rewards-x1.5",
                    edits: &[
                        Edit {
                            at: 0x24e00,
                            expect: &[0x23, 0xf9, 0x00, 0xff, 0x3e, 0x04, 0x00, 0xff, 0x3a, 0x54],
                            put: &[0x4e, 0xb9, 0x00, 0x0f, 0xff, 0x40, 0x4e, 0x71, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0xfff40,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[
                                0x48, 0xe7, 0xc0, 0x00, 0x20, 0x39, 0x00, 0xff, 0x3e, 0x04, 0x22, 0x00, 0xe2, 0x89,
                                0xd0, 0x81, 0x23, 0xc0, 0x00, 0xff, 0x3e, 0x04, 0x20, 0x39, 0x00, 0xff, 0x3e, 0x00,
                                0x22, 0x00, 0xe2, 0x89, 0xd0, 0x81, 0x23, 0xc0, 0x00, 0xff, 0x3e, 0x00, 0x4c, 0xdf,
                                0x00, 0x03, 0x23, 0xf9, 0x00, 0xff, 0x3e, 0x04, 0x00, 0xff, 0x3a, 0x54, 0x4e, 0x75,
                            ],
                        },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "x3",
                label: "x3",
                suggest: None,
                patch: Patch {
                    id: "battle-rewards-x3",
                    edits: &[
                        Edit {
                            at: 0x24e00,
                            expect: &[0x23, 0xf9, 0x00, 0xff, 0x3e, 0x04, 0x00, 0xff, 0x3a, 0x54],
                            put: &[0x4e, 0xb9, 0x00, 0x0f, 0xff, 0x40, 0x4e, 0x71, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0xfff40,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[
                                0x48, 0xe7, 0xc0, 0x00, 0x20, 0x39, 0x00, 0xff, 0x3e, 0x04, 0x22, 0x00, 0xd0, 0x80,
                                0xd0, 0x81, 0x23, 0xc0, 0x00, 0xff, 0x3e, 0x04, 0x20, 0x39, 0x00, 0xff, 0x3e, 0x00,
                                0x22, 0x00, 0xd0, 0x80, 0xd0, 0x81, 0x23, 0xc0, 0x00, 0xff, 0x3e, 0x00, 0x4c, 0xdf,
                                0x00, 0x03, 0x23, 0xf9, 0x00, 0xff, 0x3e, 0x04, 0x00, 0xff, 0x3a, 0x54, 0x4e, 0x75,
                            ],
                        },
                    ],
                },
                moves: false,
            },
        ],
    },
];
