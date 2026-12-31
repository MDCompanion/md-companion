// SPDX-License-Identifier: GPL-3.0-only
//! Planets: every star system the ship has been in, the newest first, with its planets' globes, those not visited yet faint.
//! A tap opens the system, its planets and what the scans found. "Where is ore" has every planet known to be safe to land on,
//! by what its best element sells for.

use super::map::facts;
use super::pictures::globe_name;
use super::style::{chip, pic, press, tabs, whole, P};
use crate::numbers::round;
use crate::pages::sight::{been_word, many, price, star_colour, PlanetFacts, Sight};
use crate::pages::Ask;
use crate::state::Class;
use crate::travel::{Been, System};
use mdpages::ui::when;
use mdpages::Act;

fn globe(p: &mut P, s: &Sight, one: &PlanetFacts, units: f32, names: &[&str]) {
    if let Some(at) = one.globe {
        pic(p, s, &globe_name(at), [64.0, 64.0], whole(s, units, 64.0), names);
    }
}

pub fn planets(p: &mut P, s: &Sight) {
    let ore = s.desk.ore;
    tabs(p, [("Systems".into(), !ore, Ask::PlanetsPage(false)), ("Where is ore".into(), ore, Ask::PlanetsPage(true))]);
    let open = s.desk.system.as_ref().and_then(|key| s.travel().iter().find(|t| t.key == *key));
    match open {
        _ if ore => ores(p, s),
        Some(open) => system(p, s, open),
        None => systems(p, s),
    }
}

fn systems(p: &mut P, s: &Sight) {
    let here = s.state().map(|s| &s.location).filter(|l| l.class != Class::Hyperspace).and_then(|l| l.galaxy);
    let mut all: Vec<&System> = s.travel().iter().collect();
    all.sort_by_key(|t| (Some(t.place()) != here, std::cmp::Reverse(t.last_seq)));
    if all.is_empty() {
        return p.el("div", &["scroll"], |p| {
            p.say("b", &["h"], "No systems yet");
            p.say("p", &["dim"], "Each star system you fly into is kept here with its planets and what the scans found.");
        });
    }
    // With few systems there is room: each planet large, with its number and state under it.
    let roomy = all.len() <= 3;
    let units = if all.len() == 1 { 30.0 } else { 16.0 };
    p.el("div", &["scroll gap tight"], |p| {
        for t in all {
            let planets: Vec<PlanetFacts> = s.planets(t.place()).into_iter().filter(|p| !p.is_station).collect();
            let seen = planets.iter().filter(|p| p.been != Been::Unvisited).count();
            p.button(&["card"], Act::Do(Ask::OpenSystem(t.key.clone())), |p| {
                p.el("span", &["row"], |p| {
                    chip(p, star_colour(t.star_class.unwrap_or(12)));
                    p.say("b", &["h place grow"], &t.place().key());
                    if Some(t.place()) == here {
                        p.say("b", &["ok"], "Here now");
                    } else {
                        p.say("span", &["dim"], t.last_stardate.as_deref().unwrap_or(""));
                    }
                });
                p.el("span", &["row wrap globes", when(roomy, "roomy")], |p| {
                    for one in &planets {
                        let is_new = one.been == Been::Unvisited;
                        if !roomy {
                            globe(p, s, one, 7.0, &[when(is_new, "faint")]);
                            continue;
                        }
                        p.el("span", &["fig", when(is_new, "faint")], |p| {
                            globe(p, s, one, units, &[]);
                            p.say("b", &["h"], &one.number.map_or(String::new(), |n| n.to_string()));
                            let (word, name) = been_word(one.been);
                            p.say("span", &[name], if is_new { "New" } else { word });
                        });
                    }
                });
                let count = format!("{seen} of {} visited", many(planets.len(), "planet"));
                p.say("span", &["dim"], if planets.is_empty() { "Planets not known yet" } else { &count });
            });
        }
    });
}

fn system(p: &mut P, s: &Sight, t: &System) {
    p.el("div", &["row"], |p| {
        chip(p, star_colour(t.star_class.unwrap_or(12)));
        p.say("b", &["h place grow"], &format!("System {}", t.place().key()));
        p.say("span", &["dim"], &many(t.visits as usize, "visit"));
    });
    p.el("div", &["scroll gap tight"], |p| {
        let planets = s.planets(t.place());
        if planets.is_empty() {
            p.say("p", &["dim"], "Its planets are not known yet.");
        }
        for one in &planets {
            p.el("div", &["card"], |p| {
                p.el("div", &["row"], |p| {
                    globe(p, s, one, 12.0, &[when(one.been == Been::Unvisited, "faint")]);
                    p.el("span", &["grow stack"], |p| {
                        p.say("b", &["h"], &one.name);
                        let (word, name) = if one.is_station { ("Trade, crew, repairs", "ok") } else { been_word(one.been) };
                        p.say("span", &[name], word);
                    });
                });
                if !one.is_station {
                    facts(p, s, one, false);
                }
            });
        }
    });
    p.el("div", &["row acts"], |p| {
        press(p, &["go"], Ask::Place(t.place()), "Show on map");
        press(p, &[], Ask::CloseSystem, "Back");
    });
}

fn ores(p: &mut P, s: &Sight) {
    let all = s.ore_planets();
    let [unread, deadly] = s.ore_left_out();
    let left_out = |p: &mut P| {
        if unread > 0 {
            let count = many(unread, "planet");
            p.say("p", &["dim"], &format!("Not listed: {count} whose gravity you do not know. Analyse in orbit tells it."));
        }
        if deadly > 0 {
            p.say("p", &["dim"], &format!("Not listed: {} that would cost you the ship.", many(deadly, "planet")));
        }
    };
    if all.is_empty() {
        return p.el("div", &["scroll"], |p| {
            if unread + deadly > 0 {
                return left_out(p);
            }
            p.say("b", &["h"], "No planet scanned yet");
            p.say("p", &["dim"], "In orbit, choose Scan then Analyse to see ore and sale prices.");
        });
    }
    let letter = [1.0, 1.3, 1.6][s.options.size as usize];
    let columns = ((s.room.units() - 1.0) / (48.0 * letter + 5.0)).floor().clamp(1.0, 3.0);
    p.el("div", &["label row"], |p| {
        p.say("span", &["grow"], "Ore, MU each");
        p.say("span", &["num"], "Away");
    });
    p.el("div", &["scroll gap tight"], |p| {
        for o in &all {
            p.button(&["card"], Act::Do(Ask::Place(o.system.place())), |p| {
                p.el("span", &["row"], |p| {
                    globe(p, s, &o.planet, 9.0, &[]);
                    p.say("b", &["h place"], &o.system.place().key());
                    let left = o.minerals.map_or(String::new(), |n| format!(", minerals {n}"));
                    p.say("span", &["grow dim"], &format!("{}{left}", o.planet.name));
                    p.say("b", &["h num"], &o.away.map_or(String::new(), |n| round(n).to_string()));
                });
                p.el("span", &["elements", ["c1", "c2", "c3"][columns as usize - 1]], |p| {
                    for e in &o.elements {
                        p.el("span", &["row"], |p| {
                            p.say("b", &["h grow cut"], e.name);
                            p.say("b", &["h lead"], &price(e.price));
                        });
                    }
                });
            });
        }
        left_out(p);
    });
}
