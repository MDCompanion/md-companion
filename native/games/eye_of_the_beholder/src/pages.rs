// SPDX-License-Identifier: GPL-3.0-only
//! The pages Gear, Spells and Healing.

use crate::heroes::{heals_for, Change, Heal, Hero, Magic, Spells};
use crate::Ask;
use mdpages::ui::Page;
use mdpages::Act;

type P<'a> = Page<'a, Act<Ask>>;

/// Words at the left and a figure at the right.
fn row(p: &mut P, class: &'static str, words: &str, figure: &str) {
    p.el("div", &["row", class], |p| {
        p.say("span", &[], words);
        p.say("span", &["figure"], figure);
    });
}

fn away(p: &mut P) {
    p.text("This page appears with the portraits in the dungeon.");
}

fn range([least, most]: [i32; 2]) -> String {
    if least == most { least.to_string() } else { format!("{least} to {most}") }
}

pub fn gear(p: &mut P, heroes: &[Hero]) {
    p.el("div", &["eye", "list"], |p| {
        if heroes.is_empty() {
            return away(p);
        }
        for h in heroes {
            p.el("section", &[], |p| {
                row(p, "name", &h.name, &format!("Armour class {}", h.armour));
                if let Some((name, damage)) = &h.weapon {
                    let figure = damage.map_or("not identified".into(), |d| format!("damage {}", range(d)));
                    row(p, "", name, &figure);
                }
                if !h.wears.is_empty() {
                    p.say("div", &[], &format!("Wears {}", h.wears.join(", ")));
                }
                for s in &h.swaps {
                    let who = s.from.as_ref().map_or("own pack".into(), |name| format!("{name} has it"));
                    let (what, now, then) = match s.change {
                        Change::Armour { now, then } => ("Armour class", now.to_string(), then.to_string()),
                        Change::Damage { now, then, both_hands: false } => ("Damage", range(now), range(then)),
                        Change::Damage { now, then, both_hands: true } => ("Damage, both hands", range(now), range(then)),
                    };
                    p.el("div", &["better"], |p| {
                        p.say("div", &[], &format!("Better: {} ({who})", s.thing));
                        row(p, "", what, &format!("{now} → {then}"));
                    });
                }
                if h.unknown > 0 {
                    let things = if h.unknown == 1 { "1 carried thing is" } else { "Some carried things are" };
                    p.say("div", &["warn"], &format!("{things} not identified, so not compared."));
                }
            });
        }
        p.say("div", &[], "A lower armour class is better. Each change is worked out alone. Damage is before strength, against man-sized foes.");
    });
}

fn level_words(s: &Spells) -> String {
    let mut words: Vec<String> = Vec::new();
    for (name, times) in &s.ready {
        words.push(if *times > 1 { format!("{name} x{times}") } else { name.clone() });
    }
    if s.learning > 0 {
        if s.pending.iter().any(|name| name.trim().is_empty()) {
            words.push(format!("{} to come with rest", s.learning));
        } else {
            words.push(format!("After rest: {}", s.pending.join(", ")));
        }
    }
    format!("Level {}: {}", s.level, words.join(", "))
}

pub fn spells(p: &mut P, heroes: &[Hero]) {
    p.el("div", &["eye", "list"], |p| {
        if heroes.is_empty() {
            return away(p);
        }
        let casters: Vec<&Hero> = heroes.iter().filter(|h| !h.magic.is_empty()).collect();
        if casters.is_empty() {
            p.text("Nobody in the party has a spell in mind.");
        }
        for h in casters {
            p.el("section", &[], |p| {
                if let Some(why) = h.silent {
                    return row(p, "name", &h.name, why);
                }
                let ready: usize = h.magic.iter().filter(|m| m.lacks.is_none()).map(Magic::ready).sum();
                row(p, "name", &h.name, &format!("{ready} ready"));
                for m in &h.magic {
                    match m.lacks {
                        Some(what) => p.say("div", &["warn"], &format!("{} spells: carries no {what}", m.of)),
                        None => m.levels.iter().for_each(|s| p.say("div", &[], &level_words(s))),
                    }
                }
            });
        }
    });
}

/// The most that heals without a point too many, or else the least of all.
fn fitting<'h>(heals: impl Iterator<Item = (&'h Hero, &'h Heal)> + Clone, missing: i32) -> Option<(&'h Hero, &'h Heal)> {
    let whole = heals.clone().filter(|h| h.1.most <= missing).max_by_key(|h| h.1.least + h.1.most);
    whole.or_else(|| heals.min_by_key(|h| h.1.most))
}

pub fn healing(p: &mut P, heroes: &[Hero]) {
    p.el("div", &["eye", "list"], |p| {
        if heroes.is_empty() {
            return away(p);
        }
        // At -10 nothing but raising helps ($1E62A).
        let mut hurt: Vec<&Hero> = heroes.iter().filter(|h| h.hp > -10 && h.hp < h.most_hp).collect();
        hurt.sort_by_key(|h| (h.hp > 0, h.hp * 1000 / h.most_hp.max(1)));
        if hurt.is_empty() {
            p.text("Nobody who can be healed is hurt.");
        }
        for h in &hurt {
            p.el("section", &[], |p| {
                row(p, if h.hp <= 0 { "bad" } else { "name" }, &h.name, &format!("{} / {} HP", h.hp, h.most_hp));
                let missing = h.most_hp - h.hp;
                match fitting(heals_for(heroes, h.slot), missing) {
                    Some((who, heal)) => {
                        let by = if heal.drunk { "own pack".into() } else { format!("{} casts it", who.name) };
                        let amounts = [heal.least, heal.most];
                        let after = amounts.map(|n| (h.hp + n).min(h.most_hp));
                        let excess = amounts.map(|n| (n - missing).max(0));
                        p.say("div", &["better"], &format!("{} ({by}): {} HP after", heal.what, range(after)));
                        p.say("div", &[], &format!("{missing} missing. Heals {} HP. Excess: {}.", range(amounts), range(excess)));
                    }
                    None => p.say("div", &[], &format!("{missing} missing. No healing is ready for this hero.")),
                }
            });
        }
        let ready: Vec<String> = heroes.iter().flat_map(|c| c.heals.iter().map(|h| format!("{} ({})", h.what, c.name))).collect();
        if !ready.is_empty() {
            p.say("div", &[], &format!("Ready: {}. Each hero is worked out alone. A potion heals only who drinks it.", ready.join(", ")));
        }
    });
}
