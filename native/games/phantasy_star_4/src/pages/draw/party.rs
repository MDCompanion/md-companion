// SPDX-License-Identifier: GPL-3.0-only
//! The Party page: the members down the left as buttons, and one member's whole sheet beside them: figures and gear on
//! one page, techniques and skills with what each does on the other.

use super::look::{bar, health, name_of, page, unknown, words, Sight, P};
use crate::pages::read::sheets::{Line, Sheet};
use crate::pages::{Ask, Tab};
use mdpages::ui::{thousands, when};
use mdpages::Act;

pub const STYLE: &str = "
.p4-party { flex-direction: row; }
.p4-party .who { flex: none; display: flex; flex-direction: column; gap: calc(var(--u) * 0.8); }
.p4-party .who button { flex: 0 1 calc(var(--u) * 19); min-height: calc(var(--u) * 12); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: calc(var(--u) * 0.3); padding: calc(var(--u) * 0.4) calc(var(--u) * 1); }
.p4-party .who button.low { border-color: var(--red); }
.p4-party .sheet { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: calc(var(--u) * 1); }
.p4-party .two { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--u) * 1); }
.p4-party .tabs .tab { flex: 1 0 auto; padding-inline: 0.3em; }
.p4-party .stats { display: grid; grid-template-columns: repeat(2, 1fr); gap: calc(var(--u) * 0.3) calc(var(--u) * 4); }
.p4-party .stats .line { justify-content: space-between; }
.p4-party .gear { display: grid; grid-template-columns: max-content 1fr; gap: calc(var(--u) * 0.6) calc(var(--u) * 2); }
.p4-party .gear .g { display: contents; }
.p4-party .ab { display: grid; grid-template-columns: 10.6em 1fr; gap: 0 calc(var(--u) * 1.5); padding: calc(var(--u) * 0.7) calc(var(--u) * 0.6); border-bottom: 1px solid var(--dark); align-items: center; }
.p4-party.narrow { flex-direction: column; }
.p4-party.narrow .who { flex-direction: row; }
.p4-party.narrow .who button { flex: 1 1 0; }
.p4-party.narrow .who button .cut { display: none; }
.p4-party.narrow .sheet > .line, .p4-party.narrow .tabs { flex-wrap: wrap; }
.p4-party.narrow .tab { flex: 1 0 auto; }
.p4-party.narrow .sheet { min-height: 0; overflow-y: auto; }
.p4-party.narrow .sheet > * { flex: none; }
.p4-party.narrow .two, .p4-party.narrow .ab, .p4-party.narrow .gear, .p4-party.narrow .stats { grid-template-columns: 1fr; }
";

fn stat(p: &mut P, name: &str, n: i32) {
    p.el("span", &["line"], |p| {
        p.say("span", &[], name);
        p.say("span", &[], &n.to_string());
    });
}

fn status(p: &mut P, m: &Sheet) {
    p.el("div", &["box pad stats"], |p| {
        stat(p, "Attack", m.attack);
        stat(p, "Strength", m.strength);
        stat(p, "Defence", m.defence);
        stat(p, "Mental", m.mental);
        stat(p, "Magic def.", m.magic);
        stat(p, "Agility", m.agility);
        p.el("span", &[], |_| {});
        stat(p, "Dexterity", m.dexterity);
    });
    p.el("div", &["scroll"], |p| {
        p.el("div", &["gear"], |p| {
            for w in &m.worn {
                p.el("span", &["g"], |p| {
                    p.say("span", &["nowrap"], w.slot);
                    p.el("span", &[], |p| {
                        p.text(if w.name.is_empty() { "Empty" } else { &w.name });
                        if !w.text.is_empty() {
                            p.text(" ");
                            words(p, "green", &w.text);
                        }
                    });
                });
            }
        });
        if !m.learns.is_empty() {
            p.el("p", &["learns"], |p| {
                words(p, "gold", "Learns next:");
                for (i, l) in m.learns.iter().enumerate() {
                    p.text(if i > 0 { ", " } else { " " });
                    p.say("span", &["nowrap"], &format!("{} at level {}", l.name, l.level));
                }
            });
        }
    });
}

