// SPDX-License-Identifier: GPL-3.0-only
//! Mission. Next: the goal that matters now, opened, with the leads that point to it and a hint only when it is asked for;
//! the other open goals are one row each. Leads: every place the game's messages named, the nearest first. Route: the stops
//! planned, the fuel each leg leaves, and whether it gets the ship home.

use super::style::{press, tabs, P};
use crate::event::LeadState;
use crate::leads::Lead;
use crate::numbers::round;
use crate::objectives::ObjectiveView;
use crate::pages::desk::MissionPage;
use crate::pages::sight::{lead_name, many, Sight};
use crate::pages::Ask;
use crate::planner::{plan, HomeIs, Source};
use mdpages::ui::when;
use mdpages::Act;
use serde_json::json;

const HINTS: [&str; 3] = ["a nudge", "a clearer pointer", "the answer"];

pub fn mission(p: &mut P, s: &Sight) {
    let now = s.desk.mission;
    let count = |name: &str, n: usize| if n > 0 { format!("{name} {n}") } else { name.to_string() };
    let stops = s.route().map_or(0, |r| r.stops.len());
    tabs(p, [
        ("Next".into(), now == MissionPage::Next, Ask::Mission(MissionPage::Next)),
        (count("Leads", s.open_leads().count()), now == MissionPage::Leads, Ask::Mission(MissionPage::Leads)),
        (count("Route", stops), now == MissionPage::Route, Ask::Mission(MissionPage::Route)),
    ]);
    match now {
        MissionPage::Next => next(p, s),
        MissionPage::Leads => leads(p, s),
        MissionPage::Route => route(p, s),
    }
}

fn away(s: &Sight, l: &Lead) -> Option<f64> {
    Some(s.ship()?.far(l.system?))
}

fn distance(p: &mut P, s: &Sight, l: &Lead, word: bool) {
    if let Some(far) = away(s, l) {
        p.say("b", &["h num"], &round(far).to_string());
        if word {
            p.say("span", &["dim"], "away");
        }
    }
}

/// The open goals, the one picked or else the first of the main thread first.
fn open_goals<'a>(s: &Sight<'a>) -> Vec<&'a ObjectiveView> {
    let mut all: Vec<&ObjectiveView> = s.log().map_or(&[][..], |l| &l.objectives).iter().filter(|o| !o.done).collect();
    let rank = |group: &str| ["start", "main", "side"].iter().position(|g| *g == group).unwrap_or(3);
    all.sort_by_key(|o| (s.desk.goal.as_deref() != Some(o.id), rank(o.group)));
    all
}

