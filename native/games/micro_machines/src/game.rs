// SPDX-License-Identifier: GPL-3.0-only
//! Names, copies and buttons of Micro Machines.
use shared::facts::*;

pub static GAME: Game = Game {
    id: "micro-machines",
    title: "Micro Machines",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Brake, reverse"),
        ("B", "Accelerate"),
        ("C", "Fire (tanks)"),
        ("Start", "Choose, pause"),
        ("X", "Accelerate"),
        ("Y", "Brake, reverse"),
    ]),
    touch_names: Table(&[("A", "Brake"), ("B", "Go"), ("C", "Fire")]),
    right_stick: Table(&[("left", "panelPrev"), ("right", "panelNext")]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[("X", &["7"]), ("Y", &["6"]), ("panelPrev", &[""]), ("panelNext", &[""])]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Micro Machines",
        codes: &[],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "6C822AB42A37657AA2A4E70E44B201F8E8365A98",
                version: Some("US/Europe (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "BBCF8A40E7BFE09225FDC8FC3F22F8B8CC710D06",
                version: Some("US/Europe, other edition (dump)"),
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

pub static TWEAKS: &[Tweak] = &[];
