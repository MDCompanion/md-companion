// SPDX-License-Identifier: GPL-3.0-only
//! A few choices to practise, using actions because the game lets players change the buttons.
//! Command reference: Zachary1021, Guide and Move List (32X), controls and individual fighters.
//! https://gamefaqs.gamespot.com/sega32x/584378-virtua-fighter/faqs/81235

use mdpages::ui::Page;
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::pages::Follows;

#[derive(PartialEq)]
pub(super) struct Fighter {
    name: &'static str,
    throw: &'static str,
    strikes: &'static str,
    alternative: (&'static str, &'static str),
}

static FIGHTERS: &[Fighter] = &[
    Fighter {
        name: "Akira",
        throw: "Away + Punch",
        strikes: "Punch, Kick",
        alternative: ("Elbow against a low guard", "Toward + Punch"),
    },
    Fighter {
        name: "Pai",
        throw: "Punch + Guard",
        strikes: "Punch, Punch, Punch",
        alternative: ("Sweep under a high guard", "Down + Kick + Guard"),
    },
    Fighter {
        name: "Lau",
        throw: "Away + Punch",
        strikes: "Punch, Punch, Kick",
        alternative: ("Elbow against a low guard", "Toward + Punch"),
    },
    Fighter {
        name: "Wolf",
        throw: "Toward + Punch",
        strikes: "Punch, Punch, Punch",
        alternative: ("Knee against a low guard", "Toward + Kick"),
    },
    Fighter {
        name: "Jeffry",
        throw: "Punch + Guard",
        strikes: "Down-toward + Punch, Punch",
        alternative: ("Knee against a low guard", "Toward + Kick"),
    },
    Fighter {
        name: "Kage",
        throw: "Away + Punch",
        strikes: "Punch, Punch, Kick",
        alternative: ("Sweep under a high guard", "Toward, Toward + Kick"),
    },
    Fighter {
        name: "Sarah",
        throw: "Punch + Guard",
        strikes: "Punch, Down + Kick",
        alternative: ("Low kick under a high guard", "Down + Kick + Guard"),
    },
    Fighter {
        name: "Jacky",
        throw: "Punch + Guard",
        strikes: "Punch, Punch, Toward + Punch",
        alternative: ("Knee against a low guard", "Toward + Kick"),
    },
    Fighter {
        name: "Dural",
        throw: "Punch + Guard",
        strikes: "Toward + Punch, Kick",
        alternative: ("Knee against a low guard", "Toward + Kick"),
    },
];

const STYLE: &str = "
.vf { box-sizing: border-box; height: 100%; overflow-y: auto; padding: .45em; line-height: 1.25; background: #0c1624; color: #e4efff; }
.vf .pick { display: flex; flex-wrap: wrap; gap: .4em; margin: .45em 0; }
.vf button { min-height: calc(12 * var(--mm)); padding: .2em .6em; background: #173960; color: #ffffff; border: 2px solid #76bfff; border-radius: .3em; font-weight: bold; }
.vf .pick button { flex: 1 1 calc(42 * var(--mm)); }
.vf .head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .3em; }
.vf .name { font-weight: bold; font-size: 1.3em; color: #ffda69; }
.vf .move { margin: .35em 0; padding: .25em .55em; background: #172a40; }
.vf .input { font-size: 1.2em; color: #ffda69; font-weight: bold; }
";

#[derive(Default)]
pub(super) struct Card(Option<&'static Fighter>);

impl Follows for Card {}

impl Game for Card {
    type Ask = Option<&'static Fighter>;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [4.5, 4.5], look: &[] };
    const FIRST: &'static str = "moves";

    fn after_frame(&mut self, _console: &Console, _kept: &mut Kept) {}

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("moves", "Moves")]
    }

    fn page<'a>(&'a self, _id: &str, _room: Room<'a>, p: &mut Page<'a, Act<Self::Ask>>) {
        p.el("div", &["vf"], |p| {
            let Some(fighter) = self.0 else {
                p.say("div", &["name"], "Choose a move card");
                p.el("div", &["pick"], |p| {
                    for fighter in FIGHTERS {
                        p.button(&[], Act::Do(Some(fighter)), |p| p.text(fighter.name));
                    }
                });
                p.say("div", &[], "Hold Guard to block high and mid attacks. Hold Down + Guard for low attacks.");
                return;
            };
            p.el("div", &["head"], |p| {
                p.el("div", &["name"], |p| {
                    p.text(fighter.name);
                    p.text("'s moves");
                });
                p.button(&[], Act::Do(None), |p| p.text("Other cards"));
            });
            for (label, input) in [
                ("Close throw against a standing guard", fighter.throw),
                ("Strike sequence", fighter.strikes),
                fighter.alternative,
            ] {
                p.el("div", &["move"], |p| {
                    p.say("div", &[], label);
                    p.say("div", &["input"], input);
                });
            }
            p.say("div", &[], "Plus means together. Commas separate steps.");
            p.say("div", &[], "Opponent on your left? Toward is left and Away is right. Reverse both when you swap sides.");
        });
    }

    fn ask(&mut self, pick: Self::Ask, _kept: &mut Kept) -> Option<&'static str> {
        self.0 = pick;
        None
    }
}

#[test]
fn changing_cards_changes_the_throw() {
    use mdpages::ui::{Did, Screen};
    use mdpages::Surface;

    let screen = Screen { width: 1280.0, height: 960.0, unit: 8.0, ratio: 2.0 };
    let mut panel = Surface::new(Card::default(), screen, Kept::default()).ok().unwrap();
    panel.show(0.0);
    for (name, throw) in [("Akira", "Away + Punch"), ("Pai", "Punch + Guard")] {
        let fighter = FIGHTERS.iter().find(|f| f.name == name).unwrap();
        panel.did(Did::Pressed(Act::Do(Some(fighter))), 0.0);
        panel.show(0.0);
        assert_eq!(panel.game.0.unwrap().throw, throw);
        panel.did(Did::Pressed(Act::Do(None)), 0.0);
        assert!(panel.game.0.is_none());
    }
}
