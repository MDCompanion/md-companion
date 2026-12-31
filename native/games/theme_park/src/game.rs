// SPDX-License-Identifier: GPL-3.0-only
use crate::facts::*;

pub static GAME: Game = Game {
    id: "theme-park",
    title: "Theme Park",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Choose or place"), ("B", "Quick menu, or remove"), ("C", "Repeat the last quick menu"), ("Start", "Open the icons")]),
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
        title: "Theme Park",
        codes: &[],
        other_codes: &[],
        size: 0x200000,
        files: &[
            File {
                sha1: "03C6504B5D797F10C7C361735D801902E4B00981",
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
        id: "fades",
        label: "Screen fades",
        normal: "Normal",
        hint: "Shorten the fades between setup screens. The park clock keeps its normal pace.",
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
                        Edit { at: 0x21ac, expect: &[0x3e, 0x00, 0x7c, 0x01], put: &[0x7e, 0x02, 0x7c, 0x01] },
                        Edit { at: 0x21ca, expect: &[0x3e, 0x00, 0x3c, 0x00], put: &[0x7e, 0x02, 0x3c, 0x07] },
                        Edit { at: 0x1f99fc, expect: &[0xff, 0xff, 0xff, 0xff], put: &[0xbf, 0xf6, 0xbf, 0xfd] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
