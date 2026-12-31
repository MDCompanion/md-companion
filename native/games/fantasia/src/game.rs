// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "fantasia",
    title: "Fantasia",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Small spell"), ("B", "Big spell"), ("C", "Jump"), ("X", "Jump on enemy")]),
    touch_names: Table(&[("X", "Stomp")]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[("X", &["3"])]),
    keys: Table(&[("X", &["KeyF"])]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Fantasia",
        codes: &["MK-1021"],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "E3BA172D93505F8E0C1763B600F68AF11B68F261",
                version: Some("US/Japan revision 01 (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "E1D84357EB8DFB972F22E80B8D26A0B66167F69E",
                version: Some("US (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "CE0F0813878700E78B3819FF0DB49BD297ADD09E",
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
