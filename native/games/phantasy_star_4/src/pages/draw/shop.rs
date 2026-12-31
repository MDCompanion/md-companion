// SPDX-License-Identifier: GPL-3.0-only
//! The Shop page, and in the same look the page for the lists of the game's own menu: what the cursor is on, what it
//! costs and leaves in the purse, and for gear what each member would gain or lose by it, beside their portraits. For
//! other things what they do, with the party's HP and TP to judge what is needed.

use super::look::{card, page, words, Sight, P};
use crate::pages::read::camp::{Camp, Kind, Outcome};
use crate::pages::read::gear::{Change, Compared, Shop};
use crate::pages::read::rom::titled;
use mdpages::ui::{thousands, when};

pub const STYLE: &str = "
.p4-shop .head { display: grid; grid-template-columns: 1fr max-content; gap: calc(var(--u) * 0.8) calc(var(--u) * 2); align-items: center; padding: calc(var(--u) * 1) calc(var(--u) * 1.4); flex: none; }
.p4-shop .head > .right { text-align: right; }
.p4-shop .head > .wide { grid-column: 1 / -1; }
.p4-shop .rows { display: flex; flex-direction: column; gap: calc(var(--u) * 0.8); }
.p4-shop .m { display: flex; gap: calc(var(--u) * 1.4); align-items: center; padding: calc(var(--u) * 0.6) calc(var(--u) * 1); }
.p4-shop .m > div { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: calc(var(--u) * 0.4); }
.p4-shop .m.best { border-color: var(--green); }
.p4-shop .gains { display: flex; flex-wrap: wrap; gap: 0 calc(var(--u) * 3); align-items: center; }
.p4-shop .m.cure > div { display: grid; grid-template-columns: 5em 7em 1fr; align-items: center; gap: 0 calc(var(--u) * 1.4); }
.p4-shop.narrow .m.cure > div { grid-template-columns: 1fr; }
.p4-shop .none { display: flex; align-items: center; gap: calc(var(--u) * 1); padding: calc(var(--u) * 0.6) calc(var(--u) * 1); }
.p4-shop .none .face { opacity: 0.45; }
.p4-shop .what { flex: 1; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; gap: calc(var(--u) * 2); min-height: 0; }
.p4-shop.narrow .head { grid-template-columns: 1fr; }
.p4-shop.narrow .head > .right { text-align: left; }
";

/// The figures by the names the game's own windows give them, those that count most in a fight first.
const FIGURES: [(&str, &str); 7] = [
    ("ATK", "Attack"),
    ("DEF", "Defence"),
    ("MDF", "Magic def."),
    ("STR", "Strength"),
    ("MNT", "Mental"),
    ("AGI", "Agility"),
    ("DEX", "Dexterity"),
];

/// "+3" in green or "-3" in red.
fn change(p: &mut P, by: i32) {
    p.say("span", &["t5 nowrap", if by < 0 { "red" } else { "green" }], &format!("{by:+}"));
}

struct Row<'a> {
    mark: &'a str,
    selling: bool,
    /// Many rows: the figure a stat comes to is left out.
    terse: bool,
    /// A thing is taken off.
    off: bool,
}

fn portrait(p: &mut P, s: &Sight, m: &Compared, scale: f32) {
    let member = s.views.more.as_ref().and_then(|more| more.party.iter().find(|c| c.name == titled(&m.name)));
    if let Some(member) = member {
        s.face(p, member.id, scale);
    }
}

/// The thing taken off for it, in words; none for an empty place.
fn worn_for(replaces: &[String]) -> Option<String> {
    let worn: Vec<String> = replaces.iter().filter(|r| *r != "Empty").map(|r| titled(r)).collect();
    (!worn.is_empty()).then(|| format!("for {}", worn.join(", ")))
}

