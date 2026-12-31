// SPDX-License-Identifier: GPL-3.0-only
//! The Family page: the heroes and whom they married, and on a tap what each marriage to come would bring.

use super::{ask, frame, P};
use crate::pages::read::story::{Choice, Family};
use crate::pages::read::Asked;
use crate::pages::Ask;
use mdpages::ui::when;

pub const STYLE: &str = "
.ps3-family .hero { flex: none; border: 2px solid #dfe4ec; padding: calc(var(--mm) * 1) calc(var(--mm) * 2); min-width: calc(var(--mm) * 24); text-align: center; display: flex; flex-direction: column; }
.ps3-family .sides { display: grid; grid-template-columns: 34fr 56fr 56fr; column-gap: calc(var(--mm) * 2); row-gap: calc(var(--mm) * 0.6); }
.ps3-family.slim .hero { min-width: 0; }
";

/// The words of the page with no family: before a game is loaded, or on a copy whose code is not known.
fn nothing(known: bool) -> &'static str {
    if known { "The family shows here once a game is loaded." } else { "Cannot tell for this copy who is in the family." }
}

pub fn family(p: &mut P, family: Option<&Family>, known: bool, asked: Asked, units: f32) {
    frame(p, "ps3-family", units, |p| {
        let Some(f) = family else { return p.text(nothing(known)) };
        p.el("div", &["row"], |p| {
            for i in 0..3 {
                if i > 0 {
                    p.say("b", &[], "-");
                }
                let hero = f.line.get(i);
                p.el("span", &["hero", when(i + 1 == f.line.len(), "lit")], |p| {
                    p.say("b", &["big"], hero.map_or("?", |h| h.hero));
                    let bride = match hero {
                        Some(h) if !h.bride.is_empty() => format!("and {}", h.bride),
                        Some(_) if f.choice.is_some() => "and ?".into(),
                        _ => "\u{a0}".into(),
                    };
                    p.say("span", &[], &bride);
                });
            }
        });
        let Some(choice) = &f.choice else {
            p.el("div", &["row"], |p| ask(p, asked.endings, Ask::Endings, "How it ends"));
            if asked.endings {
                p.say("div", &[], f.ending);
            }
            return;
        };
        if !asked.endings {
            p.el("div", &[], |p| {
                p.text("After the wedding only Mieu and Wren go on, with what they carry, and your meseta. ");
                p.say("span", &["good"], "Give them all you want to keep.");
            });
        }
        p.el("div", &["row"], |p| {
            ask(p, asked.brings, Ask::Brings, "What each marriage brings");
            ask(p, asked.endings, Ask::Endings, "What follows");
        });
        if asked.endings {
            stories(p, choice, f.now);
        } else if asked.brings {
            figures(p, choice);
        } else if choice.asked {
            p.say("div", &[], "Tap to see whom each choice gives you.");
        } else {
            let hero = f.line.last().map_or("", |h| h.hero);
            p.say("div", &[], &format!("The next wedding decides who comes after {hero}."));
        }
    });
}

/// The side under the game's cursor.
fn lit(choice: &Choice, side: usize) -> &str {
    when(side as i32 == choice.on, "lit")
}

fn stories(p: &mut P, choice: &Choice, generation: i32) {
    for (i, s) in choice.sides.iter().enumerate() {
        p.el("div", &[lit(choice, i)], |p| p.say("b", &["big"], &format!("{}: {}", s.bride, s.child)));
        p.say("div", &[], s.story);
        p.say("div", &[], &format!("{}{}", if generation > 0 { "The end: " } else { "" }, s.after));
    }
}

fn figures(p: &mut P, choice: &Choice) {
    p.el("div", &["sides"], |p| {
        p.say("span", &[], "");
        for (i, s) in choice.sides.iter().enumerate() {
            p.say("b", &["big", lit(choice, i)], &format!("{}: {}", s.bride, s.child));
        }
        for (n, (label, _)) in choice.sides[0].figures.iter().enumerate() {
            p.say("span", &[], label);
            for (i, s) in choice.sides.iter().enumerate() {
                p.say("span", &[lit(choice, i)], &s.figures[n].1);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    #[test]
    fn an_unknown_copy_does_not_wait_for_a_game() {
        assert_eq!(super::nothing(true), "The family shows here once a game is loaded.");
        assert_eq!(super::nothing(false), "Cannot tell for this copy who is in the family.");
    }
}
