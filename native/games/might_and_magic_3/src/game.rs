// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "might-and-magic-3",
    title: "Might and Magic III: Isles of Terra",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Move the cursor to buttons"),
        ("B", "Go back"),
        ("C", "Choose"),
        ("Start", "Sidestep with Left or Right"),
    ]),
    touch_names: Table(&[]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[]),
    keys: Table(&[]),
    settings: Table(&[]),
    // The game tests its save RAM before it starts a new game, and the header declares none.
    save: Some(Save { start: 0x200001, end: 0x20ffff, lane: "odd", battery: true }),
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Might and Magic III: Isles of Terra",
        // The prototype's serial number was never filled in, so only the listed file is accepted.
        codes: &[],
        other_codes: &[],
        size: 0x200000,
        files: &[
            File {
                sha1: "D366D05644EB59A14BAF3C2E7281C1584630C021",
                version: Some("prototype of August 1993"),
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
