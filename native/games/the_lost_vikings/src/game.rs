// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "the-lost-vikings",
    title: "The Lost Vikings",
    six_button: true,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Charge, bow or shield"),
        ("B", "Jump, sword or shield"),
        ("C", "Use machine or hint"),
        ("Start", "Pause, or give up"),
        ("X", "Previous Viking"),
        ("Y", "Use item"),
        ("Z", "Next Viking"),
        ("Mode", "Open bag"),
    ]),
    touch_names: Table(&[("A", "A"), ("B", "B"), ("C", "C"), ("X", "X"), ("Z", "Z"), ("Mode", "Bag")]),
    right_stick: Table(&[("left", "panelPrev"), ("right", "panelNext")]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[("X", &["6"]), ("Y", &["3"]), ("Z", &["7"]), ("Mode", &["10"]), ("panelPrev", &[""]), ("panelNext", &[""])]),
    keys: Table(&[("Mode", &["KeyF"])]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "The Lost Vikings",
        codes: &["T-125016", "T-70226"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "F00464C111B57C8B23698760CBD377C3C8CFE712",
                version: Some("US (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "C977A21D287187C3931202B3501063D71FCAF714",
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
