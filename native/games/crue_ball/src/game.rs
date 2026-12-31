// SPDX-License-Identifier: GPL-3.0-only
//! Names, copies and buttons of Crue Ball.
use shared::facts::*;

pub static GAME: Game = Game {
    id: "crue-ball",
    title: "Crue Ball",
    six_button: false,
    speed_steps: false,
    tall_table: true,
    button_names: Table(&[
        ("A", "Launch the ball"),
        ("B", "Nudge"),
        ("C", "Right flipper"),
        ("X", "Left flipper"),
        ("Y", "Right flipper"),
        ("Z", "Nudge"),
    ]),
    touch_names: Table(&[("A", "Launch"), ("B", "Nudge"), ("C", "Right")]),
    right_stick: Table(&[("left", "panelPrev"), ("right", "panelNext")]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[
        ("X", &["6"]),
        ("Y", &["7"]),
        ("Z", &["3"]),
        ("panelPrev", &[""]),
        ("panelNext", &[""]),
    ]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Crue Ball",
        codes: &["T-50386"],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "F0C62F1BEB4126D1D1D1B634D11FCD81F2723704",
                version: Some("US/Europe (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "1CEB4370DACAA8E3AB4B8BEB6FF008DB269D0387",
                version: Some("Japan (dump)"),
                crc32: None,
                region: Some("japan"),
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