fn gains(p: &mut P, changes: &[Change], terse: bool) {
    if changes.is_empty() {
        return p.say("span", &[], "No change");
    }
    p.el("span", &["gains"], |p| {
        for (stat, name) in FIGURES {
            for c in changes.iter().filter(|c| c.stat == stat) {
                p.el("span", &["line"], |p| {
                    change(p, c.difference);
                    let after = if terse { String::new() } else { format!(" {}", c.after) };
                    p.say("span", &["nowrap"], &format!("{name}{after}"));
                });
            }
        }
    });
}

fn member(p: &mut P, s: &Sight, m: &Compared, row: Row) {
    p.el("div", &["box m", row.mark], |p| {
        portrait(p, s, m, if s.narrow() { 1.0 } else { 2.0 });
        p.el("div", &[], |p| {
            if row.selling {
                p.say("span", &["t5"], &titled(&m.name));
                return p.say("span", &[], if m.equipped { "Already equipped" } else { "Can wear it" });
            }
            if let Some(other) = &m.other {
                p.say("span", &["t5"], &titled(&m.name));
                for (slot, replaces, changes) in [(m.slot, &m.replaces, &m.changes), (other.slot, &other.replaces, &other.changes)] {
                    p.el("span", &["line apart"], |p| {
                        p.say("span", &["cyan"], &format!("{slot} hand"));
                        p.say("span", &[], &worn_for(replaces).unwrap_or_else(|| "free".into()));
                    });
                    gains(p, changes, row.terse);
                }
                return;
            }
            p.el("span", &["line apart"], |p| {
                p.say("span", &["t5"], &titled(&m.name));
                let instead = if row.off {
                    "without it".into()
                } else if m.equipped {
                    "Wears it already".into()
                } else {
                    worn_for(&m.replaces).unwrap_or_else(|| format!("{} free", m.slot))
                };
                p.say("span", &[], &instead);
            });
            gains(p, &m.changes, row.terse);
        });
    });
}

fn cannot_wear(p: &mut P, s: &Sight, members: &[Compared]) {
    let cannot: Vec<&Compared> = members.iter().filter(|m| !m.can_use).collect();
    if cannot.is_empty() {
        return;
    }
    p.el("div", &["none"], |p| {
        cannot.iter().for_each(|m| portrait(p, s, m, 1.0));
        let names: Vec<String> = cannot.iter().filter(|_| s.views.more.is_none()).map(|m| titled(&m.name)).collect();
        p.say("span", &[], format!("{} cannot wear it", names.join(", ")).trim_start());
    });
}

fn head(p: &mut P, s: &Shop) {
    p.el("div", &["box head"], |p| {
        p.say("span", &["t6 gold"], &titled(&s.name));
        let price = thousands(s.price);
        let price = if s.selling { format!("Sells for {price}") } else { format!("{price} meseta") };
        p.say("span", &["t5 nowrap right", when(!s.selling && !s.affordable, "red")], &price);
        let have = [(s.carried, "in the bag"), (s.worn, "worn")];
        let have: Vec<String> = have.iter().filter(|h| h.0 > 0).map(|(n, place)| format!("{n} {place}")).collect();
        p.say("span", &[], &if have.is_empty() { "You have none".into() } else { have.join(", ") });
        p.el("span", &["nowrap right"], |p| {
            let (has, price) = (i64::from(s.meseta), i64::from(s.price));
            match (s.selling, price > 0, s.affordable) {
                (true, true, _) => p.text(&format!("{} after selling", thousands(has + price))),
                (true, false, _) => words(p, "red", "Cannot be sold"),
                (false, _, true) => p.text(&format!("{} left after", thousands(has - price))),
                (false, _, false) => words(p, "red", &format!("{} short", thousands(price - has))),
            }
        });
        if let Some(traits) = &s.traits {
            p.say("span", &["wide"], traits);
        }
    });
}

