// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "blackthorne",
    title: "Blackthorne",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[]),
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

// The US 32X cartridge has a blank overseas title. Only the exact file is known.
pub static CARTRIDGES: &[Cartridge] = &[Cartridge {
    title: "Blackthorne",
    codes: &[],
    other_codes: &[],
    size: 0x300000,
    files: &[File {
        sha1: "4BF120CF056FE1417CA5B02FA0372EF33CB8EC11",
        version: Some("USA"),
        crc32: None,
        region: None,
        refused: None,
    }],
    builds: &[],
    layout_of: None,
    layout_samples: &[],
    runs: "runs",
    needs: None,
}];

pub static TWEAKS: &[Tweak] = &[];