fn next(p: &mut P, s: &Sight) {
    let objectives = s.log().map_or(&[][..], |l| &l.objectives);
    let done = objectives.iter().filter(|o| o.done).count();
    let foot = |p: &mut P| {
        p.el("div", &["row acts"], |p| {
            press(p, &[], Ask::LastTime, "Last time");
            p.say("span", &["grow dim"], &if done > 0 { format!("{} done", many(done, "goal")) } else { String::new() });
        });
    };
    let open = open_goals(s);
    let Some((first, rest)) = open.split_first() else {
        return p.el("div", &["scroll"], |p| {
            p.say("b", &["h"], if objectives.is_empty() { "No goals yet" } else { "Nothing open right now" });
            p.say("p", &["dim"], "Goals appear once the game gives you something to do: a notice, a message, a place to go.");
            foot(p);
        });
    };
    let from = first.learned_from.iter().find_map(|&seq| s.log()?.message(seq));
    let is_said = s.desk.said.as_deref() == Some(first.id);
    p.el("div", &["scroll gap"], |p| {
        p.el("div", &["card goal"], |p| {
            p.say("b", &["h place"], &first.title);
            if !first.body.is_empty() {
                p.say("p", &[], &first.body);
            }
            match from {
                Some(m) if is_said => {
                    p.say("p", &["dim"], m.stardate.as_deref().unwrap_or(""));
                    p.say("p", &[], &s.say(&m.lines.join(" ")));
                }
                Some(_) => {}
                None if first.group == "start" => p.say("p", &["dim"], "Every new captain is told this."),
                None => p.say("p", &["dim"], "From what the game has shown you."),
            }
        });
        for l in first.leads.iter().filter_map(|id| s.log()?.lead(id)).filter(|l| l.is_open()) {
            p.button(&["card row"], Act::Do(Ask::LeadMap(l.id.clone())), |p| {
                p.say("b", &["h lead grow cut"], &lead_name(l));
                distance(p, s, l, true);
            });
        }
        for hint in &first.hints {
            p.el("div", &["card"], |p| {
                p.say("span", &["dim"], &format!("Hint {}", hint.n));
                p.say("b", &["h"], &hint.text);
            });
        }
        if !rest.is_empty() {
            p.say("div", &["label"], "Also open");
        }
        for o in rest {
            p.button(&["card row"], Act::Do(Ask::Goal(o.id.into())), |p| p.say("b", &["grow"], &o.title));
        }
        foot(p);
    });
    // Hint and Mark done stay whole at the foot; the goal scrolls above them.
    let n = first.hints.len() + 1;
    let has_hint = s.options.hints && n <= first.hint_count;
    if has_hint && s.desk.hint.as_deref() == Some(first.id) {
        return p.el("div", &["card foot"], |p| {
            let name = HINTS.get(n - 1).copied().unwrap_or("the answer");
            p.say("b", &["lead"], &format!("Hint {n}, {name}, goes beyond what the game has told you."));
            p.el("div", &["row acts"], |p| {
                press(p, &["go"], Ask::Hint(first.id.into(), n as i32), "Show it");
                press(p, &[], Ask::NoHint, "Cancel");
            });
        });
    }
    p.el("div", &["row acts foot"], |p| {
        if from.is_some() {
            press(p, &[when(is_said, "on")], Ask::Said(first.id.into()), if is_said { "Hide message" } else { "Message" });
        }
        if has_hint {
            press(p, &[], Ask::AskHint(first.id.into()), &format!("Hint {n}"));
        }
        press(p, &[], Ask::Done(first.id.into()), if first.tick_only { "Tick done" } else { "Mark done" });
    });
}

fn leads(p: &mut P, s: &Sight) {
    if let Some(open) = s.desk.lead.as_ref().and_then(|id| s.log()?.lead(id)) {
        return lead(p, s, open);
    }
    let mut all: Vec<&Lead> = s.leads().iter().collect();
    let far = |l: &Lead| away(s, l).unwrap_or(f64::INFINITY);
    let rank = |l: &Lead| match l.state {
        LeadState::New => 0,
        LeadState::Visited => 1,
        LeadState::Dismissed => 2,
    };
    all.sort_by(|a, b| rank(a).cmp(&rank(b)).then(far(a).total_cmp(&far(b))).then(b.seq.cmp(&a.seq)));
    let finished = all.iter().filter(|l| !l.is_open()).count();
    let shows = s.desk.done_leads;
    all.retain(|l| shows || l.is_open());
    if all.is_empty() {
        p.el("div", &["scroll"], |p| {
            p.say("b", &["h"], "No open leads");
            p.say("p", &["dim"], "Coordinates from messages appear nearest first.");
        });
    } else {
        p.el("div", &["label row"], |p| {
            p.say("span", &["grow"], "Nearest first");
            p.say("span", &[], "Away");
        });
        p.el("div", &["scroll gap tight"], |p| {
            for l in all {
                p.button(&["card", when(!l.is_open(), "faint")], Act::Do(Ask::Lead(l.id.clone())), |p| {
                    p.el("span", &["row"], |p| {
                        p.say("b", &["h lead grow cut"], &lead_name(l));
                        distance(p, s, l, false);
                    });
                    if !l.sentence.is_empty() {
                        p.say("span", &["dim two"], &s.say(&l.sentence));
                    }
                });
            }
        });
    }
    if finished > 0 {
        let words = if shows { "Hide finished".into() } else { format!("Finished {finished}") };
        p.el("div", &["row acts"], |p| press(p, &[when(shows, "on")], Ask::DoneLeads, &words));
    }
}

