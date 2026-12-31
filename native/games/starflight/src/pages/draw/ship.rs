// SPDX-License-Identifier: GPL-3.0-only
//! The ship and its systems, what is in the hold and what it sells for, and the crew: it turns to the page of the starport's
//! room the player is in. In a fight the other ships, what they have left, and how we stand.

use super::bridge::bridge;
use super::choice::{choice, looked_at};
use super::pictures::{alien_name, alien_ship, glow, own_ship, sky, write, Align};
use super::style::{bar, dot, is_big, level, patch, pic, press, tabs, whole, P};
use crate::fight::{Combat, Enemy, SYSTEMS};
use crate::numbers::{mu, round};
use crate::pages::desk::ShipPage;
use crate::pages::sight::{ink, Moment, Sight, Size};
use crate::pages::Ask;
use crate::planner::reach_one_way;
use crate::state::{Class, Ship, State, FUEL, STATIONS};
use crate::trade::NAMES;
use mdpages::ui::{when, Colour, Own, Pen};
use serde_json::json;

const POSTS: [&str; 5] = ["Science", "Navigator", "Engineer", "Comms", "Doctor"];
const SKILLS: [&str; 5] = ["Sci", "Nav", "Eng", "Com", "Med"];
/// The damage at which the ship is lost, less one.
const MOST_DAMAGE: f64 = 447.0;

/// The page that suits the room the player is in; at a choice, what it would change.
fn page_now(s: &Sight) -> ShipPage {
    let is_choice = s.seen.choice.is_some();
    let picked = s.desk.ship.filter(|&page| is_choice || page != ShipPage::Choice);
    picked.unwrap_or_else(|| {
        let l = s.state().map(|s| &s.location);
        match l.and_then(|l| l.screen) {
            _ if is_choice => ShipPage::Choice,
            Some("starport.tradeDepot") => ShipPage::Hold,
            Some("starport.personnel") => ShipPage::Crew,
            _ if l.is_some_and(|l| l.class == Class::Surface) => ShipPage::Hold,
            _ => ShipPage::Ship,
        }
    })
}

pub fn is_choice(s: &Sight) -> bool {
    page_now(s) == ShipPage::Choice
}

pub fn ship<'a>(p: &mut P<'a>, s: Sight<'a>) {
    let Some((state, x)) = s.state().and_then(|s| Some((s, s.ship.as_ref()?))) else {
        return p.say("p", &["dim"], "The ship, its hold and its crew show here once a game is under way.");
    };
    let page = page_now(&s);
    let line = s.goal_line();
    if let Some(c) = s.seen.choice.as_ref().filter(|_| page == ShipPage::Choice) {
        // The part on show already says what it leaves or lacks: only what is more than that.
        let is_it = c.options[looked_at(&s, c)].goal.as_ref().is_some_and(|g| s.seen.goal.as_ref().is_some_and(|x| x.id == *g));
        let line = if is_it { line.split_once(". ").map_or("", |l| l.1) } else { &line };
        return choice(p, &s, c, line);
    }
    let named = [(ShipPage::Choice, "Compare"), (ShipPage::Ship, "Ship"), (ShipPage::Hold, "Hold"), (ShipPage::Crew, "Crew")];
    let [first, rest @ ..] = named.map(|(to, name)| (name.to_string(), to == page, Ask::Ship(to)));
    if s.seen.choice.is_some() {
        let [a, b, c] = rest;
        tabs(p, [first, a, b, c]);
    } else {
        tabs(p, rest);
    }
    if !line.is_empty() {
        p.el("div", &["card row goal"], |p| {
            p.say("span", &["grow"], &line);
            press(p, &[], Ask::Do(json!({ "kind": "buy", "id": "" })), "Drop");
        });
    }
    match page {
        ShipPage::Hold => hold(p, &s, state, x),
        ShipPage::Crew => crew(p, &s, state),
        _ => own(p, s, x),
    }
}

fn systems(p: &mut P, list: &[i32], one: bool) {
    p.el("div", &["systems", when(one, "one")], |p| {
        for (name, &n) in SYSTEMS.iter().zip(list) {
            p.el("div", &[], |p| {
                p.el("div", &["row"], |p| {
                    p.say("span", &["grow"], name);
                    p.say("b", &[if n < 50 { "bad" } else { when(n < 90, "lead") }], &n.to_string());
                });
                bar(p, n as f64, 50.0, 90.0);
            });
        }
    });
}

