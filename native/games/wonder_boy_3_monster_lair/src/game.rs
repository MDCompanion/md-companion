// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "wonder-boy-3-monster-lair",
    title: "Wonder Boy III: Monster Lair",
    six_button: true,
    speed_steps: false,
    tall_table: false,
    // "+": the app's own button, which the game never reads.
    button_names: Table(&[("A", "Jump"), ("B", "Shoot"), ("C", "Jump"), ("X", "+Shoot"), ("Y", "+Shoot"), ("Z", "+Jump")]),
    touch_names: Table(&[]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[("X", &["3"])]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Wonder Boy III: Monster Lair",
        codes: &["G-4025"],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "1FD3F77A2223EBEDA547B81E49F3DFC9D0197439",
                version: Some("World (Steam)"),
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
