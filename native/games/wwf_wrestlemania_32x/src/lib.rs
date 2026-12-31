// SPDX-License-Identifier: GPL-3.0-only
//! A grapple reference for the US 32X cartridge. Both players choose their own actions.

use mdpages::ui::Page;
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::facts::{self, Cartridge, File, Table};
use shared::pages::{Follows, Pages, Squares};
use shared::{Module, View};

const TITLE: &str = "WWF WrestleMania: The Arcade Game";

pub static MODULE: Module = Module {
    game: &facts::Game {
        id: "wwf-wrestlemania-32x",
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
            sha1: "551EEDC963CBA0E1410B3D229B332EF9EA061469",
            version: Some("USA"),
            crc32: Some("61833503"),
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
    view: || Box::new(Grapple),
    pages: Some(&Pages {
        rows: &[],
        squares: Squares { left: false, top: false },
        open: |with| with.show(Grapple),
        earlier: None,
    }),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

struct Grapple;

impl View for Grapple {
    type Seen = ();
    fn read(&mut self, _rom: &[u8], _ram: &[u8], _frame: u64) {}
}

impl Follows for Grapple {}

const STYLE: &str = "
.grapple { box-sizing: border-box; height: 100%; overflow-y: auto; background: #101729; color: #f6f8ff; padding: .5em; line-height: 1.25; }
.grapple .attack { background: #223869; }
.grapple .counter { background: #572334; }
.grapple .move { margin: .45em 0; padding: .4em .65em; }
.grapple .input { font-size: 1.2em; font-weight: bold; color: #ffda72; }
";

impl Game for Grapple {
    type Ask = ();
    const STYLE: Style = Style { sheets: &[STYLE], letters: [4.5, 4.5], look: &[] };
    const FIRST: &'static str = "grapple";

    fn after_frame(&mut self, _console: &Console, _kept: &mut Kept) {}

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("grapple", "Grapple")]
    }

    fn page<'a>(&'a self, _id: &str, _room: Room<'a>, p: &mut Page<'a, Act<Self::Ask>>) {
        // $DA5C selects $D65A or $D75A. All eight wrestlers take a new action 1
        // with no direction in the paired hold (states $10/$11, e.g. $2E442).
        p.el("div", &["grapple"], |p| {
            p.say("div", &[], "Close grapples · Default game controls");
            p.el("div", &["move", "attack"], |p| {
                p.say("div", &[], "You've grabbed your opponent");
                p.say("div", &[], "Release the D-pad, whichever way you face.");
                p.say("div", &["input"], "Tap A on a three-button pad");
                p.say("div", &["input"], "Tap X on a six-button pad");
                p.say("div", &[], "The follow-up depends on your wrestler.");
            });
            // $18046 counts presses. $3B84E includes action 2 in the reversal
            // total. By contrast, the guard loop at $15008 reads the held bit.
            p.el("div", &["move", "counter"], |p| {
                p.say("div", &[], "Your opponent has grabbed you");
                p.say("div", &["input"], "Tap B rapidly to try a reversal");
                p.say("div", &[], "Release B between taps. Each fresh press counts.");
            });
            p.say("div", &[], "Before the grab, hold B to guard against strikes.");
        });
    }

    fn ask(&mut self, _ask: (), _kept: &mut Kept) -> Option<&'static str> {
        None
    }
}
