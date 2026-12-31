// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "buck-rogers",
    title: "Buck Rogers: Countdown to Doomsday",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "See the team"),
        ("C", "Choose or answer"),
    ]),
    touch_names: Table(&[]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: Some(Save { start: 0x200001, end: 0x203fff, lane: "odd", battery: true }),
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Buck Rogers: Countdown to Doomsday",
        codes: &["T-50286"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "89C39F00745F2A8798FE985AD8CE28411B977F9E",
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
pub static TWEAKS: &[Tweak] = &[];
