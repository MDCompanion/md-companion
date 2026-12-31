// SPDX-License-Identifier: GPL-3.0-only
//! The Goals page: the step the story asks for now, and after one tap what is easily missed, with its place.

use super::style::{button, Sight, P};
use super::Ask;
use crate::art::Art;
use crate::romdata::{battle_leader, battle_name, tables_fit};
use crate::story::{hints_now, recruits_now, step_now};
use crate::unread;

fn find(p: &mut P, s: &Sight, art: Option<Art>, name: &str, place: &str) {
    p.el("div", &["find"], |p| {
        p.el("div", &["face"], |p| {
            if let Some(art) = art {
                s.art(p, art, 9.0);
            }
        });
        p.el("div", &["grow"], |p| {
            p.say("b", &["gold"], name);
            p.text(&format!(": {place}"));
        });
    });
}

pub fn goals(p: &mut P, s: &Sight) {
    let ram = &s.c.ram;
    let fighting = s.live().battle.as_ref().map(|b| b.index);
    p.el("div", &["goals"], |p| {
        match step_now(ram) {
            None => {
                p.say("div", &["t5 gold"], "The story is told");
                p.say("div", &[], "Zeon has fallen.");
            }
            Some(step) => {
                p.say("div", &["t5 gold"], if fighting.is_some() { "The battle now" } else { "What to do now" });
                if fighting.is_none() {
                    step.way.iter().for_each(|way| p.say("div", &[], way));
                }
                if let Some(battle) = fighting.or(step.battle) {
                    let leader = battle_leader(s.rom(), battle).is_some();
                    p.el("div", &["card"], |p| {
                        p.say("div", &["gold"], &format!("Battle {battle}: {}", battle_name(battle)));
                        p.say("div", &[], &unread::won_and_lost(tables_fit(s.rom()), leader, &s.member(0)));
                    });
                }
            }
        }
        let secrets = s.model().secrets;
        button(p, &[], Ask::Secrets, if secrets { "Hide what is easily missed" } else { "Show what is easily missed" });
        if !secrets {
            return;
        }
        let people = recruits_now(ram);
        let mut things = hints_now(ram);
        let lies = |flag: i32| s.c.finds.iter().find(|f| f.flag == flag);
        // What lies on this map comes first.
        things.sort_by_key(|(h, _)| lies(h.flag).is_none_or(|f| f.map != s.live().map));
        if people.is_empty() && things.is_empty() {
            p.say("div", &[], "Nothing more to look for just now.");
        }
        people.iter().for_each(|(id, place)| find(p, s, Some(Art::Portrait(*id)), &s.member(*id), place));
        for (h, place) in &things {
            let item = lies(h.flag).map(|f| f.item);
            find(p, s, item.map(Art::Icon), &item.map_or("Hidden".into(), |i| s.c.names.item(i)), place);
        }
    });
}
