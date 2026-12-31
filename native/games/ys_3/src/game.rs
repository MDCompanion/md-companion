// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "ys-3",
    title: "Ys III: Wanderers from Ys",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Use the item"), ("B", "Swing the sword, or talk"), ("C", "Jump"), ("Start", "Open the menu")]),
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
        title: "Ys III: Wanderers from Ys",
        codes: &["T-49146"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "B3331B41A9A5E2C3F4FB3B64C5B005037A3B6FDD",
                version: Some("US (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
        ],
        builds: &[],
        layout_of: Some("US"),
        layout_samples: &[Sample { at: 0xa7a, hex: "7e0048e7fffe21cf" }, Sample { at: 0xa82, hex: "e1bc58892c194a87" }],
        runs: "runs",
        needs: None,
    },
];

pub static TWEAKS: &[Tweak] = &[];
