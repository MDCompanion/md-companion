// SPDX-License-Identifier: GPL-3.0-only
//! The Map page. The sheet is always the game's whole 16 by 16, so the map never changes size as it fills in.

use super::records::{health, notices};
use super::{Ask, Pages, P};
use crate::companion::{BuckViews, MapView};
use crate::guide::ShownNote;
use mdpages::crawl::{How, Look, Party, Sheet, Shown, Square, Way};
use mdpages::ui::when;
use mdpages::{Act, Room};

const SIZE: i32 = 16;
const WAYS: [&str; 4] = ["north", "east", "south", "west"];
const COLOURS: Look = Look {
    paper: [0x07, 0x0a, 0x0e, 255],
    line: [0x1a, 0x26, 0x32, 255],
    walked: [0x3f, 0x61, 0x77, 255],
    seen: [0x22, 0x32, 0x3f, 255],
    layout: [0x18, 0x23, 0x2d, 255],
    wall: [0xee, 0xf3, 0xf7, 255],
    faint_wall: [0x83, 0x95, 0xa3, 255],
    door: [0xf0, 0xb0, 0x4c, 255],
    hidden: [0xc7, 0x9b, 0xf0, 255],
    stairs: [0x7f, 0xd6, 0xa2, 255],
    pin: [0xfc, 0x88, 0x6a, 255],
    party: [0xff, 0xdf, 0x5e, 255],
    letter: [0xff, 0xff, 0xff, 255],
    way: [0xff, 0xdf, 0x5e, 255],
};

/// The letter of each note on the map: those whose square it shows have one. Letters, as a printed guide may number its
/// places in another order.
fn letters(map: &MapView, notes: &[ShownNote]) -> Vec<Option<String>> {
    let mut next = b'A';
    let letter = |n: &ShownNote| {
        let shown = !n.name.is_empty() && map.squares.iter().any(|s| s.x == n.x && s.y == n.y);
        shown.then(|| {
            next += 1;
            char::from(next - 1).to_string()
        })
    };
    notes.iter().map(letter).collect()
}

/// The floor as the shared map takes it. The ways on that the team took stand where another game has its stairs: they
/// are where this floor can be left.
fn sheet_of(map: &MapView, notes: &[ShownNote]) -> Sheet {
    let square = |q: &crate::companion::MapSquare| Square {
        x: q.x,
        y: q.y,
        how: if q.walked { How::Walked } else { How::Layout },
        sides: q.w.as_bytes().try_into().ok(),
    };
    let lettered = notes.iter().zip(letters(map, notes)).filter_map(|(n, letter)| Some(([n.x, n.y], letter?)));
    Sheet {
        w: SIZE,
        h: SIZE,
        squares: map.squares.iter().map(square).collect(),
        party: map.party.map(|p| Party { x: p.x, y: p.y, facing: p.facing }),
        stairs: map.squares.iter().filter(|q| q.to.is_some()).map(|q| [q.x, q.y]).collect(),
        pins: vec![],
        letters: lettered.collect(),
    }
}

/// The way back to the nearest square the team went on from before, and the place it went on to. None where the record
/// has no such square within reach: the square of arrival is not known, so nothing is said of it.
fn way_of<'m>(map: &'m MapView, sheet: &Sheet) -> Option<(Way, &'m str)> {
    let way = sheet.way_back(&sheet.stairs)?;
    let end = way.path.last()?;
    let to = map.squares.iter().find(|q| [q.x, q.y] == *end)?.to.as_deref()?;
    Some((way, to))
}

/// The turn comes first, as the team sees it, for a player with no eye for the compass.
fn way_words(way: &Way, facing: i32, to: &str) -> String {
    let [Some(from), Some(next)] = [0, 1].map(|n| way.path.get(n)) else { return format!("You left for {to} from this square.") };
    let side = match [next[0] - from[0], next[1] - from[1]] {
        [0, -1] => 0,
        [1, 0] => 1,
        [0, 1] => 2,
        _ => 3,
    };
    let turn = ["straight on", "to your right", "behind you", "to your left"][((side + 4 - facing) % 4) as usize];
    let steps = way.steps();
    let doors = match way.doors {
        0 => String::new(),
        1 => " 1 door on it may be locked.".into(),
        n => format!(" {n} doors on it may be locked."),
    };
    let unit = if steps == 1 { "step" } else { "steps" };
    format!("Way back: {turn} ({}), {steps} {unit} to where you left for {to}.{doors}", WAYS[side as usize])
}

pub fn map<'a>(p: &mut P<'a>, pages: &'a Pages, v: &'a BuckViews, room: Room<'a>) {
    if !v.on {
        return p.el("div", &["buck", "map"], |p| {
            p.say("div", &["sub"], "Begin or restore a game.");
            notices(p, "div", v);
        });
    }
    let sheet = v.map.as_ref().map(|map| sheet_of(map, &v.notes));
    let way = v.map.as_ref().zip(sheet.as_ref()).and_then(|(map, sheet)| way_of(map, sheet));
    let wide = room.width >= room.height * 1.15;
    p.el("div", &["buck", "map", when(wide, "wide")], |p| {
        if let (Some(map), Some(sheet)) = (&v.map, &sheet) {
            let turn = if pages.facing { sheet.facing() } else { 0 };
            let shown = sheet.turn(turn);
            // The dots lead where the words say: turned with the sheet.
            let way = way.as_ref().map(|(way, _)| sheet.turn_way(way, turn));
            p.el("div", &["chart"], |p| {
                p.grip(&[], Act::Do(Ask::Map), move |pen| {
                    let (sheet, way, track) = (&shown, way.as_ref(), pages.track);
                    pages.chart.draw(pen, &Shown { key: &map.key, sheet, turn, way, look: &COLOURS, track, whole: false });
                });
            });
        }
        p.el("div", &["side"], |p| side(p, pages, v, sheet.as_ref(), way.as_ref()));
    });
}

