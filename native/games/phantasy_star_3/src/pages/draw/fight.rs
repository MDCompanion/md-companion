// SPDX-License-Identifier: GPL-3.0-only
//! The Party page in a battle: the members across, and for each kind of enemy what a blow does either way; while the
//! technique list is open, its four techniques instead.

use super::{frame, P};
use crate::pages::read::battle::{Fight, Hit, Kind, List};
use mdpages::ui::{when, Own};

pub const STYLE: &str = "
.ps3-fight .cols { display: grid; column-gap: calc(var(--mm) * 1); align-items: center; }
.ps3-fight .c1 { grid-template-columns: calc(var(--mm) * 28) 1fr; }
.ps3-fight .c2 { grid-template-columns: calc(var(--mm) * 28) repeat(2, 1fr); }
.ps3-fight .c3 { grid-template-columns: calc(var(--mm) * 28) repeat(3, 1fr); }
.ps3-fight .c4 { grid-template-columns: calc(var(--mm) * 28) repeat(4, 1fr); }
.ps3-fight .c5 { grid-template-columns: calc(var(--mm) * 28) repeat(5, 1fr); }
.ps3-fight .words { display: flex; }
.ps3-fight .words .name { flex: none; width: calc(var(--mm) * 29); }
.ps3-fight .hit { text-align: center; white-space: nowrap; }
.ps3-fight .fighter { display: flex; flex-direction: column; gap: calc(var(--mm) * 0.6); padding: calc(var(--mm) * 0.5); text-align: center; }
.ps3-fight .fighter.down { color: #ffaaa5; }
.ps3-fight .kind { flex: none; border-top: 2px solid #dfe4ec; padding-top: calc(var(--mm) * 0.4); display: flex; flex-direction: column; gap: calc(var(--mm) * 0.2); }
.ps3-fight .foes { display: flex; flex-wrap: wrap; column-gap: calc(var(--mm) * 2); row-gap: 0; align-items: center; }
.ps3-fight .foes .bar { flex: none; width: calc(var(--mm) * 14); }
.ps3-fight .kinds { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: calc(var(--mm) * 0.4); }
";

fn bar(p: &mut P, kind: &str, now: i32, most: i32, words: &str) {
    let full = if most > 0 { (now as f32 * 100.0 / most as f32).round().clamp(0.0, 100.0) } else { 0.0 };
    p.el("span", &["bar", kind], |p| {
        p.sized("i", &[], Own::percent(full), |_| {});
        p.say("em", &[], words);
    });
}

/// Letters that a cell holds among so many columns; the game's digits are wide.
fn room(columns: usize) -> usize {
    match columns {
        ..=3 => 9,
        4 => 6,
        _ => 5,
    }
}

/// A range too long for its cell keeps the end that counts: "148+" for what a blow deals, "to 184" for one taken.
fn hit(p: &mut P, h: &Hit, columns: usize, on: bool, dealt: bool) {
    let words = match h.text.split_once('-') {
        Some((low, high)) if !high.is_empty() && h.text.len() > room(columns) => if dealt { format!("{low}+") } else { format!("to {high}") },
        _ => h.text.clone(),
    };
    let tone = match h.tone {
        1 => "good",
        ..=-1 => "bad",
        _ => "",
    };
    p.say("span", &["hit", tone, when(on, "lit")], &words);
}

/// A row of a word and a cell for each column.
fn cols<'a>(p: &mut P<'a>, columns: usize, on: bool, inside: impl FnOnce(&mut P<'a>)) {
    let count = ["c1", "c2", "c3", "c4", "c5"][columns.clamp(1, 5) - 1];
    p.el("div", &["cols", count, when(on, "lit")], inside);
}

pub fn fight(p: &mut P, f: &Fight, units: f32) {
    // Four kinds, the most a battle has, fill the page: the least needed words go.
    let full = f.foes.len() > 3;
    let columns = f.fighters.len();
    let share = |now: i32, most: i32| Some(format!("{now}/{most}")).filter(|s| s.len() <= room(columns)).unwrap_or_else(|| now.to_string());
    frame(p, "ps3-fight", units, |p| {
        cols(p, columns, false, |p| {
            p.say("span", &[], &f.run);
            for m in &f.fighters {
                p.el("span", &["fighter", when(m.on, "lit"), when(m.down, "down")], |p| {
                    p.say("b", &["big"], &m.name);
                    let hp = if m.down { "down".into() } else if m.poisoned { "poison".into() } else { share(m.hp, m.hp_max) };
                    bar(p, "hp", m.hp, m.hp_max, &hp);
                    bar(p, "tp", m.tp, m.tp_max, &if m.tp_max > 0 { share(m.tp, m.tp_max) } else { "no TP".into() });
                });
            }
        });
        if let Some(l) = &f.list {
            list(p, l);
        }
        p.el("div", &["kinds"], |p| {
            for (i, foe) in f.foes.iter().enumerate() {
                p.el("div", &["kind"], |p| {
                    kind(p, foe, f.list.is_none(), full);
                    if f.list.is_some() {
                        return;
                    }
                    for (label, dealt) in [("Your blow", true), ("Its blow", false)] {
                        cols(p, columns, false, |p| {
                            p.say("span", &[], label);
                            f.fighters.iter().for_each(|m| hit(p, if dealt { &m.deals[i] } else { &m.takes[i] }, columns, m.on, dealt));
                        });
                    }
                });
            }
        });
        if f.list.is_none() && !full {
            p.el("div", &["row"], |p| {
                p.el("div", &[], |p| {
                    p.say("span", &["good"], "Green");
                    p.text(" falls in one round. ");
                    p.say("span", &["bad"], "Red");
                    p.text(" can fell you.");
                });
            });
        }
    });
}

/// `blows`: what they do in a round follows below it.
fn kind(p: &mut P, foe: &Kind, blows: bool, full: bool) {
    p.el("div", &["foes"], |p| {
        p.say("b", &["big"], &foe.name);
        for &hp in &foe.hp {
            bar(p, "foe", hp, foe.hp_max, &if hp > 0 { hp.to_string() } else { "gone".into() });
        }
        if !full {
            p.say("span", &[], &format!("of {}", foe.hp_max));
        }
        if blows && !foe.casts.is_empty() {
            p.say("span", &[], &foe.casts);
        }
        if !foe.shrugs.is_empty() && !(blows && full) {
            p.say("span", &[], &foe.shrugs);
        }
    });
}

fn list(p: &mut P, l: &List) {
    let columns = l.heads.len();
    p.el("div", &["kind"], |p| {
        cols(p, columns, false, |p| {
            p.say("b", &["big"], l.group);
            for head in &l.heads {
                p.say("b", &["hit"], head);
            }
        });
        for t in &l.rows {
            let name = ["name", when(t.short, "bad")];
            if t.cells.is_empty() {
                p.el("div", &["words", when(t.on, "lit")], |p| {
                    p.say("span", &name, &t.name);
                    p.say("span", &[], &t.what);
                });
            } else {
                cols(p, columns, t.on, |p| {
                    p.say("span", &name, &t.name);
                    t.cells.iter().for_each(|cell| hit(p, cell, columns, false, true));
                });
            }
            if t.on {
                let short = if t.short { ", not enough left" } else { "" };
                let what = if t.cells.is_empty() { String::new() } else { format!(": {}", t.what) };
                p.say("div", &[], &format!("{}, {} TP{short}{what}", t.name, t.tp));
            }
        }
    });
}
