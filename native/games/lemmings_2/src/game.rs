// SPDX-License-Identifier: GPL-3.0-only
//! Names, copies and buttons of Lemmings 2.
use shared::facts::*;

pub static GAME: Game = Game {
    id: "lemmings-2",
    title: "Lemmings 2: The Tribes",
    six_button: true,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Press, give the skill"),
        ("B", "Look, with a direction"),
        ("C", "Follow; twice for the fan"),
        ("Start", "Pause"),
        ("X", "Skill before"),
        ("Y", "Next skill"),
        ("Z", "Game's fast forward"),
    ]),
    touch_names: Table(&[
        ("A", "Give"),
        ("B", "Look"),
        ("C", "Follow"),
        ("X", "Skill -"),
        ("Y", "Skill +"),
        ("Z", "Faster"),
    ]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[("X", &["6"]), ("Y", &["3"]), ("Z", &["7"]), ("panelPrev", &[""]), ("panelNext", &[""])]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Lemmings 2: The Tribes",
        codes: &["T-113036"],
        other_codes: &[],
        size: 0x200000,
        files: &[
            File {
                sha1: "1DE84F5C9B25F6AF4C2C3E18BB710B9572FC0A10",
                version: Some("US (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "B56F9E78DEE0186C8F8103C7D125E8B497EB0196",
                version: None,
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
