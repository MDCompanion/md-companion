// SPDX-License-Identifier: GPL-3.0-only
//! Primal Rage on the 32X. Only the cartridge whose move tables we know.

mod moves;

use shared::facts::{Cartridge, File, Game, Table};
use shared::pages::{Pages, Squares};
use shared::{Module, View};

const TITLE: &str = "Primal Rage";

pub static MODULE: Module = Module {
    game: &Game {
        id: "primal-rage-32x",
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
        size: 0x400000,
        files: &[File {
            sha1: "5084DCCA51D76173C383AB7D04CBC661673545F7",
            version: Some("USA, Europe"),
            crc32: Some("E78A4D28"),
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
    view: || Box::new(Manual),
    pages: Some(&Pages {
        rows: &[],
        squares: Squares { left: false, top: false },
        open: |with| with.show(moves::Card::default()),
        earlier: None,
    }),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

struct Manual;

impl View for Manual {
    type Seen = ();
    fn read(&mut self, _rom: &[u8], _ram: &[u8], _frame: u64) {}
}
