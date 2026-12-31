// SPDX-License-Identifier: GPL-3.0-only
//! The page of what a shop has under the cursor: armour and weapons, cures, or the Clone Lab.

use super::{change, P};
use crate::pages::read::shop::{Buyer, Clones, Shop, Tool, Way};
use mdpages::ui::{thousands, when};
use shared::starpages::look::page;

pub const STYLE: &str = "
.ps2-shop .shop-head { flex: none; display: grid; grid-template-columns: 1fr max-content; align-items: start; gap: calc(var(--u) * 0.5) calc(var(--u) * 2); padding: calc(var(--u) * 1.2); }
.ps2-shop .shop-price { text-align: right; }
.ps2-shop .shop-list { display: flex; flex-direction: column; gap: calc(var(--u) * 0.7); }
.ps2-shop .shop-member { padding: calc(var(--u) * 1); display: flex; flex-direction: column; gap: calc(var(--u) * 0.5); flex: none; }
.ps2-shop .shop-option { display: flex; flex-direction: column; gap: calc(var(--u) * 0.3); padding: calc(var(--u) * 0.5) 0; }
.ps2-shop .shop-option.next { border-top: 1px solid #697485; }
.ps2-shop .shop-changes { display: flex; align-items: baseline; flex-wrap: wrap; gap: calc(var(--u) * 0.5) calc(var(--u) * 2); }
.ps2-shop .who { display: grid; grid-template-columns: 1fr max-content; gap: 0 calc(var(--u) * 2); padding: calc(var(--u) * 1); flex: none; }
.ps2-shop.narrow .shop-head { grid-template-columns: 1fr; }
.ps2-shop.narrow .shop-price { text-align: left; }
";

/// What is bought and what it costs, then a list.
fn sheet<'a>(p: &mut P<'a>, narrow: bool, what: impl FnOnce(&mut P<'a>), price: impl FnOnce(&mut P<'a>), list: impl FnOnce(&mut P<'a>)) {
    page(p, "ps2-shop", narrow, |p| {
        p.el("div", &["box", "shop-head"], |p| {
            p.el("div", &[], what);
            p.el("div", &["shop-price"], price);
        });
        p.el("div", &["shop-list", "scroll"], list);
    });
}

/// "120 left", "30 short"
fn rest(held: i32, cost: i32) -> String {
    format!("{} {}", thousands((held - cost).abs()), if held >= cost { "left" } else { "short" })
}

fn purse(p: &mut P, held: i32, cost: i32) {
    p.say("div", &["t5"], &format!("{} MST", thousands(cost)));
    p.say("div", &[], &format!("{} held", thousands(held)));
    p.say("div", &[when(held < cost, "red")], &rest(held, cost));
}

pub fn shop(p: &mut P, v: &Shop, narrow: bool) {
    sheet(
        p,
        narrow,
        |p| {
            p.say("div", &["t5"], &v.name);
            p.say("div", &["dim"], v.kind);
        },
        |p| purse(p, v.meseta, v.price),
        |p| v.members.iter().for_each(|m| buyer(p, m)),
    );
}

fn buyer(p: &mut P, m: &Buyer) {
    p.el("div", &["box", "shop-member"], |p| {
        p.say("b", &[], &m.name);
        if !m.can_use {
            p.say("span", &["dim"], "Cannot equip");
        } else if m.inventory_full {
            p.say("span", &["red"], "Inventory full");
        }
        m.options.iter().enumerate().for_each(|(i, option)| way(p, option, i > 0));
    });
}

fn way(p: &mut P, option: &Way, next: bool) {
    p.el("div", &["shop-option", when(next, "next")], |p| {
        p.el("div", &[], |p| {
            p.say("b", &[], option.slot);
            p.say("span", &["dim"], &format!(": {}", option.replaces.join(" + ")));
        });
        p.el("div", &["shop-changes"], |p| {
            let mut any = false;
            for c in option.changes.iter().filter(|c| c.difference != 0) {
                any = true;
                change(p, "", &format!("{} {}", c.stat, c.now), &c.after.to_string(), c.difference);
            }
            if !any {
                p.say("span", &["dim"], "No stat change");
            }
        });
    });
}

pub fn tool(p: &mut P, v: &Tool, narrow: bool) {
    sheet(
        p,
        narrow,
        |p| {
            p.say("div", &["t5"], &v.name);
            p.say("div", &[], &v.effect);
            p.say("div", &[], &format!("The party has {}", v.held));
        },
        |p| purse(p, v.meseta, v.price),
        |p| {
            for m in &v.members {
                p.el("div", &["box", "who"], |p| {
                    p.say("span", &[], &format!("{} {}/{}", m.name, m.hp, m.max));
                    p.say("span", &[when(m.good, "green")], &m.result);
                    let full = m.bag >= 16;
                    p.say("span", &[when(full, "red")], &if full { "Bag full".into() } else { format!("Bag {} of 16", m.bag) });
                });
            }
        },
    );
}

pub fn clones(p: &mut P, v: &Clones, narrow: bool) {
    sheet(
        p,
        narrow,
        |p| {
            p.say("div", &["t5"], "Clone Lab");
            let fallen = v.members.iter().any(|m| m.cost > 0);
            p.say("div", &[], if fallen { "Brought back with full HP" } else { "Nobody has fallen" });
        },
        |p| purse(p, v.meseta, v.total),
        |p| {
            for m in &v.members {
                p.el("div", &["box", "who"], |p| {
                    p.say("span", &[], &format!("{} Lv {}", m.name, m.level));
                    if m.cost == 0 {
                        return p.say("span", &[], &format!("HP {}/{}", m.hp, m.max));
                    }
                    p.say("span", &["t5"], &format!("{} MST", thousands(m.cost)));
                    change(p, "green", "HP 0", &m.max.to_string(), 0);
                    p.say("span", &[when(v.meseta < m.cost, "red")], &rest(v.meseta, m.cost));
                });
            }
        },
    );
}