fn side<'a>(p: &mut P<'a>, pages: &Pages, v: &'a BuckViews, sheet: Option<&Sheet>, way: Option<&(Way, &str)>) {
    let map = v.map.as_ref();
    p.say("h3", &[], map.map(|m| &*m.title).or(v.elsewhere.as_deref()).unwrap_or("Map"));
    // Where the team stands is the arrow on the sheet; only its absence needs words.
    let absent = match map {
        Some(m) if m.party.is_some() => "",
        Some(_) if v.here.is_none() && v.elsewhere.is_none() => "Your team's place on it shows from its next step.",
        Some(_) => "Your team is not here now.",
        None if v.elsewhere.is_some() => "There is no floor plan out here.",
        None => "The map starts when the team can walk.",
    };
    if !absent.is_empty() {
        p.say("div", &["sub"], absent);
    }
    if let Some((sheet, party)) = sheet.and_then(|s| Some((s, s.party.as_ref()?))) {
        // In words too: with the sheet turned the way the team faces, the arrow always points up.
        p.say("div", &["fact", "on"], &format!("Facing {}.", WAYS[party.facing as usize & 3]));
        p.say("div", &["fact"], &format!("Ahead: {}.", sheet.ahead()));
        let words = way.map_or("No way back on record from here yet.".into(), |(way, to)| way_words(way, party.facing, to));
        p.say("div", &["fact"], &words);
    }
    if let Some((words, class)) = health(&v.team) {
        p.say("div", &["fact", class], &words);
    }
    if let Some(m) = map {
        if m.layer == "full" && !(m.checked && m.party.is_none()) {
            p.say("div", &["sub"], if m.checked { "Full layout shown." } else { "No checked layout for this floor." });
        }
        p.el("div", &["floors"], |p| {
            p.button(&[], Act::Do(Ask::Track), |p| p.text(if pages.track { "Track: On" } else { "Track: Off" }));
            if m.party.is_some() {
                p.button(&[], Act::Do(Ask::Heading), |p| p.text(if pages.facing { "Facing up" } else { "North up" }));
            }
        });
    }
    if v.plans.len() > 1 || (map.is_none() && !v.plans.is_empty()) {
        // The floor before or after the one on show; the last one while none is.
        let at = map.and_then(|m| v.plans.iter().position(|f| f.key == m.key));
        let beside = |step: isize| match at {
            Some(at) => at.checked_add_signed(step).and_then(|n| v.plans.get(n)),
            None => v.plans.last(),
        };
        p.el("div", &["floors"], |p| {
            let button = |p: &mut P, text: &str, ask: Option<Ask>| match ask {
                Some(ask) => p.button(&[], Act::Do(ask), |p| p.text(text)),
                None => p.el("button", &["off"], |p| p.text(text)),
            };
            let floor = |step| beside(step).map(|f| Ask::Floor(Some(f.key.clone())));
            button(p, "‹", floor(-1));
            button(p, "›", floor(1));
            button(p, "Here", map.filter(|m| m.party.is_none()).map(|_| Ask::Floor(None)));
        });
    }
    if let Some(m) = map.filter(|_| v.note_level != "off") {
        let empty = match v.note_level {
            "seen" => "No notes for the places reached here.",
            "hints" => "No hints for this floor.",
            _ => "No notes for this floor.",
        };
        if v.notes.is_empty() {
            p.say("div", &["sub"], empty);
        } else {
            p.el("div", &["list"], |p| {
                for (n, letter) in v.notes.iter().zip(letters(m, &v.notes)) {
                    let letter = letter.map_or(String::new(), |l| format!("{l}. "));
                    let name = if n.name.is_empty() { "Hint. ".into() } else { format!("{letter}{}. ", n.name) };
                    p.el("div", &[], |p| {
                        p.say("b", &[], &name);
                        p.text(n.text);
                    });
                }
            });
        }
    }
    let key = sheet.map_or(String::new(), |s| s.key(way.map(|w| &w.0), "where you left for another place"));
    if !key.is_empty() {
        p.say("div", &["sub"], &key);
    }
    notices(p, "div", v);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_way_back_says_where_to_turn() {
        let way = Way { path: vec![[5, 5], [5, 6], [6, 6]], doors: 1 };
        let words = "Way back: behind you (south), 2 steps to where you left for Deck 1. 1 door on it may be locked.";
        assert_eq!(way_words(&way, 0, "Deck 1"), words);
        assert!(way_words(&way, 3, "Deck 1").starts_with("Way back: to your left (south)"));
        let here = Way { path: vec![[5, 5]], doors: 0 };
        assert_eq!(way_words(&here, 0, "Deck 1"), "You left for Deck 1 from this square.");
    }
}
