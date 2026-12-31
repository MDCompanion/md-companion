// SPDX-License-Identifier: GPL-3.0-only
//! Cosmic Carnage on the 32X. The armour guide is a reference, independent of game state.

mod armour;

use shared::facts::{Cartridge, File, Game, Table};
use shared::pages::{Pages, Squares};
use shared::{Module, View};

const TITLE: &str = "Cosmic Carnage";

pub static MODULE: Module = Module {
    game: &Game {
        id: "cosmic-carnage-32x",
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
            sha1: "900E8ECDCC4460B4C4AF3873E1D6BC83DA4AEE99",
            version: Some("Japan, USA"),
            crc32: Some("9F3FDBC2"),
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
        open: |with| with.show(armour::Card::default()),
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
