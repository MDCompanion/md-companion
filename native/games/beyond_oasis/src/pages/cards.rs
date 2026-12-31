// SPDX-License-Identifier: GPL-3.0-only
//! The pages of rows and boxes: how Ali is, what the bag holds and what the chosen thing would do, and the spirits' commands.

use super::{Sight, P};
use crate::builds::Confirm;
use crate::inventory::{InventoryView, ItemSlot, Menu, Recovery, WeaponSlot};
use crate::status::{Held, StatusView, SPIRITS};
use mdpages::ui::{when, Own};
use shared::pages::{BUTTONS, UNASSIGNED};

/// The player's names for A, B, C and Start. One without a button is "MD A", as Controls calls it.
fn called(names: &[String; 4]) -> [String; 4] {
    std::array::from_fn(|n| if names[n] == UNASSIGNED { format!("MD {}", BUTTONS[n]) } else { names[n].clone() })
}

/// The button that uses or equips what the game's cursor is on, and the one that drops it.
fn use_and_drop(names: &[String; 4], confirm: Confirm) -> [String; 2] {
    let [a, b, _, start] = called(names);
    [if confirm == Confirm::A { a } else { b }, start]
}

fn held(name: &str, count: Option<i32>) -> String {
    count.map_or(name.into(), |count| format!("{name} {count}"))
}

fn held_item(item: &Held) -> String {
    held(&item.name, item.count)
}

fn bar(p: &mut P, words: &str, kind: &str, now: i32, most: i32) {
    let full = if most > 0 { (100.0 * now as f32 / most as f32).round() } else { 0.0 };
    p.say("span", &[], words);
    p.el("div", &["bar", kind], |p| p.sized("div", &[], Own::percent(full), |_| {}));
    p.say("span", &["number"], &format!("{now} / {most}"));
}

pub fn status(p: &mut P, s: &StatusView) {
    let met = if s.met.is_empty() { " (none met yet)".into() } else { format!(" (met {})", s.met.join(", ")) };
    let weapon = s.weapons.iter().find(|w| w.chosen).map(|w| match w.count {
        Some(uses) => format!("{} {uses} uses", w.name),
        None => w.name.clone(),
    });
    let stones = ["Water", "Fire", "Shadow", "Wood"].iter().zip(s.stones).filter(|stone| stone.1 > 0);
    let stones = stones.map(|(name, level)| format!("{name} stone {level}"));
    let more: Vec<String> = s.keys.iter().map(held_item).chain(stones).chain(s.boons.iter().cloned()).collect();
    p.el("div", &["oasis"], |p| {
        p.el("div", &["bars"], |p| {
            bar(p, "Health", "hp", s.hp, s.hp_max);
            bar(p, "Spirit", "sp", s.sp, s.sp_max);
        });
        p.say("div", &[], &format!("Next: {}", s.goal));
        p.say("div", &[], &format!("Spirit: {}{met}", s.spirit.unwrap_or("none")));
        p.say("div", &[], &format!("In hand: {}", weapon.as_deref().unwrap_or("nothing")));
        if !more.is_empty() {
            p.say("div", &[], &format!("Also: {}", more.join(", ")));
        }
    });
}

/// For a cartridge whose menus are not known.
pub fn items(p: &mut P, s: &StatusView) {
    let weapons = s.weapons.iter().map(|w| format!("{}{}", if w.chosen { "> " } else { "" }, held(&w.name, w.count))).collect();
    let items = s.items.iter().chain(&s.keys).map(held_item).collect();
    p.el("div", &["oasis"], |p| {
        for (title, all) in [("Weapons", weapons), ("Items", items)] {
            let all: Vec<String> = all;
            p.say("h3", &[], title);
            p.el("div", &["slots"], |p| {
                if all.is_empty() {
                    p.say("span", &[], "none");
                }
                all.iter().for_each(|words| p.say("span", &[], words));
            });
        }
    });
}

fn uses_of(w: &WeaponSlot) -> String {
    w.uses.map_or("Unlimited".into(), |uses| format!("{uses} uses"))
}