fn own<'a>(p: &mut P<'a>, s: Sight<'a>, x: &'a Ship) {
    let fitted = |n: i32| if n > 0 { format!("Class {n}") } else { "None".into() };
    let weapons = if !x.weapons.is_empty() { x.weapons.join(", ") } else { if x.weapon_id > 0 { "Fitted" } else { "None" }.into() };
    let facts = [
        ("MU", mu(x.balance as i32)),
        ("Engines", fitted(x.engine_class)),
        ("Shields", fitted(x.shield_class)),
        ("Armor", fitted(x.armor_class)),
        ("Weapons", weapons),
        ("Cargo pods", x.cargo_pods.to_string()),
        ("Mass", format!("{} tons", x.mass_tons)),
        ("Acceleration", x.acceleration.to_string()),
    ];
    let words = |name: &str, other: &str| Some(s.name(name)).filter(|n| !n.is_empty()).unwrap_or(other.into());
    p.el("div", &["split"], |p| {
        p.el("div", &["column"], |p| {
            p.el("div", &["frame hangar"], |p| {
                p.el("div", &["stage"], |p| {
                    p.drawing(&["own"], move |pen| hangar(pen, &s));
                    p.el("div", &["spot stack"], |p| {
                        p.say("b", &["h"], &words(&x.name, "No name yet"));
                        p.say("span", &["dim"], &format!("Captain {}", words(&x.captain, "-")));
                    });
                    let worst = (0..x.systems.len()).min_by_key(|&n| x.systems[n]).unwrap_or(0);
                    let least = x.systems.get(worst).copied().unwrap_or(100);
                    let shape = if least >= 100 { "All systems whole".into() } else { format!("{} at {least}", SYSTEMS[worst]) };
                    p.say("b", &["spot low h", if least >= 100 { "ok" } else if least < 50 { "bad" } else { "lead" }], &shape);
                });
            });
            if !is_big(&s) {
                systems(p, &x.systems, false);
            }
        });
        p.el("div", &["side"], |p| {
            p.el("div", &["card two-up"], |p| {
                let mut figure = |value: String, name: &str, words: &str| {
                    p.el("div", &["fig"], |p| {
                        p.say("b", &["f", name], &value);
                        p.say("span", &["dim"], words);
                    });
                };
                figure(format!("{:.1}", x.fuel), when(x.fuel < 5.0, "bad"), "Fuel");
                figure(round(reach_one_way(x.fuel, &s.rule())).to_string(), "place", "Range");
            });
            p.el("div", &["scroll gap"], |p| {
                if is_big(&s) {
                    p.el("div", &["card"], |p| systems(p, &x.systems, true));
                }
                p.el("div", &["card spec"], |p| {
                    for (name, value) in &facts {
                        p.el("div", &["row"], |p| {
                            p.say("span", &["dim grow"], name);
                            p.say("b", &["h", when(*name == "MU", "lead")], value);
                        });
                    }
                });
            });
        });
    });
}

/// Our ship large against the sky.
fn hangar(pen: &mut Pen, s: &Sight) {
    let (w, h) = (pen.width, pen.height);
    pen.fill(0.0, 0.0, w, h, [0, 0, 0, 255]);
    sky(pen, dot(s), 23);
    glow(pen, [w / 2.0, h / 2.0], w * 0.05, w * 0.5, [60, 80, 220, 255], 0.38);
    own_ship(pen, s, [w * 0.6, h * 0.53], (w / 48.0).min(h / 30.0).floor().max(1.0), 90.0);
}

/// The hold's shares, the dearest load first.
const SHARES: [Colour; 6] =
    [[0x4f, 0x8c, 0xff, 255], [0x2d, 0xd4, 0xbf, 255], [0xf4, 0x72, 0xb6, 255], [0xfb, 0x92, 0x3c, 255], [0xcb, 0xd5, 0xe1, 255], [0xa7, 0x8b, 0xfa, 255]];

struct Load {
    element: usize,
    tenths: i32,
    worth: i32,
}

