// SPDX-License-Identifier: GPL-3.0-only
use crate::facts::*;

pub static GAME: Game = Game {
    id: "battletech",
    title: "BattleTech",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Fire the heavy weapon"),
        ("B", "Fire, or hold to turn turret"),
        ("C", "Fire the tactical weapon"),
        ("Start", "Show the radar"),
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
        title: "BattleTech",
        codes: &["T-22066"],
        other_codes: &[],
        size: 0x200000,
        files: &[
            File {
                sha1: "EE22AE12053928B652F9B9F513499181B01C8429",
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
        id: "ammo",
        label: "Ammunition",
        normal: "Normal",
        hint: "Firing does not use ammunition.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Infinite",
                suggest: None,
                patch: Patch {
                    id: "infinite-ammo",
                    edits: &[Edit { at: 0x1e934, expect: &[0x66, 0x04, 0x53, 0x70], put: &[0x60, 0x04, 0x53, 0x70] }],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "heat",
        label: "Heat",
        normal: "Normal",
        hint: "Hits do not heat the mech.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "No build-up",
                suggest: None,
                patch: Patch {
                    id: "no-heat",
                    edits: &[
                        Edit { at: 0x1eb60, expect: &[0xd1, 0x69, 0x01, 0xda], put: &[0x60, 0x02, 0x01, 0xda] },
                        Edit { at: 0x1eb68, expect: &[0xd1, 0x69, 0x01, 0xda], put: &[0x60, 0x02, 0x01, 0xda] },
                        Edit { at: 0x1ec20, expect: &[0xd7, 0x6b, 0x01, 0xda], put: &[0x60, 0x02, 0x01, 0xda] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "damage",
        label: "Damage",
        normal: "Normal",
        hint: "Enemy shots and collisions do not wear the mech down.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "None",
                suggest: None,
                patch: Patch {
                    id: "no-damage",
                    edits: &[
                        Edit { at: 0x1eb54, expect: &[0xd1, 0x69, 0x01, 0xc0], put: &[0x60, 0x02, 0x01, 0xc0] },
                        Edit { at: 0x1ec1c, expect: &[0xd9, 0x6b, 0x01, 0xc0], put: &[0x60, 0x02, 0x01, 0xc0] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