fn forecast(p: &mut P, r: &Recovery) {
    p.el("div", &["line"], |p| {
        p.say("b", &[], &format!("{} {} → {}", r.resource, r.before, r.after));
        p.say("span", &[], &format!("+{}", r.gain));
        if r.excess > 0 {
            p.say("span", &["waste"], &format!("{} excess", r.excess));
        }
    });
}

fn item_card(p: &mut P, item: Option<&ItemSlot>, v: &InventoryView, names: &[String; 4]) {
    let Some(item) = item else {
        p.say("h3", &[], "Empty slot");
        return p.say("div", &[], "Move the game's cursor to an item.");
    };
    p.say("h3", &[], &item.name);
    if let Some(spirit) = item.call {
        p.say("div", &[], &format!("Summons {spirit} and fills SP"));
    }
    item.recovery.iter().for_each(|r| forecast(p, r));
    if let Some(why) = item.unavailable {
        p.say("div", &["warning"], why);
    }
    let [uses, drops] = use_and_drop(names, v.confirm);
    p.say("div", &[], &format!("{} held · {uses} uses, {drops} drops", item.copies));
    if v.dytto_heal_available && item.recovery.iter().any(|r| r.resource == "HP" && r.gain > 0) {
        p.say("div", &[], &format!("After closing: Dytto heal, {} x2 · 20 SP", called(names)[0]));
    }
}

fn weapon_card(p: &mut P, weapon: Option<&WeaponSlot>, v: &InventoryView, names: &[String; 4]) {
    let Some(weapon) = weapon else {
        p.say("h3", &[], "Empty slot");
        return p.say("div", &[], "Move the game's cursor to a weapon.");
    };
    p.say("h3", &[], &weapon.name);
    let uses = uses_of(weapon);
    p.say("div", &[], &if weapon.category.is_empty() { uses } else { format!("{} · {uses}", weapon.category) });
    if weapon.equipped {
        p.say("div", &["current"], "Equipped");
    } else if let Some(now) = v.weapons.iter().find(|w| w.equipped) {
        p.say("div", &[], &format!("In hand: {} · {}", now.name, uses_of(now)));
    }
    let [equips, drops] = use_and_drop(names, v.confirm);
    p.say("div", &[], &format!("{} held · {equips} equips, {drops} drops", weapon.copies));
    if weapon.uses.is_some() {
        p.say("div", &[], "Breaks at 0 uses. Knife returns.");
    }
}

/// All slots of a menu, empty ones too: the name, and a weapon's uses. `equipped` is the one in hand.
fn slots(p: &mut P, count: i32, columns: &str, selected: Option<i32>, equipped: Option<i32>, slot: impl Fn(i32) -> Option<(String, Option<String>)>) {
    p.el("div", &["slots", columns], |p| {
        for i in 0..count {
            let held = slot(i);
            let names = [when(selected == Some(i), "selected"), when(held.is_none(), "empty"), when(equipped == Some(i), "current")];
            p.el("div", &["slot", names[0], names[1], names[2]], |p| {
                let (name, uses) = held.unwrap_or(("Empty".into(), None));
                p.say("span", &[], &name);
                uses.iter().for_each(|uses| p.say("span", &[], uses));
            });
        }
    });
}

