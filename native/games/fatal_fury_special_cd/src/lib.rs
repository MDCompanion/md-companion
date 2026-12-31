// SPDX-License-Identifier: GPL-3.0-only
//! Fatal Fury Special (European Mega-CD). A manual reference for Terry on the default pad.

use mdengine::renderer::Renderer;
use mdpages::ui::Page;
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::facts::{self, Table};
use shared::pages::{Follows, Pages, Squares};
use shared::{Module, View};

pub const DISC_MARK: &str = "1DABDCD80ED1278F3B5AC5345190C62FBE45EADF";

pub static MODULE: Module = Module {
    game: &facts::Game {
        id: "cd-0e7f24a2",
        title: "Fatal Fury Special",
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
    cartridges: &[],
    tweaks: &[],
    picture: || Box::new(Renderer::new()),
    view: || Box::new(Card),
    pages: Some(&Pages {
        rows: &[],
        squares: Squares { left: false, top: false },
        open: |with| with.show(Card),
        earlier: None,
    }),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

struct Card;

impl View for Card {
    type Seen = ();
    fn read(&mut self, _rom: &[u8], _ram: &[u8], _frame: u64) {}
}

impl Follows for Card {}

// Offsets in the European disc files. TITLEEUR $248/$290 and GAME2 $5EBE
// map the three-button defaults A and B to action bits 4 and 5.
// GAME $2FFA indexes Terry as fighter 1. His $16B3C command uses the mirrored
// directions at $F08A and dispatches special 7 to $17D7C, spawning the shot at $F16E.
// With no direction held, $8524 maps A+B to action 5. Its handler at $8A86
// checks the stage flag before changing depth in one of two directions.
impl Game for Card {
    type Ask = ();

    const STYLE: Style = Style {
        sheets: &["
            .ffmoves { height: 100%; overflow-y: auto; background: #111828; color: #f2f5ff; line-height: 1.25; font-size: calc(4.5 * var(--mm)); }
            .ffmoves .section { padding: .4em .55em; border-bottom: 2px solid #465371; }
            .ffmoves .title { color: #ffcf79; font-size: 1.2em; font-weight: bold; }
            .ffmoves .side { color: #a6d9ff; margin-top: .3em; }
            .ffmoves .command { font-size: 1.1em; font-weight: bold; }
        "],
        letters: [4.5, 5.0],
        look: &[],
    };

    fn after_frame(&mut self, _console: &Console, _kept: &mut Kept) {}

    fn changed(&mut self) -> bool {
        false
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("moves", "Terry's moves")]
    }

    fn page<'a>(&'a self, _id: &str, _room: Room<'a>, p: &mut Page<'a, Act<()>>) {
        p.el("div", &["ffmoves"], |p| {
            p.el("div", &["section"], |p| {
                p.say("div", &["title"], "Terry's moves");
                p.say("div", &[], "Default three-button controls");
            });
            p.el("div", &["section"], |p| {
                p.say("div", &["title"], "Fire a projectile");
                p.say("div", &[], "Roll the D-pad toward your opponent, then tap A.");
                p.say("div", &["side"], "Facing right");
                p.say("div", &["command"], "Down, down-right, right, A");
                p.say("div", &["side"], "Facing left");
                p.say("div", &["command"], "Down, down-left, left, A");
            });
            p.el("div", &["section"], |p| {
                p.say("div", &["title"], "Switch planes");
                p.say("div", &[], "On stages with two planes, let go of the D-pad.");
                p.say("div", &["command"], "Press A and B together.");
            });
        });
    }

    fn ask(&mut self, _: (), _kept: &mut Kept) -> Option<&'static str> {
        None
    }
}
