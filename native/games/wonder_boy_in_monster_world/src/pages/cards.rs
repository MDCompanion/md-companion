// SPDX-License-Identifier: GPL-3.0-only
//! The Status, Gear, Pack and Shop pages. A tap looks at or compares something; it never equips or buys.

use super::{Ask, List, Sight, P};
use crate::guide::{Gear, Stock};
use crate::status::{plain, Stats, KINDS};
use crate::view::Views;
use mdpages::ui::{when, Colour, Look};
use mdpages::Act;
use shared::pages::writable;
use std::borrow::Cow;

const LABELS: [&str; 3] = ["Attack", "Defence", "Speed"];
const TABS: [&str; 4] = ["Weapon", "Armour", "Shield", "Boots"];
/// A page narrower than this, in layout units, has one column.
const NARROW: f32 = 105.0;
/// The sides of a thing's picture, in layout units.
const ICON: f32 = 8.0;
const HERO: f32 = 18.0;
/// The houses whose names are known.
const HOUSES: [(i32, &str); 5] = [(2, "Castle wall"), (4, "Alsedo"), (9, "Lilypad"), (10, "Lilypad"), (19, "Purapril")];

/// The parts of a heart, as percentages of its box.
const HEART: [[f32; 4]; 6] = [
    [15.0, 0.0, 40.0, 15.0], [60.0, 0.0, 85.0, 15.0], [0.0, 15.0, 100.0, 52.0],
    [15.0, 52.0, 85.0, 67.0], [30.0, 67.0, 70.0, 82.0], [44.0, 82.0, 56.0, 97.0],
];
const HEART_FULL: Colour = [0xdb, 0x4c, 0x4c, 255];
const HEART_EMPTY: Colour = [0x59, 0x30, 0x39, 255];
const GAUGE: Colour = [0xed, 0x69, 0x59, 255];
const GAUGE_BACK: Colour = [0x44, 0x2f, 0x35, 255];

/// The name of a thing as the worn font can write it; else the thing by its kind and number.
fn word<'n>(name: &'n str, look: Option<&Look>, all: &[String]) -> Cow<'n, str> {
    match all.iter().position(|n| n == name) {
        Some(thing) if !writable(name, look) => plain(thing).into(),
        _ => name.into(),
    }
}

fn said<'n>(s: Sight, name: &'n str) -> Cow<'n, str> {
    word(name, s.room.look, s.pages.watched.view.names().map_or(&[][..], |names| &names[..]))
}

fn narrow(s: Sight) -> bool {
    s.room.units() < NARROW
}

/// `12,345`.
fn money(n: i32) -> String {
    let digits = n.unsigned_abs().to_string();
    let mut out = String::from(if n < 0 { "-" } else { "" });
    for (i, digit) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(digit);
    }
    out
}

pub fn heading(p: &mut P, words: &str) {
    p.say("h3", &[], words);
}

fn icon(p: &mut P, s: Sight, name: &str, units: f32) {
    if let Some(picture) = s.pages.icon_of(name, &s.room) {
        let side = (units * s.room.unit).round();
        p.picture(&["icon"], picture, side, side);
    }
}

/// The hearts, the gold and the quarters left.
fn life(p: &mut P, s: Sight, v: &Views) {
    let status = &v.status;
    let (health, largest) = (status.health, status.largest);
    p.el("div", &["line"], |p| {
        p.el("div", &["life"], |p| {
            p.el("div", &["hearts"], |p| {
                let heart = s.room.look.and_then(|look| look.accents.iter().find(|a| a.0 == "heart")).map_or(HEART_FULL, |a| a.1);
                for first in (0..largest).step_by(4) {
                    let full = (health - first).clamp(0, 4) as f32 * 25.0;
                    p.ornament(&["heart"], move |pen| {
                        let [w, h] = [pen.width / 100.0, pen.height / 100.0];
                        for [x0, y0, x1, y1] in HEART {
                            pen.fill(x0 * w, y0 * h, (x1 - x0) * w, (y1 - y0) * h, HEART_EMPTY);
                            pen.fill(x0 * w, y0 * h, (x1.min(full) - x0).max(0.0) * w, (y1 - y0) * h, heart);
                        }
                    });
                }
            });
            let (whole, part) = (health / 4, health % 4);
            let amount = match (whole, part) {
                (_, 0) => whole.to_string(),
                (0, _) => format!("{part}/4"),
                _ => format!("{whole} {part}/4"),
            };
            p.say("b", &["prominent"], &format!("{amount} of {}", largest / 4));
        });
        p.say("span", &["gold"], &format!("{} gold", money(status.gold)));
    });
}

