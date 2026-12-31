// SPDX-License-Identifier: GPL-3.0-only
//! Gear, Fight and Skills: what a choice does.

use super::records::health;
use super::style::STYLE;
use super::P;
use crate::advice::{FightView, HandView, ShipView};
use crate::companion::{BuckViews, MemberView};
use mdpages::compare::{draw, Scales};
use mdpages::ui::when;
use mdpages::Room;

pub fn gear<'a>(p: &mut P<'a>, v: &BuckViews, room: Room<'a>) {
    let Some(gear) = v.gear.as_ref().filter(|_| v.on) else {
        return p.el("div", &["buck", "gear"], |p| p.say("div", &[], "Begin or restore a game."));
    };
    let table = gear.table();
    let back = room.look.map_or([0x14, 0x18, 0x21, 255], |l| l.back);
    let [body, head] = if room.look.is_some() { STYLE.letters } else { [5.2, 6.4] };
    let scales = Scales::of(room.unit, body, head);
    p.el("div", &["buck-gear"], |p| p.drawing(&[], move |pen| draw(&table, scales, pen, back, None, 0.8)));
}

/// How many columns of figures a grid has beside its wide first one.
const GRIDS: [&str; 5] = ["", "of1", "of2", "of3", "of4"];

fn on_foot(p: &mut P, f: &FightView, team: &[MemberView]) {
    p.el("section", &[], |p| {
        p.el("div", &["row"], |p| {
            p.say("h3", &[], &f.who);
            p.say("span", &[], &if f.left == 1 { "1 foe left".into() } else { format!("{} foes left", f.left) });
        });
        p.say("div", &[], &f.state);
        if let Some((words, class)) = health(team) {
            p.say("div", &[class], &words);
        }
    });
    for foe in &f.foes {
        p.el("section", &[], |p| {
            p.el("div", &["row"], |p| {
                let name = if foe.count > 1 { format!("{} {}", foe.count, foe.name) } else { foe.name.clone() };
                p.say("h3", &[], &if foe.aimed { format!("Target: {name}") } else { name });
                p.say("span", &["fig"], &format!("AC {}", foe.armour));
            });
            let away = if foe.away == 1 { "beside you".into() } else { format!("{} squares away", foe.away) };
            p.say("div", &[], &format!("Hits left {}, {away}", foe.hits));
            p.say("div", &[], &format!("{}: {}", if foe.weapon.is_empty() { "Bare hands" } else { &foe.weapon }, foe.back));
            p.el("div", &["grid", GRIDS[2]], |p| {
                p.say("span", &[], "Your turn with");
                p.say("span", &["top"], "Chance");
                p.say("span", &["top"], "Harm");
                for a in &foe.arms {
                    let no = when(a.hit == "Too far" || a.hit == "No use", "no");
                    p.say("span", &["on", no], &a.name);
                    p.say("span", &["fig", no], &a.hit);
                    p.say("span", &["fig", no], if a.harm.is_empty() { "-" } else { &a.harm });
                    if !a.blast.is_empty() {
                        p.say("span", &["whole"], &a.blast);
                    }
                }
            });
        });
    }
}

fn in_space(p: &mut P, s: &ShipView) {
    p.el("section", &[], |p| {
        p.say("h3", &[], &format!("{}, {}", s.foe, s.range));
        p.el("div", &["grid", GRIDS[2]], |p| {
            p.say("span", &[], "");
            p.say("span", &["top"], "You");
            p.say("span", &["top"], &s.foe);
            for part in &s.parts {
                p.say("span", &[], part.name);
                p.say("span", &["fig"], &part.own);
                p.say("span", &["fig"], &part.foe);
            }
        });
    });
    p.el("section", &[], |p| {
        p.say("h3", &[], "Your guns");
        p.el("div", &["grid", GRIDS[s.guns.len().min(4)]], |p| {
            p.say("span", &[], "");
            for gun in &s.guns {
                p.say("span", &["top", if gun.near { "on" } else { "no" }], &gun.name);
            }
            let line = |p: &mut P, label: &str, cells: Vec<String>, kind: &str| {
                p.say("span", &[], label);
                for (cell, gun) in cells.iter().zip(&s.guns) {
                    p.say("span", &[kind, when(!gun.near, "no")], cell);
                }
            };
            line(p, "Ready", s.guns.iter().map(|g| g.ready.clone()).collect(), "top");
            line(p, "Harm", s.guns.iter().map(|g| g.harm.clone()).collect(), "top");
            line(p, "Reach", s.guns.iter().map(|g| g.reach.to_string()).collect(), "top");
            for m in &s.crew {
                line(p, &m.name, m.hits.clone(), "fig");
            }
        });
        p.say("div", &[], &s.aims);
    });
    p.el("section", &[], |p| {
        p.say("h3", &[], "Its guns");
        p.el("div", &["grid", GRIDS[3]], |p| {
            p.say("span", &[], "");
            ["Work", "Harm", "Chance"].iter().for_each(|head| p.say("span", &["top"], head));
            for gun in &s.theirs {
                let no = when(!gun.near, "no");
                p.say("span", &[no], &gun.name);
                p.say("span", &["top", no], &gun.of);
                p.say("span", &["fig", no], &gun.harm);
                p.say("span", &["fig", no], &gun.hit);
            }
        });
        p.say("div", &[], s.board);
    });
}