fn arts(p: &mut P, m: &Sheet) {
    let part = |p: &mut P, title: &str, note: &str, list: &[Line]| {
        if list.is_empty() {
            return;
        }
        p.el("div", &["line apart gold"], |p| {
            p.say("span", &[], title);
            p.say("span", &[], note);
        });
        for a in list {
            p.el("div", &["ab", when(!a.enough, "dim")], |p| {
                p.el("span", &["line apart"], |p| {
                    p.say("span", &["nowrap"], &a.name);
                    match a.uses {
                        Some([left, all]) => p.say("span", &["nowrap", if left > 0 { "gold" } else { "red" }], &format!("{left}/{all}")),
                        None => {
                            let cost = format!("{} TP", a.cost.unwrap_or(0));
                            p.say("span", &["nowrap", if a.enough { "cyan" } else { "red" }], &cost);
                        }
                    }
                });
                p.say("span", &[], &format!("{}.{}", a.text, if a.r#where == 2 { " Not in battle." } else { "" }));
            });
        }
    };
    p.el("div", &["scroll"], |p| {
        part(p, "Techniques", "cost", &m.techs);
        part(p, "Skills", "uses left", &m.skills);
        if m.techs.is_empty() && m.skills.is_empty() {
            p.say("p", &[], "No techniques or skills yet.");
        }
    });
}

pub fn party(p: &mut P, s: &Sight) {
    if let Some(japanese) = &s.views.japanese {
        return super::japanese::party(p, s, japanese);
    }
    let narrow = s.narrow();
    page(p, "p4-party", narrow, |p| {
        let Some(more) = &s.views.more else { return unknown(p) };
        let pages = s.pages;
        let Some(m) = more.sheets.iter().find(|m| m.id == pages.picked).or(more.sheets.first()) else {
            return p.say("p", &[], "The party shows here once a game is loaded.");
        };
        p.el("div", &["who"], |p| {
            for x in &more.party {
                let hurt = x.down || health(x.hp, x.hp_max) == "low";
                p.button(&["box", when(x.id == m.id, "on"), when(hurt, "low")], Act::Do(Ask::Pick(x.id)), |p| {
                    s.face(p, x.id, if narrow { 1.0 } else { 2.0 });
                    p.say("span", &["cut", when(x.id == m.id, "gold")], &x.name);
                });
            }
        });
        p.el("div", &["sheet"], |p| {
            p.el("div", &["line"], |p| {
                p.say("span", &["t6 gold"], name_of(more, m.id));
                p.say("span", &["nowrap"], &format!("Level {}", m.level));
                if !narrow {
                    p.say("span", &["nowrap"], m.job);
                }
                if let Some(next) = m.next.filter(|&n| n > 0) {
                    p.el("span", &["push nowrap"], |p| {
                        p.say("span", &[], "Next level");
                        p.text(&format!(" {}", thousands(next)));
                    });
                }
            });
            p.el("div", &["two"], |p| {
                bar(p, m.hp, m.hp_max, health(m.hp, m.hp_max), &format!("HP {}/{}", m.hp, m.hp_max), 0);
                if m.tp_max > 0 {
                    bar(p, m.tp, m.tp_max, "tp", &format!("TP {}/{}", m.tp, m.tp_max), 0);
                }
            });
            p.el("div", &["tabs"], |p| {
                let arts = if !m.techs.is_empty() || m.skills.is_empty() { "Techniques" } else { "Skills" };
                for (tab, title) in [(Tab::Status, "Stats"), (Tab::Arts, arts)] {
                    p.button(&["box tab", when(pages.tab == tab, "on gold")], Act::Do(Ask::Tab(tab)), |p| p.text(title));
                }
                p.button(&["box tab"], Act::Open("bag"), |p| p.text("Items"));
            });
            match pages.tab {
                Tab::Status => status(p, m),
                Tab::Arts => arts(p, m),
            }
        });
    });
}