/// Attack, defence and speed, with what they would become.
fn scores(p: &mut P, s: Sight, now: Stats, then: Option<Stats>) {
    let of = |stats: Stats| [stats.ap, stats.dp, stats.sp];
    let after = of(then.unwrap_or(now));
    p.el("div", &["scores", when(narrow(s), "one")], |p| {
        for ((label, now), then) in LABELS.into_iter().zip(of(now)).zip(after) {
            p.el("div", &["score"], |p| {
                p.say("span", &["quiet"], label);
                p.el("div", &["value"], |p| {
                    p.say("b", &["prominent"], &now.to_string());
                    let delta = then - now;
                    if delta != 0 {
                        p.text(" to ");
                        p.say("b", &["prominent"], &then.to_string());
                        p.say("span", &[if delta > 0 { "good" } else { "bad" }], &format!("{delta:+}"));
                    }
                });
            });
        }
    });
}

/// The next step, or the notes a music door asks for.
pub fn goal(p: &mut P, v: &Views, here: bool) {
    let status = &v.status;
    let text = status.goal.unwrap_or("");
    let guide = v.guide.as_ref();
    let tune = text.strip_prefix("Door ").and_then(|rest| rest.split_once("   ")).filter(|(_, notes)| notes.starts_with(['A', 'B', 'C']));
    let torches = status.area == 7 && status.room == 6 && text.contains("torch switches");
    p.el("div", &["quest"], |p| {
        if let Some((door, notes)) = tune {
            let side = guide.and_then(|g| g.ocarina_side).unwrap_or("");
            p.say("div", &["gold"], &format!("Door {door}   Hold A + {side}"));
            p.el("div", &["notes"], |p| {
                for note in notes.split(' ') {
                    let class = match note {
                        "A" => "a",
                        "B" => "b",
                        _ => "c",
                    };
                    p.say("b", &["key", class], note);
                }
            });
            p.say("div", &["quiet"], "Wait for the message, then play the notes.");
        } else if torches {
            p.say("div", &["gold"], "Jump on the switches");
            p.el("div", &["notes"], |p| ["2", "3", "1", "4"].into_iter().for_each(|n| p.say("b", &["key"], n)));
            p.say("div", &["quiet"], "Count the torches from the left.");
        } else {
            let place = guide.filter(|_| here).map_or("Next step", |g| g.place.as_str());
            p.say("div", &["gold"], place);
            p.say("div", &["prominent"], if text.is_empty() { "No route note for this room." } else { text });
        }
    });
}

