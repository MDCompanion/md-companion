// SPDX-License-Identifier: GPL-3.0-only
//! The Items page: what each member carries, the Caravan and the shops looked in, with what any item does and who may use it
//! at a tap. While a shop's list is open in the game, that list with the marked item in full: each member's figures before
//! and after, and the gold left.

use super::force::line_up;
use super::gear::{before_after, changes, item_words, Change};
use super::promotion::smith;
use super::style::{button, Sight, P};
use super::{Ask, Tab};
use crate::art::{member_sprite, Art};
use crate::decode::Member;
use crate::romdata::item_info;
use crate::scene::rules_fit;
use crate::unread;
use mdpages::ui::when;
use mdpages::Act;

const TABS: [(Tab, &str); 4] = [(Tab::Carried, "Carried"), (Tab::Caravan, "Caravan"), (Tab::Shops, "Shops"), (Tab::Smith, "Smith")];
const ITEM_SLOTS: usize = 4;

/// One item, `note` beside its name or under it. What is worn has a gold frame and the game's own E.
fn item(p: &mut P, s: &Sight, n: i32, note: &str, worn: bool) {
    p.button(&["card it", when(worn, "worn"), when(s.pages.picked == Some(n), "on")], Act::Do(Ask::Item(n)), |p| {
        s.art(p, Art::Icon(n), 8.0);
        p.el("div", &["name"], |p| {
            p.say("span", &[when(worn, "gold")], &s.c.names.item(n));
            if !note.is_empty() {
                p.say("span", &[when(note == "Broken", "bad")], note);
            }
        });
        if worn {
            p.say("b", &["gold"], "E");
        }
    });
}

fn carried(p: &mut P, s: &Sight) {
    let all = line_up(s);
    if all.is_empty() {
        p.say("p", &[], "Items appear during play.");
    }
    for m in all {
        p.el("div", &["carried"], |p| {
            p.el("div", &["face"], |p| {
                s.art(p, Art::Sprite(member_sprite(s.rom(), m.index, m.class)), 9.0);
                p.say("div", &["cut"], &s.member(m.index));
            });
            p.el("div", &["goods"], |p| {
                if m.items.is_empty() {
                    p.say("span", &[], "Nothing carried");
                }
                m.items.iter().for_each(|i| item(p, s, i.index, when(i.broken, "Broken"), i.equipped));
            });
        });
    }
}

/// The Caravan's items with how many of each: the things to use, then rings, then weapons.
fn caravan(p: &mut P, s: &Sight) {
    let mut held: Vec<(usize, i32, usize)> = Vec::new();
    for &n in &s.model().storage {
        match held.iter_mut().find(|h| h.1 == n) {
            Some(h) => h.2 += 1,
            None => {
                let kind = item_info(s.rom(), n).map_or("item", |i| i.kind);
                held.push((["item", "ring", "weapon"].iter().position(|k| *k == kind).unwrap_or(0), n, 1));
            }
        }
    }
    held.sort_unstable();
    if held.is_empty() {
        return p.say("p", &[], "The Caravan holds nothing yet.");
    }
    p.el("div", &["goods"], |p| {
        for (_, n, count) in held {
            item(p, s, n, &if count > 1 { format!("{count} of them") } else { String::new() }, false);
        }
    });
}

fn shops(p: &mut P, s: &Sight) {
    if s.model().shops.is_empty() {
        p.say("p", &[], unread::shops(rules_fit(s.rom())));
    }
    for shop in s.model().shops.iter().rev() {
        p.say("div", &["gold"], &s.map_label(shop.map));
        p.el("div", &["goods"], |p| {
            for &n in &shop.items {
                item(p, s, n, &item_info(s.rom(), n).map_or(String::new(), |i| format!("{} gold", i.price)), false);
            }
        });
    }
}

