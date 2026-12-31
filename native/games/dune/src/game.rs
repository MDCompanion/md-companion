// SPDX-License-Identifier: GPL-3.0-only
use crate::facts::*;

pub static GAME: Game = Game {
    id: "dune",
    title: "Dune: The Battle for Arrakis",
    six_button: false,
    speed_steps: true,
    tall_table: false,
    button_names: Table(&[
        ("A", "Select, or open a building"),
        ("B", "Start building"),
        ("C", "Move the cursor faster"),
        ("Start", "Open the options"),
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
        title: "Dune: The Battle for Arrakis",
        codes: &["T-70246"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "0F7C1C130CB39ABC97F57545933E1EF6C481783D",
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
        id: "credits",
        label: "Credits",
        normal: "Normal",
        hint: "Building, repairs and upkeep do not use up credits.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Infinite",
                suggest: None,
                patch: Patch {
                    id: "credits-kept",
                    edits: &[
                        Edit { at: 0xbeec, expect: &[0x97, 0xab, 0x00, 0x12], put: &[0x4a, 0xab, 0x00, 0x12] },
                        Edit { at: 0xc0a4, expect: &[0x97, 0xab, 0x00, 0x12], put: &[0x4a, 0xab, 0x00, 0x12] },
                        Edit { at: 0xc27a, expect: &[0x99, 0xa8, 0x00, 0x12], put: &[0x4a, 0xa8, 0x00, 0x12] },
                        Edit { at: 0xc43e, expect: &[0x99, 0xab, 0x00, 0x12], put: &[0x4a, 0xab, 0x00, 0x12] },
                        Edit { at: 0xf6a8, expect: &[0x91, 0xab, 0x00, 0x12], put: &[0x4a, 0xab, 0x00, 0x12] },
                        Edit { at: 0x23c88, expect: &[0x91, 0xaa, 0x00, 0x12], put: &[0x4a, 0xaa, 0x00, 0x12] },
                        Edit { at: 0x28c26, expect: &[0x91, 0xa9, 0x00, 0x12], put: &[0x4a, 0xa9, 0x00, 0x12] },
                        Edit { at: 0xffffe, expect: &[0xff, 0xff], put: &[0x0c, 0xff] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