pub fn status<'a>(p: &mut P<'a>, s: Sight<'a>, v: &'a Views) {
    let Some(guide) = &v.guide else { return };
    let status = &v.status;
    life(p, s, v);
    if status.health <= 4 {
        let words = if status.health == 0 {
            "No hearts left"
        } else if guide.elixir {
            "Low health   Elixir in pack"
        } else {
            "Low health   No Elixir"
        };
        p.say("div", &["warning"], words);
    }
    if let Some(fight) = &guide.battle {
        p.el("div", &["pair", when(narrow(s), "one")], |p| {
            for (i, &health) in fight.health.iter().enumerate() {
                let alone = fight.health.len() == 1;
                let label = if alone { fight.name } else { ["Left", "Right"][i.min(1)] };
                p.el("div", &["enemy", when(alone, "alone")], |p| {
                    p.el("div", &["line"], |p| {
                        heading(p, label);
                        p.say("b", &["prominent"], &format!("{}%", (100 * health + fight.full - 1) / fight.full));
                    });
                    let part = health as f32 / fight.full as f32;
                    // In the game's style the empty part is the window's ground with a line round it.
                    let worn = s.room.look.map(|look| (look.text, look.back));
                    p.ornament(&["gauge"], move |pen| {
                        match worn {
                            Some((line, ground)) => {
                                let edge = (pen.height / 10.0).max(1.0);
                                pen.fill(0.0, 0.0, pen.width, pen.height, line);
                                pen.fill(edge, edge, pen.width - 2.0 * edge, pen.height - 2.0 * edge, ground);
                            }
                            None => pen.fill(0.0, 0.0, pen.width, pen.height, GAUGE_BACK),
                        }
                        pen.fill(0.0, 0.0, pen.width * part.clamp(0.0, 1.0), pen.height, GAUGE);
                    });
                });
            }
        });
    }
    goal(p, v, true);
    if guide.battle.is_none() {
        p.el("div", &["pair", when(narrow(s), "one")], |p| {
            for (slot, gear) in status.slots.iter().zip(&guide.gear) {
                let worn = gear.iter().find(|item| item.worn).map(|item| item.name.as_str());
                let full = slot.kind == "Shield" && guide.two_hands;
                p.el("div", &["item", when(full, "quiet")], |p| {
                    if let Some(name) = worn {
                        icon(p, s, name, ICON);
                    }
                    let words = if full {
                        "Both hands full".into()
                    } else {
                        worn.map_or_else(|| format!("No {}", slot.kind.to_lowercase()), |name| said(s, name).into_owned())
                    };
                    p.say("span", &[], &words);
                });
            }
        });
    }
    scores(p, s, status.stats, None);
    if guide.battle.is_some() && status.quick.iter().any(Option::is_some) {
        p.el("div", &["line"], |p| {
            for (i, name) in status.quick.iter().enumerate() {
                if let Some(name) = name {
                    p.say("span", &["quiet"], &format!("A + {}   {}", ["Left", "Right"][i.min(1)], said(s, name)));
                }
            }
        });
    }
    p.el("div", &["grow"], |_| {});
    p.el("div", &["actions"], |p| {
        for (id, label) in [("gear", "Gear"), ("pack", "Pack"), ("map", "Map")] {
            p.button(&[], Act::Open(id), |p| p.text(label));
        }
    });
}

fn tabs(p: &mut P, labels: &[&str], chosen: usize, ask: fn(usize) -> Ask) {
    p.el("div", &["actions"], |p| {
        for (i, label) in labels.iter().enumerate() {
            p.button(&[when(i == chosen, "on")], Act::Do(ask(i)), |p| p.text(label));
        }
    });
}

/// The words under a thing picked in the list of gear.
fn verdict(pick: Option<&Gear>, kind: usize, small: bool, two_hands: bool) -> &'static str {
    match pick {
        None => "None carried",
        Some(_) if small => "Small form uses the Pygmy set.",
        Some(item) if item.pygmy => "Only worn in small form.",
        Some(item) if item.spear => "Uses both hands. No shield.",
        Some(_) if two_hands && kind == 2 => "A spear leaves no hand for a shield.",
        Some(item) if item.worn => "Worn now",
        Some(_) => "Equip in the game menu.",
    }
}

pub fn gear<'a>(p: &mut P<'a>, s: Sight<'a>, v: &'a Views) {
    let Some(guide) = &v.guide else { return };
    let kind = s.pages.gear_tab.min(3);
    p.el("div", &["line"], |p| {
        heading(p, "Equipment");
        let note = if guide.small {
            "Small form"
        } else if guide.menu.is_some() {
            "Following cursor"
        } else {
            "Compare with worn gear"
        };
        p.say("span", &["quiet"], note);
    });
    tabs(p, &TABS, kind, Ask::Gear);
    let Some(things) = guide.gear.get(kind) else { return };
    let worn = things.iter().position(|item| item.worn);
    let chosen = s.pages.gear_choice[kind].filter(|&n| n < things.len()).or(worn).unwrap_or(0);
    let pick = things.get(chosen);
    let name = pick.map_or_else(|| format!("No {}", KINDS[kind].to_lowercase()), |item| item.name.clone());
    p.el("div", &["selected"], |p| {
        icon(p, s, &name, HERO);
        p.el("div", &["caption"], |p| {
            heading(p, &said(s, &name));
            p.say("span", &["quiet"], verdict(pick, kind, guide.small, guide.two_hands));
        });
    });
    scores(p, s, v.status.stats, pick.map(|item| item.stats));
    let many = things.len() > 4;
    let columns = if many && !narrow(s) { "four" } else { "" };
    p.el("div", &["pair geargrid", columns], |p| {
        for (i, item) in things.iter().enumerate() {
            p.button(&["item", when(i == chosen, "on")], Act::Do(Ask::Choose(kind, i)), |p| {
                icon(p, s, &item.name, ICON);
                if !many || s.pages.icon_of(&item.name, &s.room).is_none() {
                    p.say("span", &[], &said(s, &item.name));
                }
            });
        }
    });
}

