// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "tiny-toon-busters-hidden-treasure",
    title: "Tiny Toon Adventures: Buster's Hidden Treasure",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Call a helper"), ("B", "Slide at a run"), ("C", "Jump, or swim"), ("Start", "Pause")]),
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
        title: "Tiny Toon Adventures: Buster's Hidden Treasure",
        codes: &["T-95036"],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "9E63B150CC2EC0EF141E68FFDA862AA8DB604441",
                version: Some("Europe (dump)"),
                crc32: None,
                region: Some("europe"),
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
        hint: "You keep all your lives when you die.",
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
                        Edit { at: 0x2974, expect: &[0x53, 0x78, 0xfb, 0x08], put: &[0x4a, 0x78, 0xfb, 0x08] },
                        Edit { at: 0x7fff0, expect: &[0xff, 0xff], put: &[0x08, 0xff] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "hits",
        label: "Hits",
        normal: "Normal",
        hint: "Hits cost no hearts; falls still cost a life.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "No damage",
                suggest: None,
                patch: Patch {
                    id: "no-hit-damage",
                    edits: &[
                        Edit { at: 0xabc4, expect: &[0x70, 0xff], put: &[0x70, 0x00] },
                        Edit { at: 0x7fff2, expect: &[0xff, 0xff], put: &[0x00, 0xfe] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
