// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "comix-zone",
    title: "Comix Zone",
    six_button: true,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Attack"), ("B", "Jump"), ("C", "Block, or your chosen move"), ("X", "Left item"), ("Y", "Middle item"), ("Z", "Right item")]),
    touch_names: Table(&[("X", "X"), ("Y", "Y"), ("Z", "Z")]),
    right_stick: Table(&[("left", "panelPrev"), ("right", "panelNext")]),
    title_buttons: &[],
    buttons_help: Some("The game's own options can change these buttons."),
    pad: Table(&[("X", &["6"]), ("Y", &["3"]), ("Z", &["7"]), ("panelPrev", &[""]), ("panelNext", &[""])]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Comix Zone",
        codes: &["MK-1569", "G-4132"],
        other_codes: &[],
        size: 0x200000,
        files: &[
            File {
                sha1: "E8747EEFDF61172BE9DA8787BA5BE447EC73180F",
                version: Some("US (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "9523CF8E485A3246027F5A02ECBCEE3C5BA690F0",
                version: Some("Europe (dump)"),
                crc32: None,
                region: Some("europe"),
                refused: None,
            },
            File {
                sha1: "44F8C2A102971D0AFCB0D9BD9081CCF51FF830A9",
                version: Some("Japan (dump)"),
                crc32: None,
                region: Some("japan"),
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
        id: "object-damage",
        label: "Damage from breaking objects",
        normal: "Normal",
        hint: "Hitting drums, cages and other solid objects costs half as much health, or none. Enemies, flames and explosions hurt as before.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Half",
                suggest: None,
                patch: Patch {
                    id: "object-damage-half",
                    edits: &[
                        Edit {
                            at: 0x1d0732,
                            expect: &[0x0c, 0x40, 0x01, 0x00, 0x67, 0x10, 0x32, 0x2b],
                            put: &[
                                0x12, 0x2b, 0x00, 0x12, 0xe8, 0x09, 0x53, 0x01, 0x57, 0xc1, 0x44, 0x01, 0x0c, 0x40,
                                0x01, 0x00, 0x66, 0x02, 0x56, 0x01, 0x4a, 0x01, 0x67, 0x10, 0xe2, 0x68, 0x72, 0x20,
                                0xd2, 0x40, 0xb2, 0x78, 0xbf, 0x04, 0x6e, 0x04, 0x91, 0x78, 0xbf, 0x04,
                            ],
                        },
                    ],
                },
                moves: true,
            },
            Choice {
                value: "on",
                label: "Half",
                suggest: None,
                patch: Patch {
                    id: "object-damage-half",
                    edits: &[
                        Edit {
                            at: 0x1d2736,
                            expect: &[0x0c, 0x40, 0x01, 0x00, 0x67, 0x10, 0x32, 0x2b],
                            put: &[
                                0x12, 0x2b, 0x00, 0x12, 0xe8, 0x09, 0x53, 0x01, 0x57, 0xc1, 0x44, 0x01, 0x0c, 0x40,
                                0x01, 0x00, 0x66, 0x02, 0x56, 0x01, 0x4a, 0x01, 0x67, 0x10, 0xe2, 0x68, 0x72, 0x20,
                                0xd2, 0x40, 0xb2, 0x78, 0xbf, 0x04, 0x6e, 0x04, 0x91, 0x78, 0xbf, 0x04,
                            ],
                        },
                    ],
                },
                moves: true,
            },
            Choice {
                value: "on",
                label: "Half",
                suggest: None,
                patch: Patch {
                    id: "object-damage-half",
                    edits: &[
                        Edit {
                            at: 0x1d303e,
                            expect: &[0x0c, 0x40, 0x01, 0x00, 0x67, 0x10, 0x32, 0x2b],
                            put: &[
                                0x12, 0x2b, 0x00, 0x12, 0xe8, 0x09, 0x53, 0x01, 0x57, 0xc1, 0x44, 0x01, 0x0c, 0x40,
                                0x01, 0x00, 0x66, 0x02, 0x56, 0x01, 0x4a, 0x01, 0x67, 0x10, 0xe2, 0x68, 0x72, 0x20,
                                0xd2, 0x40, 0xb2, 0x78, 0xbf, 0x04, 0x6e, 0x04, 0x91, 0x78, 0xbf, 0x04,
                            ],
                        },
                    ],
                },
                moves: true,
            },
            Choice {
                value: "none",
                label: "None",
                suggest: None,
                patch: Patch {
                    id: "object-damage-none",
                    edits: &[
                        Edit {
                            at: 0x1d0732,
                            expect: &[0x0c, 0x40, 0x01, 0x00, 0x67, 0x10, 0x32, 0x2b],
                            put: &[
                                0x12, 0x2b, 0x00, 0x12, 0xe8, 0x09, 0x53, 0x01, 0x67, 0x1e, 0x0c, 0x40, 0x01, 0x00,
                                0x66, 0x18, 0x70, 0x20, 0x72, 0x40, 0xb2, 0x78, 0xbf, 0x04, 0x6e, 0x0e, 0x91, 0x78,
                                0xbf, 0x04, 0x60, 0x08, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71,
                            ],
                        },
                    ],
                },
                moves: true,
            },
            Choice {
                value: "none",
                label: "None",
                suggest: None,
                patch: Patch {
                    id: "object-damage-none",
                    edits: &[
                        Edit {
                            at: 0x1d2736,
                            expect: &[0x0c, 0x40, 0x01, 0x00, 0x67, 0x10, 0x32, 0x2b],
                            put: &[
                                0x12, 0x2b, 0x00, 0x12, 0xe8, 0x09, 0x53, 0x01, 0x67, 0x1e, 0x0c, 0x40, 0x01, 0x00,
                                0x66, 0x18, 0x70, 0x20, 0x72, 0x40, 0xb2, 0x78, 0xbf, 0x04, 0x6e, 0x0e, 0x91, 0x78,
                                0xbf, 0x04, 0x60, 0x08, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71,
                            ],
                        },
                    ],
                },
                moves: true,
            },
            Choice {
                value: "none",
                label: "None",
                suggest: None,
                patch: Patch {
                    id: "object-damage-none",
                    edits: &[
                        Edit {
                            at: 0x1d303e,
                            expect: &[0x0c, 0x40, 0x01, 0x00, 0x67, 0x10, 0x32, 0x2b],
                            put: &[
                                0x12, 0x2b, 0x00, 0x12, 0xe8, 0x09, 0x53, 0x01, 0x67, 0x1e, 0x0c, 0x40, 0x01, 0x00,
                                0x66, 0x18, 0x70, 0x20, 0x72, 0x40, 0xb2, 0x78, 0xbf, 0x04, 0x6e, 0x0e, 0x91, 0x78,
                                0xbf, 0x04, 0x60, 0x08, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71,
                            ],
                        },
                    ],
                },
                moves: true,
            },
        ],
    },
    Tweak {
        id: "continues",
        label: "Continues",
        normal: "Normal",
        hint: "Start a new game with 3 continues. More are earned as before.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "More",
                suggest: None,
                patch: Patch {
                    id: "more-continues",
                    edits: &[
                        Edit {
                            at: 0x1e470c,
                            expect: &[0x31, 0xc0, 0xbf, 0x06, 0x10, 0x38, 0xbf, 0xd0],
                            put: &[0x4e, 0xb9, 0x00, 0x1f, 0xff, 0xe0, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0x1fffe0,
                            expect: &[0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff],
                            put: &[0x31, 0xfc, 0x03, 0x00, 0xbf, 0x06, 0x10, 0x38, 0xbf, 0xd0, 0x4e, 0x75],
                        },
                    ],
                },
                moves: true,
            },
            Choice {
                value: "on",
                label: "More",
                suggest: None,
                patch: Patch {
                    id: "more-continues",
                    edits: &[
                        Edit {
                            at: 0x1e82c2,
                            expect: &[0x31, 0xc0, 0xbf, 0x06, 0x10, 0x38, 0xbf, 0xd1],
                            put: &[0x4e, 0xb9, 0x00, 0x1f, 0xff, 0xe0, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0x1fffe0,
                            expect: &[0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff],
                            put: &[0x31, 0xfc, 0x03, 0x00, 0xbf, 0x06, 0x10, 0x38, 0xbf, 0xd1, 0x4e, 0x75],
                        },
                    ],
                },
                moves: true,
            },
            Choice {
                value: "on",
                label: "More",
                suggest: None,
                patch: Patch {
                    id: "more-continues",
                    edits: &[
                        Edit {
                            at: 0x1e81c0,
                            expect: &[0x31, 0xc0, 0xbf, 0x06, 0x10, 0x38, 0xbf, 0xd1],
                            put: &[0x4e, 0xb9, 0x00, 0x1f, 0xff, 0xe0, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0x1fffe0,
                            expect: &[0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff],
                            put: &[0x31, 0xfc, 0x03, 0x00, 0xbf, 0x06, 0x10, 0x38, 0xbf, 0xd1, 0x4e, 0x75],
                        },
                    ],
                },
                moves: true,
            },
        ],
    },
];
