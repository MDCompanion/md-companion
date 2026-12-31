// SPDX-License-Identifier: GPL-3.0-only
//! The Shop page: what a weapon or ring would make of each member. While the game's own list is open, that shop's shelf;
//! otherwise everything some member could wear, the cheapest first.

use super::style::{button, choices, line, span, tone, P};
use super::{Ask, Sight};
use crate::tables::{Item, Kind, Tables, GROWS, SHORT};
use crate::units::Member;
use mdpages::Act;

pub struct Change {
    /// By its place in `Stats`.
    pub stat: usize,
    pub now: i32,
    pub after: i32,
}

pub struct Fit<'a> {
    pub member: &'a Member,
    /// Worn already.
    pub worn: bool,
    pub changes: Vec<Change>,
    /// Carries four things.
    pub full: bool,
}

/// Who may wear an item and what it makes of them, the most gained first.
pub fn fits<'a>(item: &Item, members: &'a [Member], tables: &Tables) -> Vec<Fit<'a>> {
    let fit = |member: &'a Member| {
        let by = member.change(item, tables)?;
        let now = member.stats();
        let changes = (0..4).filter(|&stat| by[stat] != 0).map(|stat| Change { stat, now: now[stat], after: now[stat] + by[stat] });
        let worn = member.items.iter().any(|h| h.equipped && h.item == item.index);
        Some(Fit { member, worn, changes: changes.collect(), full: member.items.len() >= 4 })
    };
    let mut all: Vec<Fit> = members.iter().filter_map(fit).collect();
    all.sort_by_key(|f| (f.worn, f.changes.iter().map(|c| c.now - c.after).sum::<i32>()));
    all
}

/// What an item does besides its figure.
fn item_words(item: &Item, tables: &Tables) -> Vec<String> {
    let mut out = Vec::new();
    if let Some([near, far]) = item.reach {
        out.push(if near == far { format!("Strikes {far} squares away.") } else { format!("Strikes {near} to {far} squares away.") });
    }
    if let Some([spell, level]) = item.casts {
        out.push(format!("Used in a fight it casts {} {level}.", tables.spell(spell)));
    }
    if item.cursed {
        out.push("Cursed: only the priest takes it off again.".into());
    }
    if let Some(heals) = item.heals {
        out.push(format!("Gives back {} hit points{}.", span(heals), if item.index == 3 { " to all of the Force" } else { "" }));
    } else if item.kind == Kind::Other {
        let does = match item.index {
            2 => "Cures poison.",
            4 => "Takes the Force out of a fight, as Egress does.",
            5 => "Raises attack for good.",
            6 => "Raises defence for good.",
            7 => "Raises agility for good.",
            8 => "Raises move for good.",
            9 => "Raises hit points for good.",
            _ => "Not worn by anybody.",
        };
        out.push(does.into());
    }
    out
}

/// An item before a purchase: its price against the purse, and each member before and after.
fn item_page(p: &mut P, s: Sight, item: &Item) {
    let gold = s.v.gold;
    let all = fits(item, &s.v.members, s.tables);
    let dear = item.price > gold;
    line(p, "h3", (&item.name, ""), (&item.price.to_string(), if dear { "bad" } else { "" }));
    let short = if dear { format!("{} short", item.price - gold) } else { String::new() };
    line(p, "span", (&format!("Purse {gold}"), ""), (&short, "bad"));
    let mut stats: Vec<usize> = all.iter().flat_map(|f| f.changes.iter().map(|c| c.stat)).collect();
    let first = stats.first().copied();
    stats.sort_unstable();
    stats.dedup();
    let many = stats.len() > 1;
    if !all.is_empty() {
        p.el("div", &["table n4"], |p| {
            let of = first.filter(|_| !many).map_or("", |stat| GROWS[..3].get(stat).copied().unwrap_or("Move"));
            p.say("div", &["first name"], of);
            ["Now", "With it", ""].iter().for_each(|head| p.say("div", &["first"], head));
            for f in &all {
                let name = format!("{}{}", f.member.name, if f.full && !f.worn { "*" } else { "" });
                if f.worn || f.changes.is_empty() {
                    p.say("div", &["name"], &name);
                    ["", "", if f.worn { "Worn" } else { "Same" }].iter().for_each(|words| p.say("div", &[], words));
                    continue;
                }
                for c in &f.changes {
                    let tone = tone(c.after, c.now);
                    p.say("div", &["name"], &if many { format!("{name} {}", SHORT[c.stat]) } else { name.clone() });
                    p.say("div", &[], &c.now.to_string());
                    p.say("div", &[tone], &c.after.to_string());
                    p.say("div", &[tone], &format!("{:+}", c.after - c.now));
                }
            }
        });
    } else if item.kind != Kind::Other {
        p.say("p", &[], "Nobody in the Force can wear it.");
    }
    if all.iter().any(|f| f.full && !f.worn) {
        p.say("p", &[], "* carries four things: no room.");
    }
    for words in item_words(item, s.tables) {
        p.say("p", &[if words.starts_with("Cursed") { "bad" } else { "" }], &words);
    }
}

