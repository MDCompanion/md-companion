// SPDX-License-Identifier: GPL-3.0-only
//! Shining Force CD (Mega-CD, Europe). Check the party, compare spells and weigh up equipment.

pub mod added;
mod look;
mod party;

use std::cell::Cell;
use mdengine::renderer::Renderer;
use mdpages::ui::{Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style};
use shared::facts::{self, Table};
use shared::pages::{Follows, Pages, Squares, THEME};
use shared::{Module, View};

/// Disc mark for MK-4656 -00, Europe. The game id below is its existing disc save key.
pub const DISC_MARK: &str = "08796304705E28D092D7932AE0FEE98B72BA5324";

pub static MODULE: Module = Module {
    game: &facts::Game {
        id: "cd-244c50f1",
        title: "Shining Force CD",
        six_button: false,
        speed_steps: false,
        tall_table: false,
        button_names: Table(&[("A", "Open choices and confirm"), ("B", "Cancel or inspect the field"), ("C", "Open choices and confirm")]),
        touch_names: Table(&[]),
        right_stick: Table(&[]),
        title_buttons: &[],
        buttons_help: Some("<b>Start</b> skips the opening story, and opens game options from the title. While inspecting the field with <b>B</b>, <b>A</b> on a unit shows detailed figures where available and <b>C</b> quick ones."),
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
    view: || Box::new(Planner::default()),
    pages: Some(&Pages {
        rows: &[THEME],
        squares: Squares { left: false, top: false },
        open: |with| {
            let look = with.disc.and_then(look::from_disc);
            with.show(Planner { look, ..Planner::default() })
        },
        earlier: None,
    }),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

// Shining Force CD spell references by RPGClassics and Malik. Only levels with matching
// costs and footprints in both. No damage predictions or assumptions about learned spells.
#[derive(PartialEq)]
struct Spell {
    name: &'static str,
    // In level order: MP, maximum distance to the centre, effect.
    levels: &'static [(u8, u8, &'static str)],
    tip: &'static str,
}

const SPELLS: &[Spell] = &[
    Spell {
        name: "Heal",
        levels: &[(3, 1, "Up to 15 HP"), (5, 2, "Up to 15 HP"), (10, 3, "Up to 30 HP"), (20, 1, "Full HP")],
        tip: "Beside your ally, Heal 1 saves 2 MP over Heal 2 for the same healing. Both can heal the caster.",
    },
    Spell {
        name: "Aura",
        levels: &[(7, 3, "5 squares"), (11, 3, "13 squares"), (15, 3, "13 squares"), (20, 0, "Whole Force")],
        tip: "Aura 1 and 2 heal up to 15 HP each. The extra 4 MP expands the cross to a diamond two steps from the centre.",
    },
    Spell {
        name: "Blaze",
        levels: &[(2, 2, "One foe"), (6, 2, "5 squares"), (10, 2, "5 squares")],
        tip: "For a group, centre the flames on a foe with neighbours above, below or to either side. Diagonals miss.",
    },
    Spell {
        name: "Freeze",
        levels: &[(3, 2, "One foe"), (7, 2, "5 squares"), (12, 3, "5 squares")],
        tip: "Freeze 3 reaches one square farther than Freeze 2. Both hit the centre and its four neighbours, excluding diagonals.",
    },
    Spell {
        name: "Bolt",
        levels: &[(8, 2, "5 squares"), (15, 3, "13 squares"), (20, 3, "13 squares"), (20, 3, "One foe")],
        tip: "At 20 MP choose Bolt 3 for a group or Bolt 4 for one foe. The 13 squares include diagonals and extend two steps along each arm.",
    },
];

