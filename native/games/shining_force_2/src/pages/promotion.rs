// SPDX-License-Identifier: GPL-3.0-only
//! The Promotion page: every member who has none yet, with the figures now and at a level of the new class, promoted at once
//! or after waiting, both classes where there are two, and the item the second one takes. And the blacksmith's part of the
//! Items page.

use super::gear::{before_after, Change};
use super::style::{button, Sight, P};
use super::Ask;
use crate::art::Art;
use crate::decode::{flag, Member};
use crate::guide::{Promotion, Way, LOOK_AHEAD, MITHRIL, SMITH_PRICE};
use crate::romdata::{class_name, item_info, tables_fit, CLASS_NAMES, PROMOTION_LEVEL};
use crate::story::{hints_now, SMITH_FROM, SMITH_WHERE};
use crate::unread;
use mdpages::ui::when;
use mdpages::Act;

const NAMES: [&str; 5] = ["HP", "MP", "ATT", "DEF", "AGI"];

/// Where a thing lies, once the player asked to see what is easily missed.
fn where_is(s: &Sight, item: i32) -> String {
    if !s.model().secrets {
        return "Goals can show where it lies.".into();
    }
    let lies = |f: i32| s.c.finds.iter().any(|l| l.item == item && l.flag == f);
    hints_now(&s.c.ram).into_iter().find(|(h, _)| lies(h.flag)).map_or("Not to be had yet.".into(), |h| h.1)
}

fn tone(n: f64, from: f64) -> &'static str {
    if n > from { "good" } else if n < from { "bad" } else { "" }
}