/// The hold as a hundred squares, each in the colour of what takes up that hundredth of it.
fn crates(held: &[Load], room: i32) -> Vec<Option<Colour>> {
    let share = |(n, load): (usize, &Load)| {
        let count = round(load.tenths as f64 * 10.0 / room.max(1) as f64).max(1);
        std::iter::repeat_n(Some(SHARES[n.min(5)]), count as usize)
    };
    held.iter().enumerate().flat_map(share).chain(std::iter::repeat(None)).take(100).collect()
}

fn hold(p: &mut P, s: &Sight, state: &State, x: &Ship) {
    let trade = state.trade.as_ref();
    let is_depot = state.location.screen == Some("starport.tradeDepot");
    let free = (x.hold_room as f64 - x.hold_used).max(0.0);
    let load = |(element, &tenths): (usize, &i32)| {
        let price = s.element(element as i32).price.unwrap_or(0);
        Load { element, tenths, worth: round(tenths as f64 * price as f64 / 10.0) }
    };
    let mut held: Vec<Load> = trade.iter().flat_map(|t| t.hold.iter().enumerate()).filter(|h| *h.1 != 0).map(load).collect();
    held.sort_by_key(|l| std::cmp::Reverse(l.worth));
    let squares = crates(&held, x.hold_room);
    let others: i32 = held.iter().filter(|l| l.element != FUEL).map(|l| l.worth).sum();
    let fuel = held.iter().find(|l| l.element == FUEL).map_or(0, |l| l.tenths);
    // What digging for each brings, and the nearest planet known to have it.
    let known = s.ore_planets();
    let mut best: Vec<_> = trade.iter().flat_map(|t| t.prices.iter().enumerate()).filter(|r| r.0 != FUEL).filter_map(|(e, price)| {
        let near = known.iter().filter(|o| o.minerals != Some(0) && o.elements.iter().any(|x| x.index == e));
        let far = |o: &&crate::pages::sight::OrePlanet| o.away.unwrap_or(999.0);
        Some((e, (*price)?, near.min_by(|a, b| far(a).total_cmp(&far(b))).map(|o| o.system.place())))
    }).collect();
    best.sort_by_key(|r| (r.2.is_none(), std::cmp::Reverse(r.1)));
    best.truncate(if is_depot { 19 } else { 12 });

    p.el("div", &["split even"], |p| {
        p.el("div", &["side"], |p| {
            p.el("div", &["card"], |p| {
                p.el("div", &["row"], |p| {
                    p.say("b", &["f grow"], &format!("{:.1}", x.hold_used));
                    p.say("span", &["dim"], &format!("of {}", x.hold_room));
                });
                // Five rows of twenty.
                let wide = (s.room.width / 2.0 - s.room.unit * 9.0).max(20.0);
                let own = Own { height: Some((wide / 4.0).round()), ..Own::default() };
                p.sized("div", &["crates"], own, |p| {
                    p.ornament(&["own"], move |pen| {
                        let gap = (pen.width / 330.0).round().max(1.0);
                        let side = ((pen.width - 19.0 * gap) / 20.0).min((pen.height - 4.0 * gap) / 5.0);
                        for (n, colour) in squares.iter().enumerate() {
                            let (x, y) = ((n % 20) as f32 * (side + gap), (n / 20) as f32 * (side + gap));
                            pen.fill(x.round(), y.round(), side.floor(), side.floor(), colour.unwrap_or([160, 176, 255, 41]));
                        }
                    });
                });
                p.el("div", &["row dim"], |p| {
                    p.say("span", &["grow"], &format!("Room for {free:.1}"));
                    if free < 1.0 {
                        p.say("b", &["bad"], "Full");
                    }
                });
            });
            p.el("div", &["scroll gap tight"], |p| {
                loads(p, &held);
                if others > 0 {
                    p.el("div", &["card"], |p| {
                        p.say("span", &["dim"], if is_depot { "Sell all but the fuel" } else { "Worth, without the fuel" });
                        p.say("b", &["f lead"], &format!("{} MU", mu(others)));
                    });
                }
                p.el("div", &["card"], |p| {
                    p.el("div", &["row"], |p| {
                        p.say("b", &["h grow place"], "Keep Endurium");
                        p.say("b", &["h"], &format!("{:.1}", fuel as f64 / 10.0));
                    });
                    let date = state.stardate.as_ref().map_or((0, 0), |d| (d.month, d.day));
                    let rise = match crate::trade::fuel_price(date.0, date.1) {
                        1000 => "1,500 from 20-02",
                        1500 => "2,000 from 15-05",
                        _ => "",
                    };
                    p.el("span", &["dim"], |p| {
                        p.text("It is the ship's fuel.");
                        if !rise.is_empty() {
                            p.text(" ");
                            p.say("span", &["date"], &format!("MU {rise}"));
                        }
                    });
                });
            });
        });
        p.el("div", &["side"], |p| {
            p.el("div", &["label row"], |p| {
                p.say("span", &["grow"], "Worth digging for");
                p.say("span", &[], "MU each");
            });
            p.el("div", &["scroll ruled"], |p| {
                for (e, price, at) in best {
                    p.el("div", &["row"], |p| {
                        p.say("b", &["h grow cut"], NAMES[e]);
                        if let Some(at) = at {
                            p.say("span", &["place"], &at.key());
                        }
                        p.say("b", &["h num lead"], &mu(price));
                    });
                }
            });
        });
    });
}

