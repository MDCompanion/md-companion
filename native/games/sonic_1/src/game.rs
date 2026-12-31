// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "sonic-1",
    title: "Sonic the Hedgehog",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Jump"), ("B", "Jump"), ("C", "Jump"), ("Start", "Pause")]),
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
        title: "Sonic the Hedgehog",
        codes: &["00004049"],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "69E102855D4389C3FD1A8F3DC7D193F8EEE5FE5B",
                version: Some("Revision 01"),
                crc32: Some("AFE05EEE"),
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
pub static TWEAKS: &[Tweak] = &[Tweak::mark("locator", "Find Sonic", "A yellow diamond follows Sonic just above his head during an act.")];
