// SPDX-License-Identifier: GPL-3.0-only
//! Virtua Racing Deluxe on the 32X. Completed laps in a single-player five-lap race.

mod laps;

use shared::facts::{Cartridge, File, Game, Table};
use shared::pages::{Pages, Squares};
use shared::Module;

const TITLE: &str = "Virtua Racing Deluxe";

pub static MODULE: Module = Module {
    game: &Game {
        id: "virtua-racing-deluxe",
        title: TITLE,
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
    },
    cartridges: &[Cartridge {
        title: TITLE,
        codes: &[],
        other_codes: &[],
        size: 0x300000,
        files: &[File {
            sha1: "18DFDEB50780C2623E60A6587D7ED701A1CF81F1",
            version: Some("USA"),
            crc32: Some("7896B62E"),
            region: Some("overseas"),
            refused: None,
        }],
        builds: &[],
        layout_of: None,
        layout_samples: &[],
        runs: "runs",
        needs: None,
    }],
    tweaks: &[],
    picture: || Box::new(md32x::Picture::default()),
    view: || Box::new(laps::Reader),
    pages: Some(&Pages {
        rows: &[],
        squares: Squares { left: false, top: false },
        open: |with| with.show(laps::Board::default()),
        earlier: None,
    }),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};
