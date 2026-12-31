// SPDX-License-Identifier: GPL-3.0-only
//! Space Harrier on the 32X. Compare both vertical controls before taking off.

use mdpages::ui::Page;
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::facts::{self, Cartridge, File, Table};
use shared::pages::{button_names, Follows, Pages, Squares};
use shared::{Module, View};

const TITLE: &str = "Space Harrier";

pub static MODULE: Module = Module {
    game: &facts::Game {
        id: "space-harrier-32x",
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
        size: 0x200000,
        files: &[File {
            sha1: "8B0495257FA5392EF9DDCC9C3BA1860AE58F4F3D",
            version: Some("MK-84505-00"),
            crc32: Some("5CAC3587"),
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
    fire: String,
    changed: bool,
}

impl Guide {
    fn new(kept: &Kept) -> Self {
        // The pad reader at ROM offset $40D3C maps A, B and C to bits 5–7.
        // $48978 treats all three as one trigger, repeating when held.
        let [a, b, c, _] = button_names(kept);
        Self {
            buttons: kept.get("buttons").map(str::to_owned),
            fire: format!("Press {a}, {b} or {c}. Hold to keep firing."),
            changed: true,
        }
    }
}

impl Follows for Guide {}

impl Game for Guide {
    type Ask = ();

    const STYLE: Style = Style {
        sheets: &["
            .harrier { height: 100%; overflow: auto; font-size: calc(var(--mm) * 4.8); line-height: 1.3; }
            .harrier b { display: block; color: #83e5ea; margin-top: 0.45em; }
            .harrier .fire { color: #ffda63; }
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
        vec![Entry::new("flight", "Flight")]
    }

    fn page<'a>(&'a self, _: &str, _: Room<'a>, p: &mut Page<'a, Act<()>>) {
        // $42A8C indexes the two labels. Left and Right swap the pad bits
        // used at $40C6E. A larger input at $4707C moves the pilot up at $48104.
        p.el("div", &["harrier"], |p| {
            p.say("div", &[], "In Options, select Up/Down and press Left or Right to switch.");
            p.say("b", &[], "Normal");
            p.say("div", &[], "Press Up to climb and Down to descend.");
            p.say("b", &[], "Reverse");
            p.say("div", &[], "Press Down to climb and Up to descend.");
            p.say("b", &["fire"], "Fire");
            p.say("div", &[], &self.fire);
        });
    }

    fn ask(&mut self, _: (), _: &mut Kept) -> Option<&'static str> {
        None
    }
}
