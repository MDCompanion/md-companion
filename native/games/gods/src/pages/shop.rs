// SPDX-License-Identifier: GPL-3.0-only
//! The shop's goods with what each does, what the hero carries, and one thing before and after.

use super::{picture_name, Ask, Pages, P};
use crate::status::Seen;
use crate::shop::Shop;
use mdpages::compare::{draw, Scales};
use mdpages::ui::when;
use mdpages::{Act, Game, Room};

/// Room for one thing in the shop's list, for a line under it and for a letter of that line, in layout units.
const OFFER: f32 = 11.2;
const UNDER: f32 = 6.0;
const LETTER: f32 = 3.5;
/// The box of a thing's picture, in layout units.
const PICTURE: f32 = 9.0;

/// Under the list: the gold and the weapons in hand, and what the shop does not show, in as many lines as there is room
/// for.
fn under(shelf: &Shop, gold: u32, lines: usize, letters: usize) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let say = |out: &mut Vec<String>, head: String, all: Vec<String>| {
        if all.is_empty() || out.len() >= lines {
            return;
        }
        let mut text = vec![head];
        let last = all.len() - 1;
        for (i, one) in all.into_iter().enumerate() {
            let next = if i < last { format!("{one},") } else { one };
            let line = text.last_mut().filter(|line| line.chars().count() + 1 + next.chars().count() <= letters);
            match line {
                Some(line) => *line = format!("{line} {next}"),
                None => text.push(next),
            }
        }
        let room = lines - out.len();
        let more = text.len() > room;
        out.extend(text.into_iter().take(room));
        if let Some(end) = out.last_mut().filter(|_| more) {
            let short: String = end.chars().take(letters.saturating_sub(9)).collect();
            let whole = short.rfind(',').map_or(short.as_str(), |at| &short[..at]);
            *end = format!("{whole} and more");
        }
    };
    if shelf.hands.is_empty() {
        if lines > 0 {
            out.push(format!("Gold {gold}"));
        }
    } else {
        say(&mut out, format!("Gold {gold}, you have:"), shelf.hands.clone());
    }
    let dear = shelf.dear.iter().map(|d| format!("{} {}", d.name, d.price)).collect();
    say(&mut out, "Too dear, so not shown:".to_string(), dear);
    say(&mut out, "No room to show:".to_string(), shelf.crowded.clone());
    out
}

/// What one thing of a list shows.
struct Line<'a> {
    id: i32,
    name: &'a str,
    price: Option<i32>,
    does: &'a str,
}

impl Pages {
    fn thing<'a>(&'a self, p: &mut P<'a>, v: &Seen, line: Line, room: Room<'a>) {
        let picture = self.look.as_ref().zip(v.art.get(&line.id)).and_then(|(look, art)| {
            let dot = PICTURE * room.unit / art.width.max(art.height) as f32 / 8.0;
            let size = [art.width, art.height].map(|n| (n * 8) as f32 * dot);
            Some((room.picture(&picture_name(line.id, look))?, size))
        });
        p.el("span", &["art"], |p| {
            if let Some((id, [width, height])) = picture {
                p.picture(&[], id, width, height);
            }
        });
        p.el("span", &["says"], |p| {
            p.el("span", &["line"], |p| {
                p.say("span", &[], line.name);
                if let Some(price) = line.price {
                    p.say("span", &["end"], &price.to_string());
                }
            });
            p.say("span", &["does"], line.does);
        });
    }

    pub(super) fn shelf<'a>(&'a self, p: &mut P<'a>, v: &'a Seen, room: Room<'a>) {
        p.el("div", &["gods", "shop"], |p| {
            let Some(shelf) = &v.shelf else {
                if v.bag.is_empty() {
                    let words = if v.level > 0 {
                        "You carry nothing yet. In a shop its goods stand here."
                    } else {
                        "Start a level to see this."
                    };
                    return p.say("div", &[], words);
                }
                p.say("strong", &[], "You carry");
                for held in &v.bag {
                    let line = Line { id: held.id, name: &held.name, price: None, does: &held.does };
                    p.el("div", &["thing"], |p| self.thing(p, v, line, room));
                }
                return;
            };
            let rows = shelf.offers.len().div_ceil(2);
            p.el("div", &["shelf"], |p| {
                for column in shelf.offers.chunks(rows.max(1)) {
                    p.el("div", &["column"], |p| {
                        for o in column {
                            let name = o.name.strip_prefix("throwing ").unwrap_or(&o.name);
                            let line = Line { id: o.id, name, price: Some(o.price), does: &o.does };
                            let names = ["thing", when(o.on, "on"), when(o.good, "better")];
                            p.button(&names, Act::Do(Ask::Look(o.id)), |p| self.thing(p, v, line, room));
                        }
                    });
                }
            });
            let lines = ((room.height / room.unit - rows as f32 * OFFER) / UNDER).max(0.0) as usize;
            let letters = (room.units() / LETTER) as usize;
            for text in under(shelf, v.gold, lines, letters) {
                p.say("div", &[], &text);
            }
        });
    }

    pub(super) fn before<'a>(&'a self, p: &mut P<'a>, v: &'a Seen, room: Room<'a>) {
        let Some(shown) = &v.compare else {
            return p.say("div", &["gods"], "Visit a shop to compare items before buying.");
        };
        let table = shown.table.table();
        let back = room.look.map_or([0x10, 0x13, 0x1a, 255], |l| l.back);
        let [body, head] = Self::STYLE.letters;
        let scales = Scales::of(room.unit, body, head);
        p.el("div", &["gods"], |p| p.drawing(&["table"], move |pen| draw(&table, scales, pen, back, None, 0.8)));
    }
}
