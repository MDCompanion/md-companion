// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "jurassic-park",
    title: "Jurassic Park",
    six_button: true,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Next weapon"),
        ("B", "Fire"),
        ("C", "Jump"),
        // "+": the app's own button, which the game never reads.
        ("X", "+Weapon before"),
        ("Y", "+Next weapon"),
        ("Start", "Pause"),
    ]),
    touch_names: Table(&[("A", "Weapon"), ("B", "Fire"), ("C", "Jump"), ("X", "Weapon -"), ("Y", "Weapon +")]),
    right_stick: Table(&[("left", "panelPrev"), ("right", "panelNext")]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[("X", &["6"]), ("Y", &["7"]), ("panelPrev", &[""]), ("panelNext", &[""])]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Jurassic Park",
        codes: &["MK-1056"],
        other_codes: &[],
        size: 0x200000,
        files: &[
            File {
                sha1: "E7A1F49D362B5C7E13D9C7942D4A83FE003CFBD2",
                version: Some("US (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "2DCA183DDB79805B6300D8FCCA1163FCE88DD9DB",
                version: Some("Europe (dump)"),
                crc32: None,
                region: Some("europe"),
                refused: None,
            },
            File {
                sha1: "D5D0E2ED4C00435EC4A343583BB399B07927DE21",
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