/// One page of a long list, with buttons to the others.
pub fn pager<'a, T>(p: &mut P<'a>, s: Sight<'a>, list: List, all: &[T], count: usize, draw: impl FnOnce(&mut P<'a>, &[T])) {
    let total = all.len().div_ceil(count);
    if total == 0 {
        return;
    }
    let page = s.pages.page_of(list).min(total - 1);
    draw(p, &all[page * count..all.len().min((page + 1) * count)]);
    if total > 1 {
        p.el("div", &["actions pager"], |p| {
            p.button(&[], Act::Do(Ask::Turn(list, (page + total - 1) % total)), |p| p.text("Back"));
            p.say("span", &[], &format!("{} / {total}", page + 1));
            p.button(&[], Act::Do(Ask::Turn(list, (page + 1) % total)), |p| p.text("Next"));
        });
    }
}

pub fn pack<'a>(p: &mut P<'a>, s: Sight<'a>, v: &'a Views) {
    let status = &v.status;
    p.el("div", &["pair", when(narrow(s), "one")], |p| {
        for (i, name) in status.quick.iter().enumerate() {
            p.el("div", &["quick"], |p| {
                p.say("div", &["quiet"], ["A + Left", "A + Right"][i.min(1)]);
                p.el("div", &["item"], |p| match name {
                    Some(name) => {
                        icon(p, s, name, ICON);
                        let uses = status.magic.iter().find(|m| &m.name == name).map(|m| format!("   {}/{}", m.left, m.full));
                        p.say("span", &[], &format!("{}{}", said(s, name), uses.unwrap_or_default()));
                    }
                    None => p.say("span", &[], "Empty"),
                });
            });
        }
    });
    let tab = s.pages.pack_tab.min(1);
    tabs(p, &["Magic", "Items"], tab, Ask::Pack);
    let list: Vec<(&str, String)> = if tab == 1 {
        status.items.iter().map(|m| (m.name.as_str(), format!("x{}", m.count))).collect()
    } else {
        status.magic.iter().map(|m| (m.name.as_str(), format!("{} / {}", m.left, m.full))).collect()
    };
    if list.is_empty() {
        let words = if tab == 1 { "No items carried." } else { "No spells learnt." };
        return p.say("div", &["empty quiet"], words);
    }
    let count = if list.len() > 6 { 4 } else { 6 };
    pager(p, s, List::Pack, &list, count, |p, part| {
        p.el("div", &["pair inventory", when(narrow(s), "one")], |p| {
            for (name, value) in part {
                p.el("div", &["item"], |p| {
                    icon(p, s, name, ICON);
                    p.el("div", &["caption"], |p| {
                        p.say("span", &[], &said(s, name));
                        p.say("span", &["gold"], value);
                    });
                });
            }
        });
    });
}

fn house_name(house: i32) -> String {
    let known = HOUSES.iter().find(|h| h.0 == house);
    known.map_or_else(|| format!("Shop {house}"), |h| h.1.to_string())
}

fn offer_card(p: &mut P, s: Sight, v: &Views, item: &Stock) {
    let gold = v.status.gold;
    let (class, result) = if item.owned {
        ("quiet", "Already owned".into())
    } else if gold >= item.price {
        ("good", format!("{} gold left", money(gold - item.price)))
    } else {
        ("bad", format!("{} gold short", money(item.price - gold)))
    };
    p.el("div", &["selected"], |p| {
        icon(p, s, &item.name, HERO);
        p.el("div", &["caption"], |p| {
            heading(p, &said(s, &item.name));
            p.say("span", &["gold"], &format!("{} gold", money(item.price)));
        });
    });
    p.el("div", &["answer", class], |p| p.say("b", &["prominent"], &result));
    let Some(then) = item.stats else { return };
    scores(p, s, v.status.stats, Some(then));
    if item.kind == Some(2) && v.guide.as_ref().is_some_and(|g| g.two_hands) {
        p.say("div", &["quiet"], "A spear leaves no hand for a shield.");
    } else if then == v.status.stats {
        p.say("div", &["quiet"], "No change to attack, defence or speed.");
    }
}

