// SPDX-License-Identifier: GPL-3.0-only
//! The words of the pages and the marks on the map.

use crate::view::{Notes, Place, Spot};
use mdpages::map::At;
use mdpages::sheet::{letters, width};
use mdpages::ui::{Colour, Pen, SMALL_HIGH};
use mdpages::Room;

pub const STYLE: &str = "
.fa { display: flex; flex-direction: column; height: 100%; font-size: calc(var(--mm) * 5.2); line-height: 1.15; color: #fff; }
.fa-wait { padding: 1em; }
.fa-top, .fa-words { flex: none; box-sizing: border-box; padding: calc(var(--mm) * 1) 0.4em; }
.fa-top { background: #1b2350; border-bottom: 2px solid #7f97ff; }
.fa-count { display: flex; align-items: center; gap: 0.15em; font-size: calc(var(--mm) * 7.5); font-weight: bold; }
.fa-note { flex: 1 1 0; min-width: 0; box-sizing: border-box; height: 0.55em; border-radius: 0.1em; border: 0.08em solid #ffe25b; }
.fa-note.won { background: #ffe25b; }
.fa-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0 1em; }
.fa-row.tall { min-height: calc(var(--mm) * 13); }
.fa-want { color: #ffe25b; font-weight: bold; }
.fa-want.enough { color: #5dff8a; }
.fa-room { flex: 1; min-height: 0; min-width: 0; }
.fa-map { width: 100%; height: 100%; }
.fa-button { min-height: calc(var(--mm) * 12); padding: 0 0.8em; font-weight: bold; color: #fff; background: #2a2f7a; border: 2px solid #aab6ff; border-radius: 0.4em; }
.fa-button.on { background: #1c4a2c; border-color: #5dff8a; }
.fa-key { display: flex; flex-wrap: wrap; gap: 0.2em 1em; padding-top: 0.2em; }
.fa-line { display: flex; align-items: center; gap: 0.4em; }
.fa-mark { box-sizing: border-box; min-width: 1.45em; height: 1.45em; line-height: 1.45em; border-radius: 1em; text-align: center; font-weight: bold; color: #000; }
.fa-mark.end { background: #5dff8a; }
.fa-mark.part { background: #ffe25b; }
.fa-mark.bonus { background: #ffb0f0; }
.fa-mark.note { background: #58b4ff; }
.fa-mark.hidden { background: #fff; }
.fa-mark.bringer { background: #ff9a5a; }
.fa.rules { justify-content: space-around; padding: 0 0.5em; box-sizing: border-box; }
.fa-head { font-size: calc(var(--mm) * 5.6); font-weight: bold; color: #ffe25b; }
.fa-text { font-size: calc(var(--mm) * 4.8); line-height: 1.12; }
";
const BLACK: Colour = [0, 0, 0, 0xff];
const PLAYER: Colour = [0xff, 0x4a, 0x3d, 0xff];
/// The mark on what brings a hidden note out, and on the line to it.
const BRINGER: Colour = [0xff, 0x9a, 0x5a, 0xff];
const STONE: Colour = [0xd8, 0xd8, 0xff, 0xff];

const WORLD_NAMES: [&str; 4] = ["Water", "Earth", "Air", "Fire"];
const DIFFICULTIES: [&str; 3] = ["Easy", "Normal", "Hard"];
const NOTE_POINTS: i64 = 20000;

fn number(n: i64) -> String {
    let digits = n.to_string();
    let mut said = String::new();
    for (i, digit) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            said.push(',');
        }
        said.push(digit);
    }
    said
}

fn plural(n: i32, one: &str) -> String {
    format!("{n} {one}{}", if n == 1 { "" } else { "s" })
}

/// What is still wanting for this world. `own` here and below: in the game's letters, which lack some.
pub fn wanting(n: &Notes, own: bool) -> String {
    if n.have >= n.need { if own { "Ready to leave the world" } else { "Ready for the world exit" }.into() } else { format!("{} more points to pass", number(n.to_go)) }
}

pub fn spells(magic: i32) -> String {
    let small = plural(magic, "small spell");
    if magic >= 3 { format!("{small}, or {} big", magic / 3) } else { small }
}

/// Where the player is. In the game's letters, which are wider, in two lines.
pub fn place_name(at: &Place, own: bool) -> String {
    let world = WORLD_NAMES.get(at.world as usize).copied().unwrap_or("");
    if own {
        let world = format!("World {}, {world}", at.world + 1);
        return if at.part >= at.parts {
            format!("{world}\nBonus room")
        } else {
            format!("{world}, {} parts\nYou are in part {}", at.parts, at.part + 1)
        };
    }
    let part = if at.part >= at.parts { "bonus room".into() } else { format!("part {} of {}", at.part + 1, at.parts) };
    format!("World {}, {world}: {part}", at.world + 1)
}

/// The rules the game keeps to itself, each a heading and a sentence or two.
pub fn rules(n: &Notes, own: bool) -> [(String, String); 5] {
    let notes = if n.blue > 1 { format!(", so {} notes", n.blue) } else { String::new() };
    let asks: Vec<String> = WORLD_NAMES.iter().zip(&n.asks).map(|(world, need)| format!("{world} {need}")).collect();
    if own {
        return [
            (
                "A note is 20,000 points".into(),
                format!(
                    "Enemies and items give points. The blue note gives {}, one more dream, 3 hearts and 5 seconds without harm.",
                    number(NOTE_POINTS * i64::from(n.blue))
                ),
            ),
            (
                format!("Notes to pass, {}", DIFFICULTIES[(n.difficulty as usize).min(2)]),
                format!("{}. Only points won since the last world you passed count.", asks.join(", ")),
            ),
            (
                "Notes count as you leave the world".into(),
                "Numbered doors lead to other parts. Without enough notes you replay the world, but your points stay.".into(),
            ),
            (
                "Enemies and items return".into(),
                "Go through a door or lose a dream and all are there again, blue notes too. Your points stay. A continue sets them to 0.".into(),
            ),
            (
                "Spells".into(),
                "The big spell costs 3 magic, hits as hard as 3 small ones and moves at twice the speed. To hit without magic, hold Down as you land on an enemy.".into(),
            ),
        ];
    }
    [
        (
            "A note is 20,000 points".into(),
            format!(
                "Every enemy, star, ball and book helps. The blue note you can pick up is {} points{notes}, one more dream, 3 hearts and 5 seconds without harm.",
                number(NOTE_POINTS * i64::from(n.blue))
            ),
        ),
        (
            format!("Notes to pass, {}", DIFFICULTIES[(n.difficulty as usize).min(2)]),
            format!("{}. Only points won since the last world you passed count.", asks.join(", ")),
        ),
        (
            "Notes count at the world exit".into(),
            "Numbered doors lead to other parts. Too few notes at the exit? You replay the world with your points.".into(),
        ),
        (
            "It all comes back".into(),
            "Go through a door or lose a dream, and everything there is back, blue notes too. Your points stay. A continue sets them to 0.".into(),
        ),
        ("Spells".into(), "Big: 3 magic, hits like 3 small ones, flies twice as fast. Free: fall on an enemy with Down held.".into()),
    ]
}

/// The key under the map: the mark, its letter and what it says, a line for each kind of mark on the map.
pub fn key(at: &Place, own: bool) -> Vec<(&'static str, &'static str, String)> {
    let has = |kind: &str| at.spots.iter().any(|s| s.kind == kind);
    let mut lines = Vec::new();
    let mut add = |shown: bool, kind, mark, text: &str| {
        if shown {
            lines.push((kind, mark, text.to_string()));
        }
    };
    add(has("note"), "note", "N", "Blue note");
    add(has("hidden"), "hidden", "?", "Hidden note");
    let mut hows: Vec<&str> = Vec::new();
    for by in at.spots.iter().filter_map(|s| s.by) {
        let how = match by.how {
            "stand" => "Stand on it",
            "touch" => "Touch it",
            _ => "Beat it",
        };
        if !hows.contains(&how) {
            hows.push(how);
        }
    }
    add(!hows.is_empty(), "bringer", "!", &if own { format!("{} to get the note", hows.join(" or ")) } else { format!("{} for the note", hows.join(" or ")) });
    add(has("part"), "part", "1", "Door to part");
    add(has("bonus"), "bonus", "B", "Bonus room");
    add(has("end"), "end", "E", if own { "Way out" } else { "World exit" });
    lines
}

fn look(s: &Spot) -> (String, Colour) {
    match s.kind {
        "end" => ("E".into(), [0x5d, 0xff, 0x8a, 0xff]),
        "part" => (s.to.to_string(), [0xff, 0xe2, 0x5b, 0xff]),
        "bonus" => ("B".into(), [0xff, 0xb0, 0xf0, 0xff]),
        "note" => ("N".into(), [0x58, 0xb4, 0xff, 0xff]),
        _ => ("?".into(), [0xff, 0xff, 0xff, 0xff]),
    }
}

pub fn marks(pen: &mut Pen, on: &At, room: Room, at: &Place, show: bool, player: [f32; 2]) {
    let k = letters(room.unit);
    let letter_high = room.unit * 5.2;
    let r = letter_high * 0.68;
    let ratio = room.ratio;
    let spot = |x: i32, y: i32| on.to([x as f32, y as f32]);
    for s in at.stones.iter().filter(|s| show || !s.unseen) {
        let [x, y] = spot(s.x, s.y);
        pen.fill(x, y, 40.0 * on.scale[0], (8.0 * on.scale[1]).max(3.0 * ratio), if s.unseen { BRINGER } else { STONE });
    }
    if show {
        // The lines first, so that no mark is crossed.
        for s in &at.spots {
            let Some(by) = s.by else { continue };
            let (from, to) = (spot(by.x + 8, by.y - 8), spot(s.x, s.y));
            // Not from one row of the page to another.
            if (from[0] - to[0]).hypot(from[1] - to[1]) <= 400.0 * on.scale[0] {
                pen.line(from, to, 3.0 * ratio, BRINGER);
            }
        }
        let mut mark = |x: i32, y: i32, words: &str, fill: Colour| {
            let [x, y] = spot(x, y);
            pen.circle(x, y, r + 0.75 * ratio, 0.0, BLACK);
            pen.circle(x, y, r - 0.75 * ratio, 0.0, fill);
            let wide = width(words, k) as f32;
            pen.small(words, (x - wide / 2.0).round(), (y - (SMALL_HIGH * k) as f32 / 2.0).round(), k as f32, BLACK);
        };
        for by in at.spots.iter().filter_map(|s| s.by) {
            mark(by.x + 8, by.y - 8, "!", BRINGER);
        }
        for s in &at.spots {
            let (words, fill) = look(s);
            mark(s.x, s.y, &words, fill);
        }
    }
    // The player: a ring, so that nothing under it is lost.
    let [x, y] = on.to(player);
    let size = letter_high * 0.85;
    pen.circle(x, y, size + 3.5 * ratio, 7.0 * ratio, BLACK);
    pen.circle(x, y, size + 2.0 * ratio, 4.0 * ratio, PLAYER);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::look::LACKS;

    #[test]
    fn in_the_games_letters_the_pages_do_without_those_it_lacks() {
        let mut said = vec![];
        for (have, need) in [(0, 3), (3, 3)] {
            for difficulty in 0..3 {
                let notes = Notes { world: 0, have, need, to_go: 1_234_567_890, blue: 2, difficulty, asks: vec![3, 5, 7, 9] };
                said.push(wanting(&notes, true));
                said.extend(rules(&notes, true).into_iter().flat_map(|(head, text)| [head, text]));
            }
        }
        said.extend([0, 1, 30].map(spells));
        for words in said {
            assert!(!words.contains(|c: char| LACKS.contains(c) || !(c == ' ' || c.is_ascii_alphanumeric() || ".,'".contains(c))), "{words}");
        }
    }
}
