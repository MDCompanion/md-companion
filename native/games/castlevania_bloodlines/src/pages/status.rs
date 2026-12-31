// SPDX-License-Identifier: GPL-3.0-only
//! The page Status.

use super::{tap, Ask, P};
use crate::arms::{Arms, Guardian};
use crate::facts::{BEATEN, HUNTERS, SPECIALS};
use crate::map::Seen;
use mdpages::ui::when;

const SEGMENTS: i32 = 20;

fn meter(p: &mut P, lit: i32) {
    p.el("div", &["meter"], |p| {
        for n in 0..SEGMENTS {
            p.el("i", &[when(n < lit, "on")], |_| {});
        }
    });
}

fn stat(p: &mut P, name: &str, value: &str) {
    p.el("div", &["stat"], |p| {
        p.say("span", &[], name);
        p.say("b", &[], value);
    });
}

/// What still fells a guardian: blows of the weapon in hand, hits of the special carried.
fn hits(g: &Guardian, own: &Arms) -> Vec<String> {
    let special = SPECIALS.get(own.special as usize).map_or("", |s| s.name);
    let all = [(HUNTERS[own.hunter as usize].weapon, g.blows), (special, g.throws), ("Strong", g.strong_throws)];
    all.into_iter().filter(|(_, n)| *n > 0).map(|(name, n)| format!("{name}: {n}")).collect()
}

fn foe(p: &mut P, g: &Guardian, own: &Arms) {
    p.el("div", &["foe"], |p| {
        stat(p, g.name, &format!("{} / {}", g.left, g.all));
        meter(p, (g.left * SEGMENTS + g.all - 1) / g.all);
        if g.hits_to_damage > 0 {
            stat(p, "Hits to damage", &g.hits_to_damage.to_string());
            return;
        }
        let left = hits(g, own);
        if !left.is_empty() {
            p.el("div", &["hits"], |p| {
                p.say("span", &[], "Hits left");
                left.iter().for_each(|words| p.say("span", &[], words));
            });
        }
    });
}

/// `narrow`: a bar beside the picture.
pub fn status(p: &mut P, v: &Seen, how: bool, narrow: bool) {
    let s = &v.status;
    let fight = !v.guardians.is_empty() && !narrow;
    let told = fight && how;
    p.el("div", &["cv", when(narrow, "narrow")], |p| {
        if !told {
            p.say("h3", &[], if s.on { s.character } else { "Outside a stage" });
        }
        if !s.on {
            return;
        }
        // With a guardian there, its own lines stand first and those that can wait give way.
        v.guardians.iter().for_each(|g| foe(p, g, &v.arms));
        if fight {
            let words = |g: &Guardian| BEATEN.0.iter().find(|(id, _)| *id == g.id).map(|(_, words)| *words);
            let mut said: Vec<&str> = v.guardians.iter().filter_map(words).collect();
            said.dedup();
            if how {
                said.iter().for_each(|words| p.say("div", &["how"], words));
            }
            p.el("div", &["cv-taps"], |p| tap(p, if how { "Hide how" } else { "How to beat it" }, how, Ask::How));
        }
        if v.guardians.is_empty() {
            stat(p, "Stage", &format!("{}-{}", s.stage, s.area));
        }
        stat(p, "Health", &format!("{} / 80", s.health));
        meter(p, (s.health + 3) / 4);
        if v.guardians.is_empty() {
            stat(p, "Enemy", &format!("{} / {SEGMENTS}", s.enemy));
            meter(p, s.enemy);
        }
        if !told {
            stat(p, "Special", s.special);
        }
        stat(p, "Jewels", &s.jewels.to_string());
        stat(p, "Lives", &s.lives.to_string());
        if !fight {
            stat(p, "Score", &s.score.to_string());
        }
    });
}