fn loads(p: &mut P, held: &[Load]) {
    if held.is_empty() {
        return p.say("p", &["dim"], "The hold is empty.");
    }
    p.el("div", &["goods dim label"], |p| {
        p.say("span", &[], "In the hold");
        p.say("span", &["r"], "Held");
        p.say("span", &["r"], "Worth");
    });
    for (n, load) in held.iter().enumerate() {
        p.el("div", &["card goods"], |p| {
            p.el("span", &["row"], |p| {
                patch(p, "dot", SHARES[n.min(5)]);
                p.say("b", &["cut"], NAMES[load.element]);
            });
            p.say("b", &["r held"], &format!("{:.1}", load.tenths as f64 / 10.0));
            p.say("b", &["r lead"], &mu(load.worth));
        });
    }
}

fn crew(p: &mut P, s: &Sight, state: &State) {
    let crew = &state.crew;
    if crew.is_empty() {
        p.say("b", &["h lead"], "No crew yet: hire one for each post");
        p.el("div", &["scroll gap tight crew"], |p| {
            for (n, post) in POSTS.iter().enumerate() {
                p.el("div", &["card man"], |p| {
                    p.say("b", &["h"], post);
                    p.say("span", &["dim"], "Empty");
                    p.el("span", &["skills"], |p| {
                        SKILLS.iter().enumerate().for_each(|(i, name)| p.say("b", &[if i == n { "lead" } else { "dim" }], name));
                    });
                });
            }
        });
        return p.say("p", &["dim"], "Each post uses the skill marked.");
    }
    let best: [i32; 5] = std::array::from_fn(|n| crew.iter().map(|c| c.skills.0[n]).max().unwrap_or(0));
    p.el("div", &["man label"], |p| {
        p.el("span", &[], |p| {
            p.text("Best in ");
            p.say("b", &["ok"], "green");
        });
        p.say("span", &[], "Health");
        p.el("span", &["skills"], |p| SKILLS.iter().for_each(|name| p.say("span", &[], name)));
    });
    p.el("div", &["scroll gap tight crew"], |p| {
        for c in crew {
            p.el("div", &["card man"], |p| {
                p.el("span", &["stack"], |p| {
                    p.say("b", &["h cut"], &s.name(&c.name));
                    let post = c.station.and_then(|at| STATIONS.iter().position(|s| *s == at));
                    p.el("span", &["cut"], |p| {
                        p.say("span", &["dim"], &c.race);
                        p.text(" ");
                        p.say("span", &[if post.is_some() { "place" } else { "lead" }], post.map_or("No post", |n| POSTS[n]));
                    });
                });
                p.el("span", &["stack"], |p| {
                    p.say("b", &[when(c.vitality < 50, "bad")], &format!("{}%", c.vitality));
                    bar(p, c.vitality as f64, 50.0, 75.0);
                });
                p.el("span", &["skills"], |p| {
                    for (n, &skill) in c.skills.0.iter().enumerate() {
                        let name = if skill == 0 { "dim" } else { when(skill == best[n], "ok") };
                        p.say("b", &["h", name], &skill.to_string());
                    }
                });
            });
        }
    });
}