/// Each figure now, and at `LOOK_AHEAD` of the new class for each level the member could be promoted at.
fn table(p: &mut P, m: &Promotion, w: &Way) {
    p.say("div", &[], &format!("{} {LOOK_AHEAD}, if promoted", class_name(w.to)));
    let columns = ["", "n3", "n4", "n5"][m.at.len().min(3)];
    p.el("div", &["table", columns], |p| {
        p.say("div", &["name"], "No gear");
        p.say("div", &[], "Now");
        m.at.iter().for_each(|l| p.say("div", &[], &format!("at {l}")));
        for (i, name) in NAMES.iter().enumerate().filter(|(i, _)| m.now[*i] > 0.0 || w.later[0][*i] > 0.0) {
            p.say("div", &["name"], name);
            p.say("div", &[], &m.now[i].to_string());
            w.later.iter().for_each(|f| p.say("div", &[tone(f[i], w.later[0][i])], &f[i].to_string()));
        }
        p.say("div", &["name"], "MOV");
        p.say("div", &[], &m.r#move.to_string());
        let then = w.facts.r#move;
        m.at.iter().for_each(|_| p.say("div", &[tone(then.into(), m.r#move.into())], &then.to_string()));
    });
}

/// What else the class changes at once, in words.
fn at_once(s: &Sight, m: &Promotion, w: &Way) -> Vec<String> {
    let (a, b) = (m.facts, w.facts);
    let from_to = |what: &str, a: i32, b: i32| (a != b).then(|| format!("{what} 1/{a} to 1/{b}"));
    let critical = a.critical.zip(b.critical).and_then(|(a, b)| from_to("Critical", a.one, b.one));
    let off: Vec<String> = w.off.iter().map(|&i| s.c.names.item(i)).collect();
    let spell = |l: &crate::guide::Lesson| format!("{} {} at {}", s.c.names.spell(l.spell.index), l.spell.level, l.level);
    let learns: Vec<String> = w.spells.iter().map(spell).collect();
    [
        (b.flies && !a.flies).then(|| "Flies over all ground".into()),
        critical,
        from_to("Attacks twice", a.twice, b.twice),
        from_to("Strikes back", a.back, b.back),
        w.forgets.then(|| "Forgets every spell".into()),
        (!off.is_empty()).then(|| format!("Can no longer wear: {}", off.join(", "))),
        (!learns.is_empty()).then(|| format!("Learns {}", learns.join(", "))),
    ]
    .into_iter()
    .flatten()
    .collect()
}

/// What one way gives against the other: "DEF -4, AGI +5".
fn against(m: &Promotion, w: &Way) -> Option<String> {
    let other = m.ways.iter().find(|q| q.to != w.to)?;
    let figures = (0..5).map(|i| (NAMES[i], (w.later[0][i] - other.later[0][i]) as i32));
    let all = figures.chain([("MOV", w.facts.r#move - other.facts.r#move)]);
    let words: Vec<String> = all.filter(|(_, by)| *by != 0).map(|(name, by)| format!("{name} {by:+}")).collect();
    Some(format!("Against {}: {}", class_name(other.to), if words.is_empty() { "the same figures".into() } else { words.join(", ") }))
}

fn told(p: &mut P, s: &Sight, m: &Promotion) {
    let Some(member) = s.model().roster.get(&m.member) else { return };
    let Some(w) = m.ways.iter().find(|w| Some(w.to) == s.pages.way).or(m.ways.first()) else { return };
    p.el("div", &["row"], |p| {
        p.say("span", &["t5 gold cut grow"], &s.member(m.member));
        p.say("span", &[], &format!("{} {}", class_name(member.class), member.level));
    });
    if m.ready {
        p.say("div", &["good"], "Ready. Back to level 1.");
    } else {
        p.say("div", &[], &format!("The priest asks for level {PROMOTION_LEVEL}."));
    }
    if m.ways.len() > 1 {
        p.el("div", &["tabs"], |p| m.ways.iter().for_each(|q| button(p, &[when(q.to == w.to, "on")], Ask::Way(q.to), &class_name(q.to))));
    }
    if let Some(item) = w.item {
        let (tone, words) = match w.holder {
            Some(holder) => ("good", format!("{} has it", s.member(holder))),
            None if w.stored => ("bad", "in the Caravan".into()),
            None => ("bad", "you have none".into()),
        };
        p.say("div", &[tone], &format!("{}: {words}", s.c.names.item(item)));
    }
    table(p, m, w);
    if let Some(item) = w.item.filter(|_| w.holder.is_none()) {
        let words = if w.stored { "Somebody must carry it to the priest.".into() } else { format!("{}: {}", s.c.names.item(item), where_is(s, item)) };
        p.say("div", &[], &words);
    }
    against(m, w).into_iter().chain(at_once(s, m, w)).for_each(|words| p.say("div", &[], &words));
    let wait = m.at.get(1).map_or(String::new(), |wait| format!(" Waiting to {wait} means {} more levels first.", wait - m.at[0]));
    p.say("div", &[], &format!("Levels are partly luck: these are averages.{wait}"));
}

fn row(p: &mut P, s: &Sight, m: &Member, ask: Ask, under: &str, on: bool, good: bool) {
    p.button(&["card who", when(on, "on")], Act::Do(ask), |p| {
        s.face(p, m, 9.0);
        p.el("div", &["grow"], |p| {
            p.say("div", &["gold cut"], &s.member(m.index));
            p.say("div", &["cut", when(good, "good")], under);
        });
    });
}

pub fn promotion(p: &mut P, s: &Sight) {
    let mut all: Vec<&Promotion> = s.c.shown.promotions.iter().collect();
    all.sort_by_key(|m| !m.ready);
    let Some(shown) = all.iter().find(|m| Some(m.member) == s.pages.candidate).or(all.first()) else {
        let words = if s.model().roster.is_empty() { "Start a game to see the Force." } else { unread::promotions(tables_fit(s.rom())) };
        return p.say("p", &[], words);
    };
    p.el("div", &["two"], |p| {
        p.el("div", &["left"], |p| {
            for m in &all {
                let Some(member) = s.model().roster.get(&m.member) else { continue };
                let under = if m.ready { "Ready".into() } else { format!("Level {}", member.level) };
                row(p, s, member, Ask::Candidate(m.member), &under, m.member == shown.member, m.ready);
            }
        });
        p.el("div", &["right"], |p| told(p, s, shown));
    });
}

/// Whose weapon the blacksmith makes, and what it may turn out to be.
pub fn smith(p: &mut P, s: &Sight) {
    let Some(smith) = &s.c.shown.smith else { return };
    let gold = s.live().money;
    let mut holders: Vec<String> = Vec::new();
    for m in &smith.carried {
        let name = s.member(*m);
        if !holders.contains(&name) {
            holders.push(name);
        }
    }
    let carried = (!smith.carried.is_empty()).then(|| format!("{} with {}", smith.carried.len(), holders.join(", ")));
    let stored = (smith.stored > 0).then(|| format!("{} in the Caravan", smith.stored));
    let held = carried.into_iter().chain(stored).collect::<Vec<_>>().join(", ");
    p.el("div", &["row"], |p| {
        s.art(p, Art::Icon(MITHRIL), 9.0);
        p.say("span", &["grow cut"], &if held.is_empty() { "You have no mithril yet".into() } else { format!("Mithril: {held}") });
        p.say("span", &[if gold < SMITH_PRICE { "bad" } else { "gold" }], &format!("{SMITH_PRICE} gold"));
    });
    if !smith.orders.is_empty() {
        let orders: Vec<String> = smith.orders.iter().map(|&i| s.c.names.item(i)).collect();
        p.say("div", &["good"], &format!("Ordered: {}", orders.join(", ")));
    }
    match smith.forgings.iter().find(|f| Some(f.member) == s.pages.client).or(smith.forgings.first()) {
        None => p.say("div", &[], unread::smith(tables_fit(s.rom()))),
        Some(shown) => p.el("div", &["two smith"], |p| {
            p.el("div", &["left"], |p| {
                for m in smith.forgings.iter().filter_map(|f| s.model().roster.get(&f.member)) {
                    row(p, s, m, Ask::Client(m.index), &class_name(m.class), m.index == shown.member, false);
                }
            });
            let Some(who) = s.model().roster.get(&shown.member) else { return };
            p.el("div", &["right"], |p| {
                p.say("div", &["t5 gold"], &format!("For {}, by chance", s.member(shown.member)));
                let worn = who.items.iter().filter(|i| i.equipped).filter_map(|i| item_info(s.rom(), i.index)).find(|i| i.kind == "weapon");
                for w in &shown.weapons {
                    let Some(info) = item_info(s.rom(), w.item) else { continue };
                    p.el("div", &["row"], |p| {
                        s.art(p, Art::Icon(w.item), 9.0);
                        p.say("b", &["gold"], &format!("{}%", w.percent));
                        p.say("span", &["cut grow"], &s.c.names.item(w.item));
                        if info.worn_by(who.class) {
                            let after = who.attack - worn.as_ref().map_or(0, |w| w.attack) + info.attack;
                            before_after(p, &Change { name: "ATT", now: who.attack, after });
                        } else {
                            let wearers = (0..CLASS_NAMES.len() as i32).filter(|&c| info.worn_by(c)).map(class_name).collect::<Vec<_>>();
                            p.say("span", &["bad"], &format!("Only {}", wearers.join(", ")));
                        }
                    });
                }
            });
        }),
    }
    p.say("div", &[], "One mithril makes one weapon. Leave the village and come back for it.");
    if s.model().secrets && flag(&s.c.ram, SMITH_FROM) {
        p.say("div", &[], SMITH_WHERE);
    }
}
