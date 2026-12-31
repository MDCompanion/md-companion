// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "the-terminator",
    title: "The Terminator",
    six_button: true,
    speed_steps: false,
    tall_table: false,
    // "+": the app's own button, which the game never reads.
    button_names: Table(&[("A", "Grenade"), ("B", "Fire"), ("C", "Jump"), ("X", "+Fire")]),
    touch_names: Table(&[]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[("X", &["3"])]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "The Terminator",
        codes: &["T-70026"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "C8EE275F2E30AAF6AD713C6CD915A4EDE65328E0",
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