pub fn shop<'a>(p: &mut P<'a>, s: Sight<'a>, v: &'a Views) {
    let Some(guide) = &v.guide else { return };
    let shop = &v.status.shop;
    let live = shop.offer.is_some() || !guide.counter.is_empty();
    let stock: &[Stock] = if live { &guide.counter } else { &guide.shops };
    let picked = s.pages.picked.as_ref().filter(|_| shop.offer.is_none());
    let picked = picked.and_then(|(house, name)| stock.iter().find(|x| x.house == *house && &x.name == name));
    let title = match picked {
        Some(item) => house_name(item.house),
        None if live => house_name(shop.house),
        None => "Shop notes".into(),
    };
    p.el("div", &["line"], |p| {
        heading(p, &title);
        p.say("span", &["gold"], &format!("{} gold", money(v.status.gold)));
    });
    if let Some(offer) = &shop.offer {
        let known = guide.counter.iter().find(|x| x.name == offer.name);
        let known = known.or_else(|| guide.shops.iter().find(|x| x.house == shop.house && x.name == offer.name));
        let current = Stock {
            house: shop.house,
            name: offer.name.clone(),
            price: offer.price,
            owned: offer.change.as_ref().is_some_and(|c| c.owned),
            stats: known.and_then(|x| x.stats).or(offer.change.as_ref().map(|c| c.then)),
            kind: known.and_then(|x| x.kind),
        };
        offer_card(p, s, v, &current);
        let others: Vec<&Stock> = guide.counter.iter().filter(|x| x.name != offer.name).collect();
        if !others.is_empty() {
            p.el("div", &["pair inventory", when(narrow(s), "one")], |p| {
                for item in others {
                    p.el("div", &["item"], |p| {
                        icon(p, s, &item.name, ICON);
                        p.el("div", &["caption"], |p| {
                            p.say("span", &[], &said(s, &item.name));
                            p.say("span", &["gold"], &format!("{} gold", money(item.price)));
                        });
                    });
                }
            });
        }
        return;
    }
    if stock.is_empty() {
        return p.el("div", &["empty"], |p| {
            heading(p, "Find a shop");
            p.say("div", &["quiet"], "Stand by an item and press Up. You can check prices again here after you leave.");
        });
    }
    if let Some(item) = picked {
        offer_card(p, s, v, item);
        p.el("div", &["actions"], |p| p.button(&[], Act::Do(Ask::AllPrices), |p| p.text("All prices")));
        return;
    }
    let note = if live { "Tap to compare. Press Up in the shop to buy." } else { "Usual prices at shops you have visited." };
    p.say("div", &["quiet"], note);
    let count = if stock.len() > 4 { 3 } else { 4 };
    pager(p, s, List::Stock, stock, count, |p, part| {
        p.el("div", &["stock"], |p| {
            for item in part {
                p.button(&[], Act::Do(Ask::Pick(item.house, item.name.clone())), |p| {
                    icon(p, s, &item.name, ICON);
                    p.el("div", &["caption grow"], |p| {
                        p.say("span", &[], &said(s, &item.name));
                        if !live {
                            p.say("span", &["quiet"], &house_name(item.house));
                        }
                    });
                    p.el("div", &["caption right"], |p| {
                        p.say("span", &["gold"], &format!("{} gold", money(item.price)));
                        let gold = v.status.gold;
                        let (class, result) = if item.owned {
                            ("quiet", "Owned".into())
                        } else if item.price <= gold {
                            ("good", "Can buy".into())
                        } else {
                            ("bad", format!("{} short", money(item.price - gold)))
                        };
                        p.say("span", &[class], &result);
                    });
                });
            }
        });
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_the_font_cannot_write_gives_way_to_the_things_kind() {
        let all = ["つるぎ".to_string(), "Sword".to_string()];
        let said = |name| word(name, None, &all).into_owned();
        assert_eq!([said("Sword"), said("つるぎ"), said("なぞ")], ["Sword", "Sword 8", "なぞ"]);
        assert_eq!(plain(0x3a), "Item 3A");
    }
}