/// The open shop's shelf with the item its list marks, or the one tapped until the mark moves.
fn shelf(p: &mut P, s: Sight, stock: &[i32], marked: Option<i32>, buyer: Option<i32>) {
    let buyer = buyer.and_then(|id| s.v.members.iter().find(|m| m.id == id));
    let tapped = s.pages.tapped.as_ref().map(|t| t.0);
    let chosen = tapped.or(marked).or(stock.first().copied());
    let gold = s.v.gold;
    p.el("div", &["sf1 page two"], |p| {
        let choice = |item: &Item| {
            let dear = if item.price > gold { "bad" } else { "" };
            (Ask::Shelf(item.index), Some(item.index) == chosen, item.name.clone(), item.price.to_string(), dear)
        };
        choices(p, stock.iter().filter_map(|&n| s.tables.item(n)).map(choice));
        p.el("div", &["told"], |p| {
            if let Some(m) = buyer {
                let held = m.items.len();
                let full = held >= 4;
                let words = if full { "no room, carries four things".into() } else { format!("room, carries {held} of four") };
                p.say("p", &[if full { "bad" } else { "" }], &format!("{} gets it: {words}.", m.name));
            }
            match chosen.and_then(|n| s.tables.item(n)) {
                Some(item) => item_page(p, s, item),
                None => p.say("p", &[], "Nothing for sale."),
            }
        });
    });
}

/// "Max +3 AT, Luke -1 AT" for the members who could wear it.
fn change_line(item: &Item, s: Sight) -> String {
    let words = |m: &Member| {
        let by = m.change(item, s.tables)?;
        let figures: Vec<String> = (0..4).filter(|&i| by[i] != 0).map(|i| format!("{:+} {}", by[i], SHORT[i])).collect();
        Some(format!("{} {}", m.name, if figures.is_empty() { "same".into() } else { figures.join(" ") }))
    };
    s.v.members.iter().filter_map(words).collect::<Vec<_>>().join(", ")
}

pub fn shop(p: &mut P, s: Sight) {
    if let Some(open) = s.v.shop.as_ref().filter(|shop| !shop.stock.is_empty()) {
        return shelf(p, s, &open.stock, open.marked, open.buyer);
    }
    if let Some(item) = s.pages.item.and_then(|n| s.tables.item(n)) {
        return p.el("div", &["sf1 page"], |p| {
            item_page(p, s, item);
            button(p, "", Ask::List, "Back to the list");
        });
    }
    let rings = s.pages.rings;
    let kind = if rings { Kind::Ring } else { Kind::Weapon };
    let sold = s.tables.items.iter().filter(|i| i.kind == kind && i.price > 0).map(|i| (i, change_line(i, s)));
    let mut all: Vec<(&Item, String)> = sold.filter(|(_, changes)| !changes.is_empty()).collect();
    all.sort_by_key(|(i, _)| i.price);
    p.el("div", &["sf1 page"], |p| {
        p.say("div", &[], &format!("{} coins. Tap an item to compare stats.", s.v.gold));
        p.el("div", &["pick"], |p| {
            button(p, if rings { "" } else { "on" }, Ask::Rings(false), "Weapons");
            button(p, if rings { "on" } else { "" }, Ask::Rings(true), "Rings");
        });
        for (item, changes) in &all {
            p.press("div", &["card"], Act::Do(Ask::Item(item.index)), |p| {
                let dear = if item.price > s.v.gold { "num bad" } else { "num" };
                line(p, "h3", (&item.name, ""), (&item.price.to_string(), dear));
                p.say("div", &[], changes);
            });
        }
        if all.is_empty() {
            p.say("div", &[], "Nobody can use these items.");
        }
    });
}
