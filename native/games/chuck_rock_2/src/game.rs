// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "chuck-rock-2",
    title: "Chuck Rock II: Son of Chuck",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Stand on the club"), ("B", "Swing the club"), ("C", "Jump")]),
    touch_names: Table(&[]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: Some("Drag the map to look around. Tap it to return to Junior at the same zoom."),
    pad: Table(&[]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Chuck Rock II: Son of Chuck",
        codes: &["T-115016"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "F5DC902A3D722842A4FB536644102DE600E7DCA3",
                version: Some("US (dump)"),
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
