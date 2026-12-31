// SPDX-License-Identifier: GPL-3.0-only
//! The Force page: everyone who has joined, twelve at a time, with their face, class, level and health; a tap opens one
//! member in full.

use super::gear::{item_words, spell_words};
use super::style::{bar, button, figures, hp_bar, Sight, P};
use super::Ask;
use crate::art::{Art, SPELL_ICONS};
use crate::decode::Member;
use crate::log::Gains;
use crate::romdata::{class_name, item_info, spell_info, FIRST_PROMOTED, PROMOTION_LEVEL};
use mdpages::ui::when;
use mdpages::Act;

const PER_PAGE: usize = 12;
/// Up to this many have room for a larger picture.
const FEW: usize = 4;

/// Fighters first, then those waiting.
pub fn line_up<'a>(s: &Sight<'a>) -> Vec<&'a Member> {
    s.roster().filter(|m| m.active).chain(s.roster().filter(|m| !m.active)).collect()
}

fn card(p: &mut P, s: &Sight, m: &Member, large: bool) {
    let ill = m.condition.words();
    let ready = m.class < FIRST_PROMOTED && m.level >= PROMOTION_LEVEL;
    let (second, tone) = match () {
        _ if !ill.is_empty() => (ill, "foe"),
        _ if ready => ("Can promote".into(), "good"),
        _ => (format!("{} {}", class_name(m.class), m.level), ""),
    };
    p.button(&["card mt", when(m.hp <= 0, "down")], Act::Do(Ask::Member(m.index)), |p| {
        s.face(p, m, if large { 25.0 } else { 17.0 });
        p.el("div", &["grow"], |p| {
            p.say("div", &["name cut gold"], &s.member(m.index));
            p.say("div", &["cut", tone], &second);
            hp_bar(p, m.hp, m.hp_max, None);
            p.el("div", &["points"], |p| {
                let fallen = m.hp <= 0;
                p.say("span", &[when(fallen, "bad")], &if fallen { "Fallen".into() } else { format!("HP {}/{}", m.hp, m.hp_max) });
                if m.mp_max > 0 {
                    p.say("span", &[], &format!("MP {}/{}", m.mp, m.mp_max));
                }
            });
            let all = [("ATT", m.attack), ("DEF", m.defence), ("AGI", m.agility), ("MOV", m.r#move)];
            figures(p, &all.map(|(name, n)| (name, n.to_string(), "")));
        });
    });
}

fn gain_words(g: &Gains) -> String {
    let all = [("HP", g.hp), ("MP", g.mp), ("ATT", g.attack), ("DEF", g.defence), ("AGI", g.agility)];
    all.iter().filter(|(_, n)| *n > 0).map(|(name, n)| format!("{name} +{n}")).collect::<Vec<_>>().join("  ")
}

/// A thing or spell on a line: its picture, its name and what it does.
fn thing(p: &mut P, s: &Sight, names: &[&str], art: Art, name: &str, tone: &str, does: &str) {
    let names: Vec<&str> = ["card thing"].iter().chain(names).copied().collect();
    p.el("div", &names, |p| {
        s.art(p, art, 9.0);
        p.el("div", &["does"], |p| {
            p.say("span", &[], name);
            p.say("span", &[tone], does);
        });
    });
}

fn one(p: &mut P, s: &Sight, m: &Member) {
    p.el("div", &["one"], |p| {
        p.el("div", &["left"], |p| {
            p.el("div", &["row"], |p| {
                s.face(p, m, 26.0);
                p.el("div", &["grow"], |p| {
                    p.say("div", &["t5 gold cut"], &s.member(m.index));
                    p.say("div", &[], &class_name(m.class));
                    p.say("div", &[], &format!("Level {}", m.level));
                });
            });
            p.el("div", &[], |p| {
                p.say("div", &[], &format!("HP {}/{}", m.hp, m.hp_max));
                hp_bar(p, m.hp, m.hp_max, None);
            });
            if m.mp_max > 0 {
                p.el("div", &[], |p| {
                    p.say("div", &[], &format!("MP {}/{}", m.mp, m.mp_max));
                    bar(p, m.mp, m.mp_max, "mp");
                });
            }
            p.el("div", &["card"], |p| {
                let b = m.base;
                let all = [
                    ("ATT", m.attack, b.attack),
                    ("DEF", m.defence, b.defence),
                    ("AGI", m.agility, b.agility),
                    ("MOV", m.r#move, b.r#move),
                ];
                let tone = |now, base| if now > base { "good" } else if now < base { "bad" } else { "" };
                figures(p, &all.map(|(name, now, base)| (name, now.to_string(), tone(now, base))));
            });
            p.el("div", &[], |p| {
                p.say("div", &[], &format!("EXP {}/100", m.experience));
                bar(p, m.experience, 100, "xp");
            });
            let ill = m.condition.words();
            if !ill.is_empty() {
                p.say("div", &["foe"], &ill);
            }
            if m.class < FIRST_PROMOTED {
                if m.level >= PROMOTION_LEVEL {
                    p.say("div", &["good"], "Ready to promote");
                } else {
                    p.say("div", &[], &format!("Promotes from level {PROMOTION_LEVEL}"));
                }
            }
            p.say("div", &[], &format!("Beat {}, fell {}", m.kills, m.defeats));
        });
        p.el("div", &["scroll column"], |p| {
            p.say("div", &["gold"], "Gear");
            p.el("div", &["list"], |p| {
                if m.items.is_empty() {
                    p.say("span", &[], "Nothing carried");
                }
                for i in &m.items {
                    let does = item_info(s.rom(), i.index).map_or(String::new(), |info| item_words(s, &info).join(", "));
                    let (tone, does) = if i.broken { ("bad", "Broken".into()) } else { ("", does) };
                    thing(p, s, &[when(i.equipped, "worn")], Art::Icon(i.index), &s.c.names.item(i.index), tone, &does);
                }
            });
            if !m.spells.is_empty() {
                p.say("div", &["gold"], "Magic");
                p.el("div", &["list"], |p| {
                    for spell in &m.spells {
                        let info = spell_info(s.rom(), spell.index, spell.level);
                        let cost = info.map(|i| format!("{} MP", i.cost));
                        let words = info.as_ref().map(spell_words).filter(|w| !w.is_empty());
                        let does = cost.into_iter().chain(words).collect::<Vec<_>>().join(", ");
                        let name = format!("{} {}", s.c.names.spell(spell.index), spell.level);
                        thing(p, s, &[], Art::Icon(SPELL_ICONS + spell.index), &name, "", &does);
                    }
                });
            }
            if let Some(last) = s.model().growth.get(&m.index).and_then(|ups| ups.last()) {
                let gained = gain_words(&last.gains);
                if !gained.is_empty() {
                    p.say("div", &["gold"], &format!("Level {} gave", last.level));
                    p.say("div", &[], &gained);
                }
            }
        });
    });
}

pub fn force(p: &mut P, s: &Sight) {
    let all = line_up(s);
    if all.is_empty() {
        return p.say("p", &[], "Start a game to see the Force.");
    }
    if let Some(m) = s.pages.member.and_then(|n| all.iter().find(|m| m.index == n)) {
        one(p, s, m);
        return p.el("div", &["tabs"], |p| {
            button(p, &[], Ask::AllMembers, "Back");
            button(p, &[], Ask::StepMember(-1), "Previous");
            button(p, &[], Ask::StepMember(1), "Next");
        });
    }
    let pages = all.len().div_ceil(PER_PAGE);
    let page = s.pages.force_page.min(pages - 1);
    let few = all.len() <= FEW;
    p.el("div", &["scroll"], |p| {
        p.el("div", &["tiles", when(few, "few")], |p| {
            all.iter().skip(page * PER_PAGE).take(PER_PAGE).for_each(|m| card(p, s, m, few));
        });
    });
    if pages > 1 {
        p.el("div", &["tabs"], |p| {
            for i in 0..pages {
                let words = match i {
                    0 => "Fighting".to_string(),
                    _ if pages == 2 => "Waiting".into(),
                    _ => format!("Waiting {i}"),
                };
                button(p, &[when(i == page, "on")], Ask::ForcePage(i), &words);
            }
        });
    }
}
