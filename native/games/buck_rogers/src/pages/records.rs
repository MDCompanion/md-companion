// SPDX-License-Identifier: GPL-3.0-only
//! Journal, Team and Goals: what has happened, who is there, and what is to be done.

use super::{Ask, P};
use crate::companion::{BuckViews, MemberView};
use crate::facts::{CAREERS, RACES};
use crate::goals::GoalView;
use mdpages::ui::{thousands, when, Own};
use mdpages::Act;

/// What the player must know of the record itself.
pub fn notices(p: &mut P, tag: &str, v: &BuckViews) {
    if v.unread {
        p.say(tag, &["sub"], "Your record could not be read whole. It may be damaged or from another app version. It is left as it is. A new record is kept beside it. Earlier visits may be missing.");
    }
    if v.partial {
        p.say(tag, &["sub"], "The record may be incomplete. Some places and events may be missing.");
    }
}

pub fn journal(p: &mut P, v: &BuckViews) {
    p.el("div", &["buck", "journal"], |p| {
        if !v.on {
            p.say("section", &[], "Begin or restore a game.");
        } else if v.journal.is_empty() {
            p.say("section", &[], "No entries yet.");
        }
        // The latest place on top.
        for part in v.journal.iter().rev() {
            p.el("section", &[], |p| {
                p.say("h3", &[], &part.title);
                if !part.lines.is_empty() {
                    p.el("div", &["list"], |p| part.lines.iter().for_each(|line| p.say("div", &[], line)));
                }
            });
        }
        notices(p, "section", v);
    });
}

fn condition(m: &MemberView) -> &'static str {
    match m.condition {
        "away" => "Away",
        "unconscious" => "Unconscious",
        "dying" => "Dying",
        "down" => "Down",
        "dead" => "Dead",
        _ => "",
    }
}

fn is_down(m: &MemberView) -> bool {
    !condition(m).is_empty() || m.hits == 0
}

fn is_hurt(m: &MemberView) -> bool {
    m.hits * 2 <= m.most_hits
}

/// The team in one line, and its class: everyone who is down, or else the one with the smallest share of their hits.
pub fn health(team: &[MemberView]) -> Option<(String, &'static str)> {
    let here: Vec<&MemberView> = team.iter().filter(|m| m.condition != "away").collect();
    let state = |m: &MemberView| if condition(m).is_empty() { "No hits left" } else { condition(m) };
    let down: Vec<String> = here.iter().filter(|m| is_down(m)).map(|m| format!("{}: {}.", m.name, state(m))).collect();
    if !down.is_empty() {
        return Some((down.join(" "), "warn"));
    }
    let weakest = here.into_iter().min_by_key(|m| 1000 * m.hits / m.most_hits.max(1))?;
    if weakest.hits >= weakest.most_hits {
        return Some(("Team: all at full hits.".into(), ""));
    }
    let words = format!("Weakest: {}, {} of {} hits.", weakest.name, weakest.hits, weakest.most_hits);
    Some((words, when(is_hurt(weakest), "warn")))
}

/// Name, hits and bar.
fn hits(p: &mut P, m: &MemberView) {
    let state = condition(m);
    let class = if is_down(m) { "bad" } else { when(is_hurt(m), "hurt") };
    p.el("div", &[class], |p| {
        p.el("div", &["row"], |p| {
            p.say("h3", &[], &m.name);
            let hits = format!("Hits {} of {}", m.hits, m.most_hits);
            p.say("span", &["state"], if state.is_empty() { &hits } else { state });
        });
        p.el("div", &["bar"], |p| {
            let share = if m.most_hits > 0 { (100.0 * m.hits as f32 / m.most_hits as f32).min(100.0) } else { 0.0 };
            p.sized("div", &["fill"], Own::percent(share), |_| {});
        });
    });
}

