// SPDX-License-Identifier: GPL-3.0-only
use crate::facts::*;

pub static GAME: Game = Game {
    id: "gauntlet-4",
    title: "Gauntlet IV",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Attack"),
        ("B", "Shoot, hold to aim"),
        ("C", "Use a potion"),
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
        title: "Gauntlet IV",
        codes: &["T-48123"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "D28E22207121F0E2980DD409B4FB24F9FB8967AE",
                version: Some("US/Europe"),
                crc32: Some("F9D60510"),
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
        hint: "Neither the clock nor a hit takes health away. Food still adds it.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Infinite",
                suggest: None,
                patch: Patch {
                    id: "health-stays",
                    edits: &[
                        Edit { at: 0x53ae, expect: &[0x95, 0xa8, 0x00, 0xb6], put: &[0x4a, 0xa8, 0x00, 0xb6] },
                        Edit { at: 0x69d2, expect: &[0x53, 0xa8, 0x00, 0xb6], put: &[0x4e, 0x71, 0x4e, 0x71] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak::mark("exitpointer", "Exit pointer", "An arrow at the edge of the picture points to the nearest exit and key."),
];
