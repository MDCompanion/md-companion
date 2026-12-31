// SPDX-License-Identifier: GPL-3.0-only
//! Which guard stops Low Fierce? The answer depends on the attacker.

use mdpages::ui::Page;
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::pages::Follows;

// MK-84705-00. The fighter index selects a name at $1EA0E and a move table at $1D148.
// $F25A selects move 7 for close standing Low Fierce and 11 when crouched.
// $FFF8 looks up its record. $FA1E tests the guard exceptions in the word at +10.
#[derive(PartialEq)]
enum Guard {
    Crouching,
    Standing,
    Either,
}

#[derive(PartialEq)]
pub(super) struct Fighter(&'static str, Guard);

static FIGHTERS: &[Fighter] = &[
    Fighter("Sauron", Guard::Crouching),
    Fighter("Blizzard", Guard::Crouching),
    Fighter("Talon", Guard::Crouching),
    Fighter("Vertigo", Guard::Either),
    Fighter("Armadon", Guard::Either),
    Fighter("Diablo", Guard::Crouching),
    Fighter("Chaos", Guard::Standing),
];

const STYLE: &str = "
.rage { box-sizing: border-box; height: 100%; overflow-y: auto; background: #17151d; color: #fff3da; padding: .5em; line-height: 1.25; }
.rage .head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .35em; }
.rage .title { font-size: 1.25em; font-weight: bold; color: #ffcc7b; }
.rage .pick { display: flex; flex-wrap: wrap; gap: .4em; margin: .5em 0; }
.rage button { min-height: calc(12 * var(--mm)); padding: .2em .6em; border: 2px solid #ef9664; border-radius: .3em; background: #492927; color: #fff3da; font-weight: bold; }
.rage .pick button { flex: 1 1 calc(42 * var(--mm)); }
.rage .move { margin: .4em 0; padding: .25em .5em; background: #362427; }
.rage .block { margin: .4em 0; padding: .25em .5em; background: #183536; }
.rage .command { font-size: 1.1em; font-weight: bold; color: #ffffff; }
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
        p.el("div", &["rage"], |p| {
            let Some(fighter) = self.0 else {
                p.say("div", &["title"], "Low Fierce at close range");
                p.say("div", &[], "Pick the attacker to see how to strike and how to block.");
                p.el("div", &["pick"], |p| {
                    for fighter in FIGHTERS {
                        p.button(&[], Act::Do(Some(fighter)), |p| p.text(fighter.0));
                    }
                });
                return;
            };
            p.el("div", &["head"], |p| {
                p.el("div", &["title"], |p| {
                    p.text(fighter.0);
                    p.text(" up close");
                });
                p.button(&[], Act::Do(None), |p| p.text("Change fighter"));
            });
            let (attack, guard) = match fighter.1 {
                Guard::Standing => ("Stand and tap Low Fierce.", "Hold Away. A crouching guard leaves you open."),
                Guard::Crouching => ("Hold Down and tap Low Fierce.", "Hold Down + Away. A standing guard leaves you open."),
                Guard::Either => ("Hold Down and tap Low Fierce.", "Hold Away. Down + Away works too."),
            };
            p.el("div", &["move"], |p| {
                p.say("div", &[], "Attack");
                p.say("div", &["command"], attack);
            });
            p.el("div", &["block"], |p| {
                p.say("div", &[], "Block this attack");
                p.say("div", &["command"], guard);
                p.say("div", &[], "Opponent on your left? Away is right. Switch when you swap sides.");
            });
            // The pad setup ($C290) displays the defaults from $DAEC and $DAF4.
            p.say("div", &[], "Low Fierce defaults to C on a three-button pad and B on a six-button pad.");
        });
    }

    fn ask(&mut self, pick: Self::Ask, _kept: &mut Kept) -> Option<&'static str> {
        self.0 = pick;
        None
    }
}
