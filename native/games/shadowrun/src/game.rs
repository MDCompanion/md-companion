// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "shadowrun",
    title: "Shadowrun",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Fire or choose"),
        ("B", "Pick a target"),
        ("C", "Change character"),
        ("Start", "Open the bag, or pause"),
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
        title: "Shadowrun",
        codes: &["MK-1352"],
        other_codes: &[],
        size: 0x200000,
        files: &[
            File {
                sha1: "A06A281D39E845BFF446A541B2FF48E1D93143C2",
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
        id: "walking",
        label: "Walking speed",
        normal: "Normal",
        hint: "Use the game’s quicker stride without opening the debug menu. Turns take more room.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Fast",
                suggest: None,
                patch: Patch {
                    id: "walking",
                    edits: &[
                        Edit {
                            at: 0xb5d2,
                            expect: &[0x67, 0x00, 0x00, 0x16, 0x08, 0x28, 0x00, 0x01, 0x00, 0x10],
                            put: &[0x4e, 0x71, 0x4e, 0x71, 0x08, 0x28, 0x00, 0x01, 0x00, 0x10],
                        },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "debug-menu",
        label: "Debug menu",
        normal: "Hidden",
        hint: "The game's own debug menu is the blank entry under Save/Load Game in the Pocket Secretary.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Available",
                suggest: None,
                patch: Patch {
                    id: "debug-menu",
                    edits: &[
                        Edit {
                            at: 0xc310,
                            expect: &[0x66, 0x00, 0x00, 0x0a, 0x36, 0x3c, 0x00, 0x04],
                            put: &[0x60, 0x00, 0x00, 0x0a, 0x36, 0x3c, 0x00, 0x04],
                        },
                    ],
                },
                moves: false,
            },
        ],
    },
];
