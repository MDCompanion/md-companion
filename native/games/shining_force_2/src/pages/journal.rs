// SPDX-License-Identifier: GPL-3.0-only
//! The Log page: what people have said, the newest at the bottom, with the speaker's face beside the first line of each turn
//! to speak and the place as a heading; the story only, or with the battles' messages too, and a search.

use super::style::{button, Sight, P};
use super::Ask;
use crate::art::Art;
use crate::model::JournalLine;
use crate::romdata::battle_name;
use crate::unread;
use mdpages::ui::when;

/// Lines shown at first, and added by each "Earlier".
pub const SHOWN: usize = 150;
/// The digits and letters for a search, for a screen without a keyboard; ten to a row at most.
const KEYS: [&str; 4] = ["1234567890", "abcdefghij", "klmnopqrst", "uvwxyz'"];

/// A line without the breaks that only the game's box needs.
fn flat(text: &str) -> String {
    text.split('\n').map(str::trim).filter(|part| !part.is_empty()).collect::<Vec<_>>().join(" ")
}

/// The places of a word in a text, whatever the size of the letters.
fn found(text: &str, word: &str) -> Vec<usize> {
    let (text, word) = (text.to_ascii_lowercase(), word.trim().to_ascii_lowercase());
    if word.is_empty() { Vec::new() } else { text.match_indices(&word).map(|m| m.0).collect() }
}

/// The newest lines that are to be shown, the oldest first, and whether there are earlier ones.
pub fn lines<'a>(s: &Sight<'a>) -> (Vec<(&'a JournalLine, String)>, bool) {
    let word = s.pages.search.trim();
    let wanted = |l: &&JournalLine| s.pages.battles || l.kind != "battle";
    let all = s.model().journal.iter().rev().filter(wanted).map(|l| (l, flat(&l.text)));
    let mut all = all.filter(|(_, text)| word.is_empty() || !found(text, word).is_empty());
    let mut shown: Vec<_> = all.by_ref().take(s.pages.lines).collect();
    shown.reverse();
    (shown, all.next().is_some())
}

/// A line with each match of the search marked.
fn marked(p: &mut P, text: &str, word: &str) {
    p.el("div", &[], |p| {
        let mut at = 0;
        for from in found(text, word) {
            let to = from + word.trim().len();
            p.text(&text[at..from]);
            p.say("mark", &[], &text[from..to]);
            at = to;
        }
        p.text(&text[at..]);
    });
}

fn keys(p: &mut P) {
    for (n, row) in KEYS.iter().enumerate() {
        p.el("div", &["keys"], |p| {
            row.chars().for_each(|key| button(p, &[], Ask::Letter(key), key.encode_utf8(&mut [0; 4])));
            if n + 1 == KEYS.len() {
                button(p, &["wide"], Ask::Letter(' '), "Space");
            }
        });
    }
}

pub fn journal(p: &mut P, s: &Sight) {
    let pages = s.pages;
    let word = &pages.search;
    p.el("div", &["tabs"], |p| {
        button(p, &["search"], Ask::Search(!pages.typing), if word.is_empty() { "Search" } else { word });
        if pages.typing {
            button(p, &["own"], Ask::Erase, "Delete");
            button(p, &["own"], Ask::Search(false), "Done");
        } else {
            button(p, &["own", when(pages.battles, "on")], Ask::Battles, "Battles");
        }
    });
    if pages.typing {
        keys(p);
    }
    // Until a game is under way the log is that of the playthrough before.
    let (shown, more) = if s.c.playing { lines(s) } else { Default::default() };
    if shown.is_empty() {
        let hears = !s.c.playing || s.c.hears() || !s.model().journal.is_empty();
        let searched = s.c.playing && !word.trim().is_empty();
        return p.say("p", &[], unread::lines(hears, searched));
    }
    p.el("div", &["log"], |p| {
        if more {
            button(p, &[], Ask::Earlier, "Earlier");
        }
        let mut last: Option<&JournalLine> = None;
        let mut rest = &shown[..];
        while let Some((first, _)) = rest.first() {
            // A turn to speak goes on until the speaker, the place or the battle changes.
            let same_place = |l: &JournalLine| (l.map, l.battle) == (first.map, first.battle);
            let count = rest.iter().take_while(|(l, _)| same_place(l) && l.speaker == first.speaker).count();
            let (turn, after) = rest.split_at(count);
            if !last.is_some_and(same_place) {
                let place = first.battle.map_or_else(|| s.map_label(first.map), battle_name);
                p.say("div", &["place gold"], &place);
            }
            p.el("div", &["turn", when(first.speaker.is_none(), "told")], |p| {
                if let Some(speaker) = first.speaker {
                    s.art(p, Art::Portrait(speaker), 17.0);
                }
                p.el("div", &[], |p| {
                    if let Some(speaker) = first.speaker {
                        p.say("div", &["gold"], &s.speaker(speaker));
                    }
                    turn.iter().for_each(|(_, text)| marked(p, text, word));
                });
            });
            last = Some(first);
            rest = after;
        }
    });
}
