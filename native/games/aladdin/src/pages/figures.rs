// SPDX-License-Identifier: GPL-3.0-only
//! The pages Status, Foes, Guardian and Pedlar.

use super::{Ask, Sight, P};
use crate::level::{Guardian, PagesView, Trade};
use mdpages::ui::when;
use mdpages::Act;

/// `narrow`: a bar beside the picture.
pub fn status(p: &mut P, v: &PagesView, narrow: bool) {
    p.el("div", &["al"], |p| {
        if !v.on {
            p.say("h3", &[], "Not in a level");
            p.say("div", &["note"], "The status shows while a level is played.");
            return;
        }
        p.say("h3", &[], v.level);
        // The lamp's smoke as the game draws it, one mark a point of health.
        p.el("div", &["lamp"], |p| {
            for n in 0..v.largest {
                p.say("i", &[when(n < v.health, "on")], "●");
            }
        });
        p.el("div", &["rows", when(narrow, "narrow")], |p| {
            let mut row = |label: &str, value: String, last: bool| {
                let both = |p: &mut P| {
                    p.say("span", &[], label);
                    p.say("b", &[when(last, "bad")], &value);
                };
                if narrow { p.el("div", &["line"], both) } else { both(p) }
            };
            row("Health", format!("{} of {}", v.health, v.largest), v.health <= 1);
            row("Lives", v.lives.to_string(), v.lives <= 1);
            row("Apples", v.apples.to_string(), v.apples == 0);
            row("Gems", v.gems.to_string(), false);
            row("Continues", v.continues.to_string(), false);
        });
    });
}

/// As many foes as the page holds under each other.
const MOST_FOES: usize = 4;

pub fn foes(p: &mut P, s: &Sight) {
    let foes = &s.view.foes;
    p.el("div", &["al al-page"], |p| {
        if foes.is_empty() {
            p.say("h3", &[], "No foe near");
            p.say("p", &[], "See how many sword hits or apples each nearby foe takes.");
            p.say("p", &["good"], "Strike a thrown knife with the sword: it flies back at them.");
            return;
        }
        let high = ((s.room.height / s.room.unit - 14.0) / MOST_FOES as f32 - 2.0).min(17.0);
        p.el("div", &["al-foes"], |p| {
            p.el("span", &[], |_| {});
            p.el("span", &[], |_| {});
            p.say("b", &[], "Sword");
            p.say("b", &[], "Apples");
            for f in foes.iter().take(MOST_FOES) {
                p.el("div", &["art"], |p| {
                    s.picture(p, f.name, high, 17.0);
                });
                p.el("div", &[], |p| {
                    p.say("div", &[], f.name);
                    if !f.note.is_empty() {
                        p.say("div", &["tip"], f.note);
                    }
                });
                for takes in [f.sword, f.apple] {
                    p.say("b", &[when(takes.is_none(), "none")], &takes.map_or("No".into(), |n| n.to_string()));
                }
            }
        });
    });
}

pub fn guardian(p: &mut P, guardian: Option<&Guardian>, how: bool) {
    p.el("div", &["al al-page"], |p| {
        let Some(g) = guardian else {
            return p.say("p", &[], "Hits appear during guardian fights.");
        };
        p.say("h3", &[], g.name);
        p.say("div", &["huge"], &g.left.to_string());
        let left = match (g.with, g.left) {
            ("apples", 1) => "apple left",
            ("apples", _) => "apples left",
            (_, 1) => "hit left",
            _ => "hits left",
        };
        p.say("p", &[], &format!("{left} of {}", g.all));
        p.el("div", &["al-pips"], |p| {
            for n in 0..g.all {
                p.el("i", &[when(n < g.left, "on")], |_| {});
            }
        });
        if how {
            p.say("p", &[], g.how);
            if !g.after.is_empty() {
                p.say("p", &[], g.after);
            }
        }
        p.button(&["al-tap", when(how, "on")], Act::Do(Ask::How), |p| p.text(if how { "Hide how" } else { "Show how" }));
    });
}

/// Gems for a life and for a wish.
const LIFE: i32 = 5;
const WISH: i32 = 10;
/// The most lives there are.
const MOST_LIVES: i32 = 9;

fn gems(n: i32) -> &'static str {
    if n == 1 { "gem" } else { "gems" }
}

/// Compare a life with a continue at the current difficulty.
fn advice(t: &Trade) -> String {
    if t.lives < MOST_LIVES && t.gems < LIFE {
        return format!("{} more {} for a life.", LIFE - t.gems, gems(LIFE - t.gems));
    }
    let first = if t.lives >= MOST_LIVES {
        "You already have nine lives."
    } else if t.lives == MOST_LIVES - 1 {
        "You can only buy one more life."
    } else {
        "Ten gems buy 2 lives or 1 wish."
    };
    format!("{first} A continue brings {} lives, but starts the level again and takes gems and Genies.", t.again)
}

/// What the Genie's mouth shows, and how often in a hundred: the game never shows the same twice running.
static BONUS: &[(&str, i32)] = &[("Extra life", 16), ("1 gem", 23), ("5 apples", 23), ("Jafar: all tries lost", 38)];

pub fn pedlar(p: &mut P, trade: Option<&Trade>) {
    p.el("div", &["al al-page"], |p| {
        let Some(t) = trade else {
            return p.say("p", &[], "Play to see the pedlar’s prices and the Genie’s bonus.");
        };
        if !t.bonus {
            p.el("div", &["al-shop"], |p| {
                p.say("h3", &[], "Pedlar");
                p.say("b", &[], "Yours");
                p.say("b", &[], &format!("{} {}", t.gems, gems(t.gems)));
                let life = ("A life", LIFE, "Lives", t.lives, (t.lives + 1).min(MOST_LIVES));
                let wish = ("A wish", WISH, "Continues", t.wishes, t.wishes + 1);
                for (name, price, what, from, to) in [life, wish] {
                    p.say("span", &[], &format!("{name}: {price} gems"));
                    if !t.at_stall || to == from {
                        p.say("b", &[], &format!("{what} {from}"));
                        p.say("b", &[], if to == from { "Full" } else { "" });
                        continue;
                    }
                    let left = t.gems - price;
                    let can = left >= 0;
                    p.say("b", &[when(can, "good")], &format!("{what} {from} → {to}"));
                    p.say("b", &[when(!can, "bad")], &if can { format!("{left} left") } else { format!("{} short", -left) });
                }
            });
            if t.at_stall {
                p.say("p", &[], &advice(t));
                match (t.lives < MOST_LIVES && t.gems >= LIFE, t.gems >= WISH) {
                    (true, true) => p.say("p", &[], "Press Up at the face for a life or at the scroll for a wish."),
                    (true, false) => p.say("p", &[], "Press Up at the face for a life."),
                    (false, true) => p.say("p", &[], "Press Up at the scroll for a wish."),
                    (false, false) => {}
                }
            }
        }
        p.el("div", &["al-shop"], |p| {
            p.say("h3", &[], "Genie’s bonus");
            p.say("b", &[], "Tries");
            p.say("b", &[when(t.tokens > 0, "good")], &t.tokens.to_string());
            for (gives, often) in BONUS {
                p.say("span", &[], gives);
                p.say("b", &[], "");
                p.say("b", &[], &format!("{often} in 100"));
            }
        });
        if t.bonus {
            p.say("p", &[], "Watch the mouth: each picture stands for a sixth of a second. Jafar takes every try you still have.");
            p.el("span", &[], |_| {});
        }
    });
}
