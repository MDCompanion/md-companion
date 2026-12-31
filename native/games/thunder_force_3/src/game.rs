// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "thunder-force-3",
    title: "Thunder Force III",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Change speed"), ("B", "Fire"), ("C", "Change weapon"), ("Start", "Pause")]),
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
        title: "Thunder Force III",
        codes: &["T-18033"],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "9EADEE76EB0509D5A0F16372FC9EAC7A883E5F2D",
                version: Some("Japan/US (dump)"),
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
        id: "lives",
        label: "Starting lives",
        normal: "4",
        hint: "Start a new game with nine lives instead of four.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "9",
                suggest: None,
                patch: Patch {
                    id: "nine-lives",
                    edits: &[
                        Edit {
                            at: 0x4fc,
                            expect: &[0x31, 0xfc, 0x00, 0x04, 0xf2, 0xb4],
                            put: &[0x31, 0xfc, 0x00, 0x09, 0xf2, 0xb4],
                        },
                        Edit { at: 0x7fff0, expect: &[0x00, 0x00], put: &[0xff, 0xfb] },
                    ],
                },
                moves: true,
            },
        ],
    },
    Tweak {
        id: "keep-weapons",
        label: "Keep weapons after a death",
        normal: "Lost on death",
        hint: "Keep collected weapons and your selected weapon when losing a life.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Kept",
                suggest: None,
                patch: Patch {
                    id: "keep-weapons",
                    edits: &[
                        Edit {
                            at: 0x41ce,
                            expect: &[0x01, 0xb8, 0xf2, 0xbd, 0x42, 0x78, 0xf2, 0xba],
                            put: &[0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0x41dc,
                            expect: &[0x42, 0x78, 0xf2, 0xbc, 0x42, 0x78, 0xf2, 0xba],
                            put: &[0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71],
                        },
                        Edit { at: 0x7fff2, expect: &[0x00, 0x00], put: &[0x20, 0x85] },
                    ],
                },
                moves: true,
            },
        ],
    },
    Tweak {
        id: "extra-lives",
        label: "Extra lives",
        normal: "20k, 50k, 100k…",
        hint: "Award extra lives at 10,000 points and at each multiple of 25,000.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "10k, 25k, 50k…",
                suggest: None,
                patch: Patch {
                    id: "extra-lives",
                    edits: &[
                        Edit {
                            at: 0x502,
                            expect: &[0x21, 0xfc, 0x00, 0x00, 0x07, 0xd0, 0xf2, 0xb6],
                            put: &[0x21, 0xfc, 0x00, 0x00, 0x03, 0xe8, 0xf2, 0xb6],
                        },
                        Edit {
                            at: 0x984,
                            expect: &[0x0c, 0xb8, 0x00, 0x00, 0x07, 0xd0, 0xf2, 0xb6],
                            put: &[0x0c, 0xb8, 0x00, 0x00, 0x03, 0xe8, 0xf2, 0xb6],
                        },
                        Edit {
                            at: 0x98e,
                            expect: &[0x23, 0xfc, 0x00, 0x00, 0x13, 0x88, 0x00, 0xff, 0xf2, 0xb6],
                            put: &[0x23, 0xfc, 0x00, 0x00, 0x09, 0xc4, 0x00, 0xff, 0xf2, 0xb6],
                        },
                        Edit {
                            at: 0x99e,
                            expect: &[0x06, 0xb8, 0x00, 0x00, 0x13, 0x88, 0xf2, 0xb6],
                            put: &[0x06, 0xb8, 0x00, 0x00, 0x09, 0xc4, 0xf2, 0xb6],
                        },
                        Edit { at: 0x7fff4, expect: &[0x00, 0x00], put: &[0x1b, 0x58] },
                    ],
                },
                moves: true,
            },
        ],
    },
];