pub fn inventory(p: &mut P, s: Sight, v: &InventoryView) {
    // Pixels of the page's styles.
    let columns = when(s.room.width / s.room.ratio >= 900.0, "wide");
    let items = |p: &mut P, selected| {
        slots(p, 16, columns, selected, None, |i| v.items.iter().find(|item| item.slot == i).map(|item| (item.name.clone(), None)));
    };
    let weapons = |p: &mut P, selected| {
        let equipped = v.weapons.iter().find(|w| w.equipped).map(|w| w.slot);
        slots(p, 8, columns, selected, equipped, |i| v.weapons.iter().find(|w| w.slot == i).map(|w| (w.name.clone(), Some(uses_of(w)))));
    };
    p.el("div", &["oasis"], |p| {
        p.el("div", &["capacity"], |p| {
            p.say("span", &[], &format!("Items {}/16", v.items.len()));
            p.say("span", &[], &format!("Weapons {}/8", v.weapons.len()));
        });
        match v.menu {
            Some(Menu::Weapons) => {
                p.el("div", &["decision"], |p| weapon_card(p, v.weapons.iter().find(|w| Some(w.slot) == v.selected), v, &s.pages.buttons));
                weapons(p, v.selected);
            }
            Some(Menu::Items) => {
                p.el("div", &["decision"], |p| item_card(p, v.items.iter().find(|item| Some(item.slot) == v.selected), v, &s.pages.buttons));
                items(p, v.selected);
            }
            None => {
                p.el("div", &["line"], |p| {
                    p.say("span", &[], &format!("HP missing {}", v.hp_max - v.hp));
                    p.say("span", &[], &format!("SP missing {}", v.sp_max - v.sp));
                });
                p.say("h3", &[], "Items");
                items(p, None);
                p.say("h3", &[], "Weapons");
                weapons(p, None);
            }
        }
    });
}

/// A spirit's command: the presses from Sega's manual with "{A}" for that button, what it does, and the spirit
/// points it costs in the game's own routines. The game wants more points than that. What a spirit takes all the time
/// comes on top.
type Command = (&'static str, &'static str, Option<i32>);
/// Of each spirit: where it is called, and its commands.
const COMMANDS: [(&str, &[Command]); 4] = [
    ("Water/steam", &[("{A}", "Stun/douse", Some(5)), ("{A} x2", "Heal Ali", Some(20)), ("Hold {A}", "Water storm", None)]),
    ("Fire", &[("{A}", "Fire breath", Some(6)), ("{A} x2", "Fireball", Some(8)), ("Hold {A}", "Firestorm", Some(25))]),
    ("Mirrors/ice", &[("{A}", "Claw/hook", Some(7)), ("Hold {A}", "Scout safely", None)]),
    ("Plants", &[("{A}", "Bite foes", Some(4)), ("{A} x2", "Recall Bow", Some(9)), ("Hold {A}", "Stun pollen", Some(28))]),
];

pub fn spirits(p: &mut P, s: &StatusView, names: &[String; 4]) {
    let [a, b, c, _] = &called(names);
    p.el("div", &["oasis"], |p| {
        let drain = if s.no_drain { "" } else { ", SP drains" };
        let out = s.spirit.map_or(String::new(), |spirit| format!(" · {spirit} out{drain}"));
        p.say("div", &[], &format!("SP {}/{}{out}", s.sp, s.sp_max));
        if s.met.is_empty() {
            return p.say("div", &[], "Spirit commands appear here as you earn their powers.");
        }
        // No semicolon: the French letters have another sign in its place.
        p.say("div", &[], &format!("{a} at source. Hold {a} till SP flashes, then release. {a}+{b}+{c} dismisses."));
        if names[..3].iter().any(|name| name == UNASSIGNED) {
            p.say("div", &["warning"], "MD marks a button you have not assigned. Choose one in Controls.");
        }
        for (i, (source, commands)) in COMMANDS.iter().enumerate().filter(|(i, _)| s.met.contains(&SPIRITS[*i])) {
            let active = s.spirit == Some(SPIRITS[i]);
            p.el("div", &["spirit-card", when(active, "active")], |p| {
                p.el("div", &["line"], |p| {
                    p.say("b", &[], SPIRITS[i]);
                    p.say("span", &[], &format!("Stone {}", s.stones[i]));
                    p.say("span", &[], source);
                });
                p.el("div", &["actions"], |p| commands.iter().for_each(|&command| spirit_command(p, command, a, s.sp, active)));
            });
        }
    });
}

fn spirit_command(p: &mut P, (gesture, effect, cost): Command, a: &str, sp: i32, active: bool) {
    p.el("div", &["gesture"], |p| {
        p.el("div", &["line"], |p| {
            p.say("b", &[], &gesture.replace("{A}", a));
            if let Some(cost) = cost {
                let low = active && sp <= cost;
                p.say("span", &[when(low, "warning")], &format!("{cost} SP{}", if low { " low" } else { "" }));
            }
        });
        p.say("div", &[], effect);
    });
}
