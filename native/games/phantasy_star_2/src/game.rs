// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "phantasy-star-2",
    title: "Phantasy Star II",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Talk or inspect"),
        ("B", "Cancel"),
        ("C", "Open the menu or confirm"),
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
        title: "Phantasy Star II",
        codes: &["00005501"],
        other_codes: &[],
        size: 0xc0000,
        files: &[
            File {
                sha1: "0711080E968490A6B8C5FAFBB9DB3E62BA597231",
                version: Some("US/Europe, revision 02"),
                crc32: None,
                region: None,
                refused: None,
            },
        ],
        builds: &[
            Build {
                core: "FBBD0295C926560E1A28E10F88BB2A0E8CA7F298",
                size: 0xc0000,
                name: "US/Europe, revision 02",
                layout: "same",
                extras: None,
            },
            Build {
                core: "349E6E6636AE059F41425B4082EFC9D6E1E8F786",
                size: 0xc0000,
                name: "US/Europe, revision 01",
                layout: "same",
                extras: None,
            },
            Build {
                core: "AF9C07B3C4091BD6E0631A404A7E3EEB77DE8ACE",
                size: 0xc0000,
                name: "Brazil, revision 01",
                layout: "same",
                extras: None,
            },
            Build {
                core: "4747E457FEEA9BD5468D8475ED0EAAA8A1F78B29",
                size: 0xc0000,
                name: "Japan",
                layout: "other",
                extras: None,
            },
        ],
        layout_of: Some("US/Europe, revision 02"),
        layout_samples: &[
            Sample { at: 0x206, hex: "103900a100010200000f670a" },
            Sample { at: 0x5c6a, hex: "4e73704013c000a1000913c000a1000b" },
            Sample { at: 0x5a90, hex: "48e7fffe4a38f62a676c303900c00004" },
            Sample { at: 0x38fc, hex: "317c000f0028" },
            Sample { at: 0x397a, hex: "31fcfffff724" },
            Sample { at: 0x3990, hex: "31fc0001f724" },
            Sample { at: 0x39ae, hex: "31fcfffff726" },
            Sample { at: 0x39c4, hex: "31fc0001f726" },
            Sample { at: 0x3b30, hex: "928845f8dd00" },
            Sample { at: 0x117de, hex: "642631fc0000cb0c" },
            Sample { at: 0xf2ca, hex: "528021c0de6a" },
            Sample { at: 0xf30e, hex: "2038cb34d1b8c620" },
        ],
        runs: "runs",
        needs: None,
    },
];
pub static TWEAKS: &[Tweak] = &[
    Tweak {
        id: "walking",
        label: "Walking speed",
        normal: "Normal",
        hint: "Fast: the party walks twice as fast. Scenes, text and battles keep their speed.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Fast",
                suggest: None,
                patch: Patch {
                    id: "walking-fast",
                    edits: &[
                        Edit {
                            at: 0x38fc,
                            expect: &[0x31, 0x7c, 0x00, 0x0f, 0x00, 0x28],
                            put: &[0x4e, 0xb9, 0x00, 0x0b, 0xf6, 0xd8],
                        },
                        Edit {
                            at: 0x397a,
                            expect: &[0x31, 0xfc, 0xff, 0xff, 0xf7, 0x24],
                            put: &[0x31, 0xe8, 0x00, 0x18, 0xf7, 0x24],
                        },
                        Edit {
                            at: 0x3990,
                            expect: &[0x31, 0xfc, 0x00, 0x01, 0xf7, 0x24],
                            put: &[0x31, 0xe8, 0x00, 0x18, 0xf7, 0x24],
                        },
                        Edit {
                            at: 0x39ae,
                            expect: &[0x31, 0xfc, 0xff, 0xff, 0xf7, 0x26],
                            put: &[0x31, 0xe8, 0x00, 0x14, 0xf7, 0x26],
                        },
                        Edit {
                            at: 0x39c4,
                            expect: &[0x31, 0xfc, 0x00, 0x01, 0xf7, 0x26],
                            put: &[0x31, 0xe8, 0x00, 0x14, 0xf7, 0x26],
                        },
                        Edit {
                            at: 0x3b30,
                            expect: &[0x92, 0x88, 0x45, 0xf8, 0xdd, 0x00],
                            put: &[0x4e, 0xb9, 0x00, 0x0b, 0xf6, 0xfa],
                        },
                        Edit {
                            at: 0xbf6d8,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[
                                0x4a, 0x78, 0xf7, 0x50, 0x66, 0x14, 0x30, 0x28, 0x00, 0x14, 0xd1, 0x68, 0x00, 0x14,
                                0x30, 0x28, 0x00, 0x18, 0xd1, 0x68, 0x00, 0x18, 0x70, 0x07, 0x60, 0x02, 0x70, 0x0f,
                                0x31, 0x40, 0x00, 0x28, 0x4e, 0x75,
                            ],
                        },
                        Edit {
                            at: 0xbf6fa,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff,
                            ],
                            put: &[
                                0x92, 0x88, 0x4a, 0x78, 0xf7, 0x50, 0x66, 0x02, 0xe2, 0x81, 0x45, 0xf8, 0xdd, 0x00,
                                0x4e, 0x75,
                            ],
                        },
                        Edit { at: 0xbf70a, expect: &[0xff, 0xff], put: &[0x62, 0x2e] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "Fast",
                suggest: None,
                patch: Patch {
                    id: "walking-fast",
                    edits: &[
                        Edit {
                            at: 0x38fc,
                            expect: &[0x31, 0x7c, 0x00, 0x0f, 0x00, 0x28],
                            put: &[0x4e, 0xb9, 0x00, 0x0b, 0xff, 0x80],
                        },
                        Edit {
                            at: 0x397a,
                            expect: &[0x31, 0xfc, 0xff, 0xff, 0xf7, 0x24],
                            put: &[0x31, 0xe8, 0x00, 0x18, 0xf7, 0x24],
                        },
                        Edit {
                            at: 0x3990,
                            expect: &[0x31, 0xfc, 0x00, 0x01, 0xf7, 0x24],
                            put: &[0x31, 0xe8, 0x00, 0x18, 0xf7, 0x24],
                        },
                        Edit {
                            at: 0x39ae,
                            expect: &[0x31, 0xfc, 0xff, 0xff, 0xf7, 0x26],
                            put: &[0x31, 0xe8, 0x00, 0x14, 0xf7, 0x26],
                        },
                        Edit {
                            at: 0x39c4,
                            expect: &[0x31, 0xfc, 0x00, 0x01, 0xf7, 0x26],
                            put: &[0x31, 0xe8, 0x00, 0x14, 0xf7, 0x26],
                        },
                        Edit {
                            at: 0x3b30,
                            expect: &[0x92, 0x88, 0x45, 0xf8, 0xdd, 0x00],
                            put: &[0x4e, 0xb9, 0x00, 0x0b, 0xff, 0xa2],
                        },
                        Edit {
                            at: 0xbff80,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[
                                0x4a, 0x78, 0xf7, 0x50, 0x66, 0x14, 0x30, 0x28, 0x00, 0x14, 0xd1, 0x68, 0x00, 0x14,
                                0x30, 0x28, 0x00, 0x18, 0xd1, 0x68, 0x00, 0x18, 0x70, 0x07, 0x60, 0x02, 0x70, 0x0f,
                                0x31, 0x40, 0x00, 0x28, 0x4e, 0x75,
                            ],
                        },
                        Edit {
                            at: 0xbffa2,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff,
                            ],
                            put: &[
                                0x92, 0x88, 0x4a, 0x78, 0xf7, 0x50, 0x66, 0x02, 0xe2, 0x81, 0x45, 0xf8, 0xdd, 0x00,
                                0x4e, 0x75,
                            ],
                        },
                        Edit { at: 0xbffb2, expect: &[0xff, 0xff], put: &[0x50, 0xde] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "encounters",
        label: "Random encounters",
        normal: "Normal",
        hint: "Off: no random battles while walking; set battles still happen. Two thirds, Half and A third keep about that share of them.",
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
                    edits: &[
                        Edit {
                            at: 0x117de,
                            expect: &[0x64, 0x26, 0x31, 0xfc, 0x00, 0x00, 0xcb, 0x0c],
                            put: &[0x60, 0x26, 0x31, 0xfc, 0x04, 0x00, 0xcb, 0x0c],
                        },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "two-thirds",
                label: "Two thirds",
                suggest: Some(Suggest { rule: "rewards", value: "x1.5" }),
                patch: Patch {
                    id: "two-thirds-random-battles",
                    edits: &[
                        Edit {
                            at: 0x117da,
                            expect: &[0xe6, 0x49, 0xb0, 0x41, 0x64, 0x26],
                            put: &[0x4e, 0xb9, 0x00, 0x0b, 0xf7, 0x30],
                        },
                        Edit {
                            at: 0xbf730,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[
                                0xe6, 0x49, 0x02, 0x81, 0x00, 0x00, 0xff, 0xff, 0x2f, 0x02, 0x74, 0x02, 0xc2, 0xc2,
                                0x74, 0x03, 0x82, 0xc2, 0x48, 0x41, 0x42, 0x41, 0x48, 0x41, 0x24, 0x1f, 0xb0, 0x41,
                                0x64, 0x02, 0x4e, 0x75, 0x58, 0x8f, 0x4e, 0xf9, 0x00, 0x01, 0x18, 0x06, 0x56, 0x2a,
                            ],
                        },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "two-thirds",
                label: "Two thirds",
                suggest: Some(Suggest { rule: "rewards", value: "x1.5" }),
                patch: Patch {
                    id: "two-thirds-random-battles",
                    edits: &[
                        Edit {
                            at: 0x117da,
                            expect: &[0xe6, 0x49, 0xb0, 0x41, 0x64, 0x26],
                            put: &[0x4e, 0xb9, 0x00, 0x0b, 0xff, 0xd6],
                        },
                        Edit {
                            at: 0xbffd6,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[
                                0xe6, 0x49, 0x02, 0x81, 0x00, 0x00, 0xff, 0xff, 0x2f, 0x02, 0x74, 0x02, 0xc2, 0xc2,
                                0x74, 0x03, 0x82, 0xc2, 0x48, 0x41, 0x42, 0x41, 0x48, 0x41, 0x24, 0x1f, 0xb0, 0x41,
                                0x64, 0x02, 0x4e, 0x75, 0x58, 0x8f, 0x4e, 0xf9, 0x00, 0x01, 0x18, 0x06, 0x4d, 0x84,
                            ],
                        },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "half",
                label: "Half",
                suggest: Some(Suggest { rule: "rewards", value: "on" }),
                patch: Patch {
                    id: "half-random-battles",
                    edits: &[
                        Edit { at: 0x117da, expect: &[0xe6, 0x49], put: &[0xe8, 0x49] },
                        Edit { at: 0xbf72c, expect: &[0xff, 0xff], put: &[0xfd, 0xff] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "half",
                label: "Half",
                suggest: Some(Suggest { rule: "rewards", value: "on" }),
                patch: Patch {
                    id: "half-random-battles",
                    edits: &[
                        Edit { at: 0x117da, expect: &[0xe6, 0x49], put: &[0xe8, 0x49] },
                        Edit { at: 0xbffd4, expect: &[0xff, 0xff], put: &[0xfd, 0xff] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "third",
                label: "A third",
                suggest: Some(Suggest { rule: "rewards", value: "x3" }),
                patch: Patch {
                    id: "third-random-battles",
                    edits: &[
                        Edit {
                            at: 0x117da,
                            expect: &[0xe6, 0x49, 0xb0, 0x41, 0x64, 0x26],
                            put: &[0x4e, 0xb9, 0x00, 0x0b, 0xf7, 0x30],
                        },
                        Edit {
                            at: 0xbf730,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[
                                0xe6, 0x49, 0x02, 0x81, 0x00, 0x00, 0xff, 0xff, 0x2f, 0x02, 0x74, 0x03, 0x82, 0xc2,
                                0x48, 0x41, 0x42, 0x41, 0x48, 0x41, 0x24, 0x1f, 0xb0, 0x41, 0x64, 0x02, 0x4e, 0x75,
                                0x58, 0x8f, 0x4e, 0xf9, 0x00, 0x01, 0x18, 0x06, 0x8c, 0xf0,
                            ],
                        },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "third",
                label: "A third",
                suggest: Some(Suggest { rule: "rewards", value: "x3" }),
                patch: Patch {
                    id: "third-random-battles",
                    edits: &[
                        Edit {
                            at: 0x117da,
                            expect: &[0xe6, 0x49, 0xb0, 0x41, 0x64, 0x26],
                            put: &[0x4e, 0xb9, 0x00, 0x0b, 0xff, 0xd6],
                        },
                        Edit {
                            at: 0xbffd6,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[
                                0xe6, 0x49, 0x02, 0x81, 0x00, 0x00, 0xff, 0xff, 0x2f, 0x02, 0x74, 0x03, 0x82, 0xc2,
                                0x48, 0x41, 0x42, 0x41, 0x48, 0x41, 0x24, 0x1f, 0xb0, 0x41, 0x64, 0x02, 0x4e, 0x75,
                                0x58, 0x8f, 0x4e, 0xf9, 0x00, 0x01, 0x18, 0x06, 0x84, 0x4a,
                            ],
                        },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "rewards",
        label: "Battle rewards",
        normal: "Normal",
        hint: "Multiplies the experience and meseta from battles, as shown. Bosses are unchanged.",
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
                            at: 0xf2ca,
                            expect: &[0x52, 0x80, 0x21, 0xc0, 0xde, 0x6a],
                            put: &[0x4e, 0xb9, 0x00, 0x0b, 0xf7, 0x0c],
                        },
                        Edit {
                            at: 0xf30e,
                            expect: &[0x20, 0x38, 0xcb, 0x34, 0xd1, 0xb8, 0xc6, 0x20],
                            put: &[0x4e, 0xb9, 0x00, 0x0b, 0xf7, 0x1a, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0xbf70c,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[0x52, 0x80, 0xd0, 0x80, 0x21, 0xc0, 0xde, 0x6a, 0x4e, 0x75, 0x4e, 0x71, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0xbf71a,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff,
                            ],
                            put: &[
                                0x20, 0x38, 0xcb, 0x34, 0xd0, 0x80, 0xd1, 0xb8, 0xc6, 0x20, 0x4e, 0x75, 0x4e, 0x71,
                                0x4e, 0x71,
                            ],
                        },
                        Edit { at: 0xbf72a, expect: &[0xff, 0xff], put: &[0xae, 0x23] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "on",
                label: "x2",
                suggest: None,
                patch: Patch {
                    id: "battle-rewards-x2",
                    edits: &[
                        Edit {
                            at: 0xf2ca,
                            expect: &[0x52, 0x80, 0x21, 0xc0, 0xde, 0x6a],
                            put: &[0x4e, 0xb9, 0x00, 0x0b, 0xff, 0xb4],
                        },
                        Edit {
                            at: 0xf30e,
                            expect: &[0x20, 0x38, 0xcb, 0x34, 0xd1, 0xb8, 0xc6, 0x20],
                            put: &[0x4e, 0xb9, 0x00, 0x0b, 0xff, 0xc2, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0xbffb4,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[0x52, 0x80, 0xd0, 0x80, 0x21, 0xc0, 0xde, 0x6a, 0x4e, 0x75, 0x4e, 0x71, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0xbffc2,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff,
                            ],
                            put: &[
                                0x20, 0x38, 0xcb, 0x34, 0xd0, 0x80, 0xd1, 0xb8, 0xc6, 0x20, 0x4e, 0x75, 0x4e, 0x71,
                                0x4e, 0x71,
                            ],
                        },
                        Edit { at: 0xbffd2, expect: &[0xff, 0xff], put: &[0x9c, 0xd3] },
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
                            at: 0xf2ca,
                            expect: &[0x52, 0x80, 0x21, 0xc0, 0xde, 0x6a],
                            put: &[0x4e, 0xb9, 0x00, 0x0b, 0xf7, 0x0c],
                        },
                        Edit {
                            at: 0xf30e,
                            expect: &[0x20, 0x38, 0xcb, 0x34, 0xd1, 0xb8, 0xc6, 0x20],
                            put: &[0x4e, 0xb9, 0x00, 0x0b, 0xf7, 0x1a, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0xbf70c,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[0x52, 0x80, 0x2f, 0x00, 0xe2, 0x80, 0xd0, 0x9f, 0x21, 0xc0, 0xde, 0x6a, 0x4e, 0x75],
                        },
                        Edit {
                            at: 0xbf71a,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff,
                            ],
                            put: &[
                                0x20, 0x38, 0xcb, 0x34, 0x2f, 0x00, 0xe2, 0x80, 0xd0, 0x9f, 0xd1, 0xb8, 0xc6, 0x20,
                                0x4e, 0x75,
                            ],
                        },
                        Edit { at: 0xbf72a, expect: &[0xff, 0xff], put: &[0xc4, 0xa9] },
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
                            at: 0xf2ca,
                            expect: &[0x52, 0x80, 0x21, 0xc0, 0xde, 0x6a],
                            put: &[0x4e, 0xb9, 0x00, 0x0b, 0xff, 0xb4],
                        },
                        Edit {
                            at: 0xf30e,
                            expect: &[0x20, 0x38, 0xcb, 0x34, 0xd1, 0xb8, 0xc6, 0x20],
                            put: &[0x4e, 0xb9, 0x00, 0x0b, 0xff, 0xc2, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0xbffb4,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[0x52, 0x80, 0x2f, 0x00, 0xe2, 0x80, 0xd0, 0x9f, 0x21, 0xc0, 0xde, 0x6a, 0x4e, 0x75],
                        },
                        Edit {
                            at: 0xbffc2,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff,
                            ],
                            put: &[
                                0x20, 0x38, 0xcb, 0x34, 0x2f, 0x00, 0xe2, 0x80, 0xd0, 0x9f, 0xd1, 0xb8, 0xc6, 0x20,
                                0x4e, 0x75,
                            ],
                        },
                        Edit { at: 0xbffd2, expect: &[0xff, 0xff], put: &[0xb3, 0x59] },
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
                            at: 0xf2ca,
                            expect: &[0x52, 0x80, 0x21, 0xc0, 0xde, 0x6a],
                            put: &[0x4e, 0xb9, 0x00, 0x0b, 0xf7, 0x0c],
                        },
                        Edit {
                            at: 0xf30e,
                            expect: &[0x20, 0x38, 0xcb, 0x34, 0xd1, 0xb8, 0xc6, 0x20],
                            put: &[0x4e, 0xb9, 0x00, 0x0b, 0xf7, 0x1a, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0xbf70c,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[0x52, 0x80, 0x2f, 0x00, 0xd0, 0x80, 0xd0, 0x9f, 0x21, 0xc0, 0xde, 0x6a, 0x4e, 0x75],
                        },
                        Edit {
                            at: 0xbf71a,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff,
                            ],
                            put: &[
                                0x20, 0x38, 0xcb, 0x34, 0x2f, 0x00, 0xd0, 0x80, 0xd0, 0x9f, 0xd1, 0xb8, 0xc6, 0x20,
                                0x4e, 0x75,
                            ],
                        },
                        Edit { at: 0xbf72a, expect: &[0xff, 0xff], put: &[0xe8, 0xa9] },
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
                            at: 0xf2ca,
                            expect: &[0x52, 0x80, 0x21, 0xc0, 0xde, 0x6a],
                            put: &[0x4e, 0xb9, 0x00, 0x0b, 0xff, 0xb4],
                        },
                        Edit {
                            at: 0xf30e,
                            expect: &[0x20, 0x38, 0xcb, 0x34, 0xd1, 0xb8, 0xc6, 0x20],
                            put: &[0x4e, 0xb9, 0x00, 0x0b, 0xff, 0xc2, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0xbffb4,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[0x52, 0x80, 0x2f, 0x00, 0xd0, 0x80, 0xd0, 0x9f, 0x21, 0xc0, 0xde, 0x6a, 0x4e, 0x75],
                        },
                        Edit {
                            at: 0xbffc2,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff,
                            ],
                            put: &[
                                0x20, 0x38, 0xcb, 0x34, 0x2f, 0x00, 0xd0, 0x80, 0xd0, 0x9f, 0xd1, 0xb8, 0xc6, 0x20,
                                0x4e, 0x75,
                            ],
                        },
                        Edit { at: 0xbffd2, expect: &[0xff, 0xff], put: &[0xd7, 0x59] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
