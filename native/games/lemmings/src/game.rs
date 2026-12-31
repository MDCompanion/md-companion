// SPDX-License-Identifier: GPL-3.0-only
//! Names, copies and buttons of Lemmings.
use shared::facts::*;

pub static GAME: Game = Game {
    id: "lemmings",
    title: "Lemmings",
    six_button: true,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Look, with left or right"),
        ("B", "Choose a job, with left or right"),
        ("C", "Give the job"),
        ("Start", "Pause"),
        // "+": the app's own button, which the game never reads.
        ("X", "+Job before"),
        ("Z", "+Next job"),
    ]),
    touch_names: Table(&[("A", "Look"), ("B", "Jobs"), ("C", "Give"), ("X", "Job -"), ("Z", "Job +")]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[("X", &["6"]), ("Z", &["7"]), ("panelPrev", &[""]), ("panelNext", &[""])]),
    keys: Table(&[]),
    // The console's picture until the player chooses Fill.
    settings: Table(&[("view", "original")]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Lemmings",
        codes: &["T-15063", "MK-1704"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "61D468378C06A3D1044A8E11255294B46D0C094D",
                version: Some("Japan/US revision 01 (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "83AEBF600069CF053282E813D3AB4910F586706E",
                version: Some("Japan/US revision 00 (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "F4B86031E348EDB4DCFFAF969998F368955828CE",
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
