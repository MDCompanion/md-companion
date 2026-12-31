// SPDX-License-Identifier: GPL-3.0-only
//! The page Status, and what the map's page shows of it too.

use super::{Seen, P};
use crate::parts::Guardian;
use crate::status::{Status, HEALTH_BARS, METER_FULL};
use mdpages::ui::{when, Own};

fn bar(p: &mut P, kind: &str, lit: i32, of: i32) {
    p.el("div", &["bar", kind], |p| {
        for n in 0..of {
            p.el("i", &[when(n < lit, "on")], |_| {});
        }
    });
}

pub fn health(p: &mut P, s: &Status) {
    bar(p, "health", s.health, HEALTH_BARS);
}

/// In eighths, as the game's own bar fills.
pub fn meter(p: &mut P, s: &Status) {
    bar(p, "meter", (s.meter * 16 + METER_FULL) / (METER_FULL * 2), 8);
}

/// A guardian: its name, and the strength left in points of harm and as a bar.
pub fn foe(p: &mut P, g: &Guardian) {
    p.el("div", &["xm-foe"], |p| {
        p.el("div", &["line"], |p| {
            p.say("span", &[], g.name);
            p.say("span", &[], &format!("{} of {}", g.left, g.all));
        });
        p.el("div", &["left"], |p| p.sized("i", &[], Own::percent(100.0 * g.left as f32 / g.all as f32), |_| {}));
    });
}

pub fn status(p: &mut P, v: &Seen) {
    let s = &v.status;
    p.el("div", &["xm"], |p| {
        if !s.on {
            p.say("h3", &[], "Not in a stage");
            p.say("div", &["note"], "Enter one to see health and lives.");
            return;
        }
        p.say("h3", &[], s.stage);
        p.say("div", &["who"], s.character);
        health(p, s);
        if s.meter >= 0 {
            meter(p, s);
        }
        let power = match s.meter {
            METER_FULL.. => "full".into(),
            n => format!("{}%", (n * 200 + METER_FULL) / (METER_FULL * 2)),
        };
        p.el("div", &["rows"], |p| {
            for (name, value, bad) in [
                ("Health", format!("{} of {HEALTH_BARS}", s.health), s.health <= 1),
                ("Lives", s.lives.to_string(), s.lives <= 1),
                ("Power", power, false),
            ] {
                if name != "Power" || s.meter >= 0 {
                    p.say("span", &[], name);
                    p.say("b", &[when(bad, "bad")], &value);
                }
            }
        });
        v.guardians.iter().for_each(|g| foe(p, g));
    });
}
