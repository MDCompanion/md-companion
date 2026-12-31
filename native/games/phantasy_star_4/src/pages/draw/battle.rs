// SPDX-License-Identifier: GPL-3.0-only
//! The Battle page: the enemies with the elements tried on them, in the middle what the command under the cursor would
//! do, or who acts, or what can be joined into one attack; and the party. Out of battle, all combinations.

use super::look::{bar, card, health, name_of, page, unknown, words, Sight, ICON, P};
use super::shop::gain;
use crate::pages::read::battle::{Battle, Fighter, Foe, Mark};
use crate::pages::read::rom::capital;
use crate::pages::read::sheets::{Combo, Part};
use crate::pages::read::{CombosBy, More};
use crate::pages::{Ask, Found};
use mdpages::ui::{when, Own};
use mdpages::Act;

pub const STYLE: &str = "
.p4-battle .top { display: flex; align-items: center; gap: calc(var(--u) * 2); flex: none; }
.p4-battle .foes { display: grid; grid-template-columns: 1fr; gap: calc(var(--u) * 1); flex: none; }
.p4-battle .foes.c2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.p4-battle .foes.c3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.p4-battle .foe { padding: calc(var(--u) * 0.7) calc(var(--u) * 1); display: flex; flex-direction: column; gap: calc(var(--u) * 0.6); }
.p4-battle .foe .pair { display: block; }
.p4-battle .foe.flat .pair { display: grid; grid-template-columns: max-content 1fr; gap: calc(var(--u) * 1); align-items: center; }
.p4-battle .marks { display: flex; gap: calc(var(--u) * 0.45); align-items: center; }
.p4-battle .mark { box-sizing: border-box; position: relative; display: flex; align-items: center; justify-content: center; border: 2px solid transparent; background: rgba(0, 0, 0, 0.35); flex: none; }
.p4-battle .mark.q { color: #7788bb; border-color: rgba(119, 136, 187, 0.4); }
.p4-battle .mark.weak { border-color: var(--gold); background: #664400; }
.p4-battle .mark.resist .icon { opacity: 0.35; }
.p4-battle .mark.none .icon { opacity: 0.3; }
.p4-battle .mark .slash { position: absolute; inset: 0; color: var(--red); }
.p4-battle .mark.aim { color: #fff; border-color: #fff; }
.p4-battle .mark.new { background: var(--gold); }
.p4-battle .mid { flex: 1; min-height: 0; overflow: hidden; display: flex; gap: calc(var(--u) * 1.8); padding: calc(var(--u) * 1) calc(var(--u) * 1.6); align-items: center; }
.p4-battle .mid > div { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: calc(var(--u) * 1); }
.p4-battle .mid .fore { display: grid; grid-template-columns: max-content 1fr; gap: calc(var(--u) * 0.8) calc(var(--u) * 2.5); align-items: center; }
.p4-battle .mid .cured { display: grid; grid-template-columns: max-content 1fr; gap: calc(var(--u) * 0.6) calc(var(--u) * 2.5); align-items: center; }
.p4-battle .mid .cured.many { grid-template-columns: max-content 1fr max-content 1fr; }
.p4-battle .mid > .halves { flex-direction: row; gap: calc(var(--u) * 2); }
.p4-battle .mid > .halves.tall { align-self: stretch; }
.p4-battle .halves > div { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: calc(var(--u) * 0.8); }
.p4-battle .combo-tap { display: block; min-height: calc(var(--u) * 12); padding: 0 calc(var(--u) * 1.6); text-align: center; }
.p4-battle .who-does { display: flex; flex-wrap: wrap; gap: calc(var(--u) * 0.6) calc(var(--u) * 2); }
.p4-battle .order { display: flex; flex-wrap: wrap; gap: calc(var(--u) * 1) calc(var(--u) * 1.6); align-items: center; }
.p4-battle .order > span { display: flex; align-items: center; gap: calc(var(--u) * 0.6); border: 2px solid transparent; padding: 1px; }
.p4-battle .order .done { opacity: 0.45; }
.p4-battle .order .now { border-color: var(--gold); }
.p4-battle .found { border-color: var(--gold); background: #443300; }
.p4-battle .combos { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--u) * 1); align-content: start; padding-right: var(--u); }
.p4-battle .combos > .wide { grid-column: 1 / -1; }
.p4-battle .combo { padding: calc(var(--u) * 0.8) calc(var(--u) * 1.2); display: flex; flex-direction: column; gap: calc(var(--u) * 0.6); }
.p4-battle .unlearnt { opacity: 0.4; }
.p4-battle .nobody { text-align: center; flex: none; }
.p4-battle .combo.ready { border-color: var(--green); }
.p4-battle.narrow { overflow-y: auto; }
.p4-battle.narrow > * { flex-shrink: 0; }
.p4-battle.narrow .top { flex-wrap: wrap; gap: 0 calc(var(--u) * 2); }
.p4-battle.narrow .push { margin-left: 0; white-space: normal; }
.p4-battle.narrow .mid { flex: none; }
.p4-battle.narrow .mid > .face { display: none; }
.p4-battle.narrow .party { flex-wrap: wrap; }
.p4-battle.narrow .party > .box { flex: 1 0 40%; }
.p4-battle.narrow .marks { flex-wrap: wrap; }
.p4-battle.narrow .mid > .halves { flex-direction: column; }
.p4-battle.narrow .combos, .p4-battle.narrow .mid .fore, .p4-battle.narrow .mid .cured, .p4-battle.narrow .mid .cured.many { grid-template-columns: 1fr; }
";

/// By the level of an element: its word, the style of its mark, and its colour in words.
const LEVELS: [(&str, &str, &str); 5] =
    [("no effect", "none", "red"), ("resists", "resist", "cyan"), ("normal", "", ""), ("weak", "weak", "gold"), ("very weak", "weak", "gold")];

fn level(n: i32) -> (&'static str, &'static str, &'static str) {
    LEVELS[n.clamp(0, 4) as usize]
}

/// The eight elements of one enemy: "?" until an attack with it has landed, then its picture; gold where it is weak.
fn marks(p: &mut P, s: &Sight, foe: &Foe, aim: &[&str], most: f32) {
    let dots = s.dots_in_row(most);
    let side = ICON as f32 * dots + 6.0;
    p.el("span", &["marks"], |p| {
        for e in &foe.elements {
            let kind = e.level.map_or("q", |n| level(n).1);
            let names = ["mark", kind, when(aim.contains(&e.element), "aim"), when(s.pages.blinks(&foe.name, e.element), "new")];
            p.sized("span", &names, Own { width: Some(side), height: Some(side), ..Own::default() }, |p| {
                if e.level.is_none() {
                    return p.text("?");
                }
                s.icon(p, e.element, dots);
                if e.level == Some(0) {
                    p.ornament(&["slash"], |pen| pen.line([0.0, pen.height], [pen.width, 0.0], pen.height * 0.14, pen.colour));
                }
            });
        }
    });
}

/// One enemy of each name.
fn kinds(b: &Battle) -> Vec<&Foe> {
    let first = |(i, f): &(usize, &Foe)| !b.foes[..*i].iter().any(|x| x.name == f.name);
    b.foes.iter().enumerate().filter(first).map(|f| f.1).collect()
}

fn weak_points(foe: &Foe) -> Vec<String> {
    let mut weak: Vec<&Mark> = foe.elements.iter().filter(|e| e.level > Some(2)).collect();
    weak.sort_by_key(|e| -e.level.unwrap_or(0));
    weak.iter().map(|e| capital(e.element)).collect()
}

#[derive(Clone, Copy, PartialEq)]
enum Shape {
    Boss,
    Column,
    Flat,
}

fn foe_card(p: &mut P, s: &Sight, foe: &Foe, shape: Shape, aim: &[&str]) {
    let weak = weak_points(foe);
    let name = |p: &mut P| {
        p.el("span", &["line"], |p| {
            if let Some(turn) = foe.turn {
                p.say("span", &["turn"], &turn.to_string());
            }
            p.say("span", &["cut red", when(shape == Shape::Boss, "t5")], &foe.name);
        });
        let loss = foe.hit.as_ref().filter(|h| !h.immune).map_or(0, |h| foe.hp.min(h.middle));
        let short = shape == Shape::Flat && foe.turn.is_some() && foe.hp_max > 99;
        let text = if short { foe.hp.to_string() } else { format!("{}/{}", foe.hp, foe.hp_max) };
        bar(p, foe.hp, foe.hp_max, health(foe.hp, foe.hp_max), &text, loss);
    };
    // As many whole words as the line has room for.
    let room = match shape {
        Shape::Flat => 9,
        Shape::Boss => 24,
        Shape::Column => 14,
    };
    let held = !foe.conditions.is_empty();
    let mut all: Box<dyn Iterator<Item = &str>> =
        if held { Box::new(foe.conditions.iter().copied()) } else { Box::new(weak.iter().map(String::as_str)) };
    let mut say = all.next().unwrap_or("").to_string();
    for word in all {
        if say.len() + word.len() + 2 <= room {
            say += &format!(", {word}");
        }
    }
    if !held && !say.is_empty() && say.len() + 6 <= room {
        say = format!("Weak: {say}");
    }
    let found = |p: &mut P| {
        if !say.is_empty() {
            p.say("span", &["cut", if held { "cyan" } else { "gold" }], &say);
        }
    };
    let on = when(foe.aimed == Some(true), "on");
    if shape == Shape::Column {
        return p.el("div", &["box foe", on], |p| {
            name(p);
            marks(p, s, foe, aim, 3.0);
            found(p);
        });
    }
    p.el("div", &["box foe", when(shape == Shape::Flat, "flat"), on], |p| {
        p.el("span", &["pair"], name);
        p.el("span", &["line"], |p| {
            marks(p, s, foe, aim, if shape == Shape::Boss { 5.0 } else { 3.0 });
            found(p);
        });
    });
}

/// Whom the command reaches: the enemy the cursor is on, or one of each name.
fn reached(b: &Battle) -> Vec<&Foe> {
    let aimed = b.foes.iter().find(|f| f.aimed == Some(true));
    let all = aimed.map_or_else(|| kinds(b), |f| vec![f]);
    all.into_iter().filter(|f| f.hit.is_some() || f.untried == Some(true)).collect()
}

fn forecasts(p: &mut P, b: &Battle) {
    let rows = reached(b);
    if rows.is_empty() {
        return;
    }
    let strikes = b.choice.as_ref().and_then(|c| c.strikes.as_deref()).unwrap_or(&[]);
    p.el("span", &["fore"], |p| {
        for f in rows {
            p.say("span", &["red nowrap"], &f.name);
            let Some(hit) = &f.hit else {
                p.say("span", &[], "? Not tried yet");
                continue;
            };
            if hit.immune {
                words(p, "red", "No effect");
                continue;
            }
            let known = match strikes {
                [one] => f.elements.iter().find(|e| e.element == *one).and_then(|e| e.level),
                _ => None,
            };
            let spared = |x: &Foe| x.name != f.name || f.aimed == Some(true) && !std::ptr::eq(x, f);
            let ends = b.foes.iter().all(|x| spared(x) || x.hp <= hit.low);
            p.el("span", &["line"], |p| {
                p.say("span", &["t5 nowrap"], &format!("{}-{}", hit.low, hit.high));
                match known {
                    _ if ends => words(p, "green", "Beats it"),
                    Some(n) if n != 2 => words(p, level(n).2, &format!("{}!", capital(level(n).0))),
                    _ => p.say("span", &[], "damage"),
                }
            });
        }
    });
}

fn found_banner(p: &mut P, s: &Sight, f: &Found) {
    let weak = f.level > 2;
    p.el("div", &["box mid found"], |p| {
        s.icon(p, f.element, s.dots(if weak { 12.0 } else { 8.0 }));
        p.el("div", &[], |p| {
            p.say("span", &["t5 gold"], "Discovered");
            let element = capital(f.element);
            p.el("span", &[when(weak, "t5")], |p| {
                if f.level == 0 {
                    p.text(&format!("{element} does nothing to "));
                }
                words(p, "red", &f.foe);
                match f.level {
                    0 => {}
                    1 => p.text(&format!(" resists {element}")),
                    n => p.text(&format!(" is {} to {element}!", level(n).0)),
                }
            });
        });
    });
}

/// The commands of a combination, each with who gives it, or who will learn it.
fn parts(p: &mut P, s: &Sight, more: &More, c: &Combo) {
    for Part { id, with, later, .. } in &c.parts {
        p.el("span", &["line"], |p| {
            if *id >= 0 {
                s.face(p, *id, 1.0);
                return p.say("span", &[], with);
            }
            let who = later.as_ref().and_then(|(name, level)| Some((more.party.iter().find(|m| m.name == *name)?, level)));
            match who {
                Some((who, level)) => {
                    p.el("span", &["unlearnt"], |p| s.face(p, who.id, 1.0));
                    p.say("span", &[], &format!("{with}, level {level}"));
                }
                None => {
                    p.sized("span", &["nobody"], Own { width: Some(48.0), ..Own::default() }, |p| p.text("?"));
                    p.say("span", &[], with);
                }
            }
        });
    }
}

/// What a healing command would do for the party, or for the member the cursor is on.
fn cured(p: &mut P, more: &More, b: &Battle) {
    let all = b.after.as_deref().unwrap_or(&[]);
    let aimed = all.iter().any(|o| o.aimed == Some(true));
    let all: Vec<_> = all.iter().filter(|o| !aimed || o.aimed == Some(true)).collect();
    if all.is_empty() {
        return;
    }
    let many = all.len() > 3;
    p.el("span", &["cured", when(many, "many")], |p| {
        for o in &all {
            p.say("span", &["nowrap"], name_of(more, o.id));
            gain(p, o, many);
        }
    });
}

/// "Triblaster with Rune Foi and Rika Zan": the command under the cursor is part of a combination that is ready.
fn part_of(p: &mut P, b: &Battle, title: &str, who: &str) {
    for c in b.combos.iter().filter(|c| c.ready) {
        let Some(own) = c.parts.iter().position(|part| part.with == title) else { continue };
        let others: Vec<&Part> = c.parts.iter().enumerate().filter(|(i, _)| *i != own).map(|p| p.1).collect();
        if others.iter().any(|part| part.who == who) {
            continue;
        }
        let with: Vec<String> = others.iter().map(|part| format!("{} {}", part.who, part.with)).collect();
        let first = if c.ordered { format!(", {} first", c.parts[0].with) } else { String::new() };
        return p.el("span", &[], |p| {
            words(p, "green", c.name);
            p.text(&format!(" with {}{first}", with.join(" and ")));
        });
    }
}

/// The next combinations and the known weak points, while no command is asked for.
fn between(p: &mut P, s: &Sight, more: &More, b: &Battle) {
    let ready: Vec<&Combo> = b.combos.iter().filter(|c| c.ready).collect();
    let is_ready = !ready.is_empty();
    let shown = if is_ready { ready } else { b.combos.first().into_iter().collect() };
    let weaknesses = |p: &mut P| {
        p.el("div", &[], |p| {
            p.say("span", &["t5 gold"], "Weak points");
            for f in kinds(b) {
                p.el("span", &[], |p| {
                    words(p, "red", &f.name);
                    p.text(": ");
                    let weak = weak_points(f);
                    match f.elements.iter().any(|e| e.level.is_some()) {
                        _ if !weak.is_empty() => words(p, "gold", &weak.join(", ")),
                        true => p.say("span", &[], "none yet"),
                        false => p.say("span", &[], "?"),
                    }
                });
            }
            if b.foes.iter().all(|f| f.elements.iter().all(|e| e.level.is_none())) {
                p.say("span", &[], "Land each kind of attack to learn what it does.");
            }
        });
    };
    let tapped = more.combos_by == Some(CombosBy::Tap);
    let tap = |p: &mut P| {
        p.button(&["box combo-tap", when(tapped, "on gold")], Act::Do(Ask::Combos(!tapped)), |p| p.text("Combinations"));
    };
    p.el("div", &["box mid"], |p| {
        if shown.is_empty() && (!s.pages.fighting || more.combos_by == Some(CombosBy::Setting)) {
            return weaknesses(p);
        }
        p.el("div", &["halves", when(is_ready, "tall")], |p| {
            weaknesses(p);
            p.el("div", &[], |p| {
                if shown.is_empty() {
                    tap(p);
                    if tapped {
                        p.say("span", &[], "None can be done now.");
                    }
                    return;
                }
                if tapped {
                    tap(p);
                } else {
                    let (colour, title) = if is_ready { ("green", "Combinations") } else { ("gold", "Next combination") };
                    p.say("span", &["t5", colour], title);
                }
                p.el("div", &["scroll"], |p| {
                    for c in &shown {
                        let order = if c.ordered { ", in this order" } else { "" };
                        p.say("div", &[when(c.ready, "green")], &format!("{}{order}", c.name));
                        p.el("div", &["who-does"], |p| parts(p, s, more, c));
                    }
                });
            });
        });
    });
}

/// Who acts now, and in which order all do.
fn round(p: &mut P, s: &Sight, b: &Battle) {
    enum Who<'a> {
        Member(&'a Fighter),
        Foe(&'a Foe),
    }
    let members = b.party.iter().filter_map(|m| Some((m.turn?, Who::Member(m))));
    let mut all: Vec<(usize, Who)> = members.chain(b.foes.iter().filter_map(|f| Some((f.turn?, Who::Foe(f))))).collect();
    all.sort_by_key(|x| x.0);
    let turn = b.acting.as_ref().and_then(|a| a.turn).unwrap_or(0);
    p.el("div", &["box mid"], |p| {
        if let Some(id) = b.acting.as_ref().and_then(|a| a.id) {
            s.face(p, id, 3.0);
        }
        p.el("div", &[], |p| {
            match &b.acting {
                Some(a) if a.foe => p.el("span", &["t6"], |p| {
                    words(p, "red", &a.name);
                    p.text(" acts");
                }),
                Some(a) => p.el("span", &["t6"], |p| {
                    words(p, "gold", &a.name);
                    if !a.command.is_empty() {
                        p.text(&format!(": {}", a.command));
                    }
                }),
                None => p.say("span", &["t5 gold"], "The round begins"),
            }
            p.el("span", &["order"], |p| {
                for (at, who) in &all {
                    p.el("span", &[when(*at < turn, "done"), when(*at == turn, "now")], |p| {
                        p.say("span", &["turn"], &at.to_string());
                        match who {
                            Who::Member(m) => {
                                s.face(p, m.id, 1.0);
                                p.text(&m.name);
                            }
                            Who::Foe(f) => words(p, "red", &f.name),
                        }
                    });
                }
            });
        });
    });
}

fn middle(p: &mut P, s: &Sight, more: &More, b: &Battle) {
    let Some(c) = &b.choice else {
        return match s.pages.found() {
            Some(found) => found_banner(p, s, found),
            None if b.fighting => round(p, s, b),
            None => between(p, s, more, b),
        };
    };
    p.el("div", &["box mid"], |p| {
        if let Some(who) = b.party.iter().find(|m| m.asked) {
            s.face(p, who.id, 3.0);
        }
        p.el("div", &[], |p| {
            p.el("span", &["line"], |p| {
                for e in c.strikes.iter().flatten() {
                    s.icon(p, e, s.dots(4.0));
                }
                p.say("span", &["t6 gold cut"], &c.title);
                if let Some(cost) = &c.cost {
                    p.say("span", &["t5 nowrap", if c.enough { "cyan" } else { "red" }], cost);
                }
            });
            if !c.text.is_empty() && reached(b).len() < 3 {
                p.say("span", &[], &c.text);
            }
            forecasts(p, b);
            cured(p, more, b);
            part_of(p, b, &c.title, &c.who);
        });
    });
}

/// The last line of a member's card.
fn under(m: &Fighter) -> (&str, &str) {
    if m.down {
        ("red", "Down")
    } else if !m.command.is_empty() {
        ("gold", &m.command)
    } else {
        ("red", m.conditions.first().copied().unwrap_or(""))
    }
}

fn fight(p: &mut P, s: &Sight, more: &More, b: &Battle) {
    let narrow = s.narrow();
    let (shape, columns) = match b.foes.len() {
        _ if narrow => (Shape::Column, ""),
        1 => (Shape::Boss, ""),
        4 => (Shape::Flat, "c2"),
        2 => (Shape::Column, "c2"),
        3 => (Shape::Column, "c3"),
        _ => (Shape::Column, ""),
    };
    p.el("div", &["top"], |p| {
        match b.first {
            Some("party") => words(p, "green", "First strike!"),
            Some(_) => words(p, "red", "Ambush!"),
            None => {}
        }
        if b.reward.exp >= 0 {
            p.el("span", &["push nowrap"], |p| {
                words(p, "gold", &b.reward.exp.to_string());
                p.text(" exp each, ");
                words(p, "gold", &b.reward.meseta.to_string());
                p.text(" meseta");
            });
        }
    });
    let aim = b.choice.as_ref().and_then(|c| c.strikes.as_deref()).unwrap_or(&[]);
    let foes = |p: &mut P| p.el("div", &["foes", columns], |p| b.foes.iter().for_each(|f| foe_card(p, s, f, shape, aim)));
    // In the narrow layout the command comes before the enemies.
    if !narrow {
        foes(p);
    }
    middle(p, s, more, b);
    p.el("div", &["party"], |p| {
        for m in &b.party {
            p.el("div", &["box", when(m.asked, "on"), when(m.down, "down")], |p| {
                if let Some(turn) = m.turn {
                    p.say("span", &["turn"], &turn.to_string());
                }
                if let Some(c) = more.party.iter().find(|c| c.id == m.id) {
                    card(p, s, c, b.party.len(), Some(under(m)));
                }
            });
        }
    });
    if narrow {
        foes(p);
    }
}

fn combos(p: &mut P, s: &Sight, more: &More) {
    let ready = more.combos.iter().filter(|c| c.ready).count();
    p.el("div", &["scroll"], |p| {
        p.el("div", &["combos"], |p| {
            p.el("span", &["wide"], |p| {
                if ready > 0 {
                    words(p, "green", &format!("{ready} ready."));
                    p.text(" ");
                }
                p.text("Give these commands in one round and they join into one attack.");
            });
            for c in &more.combos {
                p.el("div", &["box combo", when(c.ready, "ready")], |p| {
                    p.say("span", &["cut t5", when(c.ready, "green")], c.name);
                    p.el("span", &["line"], |p| {
                        let element = c.text.split(" damage,").next().unwrap_or("");
                        let element = if element == "Efess" { element.to_string() } else { element.to_lowercase() };
                        s.icon(p, &element, s.dots(3.0));
                        p.say("span", &[], &c.text.replacen(" damage,", ",", 1));
                    });
                    if c.ordered {
                        p.say("span", &[], "In this order:");
                    }
                    parts(p, s, more, c);
                });
            }
        });
    });
}

pub fn battle(p: &mut P, s: &Sight) {
    if let Some(japanese) = &s.views.japanese {
        return super::japanese::battle(p, s, japanese);
    }
    page(p, "p4-battle", s.narrow(), |p| match &s.views.more {
        None => unknown(p),
        Some(more) => match &more.battle {
            Some(b) => fight(p, s, more, b),
            None => combos(p, s, more),
        },
    });
}
