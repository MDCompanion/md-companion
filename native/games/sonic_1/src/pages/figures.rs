// SPDX-License-Identifier: GPL-3.0-only
//! The Status page: the act's figures, what its rings are for and Robotnik's hits; in a special stage its rings.

use super::{LOW_AIR, NO_ACT, P};
use crate::act::{Boss, Hunt, Kind, Stage, ALL_EMERALDS, RINGS_FOR_STAGE};
use crate::status::Views;
use mdpages::ui::when;

fn more(n: i32) -> String {
    if n > 0 { format!("{n} more") } else { "Ready".into() }
}

pub fn hits(boss: &Boss) -> String {
    format!("{} {} left", boss.left, if boss.left == 1 { "hit" } else { "hits" })
}

/// Rings missing for the giant ring at the end of this act; none where the act has none, or every emerald was won.
fn special_stage(h: &Hunt) -> Option<String> {
    (h.giant_ring && h.emeralds < ALL_EMERALDS).then(|| more(RINGS_FOR_STAGE - h.rings))
}

pub fn status(p: &mut P, v: &Views) {
    if let Some(stage) = &v.stage {
        return in_stage(p, stage);
    }
    let Some(act) = &v.act else {
        return p.el("div", &["s1 s1-status"], |p| p.say("b", &[], NO_ACT));
    };
    p.el("div", &["s1 s1-status"], |p| {
        p.say("b", &[], &act.name);
        let mut row = |label: &str, value: &str, class: &str| {
            p.el("div", &["row", class], |p| {
                p.say("span", &[], label);
                p.say("strong", &[], value);
            });
        };
        if let Some(air) = act.air {
            row("Air", &format!("{air} s"), when(air <= LOW_AIR, "warning"));
        }
        if let Some(boss) = &v.boss {
            row("Robotnik", &hits(boss), when(boss.open == Some(true), "good"));
        }
        row("Rings", &act.rings.to_string(), when(act.rings == 0, "warning"));
        if let Some(words) = v.hunt.as_ref().and_then(special_stage) {
            row("Special stage", &words, when(act.rings >= RINGS_FOR_STAGE, "good"));
        }
        row("Time", &act.time, "");
        row("Lives", &act.lives.to_string(), "");
        row("Score", &act.score.to_string(), "");
        let Some(hunt) = &v.hunt else { return };
        if let Some(life) = hunt.life {
            row(&format!("Extra life at {life}"), &more(life - hunt.rings), "");
        }
        if hunt.laid != 0 {
            row("Rings in the act", &format!("{} of {} left", hunt.lying, hunt.laid), "");
        }
        if hunt.boxed != 0 {
            row("Rings in monitors", &hunt.boxed.to_string(), "");
        }
        let posts = || v.map.iter().flat_map(|m| &m.marks).filter(|mark| mark.kind == Kind::Post);
        if posts().next().is_some() {
            row("Lamp posts", &format!("{} of {}", posts().filter(|post| post.used).count(), posts().count()), "");
        }
        row("Emeralds", &format!("{} of {ALL_EMERALDS}", hunt.emeralds), "");
    });
}

/// A diamond for each emerald, green for one that was won.
fn gems(p: &mut P, won: i32) {
    p.el("div", &["gems"], |p| {
        for had in (0..ALL_EMERALDS).map(|n| n < won) {
            p.ornament(&["gem", when(had, "on")], move |pen| {
                let (w, h) = (pen.width, pen.height);
                let diamond = |by: f32| [[w / 2.0, by], [w - by, h / 2.0], [w / 2.0, h - by], [by, h / 2.0]];
                let edge = if had { [255; 4] } else { [0x7f, 0xb4, 0xe8, 255] };
                pen.polygon(&diamond(0.0), edge);
                pen.polygon(&diamond((w / 9.0).max(3.0)), if had { [0x5d, 0xff, 0x8a, 255] } else { [0x10, 0x18, 0x50, 255] });
            });
        }
    });
}

pub fn in_stage(p: &mut P, s: &Stage) {
    p.el("div", &["s1 page"], |p| {
        p.say("h3", &[], "Special stage");
        p.say("div", &["huge"], &s.rings.to_string());
        p.say("p", &[], if s.rings == 1 { "ring" } else { "rings" });
        if s.continued {
            p.say("p", &["good"], "Continue won");
        } else {
            p.say("p", &[], &format!("{} more for a continue", (RINGS_FOR_STAGE - s.rings).max(1)));
        }
        gems(p, s.emeralds);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn when_the_special_stage_opens() {
        let mut h = Hunt { rings: 38, laid: 155, lying: 100, boxed: 20, life: Some(100), giant_ring: true, emeralds: 5 };
        assert_eq!(special_stage(&h).as_deref(), Some("12 more"));
        h.rings = 50;
        assert_eq!(special_stage(&h).as_deref(), Some("Ready"));
        h.emeralds = 6;
        assert_eq!(special_stage(&h), None);
    }
}