pub fn fight<'a>(p: &mut P<'a>, s: Sight<'a>) {
    if s.desk.orders {
        return bridge(p, s);
    }
    let Some((state, c)) = s.state().and_then(|s| Some((s, s.combat.as_ref()?))).filter(|_| s.moment() == Moment::Meeting) else {
        return ship(p, s);
    };
    let fuel = state.ship.as_ref().map(|x| x.fuel);
    let hurt = round(c.damage as f64 / MOST_DAMAGE * 100.0);
    let figures = |p: &mut P, list: [(&str, String, &str); 3]| {
        p.el("div", &["three"], |p| {
            for (name, value, colour) in list {
                p.el("div", &["fig"], |p| {
                    p.say("b", &["h", colour], &value);
                    p.say("span", &["dim"], name);
                });
            }
        });
    };
    let good = |on: bool| if on { "ok" } else { "bad" };
    p.el("div", &["split"], |p| {
        p.el("div", &["column"], |p| {
            p.el("div", &["frame radar"], |p| {
                p.el("div", &["stage"], |p| p.drawing(&["own"], move |pen| radar(pen, &s, c)));
            });
            p.el("div", &["card"], |p| {
                if !is_big(&s) {
                    p.el("div", &["row"], |p| {
                        pic(p, &s, "ship0", [32.0, 32.0], whole(&s, 8.0, 32.0), &[]);
                        p.say("b", &["h grow"], "Us");
                        p.say("span", &[if hurt > 40 { "bad" } else if hurt > 0 { "lead" } else { "ok" }], &format!("Damage {hurt}%"));
                    });
                }
                let shields = if c.shields_raised { c.shields.to_string() } else { "Down".into() };
                figures(p, [
                    ("Shields", shields, good(c.shields_raised && c.shields > 0)),
                    ("Armor", c.armor.to_string(), good(c.armor > 0)),
                    ("Fuel", fuel.map_or(String::new(), |n| format!("{n:.1}")), when(fuel.is_some_and(|n| n < 5.0), "bad")),
                ]);
            });
            if !is_big(&s) {
                systems(p, &c.systems, false);
            }
        });
        p.el("div", &["side"], |p| {
            gun(p, &s, c);
            p.el("div", &["scroll gap"], |p| {
                p.el("div", &["card"], |p| {
                    p.el("div", &["row"], |p| {
                        pic(p, &s, &alien_name(c.look as usize, 0), [32.0, 32.0], whole(&s, 8.0, 32.0), &[]);
                        p.say("b", &["h"], "Them");
                    });
                    figures(p, [
                        ("Shields", if c.enemy_shields_raised { "Up" } else { "Down" }.into(), good(!c.enemy_shields_raised)),
                        ("Guns", if c.enemy_weapons_armed { "Armed" } else { "Off" }.into(), good(!c.enemy_weapons_armed)),
                        ("Ships", c.enemies.iter().filter(|e| !e.destroyed).count().to_string(), ""),
                    ]);
                });
                if c.enemies.is_empty() {
                    p.say("p", &[], "No ships left.");
                }
                c.enemies.iter().enumerate().for_each(|(n, e)| enemy(p, &s, e, (c.enemies.len() > 1).then_some(n + 1)));
                if is_big(&s) {
                    p.el("div", &["card"], |p| systems(p, &c.systems, true));
                }
                let newest = s.log().into_iter().flat_map(|l| l.messages.iter().rev());
                let mut lines: Vec<&str> = newest.flat_map(|m| m.lines.iter().rev().map(|l| &l[..])).take(2).collect();
                lines.reverse();
                if !c.enemy_weapons_armed && !lines.is_empty() {
                    p.say("div", &["label"], "Last said");
                    p.say("div", &["card"], &s.say(&lines.join(" ")));
                }
            });
        });
    });
}

