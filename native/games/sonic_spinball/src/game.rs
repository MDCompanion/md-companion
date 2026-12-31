// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "sonic-spinball",
    title: "Sonic Spinball",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Left flipper"),
        ("B", "Right flipper"),
        ("C", "Both flippers, jump"),
        ("X", "Left flipper"),
        ("Y", "Right flipper"),
    ]),
    touch_names: Table(&[("A", "Left"), ("B", "Right"), ("C", "Both")]),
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
        title: "Sonic Spinball",
        codes: &["MK-1537"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "24BF6342B98C09775089C9F39CFB2F6FBE7806F7",
                version: Some("US (Steam)"),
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
