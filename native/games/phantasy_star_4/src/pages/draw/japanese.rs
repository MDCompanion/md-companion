// SPDX-License-Identifier: GPL-3.0-only
//! The Party and Battle pages of a Japanese copy: names, HP and TP.

use super::look::{bar, health, page, unknown, Sight, P};
use crate::pages::read::japanese::{usual_name, Japanese};
use crate::pages::read::{Card, Scene};
use mdpages::ui::{when, Look};
use std::borrow::Cow;

pub const STYLE: &str = "
.p4-ja .list { display: flex; flex-direction: column; gap: calc(var(--u) * 1); }
.p4-ja .list > * { flex: none; }
.p4-ja .box { display: flex; flex-direction: column; gap: calc(var(--u) * 0.6); }
.p4-ja .two { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--u) * 1); }
";

/// Only a game's own font has kana: a name the worn one cannot write in full gives way to ours.
fn shown<'a>(name: &'a str, look: Option<&Look>, ours: impl FnOnce() -> String) -> Cow<'a, str> {
    let drawn = |c: char| c.is_ascii() || look.is_some_and(|l| l.letters.iter().any(|(ch, rows)| *ch == c && *rows != [0; 16]));
    if !name.is_empty() && name.chars().all(drawn) { name.into() } else { ours().into() }
}

fn member(p: &mut P, s: &Sight, level: i32, m: &Card) {
    p.el("div", &["box pad"], |p| {
        p.el("div", &["line apart"], |p| {
            p.say("span", &["cut gold"], &shown(&m.name, s.room.look, || usual_name(m.id)));
            let state: String = if m.down { "Down".into() } else { format!("Level {level}") };
            p.say("span", &["nowrap", when(m.down, "red")], &state);
        });
        p.el("div", &["two"], |p| {
            bar(p, m.hp, m.hp_max, health(m.hp, m.hp_max), &format!("HP {}/{}", m.hp, m.hp_max), 0);
            if m.tp_max > 0 {
                bar(p, m.tp, m.tp_max, "tp", &format!("TP {}/{}", m.tp, m.tp_max), 0);
            }
        });
    });
}

fn members(p: &mut P, s: &Sight, japanese: &Japanese) {
    for (level, m) in &japanese.party {
        member(p, s, *level, m);
    }
}

pub fn party(p: &mut P, s: &Sight, japanese: &Japanese) {
    page(p, "p4-ja", s.narrow(), |p| {
        if japanese.party.is_empty() {
            return p.say("p", &[], "The party shows here once a game is loaded.");
        }
        p.el("div", &["scroll"], |p| p.el("div", &["list"], |p| members(p, s, japanese)));
    });
}

pub fn battle(p: &mut P, s: &Sight, japanese: &Japanese) {
    page(p, "p4-ja", s.narrow(), |p| {
        // Combinations, which stand here out of battle, are not read from this cartridge.
        if s.views.scene != Scene::Battle {
            return unknown(p);
        }
        p.el("div", &["scroll"], |p| {
            p.el("div", &["list"], |p| {
                p.el("div", &["two"], |p| {
                    for (i, foe) in japanese.foes.iter().enumerate() {
                        p.el("div", &["box pad"], |p| {
                            p.say("span", &["cut red"], &shown(&foe.name, s.room.look, || format!("Enemy {}", i + 1)));
                            bar(p, foe.hp, foe.hp_max, health(foe.hp, foe.hp_max), &format!("{}/{}", foe.hp, foe.hp_max), 0);
                        });
                    }
                });
                members(p, s, japanese);
            });
        });
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_the_font_cannot_write_gives_way_to_ours() {
        let name = |name| shown(name, None, || "Ours".into()).into_owned();
        assert_eq!([name("アガ"), name(""), name("A2")], ["Ours", "Ours", "A2"]);
    }
}
