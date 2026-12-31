// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "ecco-tides-of-time",
    title: "Ecco: The Tides of Time",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Sing, hold for the map"),
        ("B", "Charge and eat"),
        ("C", "Swim faster"),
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
        title: "Ecco: The Tides of Time",
        codes: &["MK-1553"],
        other_codes: &[],
        size: 0x200000,
        files: &[
            File {
                sha1: "82EC466A81B95942AD849C5E2F88781BEF28ACC8",
                version: Some("US (Steam)"),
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
        id: "swim",
        label: "Swimming",
        normal: "Normal",
        hint: "Ecco cruises faster while you swim. Dashes are unchanged.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Faster",
                suggest: None,
                patch: Patch {
                    id: "swim-faster",
                    edits: &[
                        Edit { at: 0x841a8, expect: &[0x0c, 0x44, 0x0f, 0x00], put: &[0x0c, 0x44, 0x16, 0x80] },
                        Edit { at: 0x841ae, expect: &[0x38, 0x3c, 0x0f, 0x00], put: &[0x38, 0x3c, 0x16, 0x80] },
                        Edit { at: 0x1ffff0, expect: &[0xff, 0xff], put: &[0xf0, 0xff] },
                    ],
                },
                moves: false,
            },
        ],
    },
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
                        Edit { at: 0x86aa0, expect: &[0x53, 0x6a, 0x00, 0x44], put: &[0x4a, 0x6a, 0x00, 0x44] },
                        Edit { at: 0x98144, expect: &[0x91, 0x6a, 0x00, 0x44], put: &[0x4a, 0x6a, 0x00, 0x44] },
                        Edit { at: 0x98152, expect: &[0x53, 0x6a, 0x00, 0x44], put: &[0x4a, 0x6a, 0x00, 0x44] },
                        Edit { at: 0x9faf4, expect: &[0x97, 0x78, 0xaa, 0x18], put: &[0x4a, 0x78, 0xaa, 0x18] },
                        Edit { at: 0xacffc, expect: &[0x53, 0x78, 0xaa, 0x18], put: &[0x4a, 0x78, 0xaa, 0x18] },
                        Edit { at: 0x1ffff2, expect: &[0xff, 0xff], put: &[0xae, 0xff] },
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
                        Edit { at: 0x90036, expect: &[0x67, 0x10], put: &[0x4e, 0x71] },
                        Edit {
                            at: 0x90038,
                            expect: &[0x31, 0xfc, 0x03, 0x81, 0xaa, 0x18],
                            put: &[0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71],
                        },
                        Edit { at: 0x90044, expect: &[0x60, 0x00, 0x01, 0x62], put: &[0x4e, 0x71, 0x4e, 0x71] },
                        Edit { at: 0x1ffff4, expect: &[0xff, 0xff], put: &[0xd1, 0x60] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
