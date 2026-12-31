// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "ecco-the-dolphin",
    title: "Ecco the Dolphin",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Sing, or hold to see the map"),
        ("B", "Dash or attack"),
        ("C", "Swim faster"),
        ("Start", "Pause or resume swimming"),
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
        title: "Ecco the Dolphin",
        codes: &["MK-1042"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "2CAD130F3118C189D39FD1D46C5C31A5060CE894",
                version: Some("US/Europe (dump)"),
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
        id: "air",
        label: "Air",
        normal: "Normal",
        hint: "Ecco can stay under water as long as you like. The surface still fills his air.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Infinite",
                suggest: None,
                patch: Patch {
                    id: "air-stays",
                    edits: &[
                        Edit { at: 0x45d9a, expect: &[0x53, 0x6a, 0x00, 0x26], put: &[0x4a, 0x6a, 0x00, 0x26] },
                        Edit { at: 0x49daa, expect: &[0x59, 0x69, 0x00, 0x26], put: &[0x4a, 0x69, 0x00, 0x26] },
                        Edit { at: 0x50414, expect: &[0x53, 0x69, 0x00, 0x26], put: &[0x4a, 0x69, 0x00, 0x26] },
                        Edit { at: 0xffff0, expect: &[0xff, 0xff], put: &[0x20, 0xff] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "health",
        label: "Health",
        normal: "Normal",
        hint: "A hit still lands, but his health refills at once.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "No damage",
                suggest: None,
                patch: Patch {
                    id: "health-full",
                    edits: &[
                        Edit { at: 0x4eb3c, expect: &[0x67, 0x10], put: &[0x4e, 0x71] },
                        Edit {
                            at: 0x4eb42,
                            expect: &[0x35, 0x7c, 0x03, 0x81, 0x00, 0x26],
                            put: &[0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71],
                        },
                        Edit { at: 0xffff2, expect: &[0xff, 0xff], put: &[0x66, 0x6e] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
