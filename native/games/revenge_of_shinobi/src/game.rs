// SPDX-License-Identifier: GPL-3.0-only
use crate::facts::*;

pub static GAME: Game = Game {
    id: "revenge-of-shinobi",
    title: "The Revenge of Shinobi",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Use ninja magic"), ("B", "Attack"), ("C", "Jump"), ("X", "Somersault jump")]),
    touch_names: Table(&[]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: Some("The game's own options can change these buttons."),
    pad: Table(&[]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "The Revenge of Shinobi",
        codes: &["00001105"],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "B1044E3B782351E69EBA0ABC94A3F08C379C27BC",
                version: Some("World (Steam)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "7ED6F142884A08BB3C07A2E6E35405440343502F",
                version: Some("World revision 03 (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "76AF6CA97DF08F2370F3A7FC2311781A0F147F4B",
                version: Some("World revision 02 (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "A88546E159BC882BF05EBA66C09A3B21DEE4154E",
                version: Some("World revision 01 (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "D5807A44D2059AA4FF27ECB7BDC749FBB0382550",
                version: Some("World revision 00 (dump)"),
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
