// SPDX-License-Identifier: GPL-3.0-only
//! Compare the two yardages in the 32X game's shot display.

mod yardage;

use shared::facts::{Cartridge, File, Game, Table};
use shared::pages::{Pages, Squares};
use shared::{Module, View};

const TITLE: &str = "Golf Magazine: 36 Great Holes Starring Fred Couples";

pub static MODULE: Module = Module {
    game: &Game {
        id: "great-holes-32x",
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
        // The startup check at $3E90 compares the console with the region field.
        files: &[File {
            sha1: "55848F7C54533FD2A19011DB661EF261CD8BDB22",
            version: Some("Europe"),
            crc32: Some("6EF99202"),
            region: Some("europe"),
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
    view: || Box::new(Display),
    pages: Some(&Pages {
        rows: &[],
        squares: Squares { left: false, top: false },
        open: |with| with.show(yardage::Card::default()),
        earlier: None,
    }),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

// Work RAM alone cannot tell whether the two distances are on screen together.
struct Display;

impl View for Display {
    type Seen = ();
    fn read(&mut self, _rom: &[u8], _ram: &[u8], _frame: u64) {}
}