#[derive(Clone, PartialEq)]
enum Pick {
    Budget,
    Spell(&'static Spell),
    Distance(u8),
}

struct Planner {
    budget: bool,
    spell: &'static Spell,
    distance: u8,
    changed: bool,
    showing_party: Cell<bool>,
    party: Option<party::Party>,
    look: Option<Look>,
}

impl Default for Planner {
    fn default() -> Self {
        Self { budget: false, spell: &SPELLS[0], distance: 1, changed: false, showing_party: Cell::new(false), party: None, look: None }
    }
}

impl View for Planner {
    type Seen = ();
    fn read(&mut self, _rom: &[u8], _ram: &[u8], _frame: u64) {}
}

impl Follows for Planner {}

impl Game for Planner {
    type Ask = Pick;

    const STYLE: Style = Style {
        sheets: &["
            .magic { height: 100%; overflow-y: auto; font-size: calc(var(--mm) * 4.5); line-height: 1.3; }
            .magic .choices { display: flex; flex-wrap: wrap; gap: 0.3em; margin-bottom: 0.4em; }
            .magic button { display: flex; align-items: center; justify-content: center; min-height: calc(var(--mm) * 10); padding: 0 0.5em; background: #202b42; color: #f1f5fc; border: 2px solid #526382; border-radius: 0.3em; }
            .magic button.on { background: #16495e; border-color: #84e4ff; }
            .magic .level { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 0 0.4em; padding: 0.2em 0; border-top: 1px solid #444e61; }
            .magic .field { padding-right: calc(var(--mm) * 2); }
            .magic .field .level { padding: 0; }
            .magic b { color: #f6d690; font-weight: bold; }
            .magic .far { color: #ffb7a5; }
            .magic .gain { color: #a9edbc; }
            .magic .reach { width: 100%; height: 52%; background: #0b1523; }
            .magic .tip { margin-top: 0.4em; color: #a9e6fa; }
        "],
        letters: [5.0, 6.0],
        look: &["
            .look .magic { color: var(--gs-text); font-size: var(--gs-body); }
            .look .spells { padding-right: calc(var(--mm) * 2); line-height: 1.1; }
            .look .spells .choices { margin-bottom: 0.1em; }
            .look .spells .level { padding: 0; }
            .look .spells .tip { margin-top: 0.1em; }
            .look .magic button { box-sizing: border-box; padding: var(--gs-button-fw); background: var(--gs-back); color: var(--gs-text); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); white-space: normal; }
            .look .magic button.on { background: var(--gs-back); color: var(--gs-gold); text-decoration: underline dotted; }
            .look .magic .level { border-top: 1px solid var(--gs-bronze); }
            .look .magic b { color: var(--gs-gold); font-weight: normal; }
            .look .magic .tip { color: var(--gs-text); }
            .look .magic .reach { background: var(--gs-back); margin: 0.2em 0; border-top: 1px solid var(--gs-bronze); border-bottom: 1px solid var(--gs-bronze); }
        "],
    };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            "spell-choice" => Now::Chosen(self.spell.name.into()),
            "spell-distance" => Now::Chosen(match self.distance {
                1 => "1 square".into(),
                n => format!("{n} squares"),
            }),
            "ally-mp" => Now::Chosen(if self.budget { "On" } else { "Off" }.into()),
            _ => Now::Unknown,
        }
    }

    fn after_frame(&mut self, console: &Console, _kept: &mut Kept) {
        if !self.showing_party.get() && !self.budget {
            self.party = None;
            return;
        }
        let party = if mdpages::console::is_dark(console.vdp) { None } else { party::read(console.ram) };
        if self.party != party {
            self.party = party;
            self.changed = true;
        }
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.changed |= self.party.take().is_some();
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("spells", "Spell range"), Entry::new("party", "Party")]
    }

    fn page<'a>(&'a self, id: &str, _room: Room<'a>, p: &mut Page<'a, Act<Pick>>) {
        self.showing_party.set(id == "party");
        // The Party field list keeps its own margin for the scroll bar.
        let classes: &[&str] = if id == "party" { &["magic"] } else { &["magic", "spells"] };
        p.el("div", classes, |p| {
            if id == "party" {
                return party::draw(self.party.as_ref(), p);
            }
            p.el("div", &["choices"], |p| {
                for spell in SPELLS {
                    let class = if self.spell == spell { "on" } else { "" };
                    p.button(&[class], Act::Do(Pick::Spell(spell)), |p| p.text(spell.name));
                }
            });
            p.say("div", &[], "Choose a spell and count to its centre. A diagonal takes two steps.");
            p.el("div", &["choices"], |p| {
                for (distance, label) in [(1, "1 square"), (2, "2 squares"), (3, "3 squares")] {
                    let class = if self.distance == distance { "on" } else { "" };
                    p.button(&[class], Act::Do(Pick::Distance(distance)), |p| p.text(label));
                }
            });
            let budget = self.party.as_ref().filter(|_| self.budget).and_then(party::Party::budget);
            p.el("div", &["choices"], |p| {
                p.button(&[if self.budget { "on" } else { "" }], Act::Do(Pick::Budget),
                    |p| p.text(if self.budget { "Use ally MP: On" } else { "Use ally MP: Off" }));
            });
            if let Some((name, available)) = budget {
                p.say("div", &["tip"], &format!("{name} · {available} MP · if learned · Unverified"));
            } else if self.budget {
                p.say("div", &["tip"], "Waiting for an acting ally with a magic gauge.");
            }
            for (i, &(mp, reach, effect)) in self.spell.levels.iter().enumerate() {
                p.el("div", &["level"], |p| {
                    p.say("b", &[], &format!("{} {} · {mp} MP", self.spell.name, i + 1));
                    if reach != 0 && reach < self.distance {
                        p.say("span", &["far"], &format!("Too far · range {reach}"));
                    } else {
                        p.say("span", &[], effect);
                        if let Some((_, available)) = budget {
                            if available < mp {
                                p.say("span", &["far"], &format!("{} MP short", mp - available));
                            } else {
                                let casts = available / mp;
                                let unit = if casts == 1 { "cast" } else { "casts" };
                                p.say("span", &["gain"], &format!("{casts} {unit} · {} MP after one", available - mp));
                            }
                        }
                    }
                });
            }
            p.say("div", &["tip"], self.spell.tip);
            p.say("div", &[], "Selected levels only. Check your spells and MP in the game.");
        });
    }

    fn ask(&mut self, pick: Pick, _kept: &mut Kept) -> Option<&'static str> {
        match pick {
            Pick::Budget => {
                self.budget = !self.budget;
                self.party = None;
            }
            Pick::Spell(spell) => self.spell = spell,
            Pick::Distance(distance) => self.distance = distance,
        }
        self.changed = true;
        None
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }
}

#[test]
fn spell_distances() {
    use mdpages::{ui::{Did, Screen}, Surface};
    let screen = Screen { width: 1280.0, height: 960.0, unit: 8.0, ratio: 2.0 };
    let mut pages = Surface::new(Planner::default(), screen, Kept::default()).ok().unwrap();
    assert!(pages.nav.open("spells", 0.0));
    pages.show(0.0);
    assert!(!pages.ui().said().contains("Too far"));
    for (pick, price, far) in [
        (Pick::Distance(2), "Heal 2 · 5 MP", 2),
        (Pick::Spell(&SPELLS[2]), "Blaze 2 · 6 MP", 0),
        (Pick::Distance(3), "Blaze 3 · 10 MP", 3),
    ] {
        assert!(pages.ui().rect(&Act::Do(pick.clone())).is_some());
        assert!(pages.did(Did::Pressed(Act::Do(pick)), 0.0));
        assert!(pages.changed());
        pages.show(0.0);
        assert!(pages.ui().faults().is_empty());
        let words = pages.ui().said();
        assert!(words.contains(price));
        assert_eq!(words.matches("Too far").count(), far);
        assert!(!pages.changed());
    }
}
