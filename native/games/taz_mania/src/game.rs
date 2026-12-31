// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "taz-mania",
    title: "Taz-Mania",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Special move or pick up"), ("B", "Spin"), ("C", "Jump"), ("Start", "Pause")]),
    touch_names: Table(&[]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: Some("The game's own options can change these buttons."),
    pad: Table(&[]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Taz-Mania",
        codes: &["MK-1032"],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "01875BB6484D44A844F3D3E1AE141864664B73B8",
                version: Some("World (dump)"),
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
                    edits: &[Edit { at: 0x4131a, expect: &[0x3b, 0x40, 0xd2, 0x5a], put: &[0x4a, 0x6d, 0xd2, 0x5a] }],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "invincible",
        label: "Safe after a hit",
        normal: "Normal",
        hint: "After a hit Taz is safe for about 10 seconds instead of 4.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Longer",
                suggest: None,
                patch: Patch {
                    id: "longer-invincibility",
                    edits: &[
                        Edit { at: 0x415b6, expect: &[0x00, 0x78], put: &[0x01, 0x2c] },
                        Edit { at: 0x32e10, expect: &[0x00, 0x78], put: &[0x01, 0x2c] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "debug",
        label: "Debug keys",
        normal: "Off",
        hint: "Paused: A refills health, B gives invincibility, C then Left or Right picks a level, Start goes there.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "On",
                suggest: None,
                patch: Patch {
                    id: "debug-keys",
                    edits: &[Edit { at: 0x5700a, expect: &[0x67, 0x00, 0x00, 0xc8], put: &[0x4e, 0x71, 0x4e, 0x71] }],
                },
                moves: false,
            },
        ],
    },
];