pub fn shop(p: &mut P, s: &Sight, shop: &Shop) {
    let more = s.views.more.as_ref();
    page(p, "p4-shop", s.narrow(), |p| {
        head(p, shop);
        if shop.members.is_empty() {
            let bag = more.filter(|_| shop.selling).and_then(|m| m.bag.lines.iter().find(|l| l.id == shop.id));
            let does = bag.map(|l| l.text.as_str()).filter(|t| !t.is_empty()).unwrap_or(shop.effect);
            if !does.is_empty() {
                p.el("div", &["box what pad"], |p| p.say("span", &["t5"], does));
            }
            if let Some(more) = more {
                p.el("div", &["party"], |p| {
                    for m in &more.party {
                        p.el("div", &["box", when(m.down, "down")], |p| card(p, s, m, more.party.len(), None));
                    }
                });
            }
            return;
        }
        p.el("div", &["scroll"], |p| {
            p.el("div", &["rows"], |p| {
                let can: Vec<&Compared> = shop.members.iter().filter(|m| m.can_use).collect();
                for m in &can {
                    let row = Row { mark: when(m.best, "best"), selling: shop.selling, terse: can.len() > 3, off: false };
                    member(p, s, m, row);
                }
                cannot_wear(p, s, &shop.members);
                if shop.selling && shop.effect != "Cannot sell" {
                    p.say("span", &[], "One from the bag is sold.");
                }
            });
        });
    });
}

/// What becomes of a member's figure: "+20 HP 45/60". `short`: without how much they can have.
pub fn gain(p: &mut P, o: &Outcome, short: bool) {
    if let Some(none) = o.none {
        return p.say("span", &[], none);
    }
    if let Some(says) = o.says {
        return p.say("span", &["t5 green"], says);
    }
    let about = o.about == Some(true);
    let has = match o.most.filter(|_| !short) {
        Some(most) if about && o.after == most => format!("{most}/{most} at best"),
        Some(most) => format!("{}{}/{most}", if about { "about " } else { "" }, o.after),
        None => o.after.to_string(),
    };
    p.el("span", &["line"], |p| {
        change(p, o.after - o.now);
        p.say("span", &["nowrap"], &format!("{} {has}", o.figure));
    });
}

fn outcome(p: &mut P, s: &Sight, o: &Outcome) {
    p.el("div", &["box m cure", when(o.aimed == Some(true), "on")], |p| {
        s.face(p, o.id, if s.narrow() { 1.0 } else { 2.0 });
        p.el("div", &[], |p| {
            let name = s.views.more.as_ref().map_or("", |more| super::look::name_of(more, o.id));
            p.say("span", &["t5 nowrap"], name);
            let most = o.most.map_or(String::new(), |most| format!("/{most}"));
            p.say("span", &["nowrap"], &format!("{} {}{most}", o.figure, o.now));
            gain(p, o, false);
        });
    });
}

/// The name of the page for a list of the game's menu.
pub fn camp_title(kind: Kind) -> &'static str {
    match kind {
        Kind::Item => "Items",
        Kind::Equip | Kind::Remove => "Equip",
        Kind::Technique => "Techniques",
        Kind::Skill => "Skills",
    }
}

pub fn camp(p: &mut P, s: &Sight, c: &Camp) {
    page(p, "p4-shop", s.narrow(), |p| {
        p.el("div", &["box head"], |p| {
            p.say("span", &["t6 gold"], &c.title);
            p.say("span", &["t5 nowrap right", when(!c.enough, "red")], &c.has);
            if !c.text.is_empty() {
                p.say("span", &["wide"], &c.text);
            }
            if let Some(pays) = &c.pays {
                p.say("span", &["wide", if c.enough { "cyan" } else { "red" }], pays);
            }
        });
        p.el("div", &["scroll"], |p| {
            p.el("div", &["rows"], |p| {
                let can: Vec<&Compared> = c.members.iter().filter(|m| m.can_use).collect();
                for m in &can {
                    let chosen = c.chosen.as_ref() == Some(&m.name);
                    let mark = if chosen { "on" } else { when(m.best, "best") };
                    member(p, s, m, Row { mark, selling: false, terse: can.len() > 3 && !chosen, off: c.kind == Kind::Remove });
                }
                cannot_wear(p, s, &c.members);
                c.results.iter().for_each(|o| outcome(p, s, o));
            });
        });
    });
}
