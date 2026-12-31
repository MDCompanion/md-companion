// SPDX-License-Identifier: GPL-3.0-only
//! Toughman Contest on the 32X. A ringside guide to the two punch and guard heights.

use mdpages::ui::Page;
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::facts::{self, Cartridge, File, Table};
use shared::pages::{button_names, Follows, Pages, Squares};
use shared::{Module, View};

const TITLE: &str = "Toughman Contest";

pub static MODULE: Module = Module {
    game: &facts::Game {
        id: "toughman-contest-32x",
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
            sha1: "7588B0B8F4E93D5FDC920D3AB7E464154E423DA9",
            version: Some("T-5001B-00"),
            crc32: Some("14EAC7A6"),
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
        open: |with| {
            let guide = Guide::new(&with.kept);
            with.show(guide)
        },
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

struct Guide {
    buttons: Option<String>,
    punch: String,
    changed: bool,
}

impl Guide {
    fn new(kept: &Kept) -> Self {
        // $7856 reads A and C as bits 6 and 5. On a short release $4DEA
        // selects moves 0/2 with Up, 1/3 without it. The punch heights
        // differ in the first boxer's collision records at $D7098–$D736E.
        let [a, _, c, _] = button_names(kept);
        Self {
            buttons: kept.get("buttons").map(str::to_owned),
            punch: format!("Tap {a} or {c} for a body punch. Hold Up first and tap either one to aim for the head."),
            changed: true,
        }
    }
}

impl Follows for Guide {}

impl Game for Guide {
    type Ask = ();

    const STYLE: Style = Style {
        sheets: &["
            .ring { height: 100%; overflow: auto; font-size: calc(var(--mm) * 4.8); line-height: 1.3; }
            .ring b { display: block; margin-top: 0.45em; color: #ffdc72; }
            .ring .guard { color: #83e5ea; }
        "],
        letters: [5.0, 6.0],
        look: &[],
    };

    fn after_frame(&mut self, _: &Console, kept: &mut Kept) {
        if kept.get("buttons") != self.buttons.as_deref() {
            *self = Self::new(kept);
        }
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("boxing", "Boxing")]
    }

    fn page<'a>(&'a self, _: &str, _: Room<'a>, p: &mut Page<'a, Act<()>>) {
        // $392C uses the stance already set at $358C. A block reduces
        // the damage at $4294.
        p.el("div", &["ring"], |p| {
            p.say("b", &[], "Punch");
            p.say("div", &[], &self.punch);
            p.say("b", &["guard"], "Guard");
            p.say("div", &[], "Between punches, leave the D-pad centred to guard your body. Hold Up alone to guard your head.");
            p.say("div", &[], "Choose your guard early. A blocked punch can still hurt.");
        });
    }

    fn ask(&mut self, _: (), _: &mut Kept) -> Option<&'static str> {
        None
    }
}
