// SPDX-License-Identifier: GPL-3.0-only
use crate::facts::*;

pub static GAME: Game = Game {
    id: "aerobiz-supersonic",
    title: "Aerobiz Supersonic",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("C", "Choose"),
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
        title: "Aerobiz Supersonic",
        codes: &[],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "F29B148C052F50A89E3B877CE027A0D5AAA387D1",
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
        id: "fades",
        label: "Screen fades",
        normal: "Normal",
        hint: "Screens fade in and out at once (about a tenth of a second instead of 0.4). For shorter messages, set Message speed to Fast in the game's own settings.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Quick",
                suggest: None,
                patch: Patch {
                    id: "quick-fades",
                    edits: &[
                        Edit { at: 0x4cf8, expect: &[0x53, 0x42, 0x4a, 0x42], put: &[0x5f, 0x42, 0x4a, 0x42] },
                        Edit { at: 0x4d46, expect: &[0x52, 0x42, 0x0c, 0x42], put: &[0x5e, 0x42, 0x0c, 0x42] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "routes",
        label: "New routes",
        normal: "Normal",
        hint: "Opening a route costs nothing. Other costs are unchanged.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Free",
                suggest: None,
                patch: Patch {
                    id: "free-routes",
                    edits: &[Edit { at: 0x37f3e, expect: &[0x91, 0xab, 0x00, 0x06], put: &[0x4a, 0xab, 0x00, 0x06] }],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "planes",
        label: "New planes",
        normal: "Normal",
        hint: "Buying planes costs nothing. Other costs are unchanged.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Free",
                suggest: None,
                patch: Patch {
                    id: "free-planes",
                    edits: &[Edit { at: 0x2dd56, expect: &[0x91, 0xac, 0x00, 0x06], put: &[0x4a, 0xac, 0x00, 0x06] }],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "ventures",
        label: "Business ventures",
        normal: "Normal",
        hint: "Starting a business venture costs nothing.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Free",
                suggest: None,
                patch: Patch {
                    id: "free-ventures",
                    edits: &[Edit { at: 0xd8dc, expect: &[0x91, 0xac, 0x00, 0x06], put: &[0x4a, 0xac, 0x00, 0x06] }],
                },
                moves: false,
            },
        ],
    },
];
