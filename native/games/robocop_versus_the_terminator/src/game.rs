// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "robocop-versus-the-terminator",
    title: "RoboCop Versus The Terminator",
    six_button: true,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Change guns"),
        ("B", "Fire (or aim with the right stick)"),
        ("C", "Jump"),
        // "+": the app's own button, which the game never reads.
        ("X", "+Jump"),
    ]),
    touch_names: Table(&[("A", "Guns"), ("B", "Fire"), ("C", "Jump"), ("X", "Jump")]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[("X", &["7"]), ("panelNext", &[""])]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "RoboCop Versus The Terminator",
        codes: &["T-70166", "T-70216"],
        other_codes: &[],
        size: 0x200000,
        files: &[
            File {
                sha1: "B67B708006145406F2A8DACB237517EDEDEC359A",
                version: Some("US (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "21348F50CCB0031108CE3FB999026688E9BEF4ED",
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
