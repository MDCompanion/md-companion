// SPDX-License-Identifier: GPL-3.0-only
//! The Party page, the Shop page, and the card of a thing just found, which stands under the map.

use super::style::STYLE;
use super::P;
use crate::companion::Views;
use crate::compare::{Card, CardRow, Figure, Kit};
use crate::party::MemberView;
use crate::shop::ShopTable;
use mdpages::compare::{draw, Scales};
use mdpages::ui::{when, Own};
use mdpages::Room;

/// How much of a member's small print is left out, in turn: the next level's spells, the bag's names, the bag, the
/// spells' names.
const LEAST: usize = 4;

/// Their spells and what lies in the bag to no use.
fn small_print(k: &Kit, less: usize) -> String {
    let mut more = Vec::new();
    if k.holds > 0 {
        let names = if !k.prepared.is_empty() && less < 4 { format!(": {}", k.prepared.join(", ")) } else { String::new() };
        more.push(format!("Spells {} of {}{names}", k.prepared.len(), k.holds));
    }
    if k.next_spells > 0 && less < 1 {
        more.push(format!("Next level: {} more {}", k.next_spells, if k.next_spells == 1 { "spell" } else { "spells" }));
    }
    if !k.spare.is_empty() && less < 3 {
        let names = if less < 2 { k.spare.join(", ") } else { k.spare.len().to_string() };
        more.push(format!("No use in the bag: {names}"));
    }
    more.join(" · ")
}

fn kit_of<'v>(v: &'v Views, m: &MemberView) -> Option<&'v Kit> {
    // Names can repeat, and either reader can skip an incomplete record.
    v.kit.iter().find(|k| k.slot == m.slot && k.name == m.name)
}

/// In layout units: a member's two large lines with the bar and the rule, a line of small print, and a letter of it.
const MEMBER: f32 = 18.9;
const SMALL_LINE: f32 = 6.3;
const SMALL_LETTER: f32 = 3.1;

/// How many words go, so that the whole party stands on one page: never letter size. Where even that is not enough (a
/// narrow column), all is said and the page scrolls.
fn fitting(v: &Views, room: Room) -> usize {
    let high = |less: usize| {
        let small = v.party.iter().filter_map(|m| kit_of(v, m)).map(|k| small_print(k, less).chars().count() as f32);
        let lines: f32 = small.map(|letters| (letters * SMALL_LETTER / room.units()).ceil()).sum();
        v.party.len() as f32 * MEMBER + lines * SMALL_LINE
    };
    (0..=LEAST).find(|&less| high(less) <= room.height / room.unit).unwrap_or(0)
}

pub const NOBODY: &str = "Choose a party to begin.";

pub fn party(p: &mut P, v: &Views, room: Room) {
    p.el("div", &["wotes", "mates"], |p| {
        if v.party.is_empty() {
            return p.say("div", &[], NOBODY);
        }
        let less = fitting(v, room);
        for m in &v.party {
            member(p, m, kit_of(v, m), less);
        }
    });
}

fn member(p: &mut P, m: &MemberView, kit: Option<&Kit>, less: usize) {
    let low = when(m.hp * 3 <= m.hp_max, "low");
    p.el("section", &["mate"], |p| {
        p.el("div", &["who"], |p| {
            p.say("span", &["name"], &m.name);
            p.say("span", &["small"], &format!("{} {}", m.job, m.level));
            p.el("span", &["hp"], |p| {
                if let Some(k) = kit {
                    p.text(&format!("AC {} · ", k.ac));
                }
                p.say("span", &[low], &format!("HP {}/{}", m.hp, m.hp_max));
            });
        });
        p.el("div", &["bar"], |p| {
            let share = (100.0 * m.hp as f32 / m.hp_max.max(1) as f32).min(100.0);
            p.sized("span", &["fill", low], Own::percent(share), |_| {});
        });
        let Some(k) = kit else { return };
        p.el("div", &["who"], |p| {
            p.say("span", &[], if k.weapon.is_empty() { "No weapon in hand" } else { &k.weapon });
            if !k.weapon.is_empty() {
                p.say("span", &["hp"], &format!("Hit {} · Damage {}", k.to_hit, k.damage));
            }
        });
        let more = small_print(k, less);
        if !more.is_empty() {
            p.say("div", &["small"], &more);
        }
    });
}

/// The page while the party is in a shop: one large table, the page alone, in the letters' own white.
pub fn shop<'a>(p: &mut P<'a>, shop: &ShopTable, room: Room<'a>) {
    let table = shop.table.table();
    let back = room.look.map_or([0x14, 0x18, 0x21, 255], |l| l.back);
    let [body, head] = if room.look.is_some() { STYLE.letters } else { [5.2, 6.4] };
    let scales = Scales::of(room.unit, body, head);
    p.el("div", &["wotes-shop"], |p| p.drawing(&[], move |pen| draw(&table, scales, pen, back, None, 1.0)));
}

fn figure_text(f: &Figure) -> String {
    format!("{} {} > {}", f.label, f.now, f.after)
}

/// Two rows stand side by side when none has more letters than half a page takes.
const HALF: usize = 21;

fn is_wide(card: &Card) -> bool {
    let letters = |r: &CardRow| {
        let right = if r.note.is_empty() { r.figures.iter().map(figure_text).collect::<Vec<_>>().join("  ") } else { r.note.clone() };
        r.name.len() + right.len() + 2
    };
    card.rows.len() < 2 || card.rows.iter().any(|r| letters(r) > HALF)
}

/// From top to bottom: the answer stands above the rows, so that a short column shows it without scrolling.
pub fn card(p: &mut P, card: &Card) {
    p.el("div", &["card"], |p| {
        p.say("div", &["small"], "Found");
        p.say("b", &[], &card.item);
        p.say("div", &["small"], card.lines.first().map_or("", |l| l));
        p.el("div", &["rows", when(is_wide(card), "wide")], |p| {
            for r in &card.rows {
                p.el("div", &["row"], |p| {
                    p.say("span", &[], &r.name);
                    p.el("span", &["figs"], |p| {
                        if !r.note.is_empty() {
                            p.say("span", &["fig"], &r.note);
                        }
                        r.figures.iter().for_each(|f| figure(p, f));
                    });
                });
            }
        });
        for line in card.lines.iter().skip(1) {
            p.say("div", &["small"], line);
        }
    });
}

fn figure(p: &mut P, f: &Figure) {
    let class = f.better.map_or("", |better| if better { "up" } else { "down" });
    p.el("span", &["fig", class], |p| {
        p.say("span", &[], &figure_text(f));
        if let Some(up) = f.better {
            p.ornament(&[], move |pen| {
                let (w, h) = (pen.width, pen.height);
                let [base, tip] = if up { [h, 0.0] } else { [0.0, h] };
                pen.polygon(&[[0.0, base], [w, base], [w / 2.0, tip]], pen.colour);
            });
        }
    });
}
