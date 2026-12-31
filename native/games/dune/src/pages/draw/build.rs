// SPDX-License-Identifier: GPL-3.0-only
//! The Build page: what the player's buildings offer, to compare before buying. While a building's menu is open it is
//! the game's own list: units in a table, buildings with their price, and under it everything about the one the game's
//! highlight is on, or the one whose name was tapped. A price moves the highlight there and chooses it. With no menu open
//! each construction yard's options are there too, and a price opens that yard's menu first. Units on the battlefield
//! have no buttons here: they are commanded by touching them there.

use super::look::{page, Sight, P};
use crate::artmap::DuneFacts;
use crate::build::{Factory, YARD};
use crate::figures::{duel, usual_foes, Fighter};
use crate::pages::{code_of, visible_menu, went_well, Ask};
use crate::status::HouseStatus;
use mdpages::ui::{when, Own};
use mdpages::Act;

pub const STYLE: &str = "
.d-page .top { display: flex; align-items: center; gap: 0.2em; min-height: 1.6em; margin-bottom: 0.2em; }
.d-page .top button { height: 1.6em; }
.d-page .top .first { flex: 1; }
.d-page .unit { display: flex; gap: 0.2em; margin-bottom: 0.1em; }
.d-page .cells { flex: 1; min-width: 0; display: grid; align-items: center; text-align: right; white-space: nowrap;
  grid-template-columns: minmax(0px, 8.1fr) minmax(0px, 3.25fr) minmax(0px, 3.55fr) minmax(0px, 3.4fr) minmax(0px, 4.3fr) minmax(0px, 4.3fr); }
.d-page .cells .name { text-align: left; }
.d-page .heads { line-height: 0.95; margin-bottom: 0; }
.d-page .price { box-sizing: border-box; flex: none; min-width: 3.1em; padding: 0 0.2em; }
.d-page .shown { background: var(--band); }
.d-page .list { display: grid; grid-template-columns: minmax(0px, 1fr) minmax(0px, 1fr); gap: 0.1em 0.6em; }
.d-page .item { display: flex; }
.d-page .item .name { flex: 1; min-width: 0; display: flex; align-items: center; padding: 0 0.1em; white-space: nowrap; }
.d-page .about { margin: 0.05em 0; }
.d-page .foot { margin-top: 0.2em; }
.d-page .foes { display: grid; justify-content: space-between; text-align: right; white-space: nowrap; }
.d-page .foes .left { text-align: left; }
.d-page .foes3 { grid-template-columns: repeat(4, auto); }
.d-page .foes4 { grid-template-columns: repeat(5, auto); }
";

const ADVICE: &str = "Tap a name for details or a price to order.";
const LEGEND: &str = "Rate: shots a minute. Speed: squares in 10 seconds over sand.";
const HEADS: [&str; 5] = ["Life", "Harm", "Rate", "Reach", "Speed"];
/// Width of the table of units with its longest name, in letters.
const WIDTH: f32 = 29.8;

struct Offer<'a> {
    name: &'a str,
    cost: i32,
    quoted: bool,
    r#type: i32,
    lit: bool,
    ask: Ask,
}

impl Offer<'_> {
    /// The highlighted price can come from the menu itself instead of the cartridge's table.
    fn balance(&self, credits: i64) -> Option<i64> {
        (self.cost >= 0).then_some(credits - i64::from(self.cost))
    }
}

/// The buttons of one building.
struct Part<'a> {
    heading: String,
    /// It makes units; false: buildings.
    units: bool,
    /// Exit, Repair and Stop, or the button that opens the menu: name, whether highlighted, what it asks for.
    orders: Vec<(&'a str, bool, Ask)>,
    offers: Vec<Offer<'a>>,
}