fn lead(p: &mut P, s: &Sight, l: &Lead) {
    p.el("div", &["scroll gap"], |p| {
        p.el("div", &["row"], |p| {
            p.say("b", &["h lead grow"], &lead_name(l));
            distance(p, s, l, true);
        });
        p.el("span", &["dim"], |p| {
            p.text(&format!("Heard {}", l.stardate.as_deref().unwrap_or("")));
            if let Some(at) = l.heard_at {
                p.text(" at ");
                p.say("span", &["place"], &at.key());
            }
            if !l.is_open() {
                p.text(&format!(", {}", l.state.name()));
            }
        });
        p.el("div", &["card"], |p| p.say("p", &[], &s.say(if l.message.is_empty() { &l.sentence } else { &l.message })));
    });
    p.el("div", &["row acts"], |p| {
        if l.system.is_some() {
            press(p, &["go"], Ask::LeadMap(l.id.clone()), "Show on map");
            press(p, &[], Ask::LeadRoute(l.id.clone()), "To route");
        }
    });
    p.el("div", &["row acts"], |p| {
        let mut mark = |words: &str, state| press(p, &[], Ask::LeadMark(l.id.clone(), state), words);
        if l.is_open() {
            mark("Visited", "visited");
            mark("Dismiss", "dismissed");
        } else {
            mark("Open again", "new");
        }
        press(p, &[], Ask::LeadBack, "Back");
    });
}

fn route(p: &mut P, s: &Sight) {
    let Some(route) = s.route() else {
        return p.el("div", &["scroll"], |p| p.say("p", &["dim"], "A route needs a game under way."));
    };
    let rule = s.rule();
    let trip = s.planned().map(|(ship, fuel, home, rule)| plan(ship, fuel, route.stops.iter().copied().chain([home]), &rule));
    let leg = |p: &mut P, n: usize| {
        let Some(leg) = trip.as_ref().and_then(|t| t.legs.get(n)) else { return };
        p.say("b", &["h num"], &round(leg.distance).to_string());
        p.say("b", &["h num", if leg.left < 0.0 { "bad" } else if leg.left < 3.0 { "lead" } else { "ok" }], &format!("{:.1}", leg.left));
    };
    let stops = route.stops.len();
    p.el("div", &["label row"], |p| {
        p.say("span", &["grow"], &if stops > 0 { format!("{}, then home", many(stops, "stop")) } else { "No stops yet".into() });
        p.say("span", &["num"], "Away");
        p.say("span", &["num"], "Left");
    });
    p.el("div", &["scroll gap tight"], |p| {
        for (n, at) in route.stops.iter().enumerate() {
            p.el("div", &["card row"], |p| {
                p.say("b", &["h dim"], &(n + 1).to_string());
                p.say("b", &["h place grow"], &at.key());
                leg(p, n);
                press(p, &[], Ask::Do(json!({ "kind": "routeRemove", "at": n, "x": at.x, "y": at.y })), "Remove");
            });
        }
        p.el("div", &["card row"], |p| {
            p.say("b", &["h ok"], "Home");
            p.say("b", &["h place grow"], &route.home.key());
            leg(p, stops);
            if route.home_is == HomeIs::Player {
                press(p, &[], Ask::Do(json!({ "kind": "homeReset" })), "Reset");
            }
        });
        if let Some(trip) = &trip {
            match trip.first_short() {
                _ if stops == 0 => p.say("p", &["dim"], "Pick a star on the map, then Route, to add a stop."),
                None => p.say("b", &["h ok"], &format!("Enough fuel for the route and home: {:.1} left", trip.left)),
                Some(n) if n == stops => p.say("b", &["h lead"], &format!("Enough for the stops, not for home: {:.1} short", trip.left.abs())),
                Some(n) => p.say("b", &["h bad"], &format!("The fuel runs out before stop {}", n + 1)),
            }
        }
        let from = if rule.source == Source::Log { "from your own trips" } else { "for these engines" };
        p.say("p", &["dim"], &format!("{:.2} fuel a map unit, {from}, with a margin.", rule.per_unit));
    });
    p.el("div", &["row acts"], |p| {
        if stops > 0 {
            press(p, &[], Ask::Do(json!({ "kind": "routeClear" })), "Clear route");
        }
        press(p, &[when(s.options.warns, "on")], Ask::Warns, if s.options.warns { "Fuel warning: on" } else { "Fuel warning: off" });
    });
}
