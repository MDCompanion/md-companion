// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "ranger-x",
    title: "Ranger X",
    six_button: true,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Fire left"),
        ("B", "Special weapon, next weapon"),
        ("C", "Fire right"),
        ("X", "Bike left"),
        ("Y", "Special weapon, weapon before"),
        ("Z", "Bike right"),
        ("Mode", "Bike: call, get in, next weapon"),
    ]),
    touch_names: Table(&[
        ("A", "Left"),
        ("B", "Special"),
        ("C", "Right"),
        ("X", "Bike L"),
        ("Y", "Special"),
        ("Z", "Bike R"),
        ("Mode", "Bike"),
    ]),
    right_stick: Table(&[("left", "A"), ("right", "C")]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[
        ("X", &["6"]),
        ("Y", &["3"]),
        ("Z", &["7"]),
        ("panelPrev", &[""]),
        ("panelNext", &[""]),
    ]),
    keys: Table(&[("Mode", &["KeyF"])]),
    settings: Table(&[("rightStick", "tabs")]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Ranger X",
        codes: &["MK-1076", "G-004097"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "2611C818ECB53EDC7D561FCE1A349ACAD6ABFF4A",
                version: Some("US (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "53908EE1C47F0D9D49E81FC295379552E2198948",
                version: Some("Europe (dump)"),
                crc32: None,
                region: Some("europe"),
                refused: None,
            },
            File {
                sha1: "0006F55E826148CFF9E717B582A39A04ADF100DF",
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