fn parts<'a>(s: &Sight<'a>) -> Vec<Part<'a>> {
    let build = &s.views.build;
    let menu = &build.menu;
    if menu.open {
        let (mut orders, mut offers) = (Vec::new(), Vec::new());
        let building = s.pages.menu_factory.map_or(-1, Factory::key);
        for i in &menu.items {
            let lit = i.place == menu.highlight;
            let ask = Ask::Choose { building, from: menu.highlight, place: i.place, code: code_of(i.kind, i.r#type) };
            if i.kind == "build" {
                let quoted = lit && i.quoted_price(&menu.line) == Some(i.cost);
                offers.push(Offer { name: &i.name, cost: i.cost, quoted, r#type: i.r#type, lit, ask });
            } else {
                orders.push((&i.name[..], lit, ask));
            }
        }
        return vec![Part { heading: String::new(), units: menu.building != YARD, orders, offers }];
    }
    let of = |f: &'a crate::build::PlayerBuilding| {
        let heading = if f.busy { format!("{} (order pending)", f.name) } else { f.name.clone() };
        let building = Factory { number: f.number, kind: f.r#type }.key();
        let ask = |r#type| Ask::Open { building, r#type };
        let (orders, offers) = match &f.options {
            Some(all) => {
                let offer = |i: &'a crate::build::MenuItem| Offer {
                    name: &i.name, cost: i.cost, quoted: false, r#type: i.r#type, lit: false, ask: ask(i.r#type),
                };
                (Vec::new(), all.iter().filter(|i| i.kind == "build").map(offer).collect())
            }
            None => (vec![("Open its menu", false, ask(-1))], Vec::new()),
        };
        Part { heading, units: false, orders, offers }
    };
    build.factories.iter().map(of).collect()
}

/// The two slabs have one name in the game.
fn title(r#type: i32, name: &str) -> String {
    match r#type {
        0 => format!("{name} x1"),
        1 => format!("{name} x4"),
        _ => name.into(),
    }
}

/// A unit's figures as whole numbers, under `HEADS`.
fn cells(facts: Option<&DuneFacts>, r#type: i32) -> [i32; 5] {
    let unit = facts.and_then(|f| f.figures.units.get(r#type as usize));
    unit.map_or([0; 5], |u| {
        let f = &u.fighter;
        [f.armour, f.harm, f.shots_a_minute(), f.reach, f.speed.round() as i32]
    })
}

fn price(p: &mut P, offer: &Offer, credits: i64) {
    p.button(&["price", when(offer.lit, "on")], Act::Do(offer.ask), |p| {
        let Some(left) = offer.balance(credits) else { return p.text("?") };
        let short = left < 0;
        p.say("span", &[if short { "bad" } else { "figure" }], &offer.cost.to_string());
    });
}

/// Against the foes met most: shots until each falls, and until this one does; green where it wins one against one.
fn foes(p: &mut P, me: &Fighter, facts: &DuneFacts) {
    let (units, turret) = usual_foes(facts.campaign);
    let units = units.iter().filter_map(|&t| facts.figures.units.get(t)).map(|u| (&u.name, u.fighter));
    let turret = turret.and_then(|t| facts.figures.buildings.get(t)).and_then(|b| Some((&b.name, b.turret()?)));
    // One turret never meets another.
    let all: Vec<_> = units.chain(turret).filter(|(_, foe)| foe.speed != 0.0 || me.speed != 0.0).collect();
    let duels: Vec<_> = all.iter().map(|(_, foe)| (duel(me, foe), duel(foe, me).shots)).collect();
    p.el("div", &["foes", if all.len() > 3 { "foes4" } else { "foes3" }], |p| {
        p.say("div", &["head left"], "Shots");
        for (name, _) in &all {
            let short = match &name[..] {
                "Siege Tank" => "Siege",
                "Raider Trike" => "Raider",
                name => name,
            };
            p.say("div", &["head"], short);
        }
        for (words, back) in [("It needs", false), ("They need", true)] {
            p.say("div", &["left"], words);
            for (mine, theirs) in &duels {
                let shots = if back { *theirs } else { mine.shots };
                let tone = ["bad", "", "good"][(mine.wins.signum() + 1) as usize];
                p.say("div", &[tone], &shots.map_or("-".into(), |n| n.to_string()));
            }
        }
    });
}

fn estimate(p: &mut P, name: &str, build: f64, offer: &Offer, credits: i64) {
    p.el("div", &["apart about"], |p| {
        p.say("span", &["lit"], name);
        let source = if offer.quoted { "Menu" } else { "List" };
        let (tone, balance) = match offer.balance(credits) {
            Some(n) if n < 0 => ("bad", format!("{source} · {} short", -n)),
            Some(n) => ("figure", format!("{source} · {n} left")),
            None => ("head", "Price unknown".into()),
        };
        p.say("span", &[tone], &format!("Base {build} s, {balance}"));
    });
}

fn about_unit(p: &mut P, offer: &Offer, facts: &DuneFacts, credits: i64) {
    let Some(unit) = facts.figures.units.get(offer.r#type as usize) else { return };
    estimate(p, &unit.name, unit.build, offer, credits);
    if unit.fighter.reload != 0 && unit.fighter.harm != 0 {
        foes(p, &unit.fighter, facts);
    }
    p.say("div", &[], unit.words);
}

fn about_building(p: &mut P, me: &HouseStatus, offer: &Offer, facts: &DuneFacts) {
    let r#type = offer.r#type;
    let Some(b) = facts.figures.buildings.get(r#type as usize) else { return };
    estimate(p, &title(r#type, &b.name), b.build, offer, i64::from(me.credits));
    let gun = b.turret();
    if r#type > 1 {
        let shoots = gun.map_or(String::new(), |g| format!(", harm {}, rate {}, reach {}", g.harm, g.shots_a_minute(), g.reach));
        p.say("div", &[], &format!("Strength {}{shoots}.", b.armour));
    }
    if b.power != 0 {
        let (made, used) = (me.power_made - b.power.min(0), me.power_used + b.power.max(0));
        let words = format!("Power: {} of {} used now, {used} of {made} then.", me.power_used, me.power_made);
        p.say("div", &[if used > made { "bad" } else { "good" }], &words);
    }
    if let Some(gun) = gun {
        foes(p, &gun, facts);
    }
    if !b.words.is_empty() {
        p.say("div", &[], b.words);
    }
    let opens = facts.opens.get(r#type as usize).filter(|o| !o.is_empty());
    if let Some(opens) = opens {
        p.say("div", &["good"], &format!("Then you can build: {}.", opens.join(", ")));
    }
}

/// The page's message and its style: how the last request ended, or what the player can do.
fn note<'a>(s: &Sight<'a>, parts: &[Part]) -> (&'a str, &'static str) {
    let note = &s.pages.build_note[..];
    if !note.is_empty() {
        let well = went_well(note);
        return (note, if well { "head" } else { "bad" });
    }
    let words = if s.pages.busy {
        "Working… don't press anything."
    } else if parts.iter().any(|part| !part.offers.is_empty()) {
        ADVICE
    } else if s.views.build.menu.open {
        "No prices in this menu."
    } else if !parts.is_empty() {
        "Open a menu for prices."
    } else if s.views.map.on {
        "No buildings can take orders."
    } else {
        "Open a building's menu to build."
    };
    (words, "head")
}

/// Height of one of `lines` lines that share the height `left`, at most `most`; all in letters.
fn line(left: f32, lines: usize, most: f32) -> f32 {
    (left / lines as f32 - 0.1).clamp(1.15, most)
}

pub fn build(p: &mut P, s: &Sight) {
    let space = s.space(WIDTH);
    let high = |em: f32| Own { height: Some(em * space.letter), ..Own::default() };
    page(p, space.size, |p| {
        if !s.views.build.known {
            return p.say("div", &["head"], "Build buttons need the US cartridge.");
        }
        let Some(me) = s.views.status.houses.iter().find(|h| h.mine) else {
            return p.say("div", &["head"], "Build prices appear during a mission.");
        };
        let menu = visible_menu(s.views);
        if s.views.build.menu.open && menu.is_none() {
            return p.say("div", &["head"], "Open a building's menu for current prices.");
        }
        let facts = s.views.facts.as_ref();
        let credits = i64::from(me.credits);
        let parts = parts(s);
        let all = || parts.iter().flat_map(|part| &part.offers);
        let offer = all().find(|o| o.r#type == s.pages.item).or_else(|| all().find(|o| o.lit)).or_else(|| all().next());
        let shown = offer.map(|o| o.r#type);
        let mut y = 0.0;
        if let Some(menu) = menu.filter(|_| s.pages.menu_has_order) {
            p.say("div", &["head"], &format!("{} (order pending)", menu.building_name));
            y += 1.15;
        }
        for (n, part) in parts.iter().enumerate() {
            p.el("div", &["top"], |p| {
                let purse = format!("Credits {credits}");
                if menu.is_some() {
                    p.say("div", &["first figure"], &purse);
                } else {
                    p.say("div", &["first head"], &part.heading);
                    if n == 0 && part.orders.is_empty() {
                        p.say("div", &["figure"], &purse);
                    }
                }
                for &(name, lit, ask) in &part.orders {
                    p.button(&[when(lit, "on lit")], Act::Do(ask), |p| p.text(name));
                }
            });
            y += 1.8;
            if part.offers.is_empty() {
                continue;
            }
            if part.units && facts.is_some() {
                y += 0.95;
                let h = line(space.height - y - 7.3, part.offers.len(), 1.6);
                y += (h + 0.1) * part.offers.len() as f32;
                units(p, &part.offers, shown, facts, credits, high(h));
            } else {
                let rows = part.offers.len().div_ceil(2);
                let h = line(space.height - y - 8.3, rows, 1.8);
                y += (h + 0.1) * rows as f32;
                p.el("div", &["list"], |p| {
                    for o in &part.offers {
                        p.sized("div", &["item"], high(h), |p| {
                            let on = when(Some(o.r#type) == shown, "shown lit");
                            p.press("div", &["name", on], Act::Do(Ask::Look(o.r#type)), |p| p.text(&title(o.r#type, o.name)));
                            price(p, o, credits);
                        });
                    }
                });
            }
        }
        // The result of a tap goes above the figures, the general advice below them.
        let (words, tone) = note(s, &parts);
        let advice = words == ADVICE;
        if !advice {
            p.say("div", &[tone], words);
        }
        let units = parts.iter().rfind(|part| !part.offers.is_empty()).is_some_and(|part| part.units);
        if let (Some(facts), Some(offer)) = (facts, offer) {
            if units {
                about_unit(p, offer, facts, credits);
            } else {
                about_building(p, me, offer, facts);
            }
        }
        p.el("div", &["foot head"], |p| {
            if units && facts.is_some() {
                p.say("div", &[], LEGEND);
            }
            if advice {
                p.say("div", &[], ADVICE);
            }
        });
    });
}

fn units(p: &mut P, offers: &[Offer], shown: Option<i32>, facts: Option<&DuneFacts>, credits: i64, high: Own) {
    let rows: Vec<_> = offers.iter().map(|o| cells(facts, o.r#type)).collect();
    p.el("div", &["unit heads head"], |p| {
        p.el("div", &["cells"], |p| {
            p.el("div", &[], |_| {});
            HEADS.iter().for_each(|head| p.say("div", &[], head));
        });
        p.el("div", &["price"], |_| {});
    });
    for (o, row) in offers.iter().zip(&rows) {
        p.sized("div", &["unit"], high, |p| {
            let on = Some(o.r#type) == shown;
            p.press("div", &["cells", when(on, "shown")], Act::Do(Ask::Look(o.r#type)), |p| {
                p.say("div", &["name", when(on, "lit")], o.name);
                for (c, &value) in row.iter().enumerate() {
                    let best = value != 0 && rows.iter().all(|r| r[c] <= value);
                    p.say("div", &[when(best, "good")], &if value == 0 { "-".into() } else { value.to_string() });
                }
            });
            price(p, o, credits);
        });
    }
}
