// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "rings-of-power",
    title: "Rings of Power",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Travel by itself, or fire"),
        ("B", "Enter or look"),
        ("C", "Talk, stop or leave"),
        ("Start", "Open the menu"),
    ]),
    touch_names: Table(&[]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: true,
    eeprom: Some("ea"),
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Rings of Power",
        codes: &["T-50176"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "84851CE4527761B8D74CE581C19E15D0DD17F368",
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
        id: "food-water",
        label: "Food and water",
        normal: "Normal",
        hint: "Walking uses no food or water. Buying still adds.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Infinite",
                suggest: None,
                patch: Patch {
                    id: "food-water-kept",
                    edits: &[
                        Edit { at: 0x24f74, expect: &[0x90, 0x6e, 0xff, 0xf8], put: &[0x4a, 0x6e, 0xff, 0xf8] },
                        Edit { at: 0x24fae, expect: &[0x90, 0x6e, 0xff, 0xfa], put: &[0x4a, 0x6e, 0xff, 0xfa] },
                        Edit { at: 0x30376, expect: &[0x90, 0x7c, 0x00, 0x64], put: &[0x90, 0x7c, 0x00, 0x00] },
                        Edit { at: 0x303b0, expect: &[0x90, 0x7c, 0x00, 0x64], put: &[0x90, 0x7c, 0x00, 0x00] },
                        Edit { at: 0xc0, expect: &[0x00, 0x00, 0x00, 0x00], put: &[0x46, 0x64, 0x46, 0x64] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "map-sextant",
        label: "Map and Sextant",
        normal: "Found in play",
        hint: "A new game starts with the Map and the Sextant.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "From the start",
                suggest: None,
                patch: Patch {
                    id: "start-map-sextant",
                    edits: &[
                        Edit {
                            at: 0x2ce3a,
                            expect: &[0x13, 0xfc, 0x00, 0x01, 0x00, 0xff, 0xc3, 0x40],
                            put: &[0x13, 0xfc, 0x00, 0xc1, 0x00, 0xff, 0xc3, 0x40],
                        },
                        Edit { at: 0xc4, expect: &[0x00, 0x00, 0x00, 0x00], put: &[0xff, 0x40, 0x00, 0x00] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