/// The gun in use against the ship ahead: what it still takes, large, and what the gun does.
fn gun(p: &mut P, s: &Sight, c: &Combat) {
    let Some(a) = &c.aim else { return };
    p.el("div", &["card gun"], |p| {
        patch(p, "rim", ink::LEAD);
        p.el("div", &["row"], |p| {
            p.say("b", &["h grow lead"], &a.gun);
            if c.enemies.len() > 1 && a.more > 0 {
                p.say("span", &["dim"], &format!("Ship {}", a.ship + 1));
            }
        });
        if !a.warn.is_empty() {
            p.say("b", &["h bad"], &a.warn);
            p.say("span", &[], "The same fuel flies the ship home.");
        } else if s.strands(a.takes) {
            p.say("b", &["h bad"], "Winning takes the fuel you need to fly home");
        }
        if a.more > 0 {
            p.el("div", &["row"], |p| {
                p.say("b", &["f"], &a.more.to_string());
                p.say("b", &["h"], &a.unit);
            });
        }
        p.say("b", &[when(a.more == 0, "h"), a.ink], &a.says);
        if !a.better.is_empty() {
            p.say("b", &["ok"], &a.better);
        }
        if s.options.size < Size::Large {
            [&a.damage, &a.fuel].into_iter().filter(|t| !t.is_empty()).for_each(|t| p.say("span", &["dim"], t));
        }
    });
}

fn enemy(p: &mut P, s: &Sight, e: &Enemy, number: Option<usize>) {
    p.el("div", &["card", when(e.destroyed, "faint")], |p| {
        p.el("div", &["row"], |p| {
            if let Some(n) = e.picture {
                pic(p, s, &format!("sensor{n}"), [64.0, 32.0], whole(s, 9.0, 32.0), &[]);
            }
            p.el("div", &["grow stack"], |p| {
                p.say("b", &["h"], &format!("{}{}", number.map_or(String::new(), |n| format!("{n} ")), e.kind));
                let is_none = e.weapon == "None";
                p.say("span", &[if is_none { "dim" } else { "lead" }], if is_none { "No weapon" } else { e.weapon });
            });
        });
        if e.destroyed {
            return p.say("b", &["ok"], "Destroyed");
        }
        p.el("div", &["row"], |p| {
            p.el("span", &["grow"], |p| level(p, e.full.filter(|&f| f > 0).map_or(100.0, |f| e.hit_points as f64 / f as f64 * 100.0), "foe"));
            p.say("b", &[], &format!("{}{}", e.hit_points, e.full.filter(|&f| f > 0).map_or(String::new(), |f| format!(" of {f}"))));
        });
    });
}

/// Our ship in the middle, the others where they are from it, each as the game draws it.
fn radar(pen: &mut Pen, s: &Sight, c: &Combat) {
    let u = dot(s);
    let (w, h) = (pen.width, pen.height);
    let (cx, cy) = (w / 2.0, h / 2.0);
    pen.fill(0.0, 0.0, w, h, [0, 0, 0, 255]);
    sky(pen, u, 11);
    let reach = |e: &Enemy| (e.from.x.abs() as f32 * h / w).max(e.from.y.abs() as f32);
    let far = c.enemies.iter().filter(|e| !e.destroyed).map(reach).fold(110.0, f32::max);
    let k = (h / 2.0 - 56.0 * u) / far;
    let size = (2.0 * u).round().max(1.0);
    for r in [60.0, 120.0, 240.0, 480.0].into_iter().filter(|r| r * k < w / 2.0) {
        pen.circle(cx, cy, r * k, 2.0 * u, [0x46, 0x54, 0x8c, 255]);
    }
    let heading = s.state().and_then(|s| s.location.heading_degrees).unwrap_or(0.0);
    own_ship(pen, s, [cx, cy], size, heading);
    for (n, e) in c.enemies.iter().enumerate() {
        let [x, y] = [cx + e.from.x as f32 * k, cy + e.from.y as f32 * k];
        if e.destroyed {
            write(pen, "X", [x, y], ink::DIM, Align::Middle, false, u);
            continue;
        }
        pen.circle(x, y, 21.0 * size, 3.0 * u, ink::BAD);
        alien_ship(pen, s, c.look, [x, y], size, e.facing.unwrap_or(0) as f64);
        if c.enemies.len() > 1 {
            write(pen, &(n + 1).to_string(), [x + 24.0 * size, y - 14.0 * size], ink::WHITE, Align::Middle, true, u);
        }
    }
}
