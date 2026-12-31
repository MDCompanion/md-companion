// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "sonic-2",
    title: "Sonic the Hedgehog 2",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Jump, or spin dash with Down"), ("B", "Jump, or spin dash with Down"), ("C", "Jump, or spin dash with Down"), ("Start", "Pause")]),
    touch_names: Table(&[]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Sonic the Hedgehog 2",
        codes: &["00001051"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "8BCA5DCEF1AF3E00098666FD892DC1C2A76333F9",
                version: Some("Revision 01"),
                crc32: Some("7B905383"),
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
pub static TWEAKS: &[Tweak] = &[Tweak::mark("locator", "Find player", "A yellow diamond follows the first player while the act clock runs.")];
