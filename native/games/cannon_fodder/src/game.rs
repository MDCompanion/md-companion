// SPDX-License-Identifier: GPL-3.0-only
//! Names, copies and buttons of Cannon Fodder.
use shared::facts::*;

pub static GAME: Game = Game {
    id: "cannon-fodder",
    title: "Cannon Fodder",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Go there"),
        ("B", "Shoot"),
        ("C", "Grenade or rocket"),
        ("Start", "The bar at the left"),
        ("X", "Throw or fire it"),
    ]),
    touch_names: Table(&[("A", "Go"), ("B", "Shoot"), ("C", "Swap"), ("X", "Throw"), ("Start", "Bar")]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[("X", &["7"]), ("panelNext", &[""])]),
    keys: Table(&[("X", &["KeyV"])]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Cannon Fodder",
        codes: &["T-070366"],
        other_codes: &[],
        size: 0x180000,
        files: &[
            File {
                sha1: "CED5F0967E30C3B4C4C2A81007A7DB2910B1885D",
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

pub static TWEAKS: &[Tweak] = &[];
