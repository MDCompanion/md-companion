// SPDX-License-Identifier: GPL-3.0-only
//! Kolibri for the 32X. Read the first player's flight status from the SH-2s' shared memory.

mod flight;

use shared::facts::{Cartridge, File, Game, Table};
use shared::pages::{Pages, Squares};
use shared::Module;

const TITLE: &str = "Kolibri";

pub static MODULE: Module = Module {
    game: &Game {
        id: "kolibri",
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
            sha1: "191AE0B525ECF32664086D8D748E0B35F776DDFE",
            version: Some("USA, Europe"),
            crc32: Some("20CA53EF"),
            region: None,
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
    view: || Box::new(flight::Reader),
    pages: Some(&Pages {
        rows: &[],
        squares: Squares { left: false, top: false },
        open: |with| with.show(flight::Panel::default()),
        earlier: None,
    }),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};
