// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "castlevania-bloodlines",
    title: "Castlevania: Bloodlines",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Strike"),
        ("B", "Jump"),
        ("C", "Throw the special"),
        ("X", "Strong throw"),
        ("Y", "Eric: high leap. John: swing (hold in the air)"),
    ]),
    touch_names: Table(&[("A", "Strike"), ("B", "Jump"), ("C", "Throw"), ("X", "Strong"), ("Y", "Leap")]),
    right_stick: Table(&[("left", "panelPrev"), ("right", "panelNext")]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[("X", &["7"]), ("Y", &["3"]), ("panelNext", &[""])]),
    keys: Table(&[("X", &["KeyF"]), ("Y", &["KeyV"])]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Castlevania: Bloodlines",
        codes: &["T-95076"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "4809CF80CED70E77BC7479BB652A9D9FE22CE7E6",
                version: Some("US (dump)"),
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
        id: "health",
        label: "Health",
        normal: "Normal",
        hint: "Hits cost no health.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "No damage",
                suggest: None,
                patch: Patch {
                    id: "infinite-health",
                    edits: &[
                        Edit { at: 0x11f6e, expect: &[0x92, 0x40], put: &[0x4a, 0x41] },
                        Edit { at: 0xffff0, expect: &[0x00, 0x00], put: &[0x47, 0xff] },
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
        hint: "Losing a life leaves the count as it was.",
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
                        Edit { at: 0x12c60, expect: &[0x83, 0x00], put: &[0x4a, 0x01] },
                        Edit { at: 0xffff2, expect: &[0x00, 0x00], put: &[0x38, 0xff] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "jewels",
        label: "Jewels",
        normal: "Normal",
        hint: "Throwing a sub-weapon costs no jewels.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Infinite",
                suggest: None,
                patch: Patch {
                    id: "infinite-jewels",
                    edits: &[
                        Edit { at: 0x148e2, expect: &[0x89, 0x03], put: &[0x4a, 0x04] },
                        Edit { at: 0x1b7b6, expect: &[0x85, 0x01], put: &[0x4a, 0x02] },
                        Edit { at: 0x177c2, expect: &[0x83, 0x00], put: &[0x4a, 0x01] },
                        Edit { at: 0xffff4, expect: &[0x00, 0x00], put: &[0xb2, 0xfd] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "opening",
        label: "Stage 1 intro",
        normal: "Show",
        hint: "Skip the scene after the first stage map on a new game.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Skip",
                suggest: None,
                patch: Patch {
                    id: "short-opening",
                    edits: &[
                        Edit { at: 0xc3e2, expect: &[0x66, 0x00, 0x00, 0x1e], put: &[0x60, 0x00, 0x00, 0x1e] },
                        Edit { at: 0xffff6, expect: &[0x00, 0x00], put: &[0x06, 0x00] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
