// SPDX-License-Identifier: GPL-3.0-only
//! The moves of the fighter in the ring, and a guide to Shadow's teleport, on the European Mega-CD disc.

pub mod added;
mod look;
mod moves;

use mdengine::renderer::Renderer;
use mdpages::ui::{when, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use moves::{buttons, Fighter, Move};
use shared::facts::{self, Table};
use shared::pages::{button_names, Follows, Pages, Row, Squares, UNASSIGNED};
use shared::{Module, View};

pub const DISC_MARK: &str = "A4387A6585F5B4D57A675FC14F6E9F41C6B00CBD";

pub static MODULE: Module = Module {
    game: &facts::Game {
        id: "cd-55df7a38",
        title: "Eternal Champions: Challenge From the Dark Side",
        six_button: false,
        speed_steps: false,
        tall_table: false,
        button_names: Table(&[("Start", "Switch the set of attacks")]),
        touch_names: Table(&[]),
        right_stick: Table(&[]),
        title_buttons: &[],
        buttons_help: Some("On the game's three buttons, <b>Start</b> switches between two sets of attacks. In Moves, those under Second set use that set, not extra buttons on your controller."),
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
    view: || Box::new(Shadow),
    pages: Some(&Pages {
        rows: &[shared::pages::THEME, MOVE_LIST],
        squares: Squares { left: false, top: false },
        open: |with| {
            let own = button_names(&with.kept);
            let list = with.kept.get(MOVE_LIST.name) != Some("off");
            with.show(Moves { cards: [None, None], list, own, changed: false, look: None })
        },
        earlier: None,
    }),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

const MOVE_LIST: Row = Row {
    name: "move-list",
    label: "Move list",
    choices: &[("on", "On"), ("off", "Off")],
    normal: "on",
    hint: "In a fight, list your fighter's moves on the Moves panel. Off keeps Shadow's teleport card.",
};

struct Shadow;

impl View for Shadow {
    type Seen = ();
    fn read(&mut self, _rom: &[u8], _ram: &[u8], _frame: u64) {}
}

/// What a fighter's part of the page shows. It changes with the fighter, or when a move comes within or out of reach.
struct Card {
    id: i32,
    moves: Vec<Move>,
    reach: i32,
}

struct Moves {
    cards: [Option<Card>; 2],
    /// The Move list choice. While it is off no list is read.
    list: bool,
    /// A, B, C and Start as the player has them.
    own: [String; 4],
    changed: bool,
    /// The game's own look, once a fight has shown it whole.
    look: Option<Look>,
}

impl Follows for Moves {}

/// The dearest cost that the fighter can pay now.
fn reach(moves: &[Move], strength: i32) -> i32 {
    moves.iter().map(|m| m.cost).filter(|&cost| cost <= strength).max().unwrap_or(0)
}

/// Shadow's number, the first in the game's list.
const SHADOW: i32 = 2;

/// The page in the game's look: the name in its gold, costs in gold, lines in its red, what is out of reach in grey.
const LOOK: &str = "
.look .shadow-guide { background: transparent; color: var(--gs-text); line-height: 1.1; }
.look .shadow-guide .part { border-color: var(--gs-red); }
.look .shadow-guide .heading { color: var(--gs-gold); font-size: var(--gs-head); }
.look .shadow-guide .move { color: var(--gs-text); }
.look .shadow-guide .cost { color: var(--gs-gold); font-size: var(--gs-head); line-height: 1; }
.look .shadow-guide .dear, .look .shadow-guide .dear .move, .look .shadow-guide .dear .cost { color: var(--gs-far); }
";

// European disc file offsets. SUB.BIN $642E/$64BE maps the pad and its
// three-button switch. PLYR.CO $145A selects Shadow's list. Entry $2044
// needs 15 at $1A74 and a fresh A+B+C at $1DC6. SHA.CO $24D0 deducts 15.
// The destination is a separate held input at $2626. $26AA and $26D8 use
// the edges of the screen. $274C uses the opponent and checks both edges.
impl Game for Moves {
    type Ask = ();

    const STYLE: Style = Style {
        sheets: &["
            .shadow-guide { height: 100%; overflow-y: auto; background: #131427; color: #f7f5ff; font-size: calc(4.5 * var(--mm)); line-height: 1.25; }
            .shadow-guide .part { padding: .45em .6em; border-bottom: 2px solid #484567; }
            .shadow-guide .heading { color: #ffd785; font-weight: bold; font-size: 1.15em; }
            .shadow-guide .move { color: #89f2dc; font-weight: bold; margin-top: .25em; }
            .shadow-guide .row { display: flex; align-items: flex-start; gap: .6em; margin-top: .3em; }
            .shadow-guide .row .move { margin-top: 0; }
            .shadow-guide .set { margin-top: .5em; }
            .shadow-guide .way { flex: 1 1 0; min-width: 0; }
            .shadow-guide .cost { flex: none; color: #ffd785; font-weight: bold; }
            .shadow-guide .dear, .shadow-guide .dear .move, .shadow-guide .dear .cost { color: #9a96b8; }
        "],
        letters: [5.2, 6.4],
        look: &[LOOK],
    };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, console: &Console, kept: &mut Kept) {
        if self.look.is_none() && console.frame % 30 == 0 {
            self.look = look::live(&console.vdp.vram[..], &console.vdp.cram, &console.vdp.reg[..]);
            self.changed |= self.look.is_some();
        }
        let own = button_names(kept);
        let renamed = own != self.own;
        self.own = own;
        // Again now and then: when a fighter is first seen, the game may still be loading the lists.
        let again = renamed || console.frame % 32 == 0;
        self.changed |= renamed;
        let list = kept.get(MOVE_LIST.name) != Some("off");
        self.changed |= self.list != list;
        self.list = list;
        if !list {
            self.cards = [None, None];
            return;
        }
        for (card, fighter) in self.cards.iter_mut().zip(moves::people(console.ram)) {
            let Some(Fighter { id, strength }) = fighter else {
                self.changed |= card.take().is_some();
                continue;
            };
            if again || card.as_ref().is_none_or(|c| c.id != id) {
                let moves = moves::moves(console.ram, id, &self.own);
                if card.as_ref().is_none_or(|c| c.id != id || c.moves != moves) {
                    *card = Some(Card { id, moves, reach: -1 });
                }
            }
            let Some(card) = card else { continue };
            let reach = reach(&card.moves, strength);
            self.changed |= card.reach != reach;
            card.reach = reach;
        }
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.cards = [None, None];
        self.changed = true;
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("teleport", "Moves")]
    }

    fn page<'a>(&'a self, _id: &str, _room: Room<'a>, p: &mut Page<'a, Act<()>>) {
        let cards: Vec<&Card> = self.cards.iter().flatten().filter(|card| !card.moves.is_empty()).collect();
        let press = |set: i32| buttons(set, &self.own).0;
        let switch = if self.own[3] == UNASSIGNED { format!("MD Start: {UNASSIGNED}") } else { format!("{} switches", self.own[3]) };
        p.el("div", &["shadow-guide"], |p| {
            for card in &cards {
                p.el("div", &["part"], |p| {
                    p.say("div", &["heading"], moves::name(card.id));
                    p.say("div", &[], "Grey moves need more Inner Strength. Costs out of 52. ? means unknown.");
                    // The first set's moves, then the second's, each in the game's order: by reach the list would jump in a fight.
                    let mut headed = false;
                    for m in card.moves.iter().filter(|m| !m.second).chain(card.moves.iter().filter(|m| m.second)) {
                        if m.second && !headed {
                            headed = true;
                            p.say("div", &["heading", "set"], &format!("Second set ({switch})"));
                        }
                        p.el("div", &["row", when(m.cost > card.reach, "dear")], |p| {
                            p.el("div", &["way"], |p| {
                                if !m.name.is_empty() {
                                    p.say("div", &[], m.name);
                                }
                                p.say("div", &["move"], &m.how);
                                if m.name == "Vendetta" {
                                    p.say("div", &[], "Close to a dizzy opponent with little health left, in the round that wins the match.");
                                }
                            });
                            if m.cost > 0 {
                                p.say("div", &["cost"], &m.cost.to_string());
                            } else {
                                // A zero in the command list alone does not establish what the move spends.
                                p.say("div", &["cost"], "?");
                            }
                        });
                    }
                });
            }
            if cards.is_empty() {
                let line = if self.list {
                    "Your fighter's moves appear here once a fight begins."
                } else {
                    "The move list is off. Switch it on with Move list under Display > Second screen."
                };
                p.el("div", &["part"], |p| p.say("div", &[], line));
            }
            // Before a fight, and in Shadow's own.
            if cards.is_empty() || cards.iter().any(|card| card.id == SHADOW) {
                p.el("div", &["part"], |p| {
                    p.say("div", &["heading"], "Shadow's teleport");
                    p.say("div", &[], "Costs 15 Inner Strength. A full meter holds 52.");
                    p.say("div", &["move"], &format!("Use the first set. Stand still and tap {} together.", press(0x70)));
                });
                p.el("div", &["part"], |p| {
                    p.say("div", &["heading"], "While Shadow is hidden");
                    p.say("div", &[], "Release all buttons to appear beside your opponent.");
                    p.say("div", &["move"], &format!("Hold {} for the left edge.", press(0x50)));
                    p.say("div", &["move"], &format!("Hold {} for the right edge.", press(0x30)));
                });
            }
            p.el("div", &["part"], |p| {
                let start = &self.own[3];
                if start == UNASSIGNED {
                    p.say("div", &[], "MD Start is Unassigned. Assign it in Controls to switch between attack sets.");
                } else {
                    p.say("div", &[], &format!("{start} switches {} between the game's first and second set of buttons.", moves::three(&self.own)));
                }
                p.say("div", &[], "For the game’s default button layout. A change made in the game’s options is not shown here.");
            });
        });
    }

    fn ask(&mut self, _: (), _kept: &mut Kept) -> Option<&'static str> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mdengine::vdp::Vdp;

    #[test]
    fn move_list_off_drops_the_lists_and_reads_none() {
        let card = Card { id: SHADOW, moves: Vec::new(), reach: 0 };
        let mut pages = Moves { cards: [Some(card), None], list: true, own: button_names(&Kept::default()), changed: false, look: None };
        let mut kept = Kept::default();
        kept.set(MOVE_LIST.name, "off");
        let vdp = Vdp::new(false);
        pages.after_frame(&Console { rom: &[], ram: &[], more: &[], vdp: &vdp, battery: &[], frame: 0 }, &mut kept);
        assert!(pages.cards.iter().all(Option::is_none) && pages.changed());
        pages.after_frame(&Console { rom: &[], ram: &[], more: &[], vdp: &vdp, battery: &[], frame: 32 }, &mut kept);
        assert!(!pages.changed(), "nothing changes while it stays off");
    }
}