fn member(p: &mut P, m: &MemberView) {
    p.el("section", &[], |p| {
        p.say("h3", &[], &m.name);
        let words = |all: &[&str], between: &str| all.iter().filter(|w| !w.is_empty()).copied().collect::<Vec<_>>().join(between);
        let career = CAREERS.get(m.career as usize).unwrap_or(&"").to_lowercase();
        let kind = words(&[RACES.get(m.race as usize).unwrap_or(&""), &career], " ");
        p.say("div", &[], &format!("{kind} · Level {}", m.level));
        p.say("div", &[], &words(&[&format!("Armour class {}", m.armour), &m.weapon, &m.wears], " · "));
        p.say("div", &[], &format!("{} experience", thousands(m.experience)));
    });
}

pub fn team(p: &mut P, v: &BuckViews) {
    p.el("div", &["buck", "team"], |p| {
        if !v.on || v.team.is_empty() {
            return p.say("div", &["sub"], "Begin or restore a game.");
        }
        p.say("div", &[], &format!("{} credits", thousands(v.credits)));
        // Everyone's hits stand together, so that the whole team is on one page before anything has to be moved.
        p.el("section", &[], |p| v.team.iter().for_each(|m| hits(p, m)));
        v.team.iter().for_each(|m| member(p, m));
    });
}

/// `way` and `missed`: what the player asked to be told.
pub fn goals(p: &mut P, v: &BuckViews, way: bool, missed: bool) {
    let goal = |p: &mut P, g: &GoalView| {
        p.el("section", &[], |p| {
            p.say("h3", &[], g.title);
            p.say("div", &[], g.now);
            if way {
                p.say("div", &["on"], g.way);
            }
            if missed && !g.missed.is_empty() {
                p.say("div", &["on"], "Easily missed:");
                p.el("div", &["list"], |p| g.missed.iter().for_each(|m| p.say("div", &[], &format!("- {m}"))));
            }
        });
    };
    p.el("div", &["buck", "goals"], |p| {
        let Some(g) = v.goals.as_ref().filter(|_| v.on) else {
            return p.say("div", &[], "Begin or restore a game.");
        };
        // The buttons stand first, so that what they show never moves them.
        if g.main.is_some() || !g.side.is_empty() {
            p.el("div", &["picks"], |p| {
                p.button(&[], Act::Do(Ask::Way), |p| p.text(if way { "Hide the way" } else { "Show the way" }));
                p.button(&[], Act::Do(Ask::Missed), |p| p.text(if missed { "Hide missed" } else { "Easily missed" }));
            });
        }
        match &g.main {
            Some(main) => goal(p, main),
            None => p.say("section", &[], "Earth is safe. The story is done."),
        }
        if !g.side.is_empty() {
            p.say("div", &[], "Also open:");
            g.side.iter().for_each(|g| goal(p, g));
        }
        if !g.places.is_empty() {
            p.el("section", &[], |p| {
                p.say("h3", &[], "Where the ship can go");
                for port in g.places.iter().filter(|port| port.land.len() > 1) {
                    p.say("div", &[], &format!("{}: {}", port.at, port.land.join(", ")));
                }
                let ports: Vec<&str> = g.places.iter().filter(|port| port.land.len() == 1).map(|port| port.at).collect();
                p.say("div", &[], &format!("Ports in the belt and beyond: {}", ports.join(", ")));
            });
        }
        p.say("div", &[], &format!("Story: {} of {} parts done", g.behind, g.of));
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn one(name: &str, hits: i32, condition: &'static str) -> MemberView {
        let (weapon, wears) = (String::new(), String::new());
        MemberView { name: name.into(), career: 0, race: 0, level: 1, experience: 0, hits, most_hits: 20, armour: 5, condition, weapon, wears }
    }

    #[test]
    fn the_team_in_one_line() {
        let say = |team: &[MemberView]| health(team).unwrap();
        assert_eq!(say(&[one("A", 20, "well"), one("B", 0, "away")]).0, "Team: all at full hits.");
        assert_eq!(say(&[one("A", 18, "well"), one("B", 15, "well")]), ("Weakest: B, 15 of 20 hits.".into(), ""));
        assert_eq!(say(&[one("A", 9, "well"), one("B", 0, "dying")]), ("B: Dying.".into(), "warn"));
        assert!(health(&[]).is_none());
    }
}