/// Whom an item would fit and what it changes for them, the most gained first.
fn fits(p: &mut P, s: &Sight, n: i32, buying: bool) {
    let mut all: Vec<(&Member, bool, Vec<Change>)> = s.roster().filter_map(|m| changes(s, m, n).map(|(has, c)| (m, has, c))).collect();
    all.sort_by_key(|(_, _, c)| -c.iter().map(|c| c.after - c.now).sum::<i32>());
    if all.is_empty() {
        p.say("span", &[], "Nobody here can equip it");
    }
    let live = s.live();
    let buyer = live.marked.filter(|_| {
        live.scene.kind == "shop" && live.scene.detail.starts_with("buying") && live.shop.as_ref().is_some_and(|shop| shop.chosen == Some(n))
    });
    for (m, has, changes) in all {
        p.el("div", &["row", when(buyer == Some(m.index), "on")], |p| {
            s.face(p, m, 8.0);
            p.el("div", &["grow"], |p| {
                p.say("div", &["cut"], &s.member(m.index));
                if buying && m.items.len() >= ITEM_SLOTS && !has {
                    p.say("div", &["bad cut"], "Hands full");
                }
            });
            p.el("div", &[], |p| match (has, changes.is_empty()) {
                (true, _) => p.text("Equipped"),
                (_, true) => p.text("Same"),
                _ => changes.iter().for_each(|c| before_after(p, c)),
            });
        });
    }
}

fn detail(p: &mut P, s: &Sight, n: i32, buying: bool, open: bool) {
    let Some(info) = item_info(s.rom(), n) else { return };
    let gold = s.live().money;
    p.el("div", &["detail"], |p| {
        p.el("div", &["column"], |p| {
            p.el("div", &["row"], |p| {
                s.art(p, Art::Icon(n), 13.0);
                p.say("span", &["t5 gold grow"], &s.c.names.item(n));
            });
            item_words(s, &info).iter().for_each(|w| p.say("div", &[], w));
            if buying {
                let enough = gold >= info.price;
                p.el("div", &["row"], |p| {
                    p.say("span", &["t5", if enough { "gold" } else { "bad" }], &format!("{} gold", info.price));
                    let left = if enough { format!("{} left", gold - info.price) } else { format!("{} short", info.price - gold) };
                    p.say("span", &[when(!enough, "bad")], &left);
                });
            } else if info.keep {
                p.say("div", &[], "Shops do not buy it");
            } else {
                p.say("div", &[], &format!("Costs {}, sells for {}", info.price, info.price * 3 / 4));
            }
        });
        p.el("div", &["fits"], |p| {
            if info.kind != "item" {
                fits(p, s, n, buying);
            }
        });
        if !open {
            button(p, &["close"], Ask::Close, "Close");
        }
    });
}

pub fn items(p: &mut P, s: &Sight) {
    let tab = s.pages.tab();
    if let Some(shop) = &s.live().shop {
        return p.el("div", &["items shop"], |p| {
            p.el("div", &["scroll"], |p| {
                if shop.deals {
                    p.say("div", &["gold"], "Deals");
                }
                p.el("div", &["goods"], |p| {
                    for &n in &shop.items {
                        let price = unread::price(item_info(s.rom(), n).map(|i| i.price), s.live().money);
                        p.button(&["card it", when(s.pages.picked == Some(n), "on")], Act::Do(Ask::Item(n)), |p| {
                            s.art(p, Art::Icon(n), 7.0);
                            p.say("span", &["grow"], &s.c.names.item(n));
                            if let Some((tone, words)) = &price {
                                p.say("span", &[*tone], words);
                            }
                        });
                    }
                });
            });
            if let Some(n) = s.pages.picked {
                detail(p, s, n, true, true);
            }
        });
    }
    p.el("div", &["tabs"], |p| TABS.iter().for_each(|(id, name)| button(p, &[when(*id == tab, "on")], Ask::Tab(*id), name)));
    p.el("div", &["items"], |p| {
        p.el("div", &["scroll column"], |p| match tab {
            Tab::Carried => carried(p, s),
            Tab::Caravan => caravan(p, s),
            Tab::Shops => shops(p, s),
            Tab::Smith => smith(p, s),
        });
        if let Some(n) = s.pages.picked.filter(|_| tab != Tab::Smith) {
            detail(p, s, n, tab == Tab::Shops, false);
        }
    });
}
