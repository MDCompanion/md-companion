// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "vectorman",
    title: "Vectorman",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Fire"), ("B", "Fire"), ("C", "Jump")]),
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
        title: "Vectorman",
        codes: &[],
        other_codes: &[],
        size: 0x200000,
        files: &[
            File {
                sha1: "57A64D08028B539DC236A693D383F2E1269A5DD4",
                version: Some("US/Europe (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "3E03440567D0A1950BC312312964A40937598C20",
                version: Some("US/Europe, console check altered (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "5A7AA211195534C963B7A282F66F2F240BC74CE9",
                version: Some("US/Europe, region letter altered (dump)"),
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