pub fn fight(p: &mut P, v: &BuckViews) {
    p.el("div", &["buck", "fight"], |p| match (&v.ship, &v.fight) {
        _ if !v.on => p.say("div", &[], "Begin or restore a game."),
        (Some(ship), _) => in_space(p, ship),
        (_, Some(fight)) => on_foot(p, fight, &v.team),
        _ => {
            p.say("div", &[], "During a fight, compare the active member's weapons against each foe's remaining health.");
            p.say("div", &[], "Between ships it shows both ships part by part, and every gun.");
        }
    });
}

fn handing(p: &mut P, h: &HandView) {
    p.el("div", &["row"], |p| {
        p.say("h3", &[], &h.name);
        p.say("span", &[], &if h.left == 1 { "1 point to give".into() } else { format!("{} points to give", h.left) });
    });
    if !h.r#use.is_empty() {
        p.say("div", &[], &h.r#use);
    }
    // Eleven lines have to stand on one page, so these figures are no bigger than the names.
    p.el("div", &["grid", GRIDS[3], "tight"], |p| {
        p.say("span", &[], "");
        ["Points", "Now", "Next"].iter().for_each(|head| p.say("span", &["top"], head));
        for r in &h.rows {
            let on = when(r.on, "on");
            p.say("span", &[on], &if r.on { format!("> {}", r.name) } else { r.name.into() });
            p.say("span", &["top", on], &if r.given > 0 { format!("{} (+{})", r.points, r.given) } else { r.points.to_string() });
            p.say("span", &["top", when(r.points == 0, "no")], &r.now);
            p.say("span", &["top", "good"], if r.next.is_empty() { "-" } else { &r.next });
        }
    });
}

pub fn skills(p: &mut P, v: &BuckViews) {
    p.el("div", &["buck", "skills"], |p| {
        let Some(s) = &v.skills else {
            return p.say("div", &[], "Begin or restore a game.");
        };
        if let Some(hand) = &s.hand {
            return handing(p, hand);
        }
        for m in &s.members {
            p.el("section", &[], |p| {
                p.el("div", &["row"], |p| {
                    p.say("h3", &[], &m.name);
                    p.say("span", &[when(m.ready, "good")], &m.next);
                });
                p.say("div", &[], &m.what);
                if !m.gains.is_empty() {
                    p.say("div", &[], &m.gains);
                }
                if !m.warning.is_empty() {
                    p.say("div", &["warn"], &m.warning);
                }
            });
        }
        if !s.best.is_empty() {
            p.el("section", &[], |p| {
                p.say("h3", &[], "Best at each skill");
                p.say("div", &[], "The story asks the team's best, so one good member is enough.");
                p.el("div", &["grid", GRIDS[2]], |p| {
                    for x in &s.best {
                        let no = when(x.who.is_empty(), "no");
                        p.say("span", &[no], x.skill);
                        p.say("span", &["top", no], if x.who.is_empty() { "Nobody" } else { &x.who });
                        p.say("span", &["fig", no], &if x.who.is_empty() { "-".into() } else { format!("{}%", x.chance) });
                    }
                });
            });
        }
        if !s.make.is_empty() {
            p.say("div", &[], "Making a team:");
        }
        for m in &s.make {
            p.el("section", &[], |p| {
                p.say("h3", &[], m.title);
                p.say("div", &[], &m.text);
            });
        }
    });
}
