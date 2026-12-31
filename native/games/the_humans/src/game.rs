// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "the-humans",
    title: "The Humans",
    six_button: true,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Human before"),
        ("B", "Do it; hold for strength"),
        ("C", "Next action"),
        ("Start", "Pause"),
        // "+": the app's own button, which the game never reads.
        ("X", "+Human before"),
        ("Y", "+Next human"),
        ("Z", "+Action before"),
        ("Mode", "+Next action"),
    ]),
    touch_names: Table(&[
        ("A", "Human"),
        ("B", "Do it"),
        ("C", "Action"),
        ("X", "Human -"),
        ("Y", "Human +"),
        ("Z", "Action -"),
        ("Mode", "Action +"),
    ]),
    right_stick: Table(&[("left", "Z"), ("right", "Mode")]),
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
        title: "The Humans",
        codes: &["T-83046"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "21AD6238EDF0AA0563782EF17439B0C73A668059",
                version: Some("US (dump)"),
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
