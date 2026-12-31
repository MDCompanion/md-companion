// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "sword-of-vermilion",
    title: "Sword of Vermilion",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Use the readied magic"), ("B", "Cancel"), ("C", "Menu, choose, or swing sword"), ("Start", "Resume a saved game")]),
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
        title: "Sword of Vermilion",
        codes: &["00005502"],
        other_codes: &[],
        size: 0xa0000,
        files: &[
            File {
                sha1: "C18FC75E0C5FA0E98C8664903E978EC4F73EF5D2",
                version: Some("US (Steam, SMD file)"),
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
        label: "Random fights",
        normal: "Normal",
        hint: "Fewer: about a quarter as many fights, and the sure fight after 20 steps comes after 60. None: no random fights; story fights stay.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Fewer",
                suggest: None,
                patch: Patch {
                    id: "fewer-fights",
                    edits: &[
                        Edit {
                            at: 0x1966,
                            expect: &[0x31, 0xfc, 0x00, 0x0f, 0xc6, 0x9c],
                            put: &[0x31, 0xfc, 0x00, 0x3f, 0xc6, 0x9c],
                        },
                        Edit {
                            at: 0x2614,
                            expect: &[0x31, 0xfc, 0x00, 0x1f, 0xc6, 0x9c],
                            put: &[0x31, 0xfc, 0x00, 0x7f, 0xc6, 0x9c],
                        },
                        Edit {
                            at: 0x27ee,
                            expect: &[0x0c, 0x38, 0x00, 0x14, 0xc6, 0x85],
                            put: &[0x0c, 0x38, 0x00, 0x3c, 0xc6, 0x85],
                        },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "none",
                label: "None",
                suggest: None,
                patch: Patch {
                    id: "no-fights",
                    edits: &[
                        Edit { at: 0x3438, expect: &[0x67, 0x04], put: &[0x4e, 0x71] },
                        Edit { at: 0x27f4, expect: &[0x67, 0x08], put: &[0x4e, 0x71] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "caves-lit",
        label: "Caves",
        normal: "Dark",
        hint: "Every cave is lit as if the Lantern were on; no Candle needed.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Always lit",
                suggest: None,
                patch: Patch {
                    id: "caves-lit",
                    edits: &[
                        Edit {
                            at: 0x25f6,
                            expect: &[0x4a, 0x38, 0xc5, 0x60, 0x67, 0x12],
                            put: &[0x11, 0xfc, 0x00, 0x01, 0xc5, 0x60],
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
        hint: "Each enemy beaten gives twice its experience and kims (or only one of them). Bosses and shops stay as they are.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Double",
                suggest: None,
                patch: Patch {
                    id: "double-rewards",
                    edits: &[
                        Edit {
                            at: 0x9ff80,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[
                                0x21, 0xc0, 0xc6, 0x5a, 0x4e, 0xb9, 0x00, 0x01, 0x15, 0x4e, 0x21, 0xc0, 0xc6, 0x5a,
                                0x4e, 0xb9, 0x00, 0x01, 0x15, 0x4e, 0x4e, 0x75,
                            ],
                        },
                        Edit {
                            at: 0x93a4,
                            expect: &[0x21, 0xc0, 0xc6, 0x5a, 0x4e, 0xb9, 0x00, 0x01, 0x15, 0x4e],
                            put: &[0x4e, 0xb9, 0x00, 0x09, 0xff, 0x80, 0x4e, 0x71, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0x93fa,
                            expect: &[0x21, 0xc0, 0xc6, 0x5a, 0x4e, 0xb9, 0x00, 0x01, 0x15, 0x4e],
                            put: &[0x4e, 0xb9, 0x00, 0x09, 0xff, 0x80, 0x4e, 0x71, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0xb51c,
                            expect: &[0x21, 0xc0, 0xc6, 0x5a, 0x4e, 0xb9, 0x00, 0x01, 0x15, 0x4e],
                            put: &[0x4e, 0xb9, 0x00, 0x09, 0xff, 0x80, 0x4e, 0x71, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0x9ffa0,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[
                                0x21, 0xc0, 0xc6, 0x5a, 0x4e, 0xb9, 0x00, 0x01, 0x15, 0x76, 0x21, 0xc0, 0xc6, 0x5a,
                                0x4e, 0xb9, 0x00, 0x01, 0x15, 0x76, 0x4e, 0x75,
                            ],
                        },
                        Edit {
                            at: 0x93b4,
                            expect: &[0x21, 0xc0, 0xc6, 0x5a, 0x4e, 0xb9, 0x00, 0x01, 0x15, 0x76],
                            put: &[0x4e, 0xb9, 0x00, 0x09, 0xff, 0xa0, 0x4e, 0x71, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0x940a,
                            expect: &[0x21, 0xc0, 0xc6, 0x5a, 0x4e, 0xb9, 0x00, 0x01, 0x15, 0x76],
                            put: &[0x4e, 0xb9, 0x00, 0x09, 0xff, 0xa0, 0x4e, 0x71, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0xb52c,
                            expect: &[0x21, 0xc0, 0xc6, 0x5a, 0x4e, 0xb9, 0x00, 0x01, 0x15, 0x76],
                            put: &[0x4e, 0xb9, 0x00, 0x09, 0xff, 0xa0, 0x4e, 0x71, 0x4e, 0x71],
                        },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "exp",
                label: "Double exp",
                suggest: None,
                patch: Patch {
                    id: "double-exp",
                    edits: &[
                        Edit {
                            at: 0x9ff80,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[
                                0x21, 0xc0, 0xc6, 0x5a, 0x4e, 0xb9, 0x00, 0x01, 0x15, 0x4e, 0x21, 0xc0, 0xc6, 0x5a,
                                0x4e, 0xb9, 0x00, 0x01, 0x15, 0x4e, 0x4e, 0x75,
                            ],
                        },
                        Edit {
                            at: 0x93a4,
                            expect: &[0x21, 0xc0, 0xc6, 0x5a, 0x4e, 0xb9, 0x00, 0x01, 0x15, 0x4e],
                            put: &[0x4e, 0xb9, 0x00, 0x09, 0xff, 0x80, 0x4e, 0x71, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0x93fa,
                            expect: &[0x21, 0xc0, 0xc6, 0x5a, 0x4e, 0xb9, 0x00, 0x01, 0x15, 0x4e],
                            put: &[0x4e, 0xb9, 0x00, 0x09, 0xff, 0x80, 0x4e, 0x71, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0xb51c,
                            expect: &[0x21, 0xc0, 0xc6, 0x5a, 0x4e, 0xb9, 0x00, 0x01, 0x15, 0x4e],
                            put: &[0x4e, 0xb9, 0x00, 0x09, 0xff, 0x80, 0x4e, 0x71, 0x4e, 0x71],
                        },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "kims",
                label: "Double kims",
                suggest: None,
                patch: Patch {
                    id: "double-kims",
                    edits: &[
                        Edit {
                            at: 0x9ffa0,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[
                                0x21, 0xc0, 0xc6, 0x5a, 0x4e, 0xb9, 0x00, 0x01, 0x15, 0x76, 0x21, 0xc0, 0xc6, 0x5a,
                                0x4e, 0xb9, 0x00, 0x01, 0x15, 0x76, 0x4e, 0x75,
                            ],
                        },
                        Edit {
                            at: 0x93b4,
                            expect: &[0x21, 0xc0, 0xc6, 0x5a, 0x4e, 0xb9, 0x00, 0x01, 0x15, 0x76],
                            put: &[0x4e, 0xb9, 0x00, 0x09, 0xff, 0xa0, 0x4e, 0x71, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0x940a,
                            expect: &[0x21, 0xc0, 0xc6, 0x5a, 0x4e, 0xb9, 0x00, 0x01, 0x15, 0x76],
                            put: &[0x4e, 0xb9, 0x00, 0x09, 0xff, 0xa0, 0x4e, 0x71, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0xb52c,
                            expect: &[0x21, 0xc0, 0xc6, 0x5a, 0x4e, 0xb9, 0x00, 0x01, 0x15, 0x76],
                            put: &[0x4e, 0xb9, 0x00, 0x09, 0xff, 0xa0, 0x4e, 0x71, 0x4e, 0x71],
                        },
                    ],
                },
                moves: false,
            },
        ],
    },
];
