// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "space-harrier-2",
    title: "Space Harrier II",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Fire, or settings on the title"), ("B", "Fire"), ("C", "Fire")]),
    touch_names: Table(&[("A", "Fire"), ("B", "Fire"), ("C", "Fire")]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: Some("On the title screen <b>A</b> opens the game's own settings: <b>Rapid fire</b>, so that a held button keeps firing, and <b>Direction</b>, for up and down the other way round. Before the first stage left and right choose where to start."),
    pad: Table(&[]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Space Harrier II",
        codes: &["00004002"],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "DB4285E4FFB69AA9F1CA68C4103FBFD0843F7B86",
                version: Some("Japan/US (Steam)"),
                crc32: None,
                region: None,
                refused: None,
            },
        ],
        builds: &[],
        layout_of: None,
        // The addresses that the Flight page reads. A copy that lacks them has no page, so the list must not promise one.
        layout_samples: &[
            Sample { at: 0x0308, hex: "f000" },
            Sample { at: 0x6aec, hex: "fe98" },
            Sample { at: 0x8636, hex: "fe98" },
            Sample { at: 0x6b46, hex: "fe9a" },
            Sample { at: 0x7e96, hex: "fe9a" },
        ],
        runs: "runs",
        needs: None,
    },
];
