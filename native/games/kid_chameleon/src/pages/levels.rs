// SPDX-License-Identifier: GPL-3.0-only
//! The page Levels.

use super::{badge, tap, Ask, P};
use crate::levels::{By, ELSEWHERE, LAST, NAMES, SIDE, UNUSED};
use crate::marks::Kind;
use crate::player::Views;
use mdpages::ui::when;
use mdpages::Act;

/// The level's place in the game, in words.
fn numbered(level: i32) -> String {
    match level {
        0..=LAST => format!("{} of {}", level + 1, LAST + 1),
        SIDE..ELSEWHERE => format!("Side {}", level + 1),
        _ => "Between levels".into(),
    }
}

/// How the two ways are taken that no pad and no flag shows.
const SECRET: &str =
    "From the hill before the flag, jump along the prize blocks. On the last one hold jump and add down, right and special.";
const SCORE: &str = "Take a points prize here that brings you to 100,000 points or more.";

fn name(level: i32) -> &'static str {
    NAMES[level as usize]
}

pub fn levels(p: &mut P, v: &Views) {
    p.el("div", &["kid"], |p| {
        let Some(player) = &v.player else { return p.say("div", &[], "Start a level") };
        let ways = if v.asked.ways { &v.ways[..] } else { &[] };
        p.el("div", &["line"], |p| {
            p.say("strong", &[], name(v.picked));
            p.say("span", &[], &numbered(v.picked));
            tap(p, if v.asked.ways { "Hide ways" } else { "Show ways" }, v.asked.ways, Ask::Ways);
        });
        p.el("div", &["grid"], |p| {
            for level in (0..ELSEWHERE).filter(|level| !UNUSED.contains(level)) {
                if level == SIDE {
                    p.say("div", &["side"], "Side levels");
                }
                let ahead = ways.iter().any(|w| w.ends.iter().any(|e| e.to == level));
                let names = ["cell", when(level == player.level, "here"), when(level == v.picked, "picked"), when(ahead, "ahead")];
                let number = (level + 1).to_string();
                if v.asked.ways {
                    p.button(&names, Act::Do(Ask::Pick(level)), |p| p.text(&number));
                } else {
                    p.say("div", &names, &number);
                }
            }
        });
        if !v.asked.ways {
            return;
        }
        if ways.is_empty() {
            return p.say("div", &["way", "head"], if v.picked == LAST { "The last level" } else { "No exits listed" });
        }
        p.say("p", &[], "Counts assume you can reach each flag or teleporter.");
        p.el("div", &["way", "head"], |p| {
            p.say("span", &["to"], "Exits");
            p.say("span", &["left"], "Levels left at best");
        });
        let mut pads = 0;
        for way in ways {
            let (kind, sign, how) = match way.by {
                By::Pad => {
                    pads += 1;
                    (Kind::Pad, pads.to_string(), "")
                }
                By::Flag => (Kind::Flag, "F".into(), ""),
                By::Secret => (Kind::Secret, "!".into(), SECRET),
                By::Score => (Kind::Prize, "P".into(), SCORE),
            };
            for (n, end) in way.ends.iter().enumerate() {
                let to = if end.to == v.picked { "Back here".into() } else { format!("{} {}", end.to + 1, name(end.to)) };
                let by = if way.over >= 0 && n == 0 { format!(" by {}", name(way.over)) } else { String::new() };
                p.el("div", &["way"], |p| {
                    badge(p, kind, &sign);
                    p.say("span", &["to"], &format!("{}{to}{by}", if n > 0 { "or " } else { "" }));
                    p.say("b", &["left"], &if end.left < 0 { String::new() } else { end.left.to_string() });
                });
            }
            if !how.is_empty() {
                p.say("p", &[], how);
            }
        }
    });
}
