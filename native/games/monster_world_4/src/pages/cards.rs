// SPDX-License-Identifier: GPL-3.0-only
//! The Inventory and Goals pages, and the table of what a purchase changes.

use super::map::secret_words;
use super::style::LETTERS;
use super::{Ask, Sight, P};
use crate::compare::{Choice, Kind};
use crate::scripts::AreaLeft;
use crate::status::Bag;
use crate::view::Story;
use mdpages::compare::{draw, Scales};
use mdpages::signs::tick_in;
use mdpages::ui::when;
use mdpages::Act;
use shared::goals::GoalView;

/// Said until he has eaten: the gate only answers that he does not want to go in.
const HUNGRY: &str = "He must eat before the next gate opens: press Up at the big tree left of the Palace Steps.";
/// The least width of a thing carried, in layout units: in the app's letters and in the game's wide ones.
const THING: [f32; 2] = [52.0, 90.0];

fn cards(p: &mut P, cards: &[(&str, String)]) {
    p.el("div", &["cards"], |p| {
        for (label, value) in cards {
            p.el("div", &[], |p| {
                p.say("span", &[], label);
                p.say("b", &[], value);
            });
        }
    });
}

pub fn bag(p: &mut P, s: Sight, bag: &Bag) {
    p.el("div", &["mw4 mw4-bag"], |p| {
        cards(p, &[
            ("Hearts", format!("{} / {}", bag.hearts, bag.capacity)),
            ("Red + blue", format!("{} + {} of 15", bag.red, bag.blue)),
            ("Life Drops", format!("{} / 10", bag.drops)),
            ("Gold", bag.gold.to_string()),
        ]);
        cards(p, &[("Sword", bag.sword.clone()), ("Shield", bag.shield.clone()), ("Armour", bag.armor.clone())]);
        let medicine = match (bag.medicine, bag.nurse) {
            (true, true) => "Medicine ready",
            (true, false) => "Medicine: Pepelogoo cannot give it now",
            (false, _) => "No medicine",
        };
        p.say("strong", &[], &format!("Items · {} / 10 · {medicine}", bag.carried.len()));
        let least = THING[usize::from(s.room.look.is_some())];
        let columns = match s.room.units() {
            w if w < 2.0 * least => "",
            w if w < 3.1 * least => "two",
            _ => "three",
        };
        p.el("div", &["things", columns], |p| bag.carried.iter().for_each(|thing| p.say("div", &[], thing)));
        let Some(friend) = &bag.friend else { return };
        let size = if friend.size > 0 { format!(" · size {} of 3", friend.size) } else { String::new() };
        p.say("strong", &[], &format!("Pepelogoo{size}"));
        if friend.hungry {
            p.say("div", &["tell"], HUNGRY);
        }
        p.el("div", &["words"], |p| {
            for (keys, does) in friend.words() {
                if !keys.is_empty() {
                    p.say("b", &[], keys);
                }
                p.say("div", &[], does);
            }
        });
    });
}

fn button(p: &mut P, ask: Ask, words: &str) {
    p.button(&[], Act::Do(ask), |p| p.text(words));
}

fn goal(p: &mut P, g: &GoalView, next: bool) {
    let done = g.is_done();
    let tag = match (g.done_how, next, g.manual) {
        (Some("player"), ..) => "Ticked",
        (Some(_), ..) => "Done",
        (None, true, true) => "Next · manual",
        (None, true, false) => "Next",
        (None, false, true) => "Manual",
        (None, false, false) => "",
    };
    p.el("div", &["goal", when(next, "next"), when(done, "done")], |p| {
        p.el("div", &["row"], |p| {
            p.el("span", &["tick"], |p| {
                if done {
                    p.ornament(&[], tick_in);
                }
            });
            p.say("span", &["title"], g.title);
            if !tag.is_empty() {
                p.say("span", &["tag"], tag);
            }
        });
        if !done {
            p.say("div", &[], g.body);
            if g.hint_shown {
                p.say("div", &["hint"], g.hint);
            }
            p.el("div", &["acts"], |p| {
                button(p, Ask::Hint(g.id), if g.hint_shown { "Hide hint" } else { "Hint" });
                button(p, Ask::Tick(g.id, true), "Tick done");
            });
        } else if g.done_how == Some("player") {
            p.el("div", &["acts"], |p| button(p, Ask::Tick(g.id, false), "Untick"));
        }
    });
}

/// What the chests of every area Asha can still reach hold, after the tap that also shows them on the map.
fn chests(p: &mut P, chests: Option<&[AreaLeft]>) {
    p.el("div", &["goal"], |p| {
        p.el("div", &["acts"], |p| {
            p.button(&[when(chests.is_some(), "on")], Act::Do(Ask::Secrets), |p| p.text(secret_words(chests.is_some())));
        });
        let Some(chests) = chests else { return };
        chests.iter().for_each(|area| p.say("div", &[], &area.words()));
        if chests.is_empty() {
            p.say("div", &[], "Every chest is open.");
        }
    });
}

pub fn goals(p: &mut P, story: &Story, left: Option<&[AreaLeft]>) {
    p.el("div", &["mw4"], |p| {
        p.el("div", &["head"], |p| {
            let next = story.current.as_ref().map(|g| format!("Next: {}", g.title));
            p.say("strong", &[], &next.unwrap_or("All story goals done".into()));
            p.say("div", &[], &format!("{} / {} done", story.done, story.total));
        });
        p.el("div", &["list"], |p| {
            let current = story.current.as_ref().map(|g| g.id);
            story.goals.iter().filter(|g| !g.is_done()).for_each(|g| goal(p, g, current == Some(g.id)));
            chests(p, left);
            story.goals.iter().rev().filter(|g| g.is_done()).for_each(|g| goal(p, g, false));
        });
    });
}

/// In the window of the place it stands in: the traders' black one with the green edge, or the machine's blue casing.
pub fn compare<'a>(p: &mut P<'a>, s: Sight<'a>, choice: &Choice) {
    let table = choice.table.table();
    let scales = Scales::of(s.room.unit, LETTERS[0], LETTERS[1]);
    p.el("div", &["mw4-window", when(choice.kind == Kind::Jar, "machine")], |p| {
        p.drawing(&[], move |pen| draw(&table, scales, pen, [0x14, 0x18, 0x21, 255], None, 0.8));
    });
}
