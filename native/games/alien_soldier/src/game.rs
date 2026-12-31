// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "alien-soldier",
    title: "Alien Soldier",
    six_button: true,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Weapon select"),
        ("B", "Shot"),
        ("C", "Jump, hover in the air"),
        // "+": the app's own button, which the game never reads.
        ("X", "+Dash"),
        ("Y", "+Counter Force"),
        ("Z", "+Shoot moving or standing"),
    ]),
    touch_names: Table(&[("A", "A"), ("B", "B"), ("C", "C"), ("X", "Dash"), ("Y", "Counter"), ("Z", "Mode")]),
    right_stick: Table(&[("up", "Y"), ("down", "Z")]),
    title_buttons: &[],
    buttons_help: Some("The A, B and C labels show the game's defaults. Counter Force double-taps whichever button you choose for Shot in Alien Soldier."),
    pad: Table(&[("X", &["3"])]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Alien Soldier",
        codes: &["MK-01186", "G-004130"],
        other_codes: &[],
        size: 0x200000,
        files: &[
            File {
                sha1: "FA141778BD6540775194D77318F27D2A934E1AC1",
                version: Some("Europe (Steam)"),
                crc32: None,
                region: Some("europe"),
                refused: None,
            },
            File {
                sha1: "8F6EB584ED9487B8504FBC21D86783F58E6C9CD6",
                version: Some("Japan"),
                crc32: None,
                region: Some("japan"),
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
