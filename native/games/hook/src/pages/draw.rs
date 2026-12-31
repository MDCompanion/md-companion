// SPDX-License-Identifier: GPL-3.0-only
//! The words and signs beside the map, and the frame round what flying still reaches.

use crate::view::{Flight, Place, Spot};
use mdpages::map::At;
use mdpages::sheet::{letters, Sheet};
use mdpages::ui::{Colour, Pen, SMALL_HIGH};
use mdpages::Room;

pub const STYLE: &str = "
.hk { display: flex; flex-direction: column; height: 100%; font-size: calc(var(--mm) * 5.2); line-height: 1.15; color: #fff; }
.hk-room { flex: 1; min-height: 0; min-width: 0; }
.hk-map { width: 100%; height: 100%; }
.hk-wait { padding: 1em; }
.hk-words { flex: none; box-sizing: border-box; padding: calc(var(--mm) * 1) 0.4em; }
.hk-row { display: flex; align-items: center; justify-content: space-between; gap: 0.6em; min-height: calc(var(--mm) * 13); }
.hk-button { min-height: calc(var(--mm) * 12); padding: 0 0.6em; font-weight: bold; color: #fff; background: #7a1f1a; border: 2px solid #ffb9a8; border-radius: 0.4em; }
.hk-button.on { background: #1c4a2c; border-color: #5dff8a; }
.hk-fly { flex: 1; display: flex; align-items: center; gap: 0.4em; font-weight: bold; white-space: nowrap; }
.hk-bar { flex: 1; height: 0.8em; border: 2px solid #fff; border-radius: 0.3em; overflow: hidden; }
.hk-left { min-width: 3.2em; text-align: right; }
.hk-key { display: grid; grid-template-columns: auto 1fr auto 1fr auto 1fr auto 1fr; align-items: center; gap: 0.2em 0.35em; white-space: nowrap; padding-top: 0.2em; }
.hk-mark { box-sizing: border-box; min-width: 1.35em; height: 1.35em; line-height: 1.35em; border-radius: 1em; text-align: center; font-weight: bold; color: #000; }
.hk-mark.end { background: #5dff8a; }
.hk-mark.door { background: #ffe25b; }
.hk-mark.bell { background: #7cc8ff; }
.hk-mark.power { background: #ff9a7a; }
.hk-mark.plain { background: #fff; }
";
/// With the game's look: its letters and colours, and room for their width.
pub const LOOK: &str = "
.look .hk { font-size: var(--gs-body); color: var(--gs-text); }
.look .hk-title { color: var(--gs-name); }
.look .hk-row { flex-wrap: wrap; }
.look .hk-fly { min-width: calc(var(--mm) * 40); }
.look .hk-bar { border-color: var(--gs-text); border-radius: 0; }
.look .hk-button { color: var(--gs-text); background: var(--gs-back); border-color: var(--gs-text); border-radius: 0; }
.look .hk-button.on { color: var(--gs-light); border-color: var(--gs-light); }
.look .hk-key { grid-template-columns: auto 1fr auto 1fr auto 1fr; white-space: normal; }
";
/// How far a sign stands over its place, in its own halves.
const PIN: f32 = 1.7;
/// What flying still reaches, and the same seen through.
pub const REACH: Colour = [0x7c, 0xc8, 0xff, 0xff];
const WITHIN: Colour = [0x7c, 0xc8, 0xff, 0x38];
const BLACK: Colour = [0, 0, 0, 0xff];
const PLAYER: Colour = [0xff, 0x4a, 0x3d, 0xff];
/// Every kind of sign: its letter, its look and words short enough for four in a row. A door has the letter of its part.
const KINDS: [(&str, &str, &str, &str); 10] = [
    ("end", "E", "end", "Level end"),
    ("door", "", "door", "Door to"),
    ("bell", "T", "bell", "Fills FLY"),
    ("power", "P", "power", "1 power"),
    ("allPower", "A", "power", "All power"),
    ("morePower", "M", "power", "Max power"),
    ("sword", "S", "plain", "Long sword"),
    ("life", "1", "plain", "1 life"),
    ("lives", "3", "plain", "3 lives"),
    ("points", "N", "plain", "Points"),
];

fn colour(look: &str) -> Colour {
    match look {
        "end" => [0x5d, 0xff, 0x8a, 0xff],
        "door" => [0xff, 0xe2, 0x5b, 0xff],
        "bell" => REACH,
        "power" => [0xff, 0x9a, 0x7a, 0xff],
        _ => [0xff, 0xff, 0xff, 0xff],
    }
}

/// The letter and look of a sign.
fn sign(s: &Spot) -> (&str, &'static str) {
    let (_, letter, look, _) = KINDS.into_iter().find(|k| k.0 == s.kind).unwrap_or(KINDS[9]);
    (if s.to.is_empty() { letter } else { &s.to }, look)
}

/// The key under the map: a letter, its look and its words for each kind of sign on it, and for the doors one of them.
pub fn key(at: &Place) -> Vec<(String, &'static str, String)> {
    let line = |(kind, _, _, words): (&str, &str, &str, &str)| {
        let first = at.spots.iter().find(|s| s.kind == kind)?;
        let (letter, look) = sign(first);
        let words = if first.to.is_empty() { words.to_string() } else { format!("{words} {}", first.to) };
        Some((letter.to_string(), look, words))
    };
    KINDS.into_iter().filter_map(line).collect()
}

/// Where the player is.
pub fn title(at: &Place) -> String {
    if at.part.is_empty() { format!("Level {} of {}", at.level, crate::level::LEVELS) } else { format!("Level {}, part {}", at.level, at.part) }
}

/// The flying time left: the game counts 60 frames a second.
pub fn seconds(at: &Place) -> String {
    match at.frames {
        0 => "empty".into(),
        1..=5 => "<0.1 s".into(),
        frames => format!("{:.1} s", f64::from(frames) / 60.0),
    }
}

/// Keep the map the same size through take-off and landing.
pub fn flying(at: &Place, show: bool) -> &'static str {
    if let Some([x, y]) = at.refill_mark().filter(|_| show) {
        // Describe the game world, even when the nearest T is on another row of the map.
        let dx = x - at.x;
        let dy = y - at.y;
        return match (dx, dy) {
            (..=-16, ..=-16) => "Tinker Bell is above and to your left",
            (16.., ..=-16) => "Tinker Bell is above and to your right",
            (..=-16, 16..) => "Tinker Bell is below and to your left",
            (16.., 16..) => "Tinker Bell is below and to your right",
            (..=-16, _) => "Tinker Bell is to your left",
            (16.., _) => "Tinker Bell is to your right",
            (_, ..=-16) => "Tinker Bell is above you",
            (_, 16..) => "Tinker Bell is below you",
            _ => "Tinker Bell is beside you",
        };
    }
    match at.flight {
        Flight::Empty => "Stand by Tinker Bell to fill FLY",
        Flight::Stored => "Flight time in reserve",
        Flight::Ready => "Ready · Blue shows max range with Run",
        Flight::Flying => "Flying · Blue shows max range with Run",
    }
}

pub fn marks(pen: &mut Pen, on: &At, room: Room, at: &Place, show: bool, player: [f32; 2]) {
    let k = letters(room.unit);
    let letter_high = room.unit * 5.2;
    let r = letter_high * 0.72;
    let ratio = room.ratio;
    if matches!(at.flight, Flight::Ready | Flight::Flying) {
        let reach = [at.x - at.across, at.y - at.down, at.across * 2, at.down * 2];
        for [x, y, w, h] in on.parts(reach.map(|v| v as f32)) {
            pen.fill(x, y, w, h, WITHIN);
            pen.edge(x, y, w, h, 3.0 * ratio, REACH);
        }
    }
    let height = pen.height;
    let refill = at.refill_mark();
    for s in at.spots.iter().filter(|_| show) {
        let (letter, look) = sign(s);
        let fill = colour(look);
        let [x, y] = on.to([s.x as f32, s.y as f32]);
        // The sign stands on a post, so that what it means stays in sight; at the top of the page it hangs.
        let post = r * PIN;
        let over = y > r * (PIN + 1.0) && y <= height;
        pen.fill(x - 2.5 * ratio, if over { y - post } else { y }, 5.0 * ratio, post, fill);
        let y = if over { y - post } else { y + post };
        if s.kind == "bell" && refill == Some([s.x, s.y]) {
            pen.circle(x, y, r + 4.0 * ratio, 7.0 * ratio, BLACK);
            pen.circle(x, y, r + 4.0 * ratio, 4.0 * ratio, [255; 4]);
        }
        pen.circle(x, y, r + 0.75 * ratio, 0.0, BLACK);
        pen.circle(x, y, r - 0.75 * ratio, 0.0, fill);
        let mut sheet = Sheet::dressed_over(pen, room.look);
        let wide = sheet.width(letter, k) as f32;
        sheet.text(letter, (x - wide / 2.0).round() as i32, (y - (SMALL_HIGH * k) as f32 / 2.0).round() as i32, k, 0x000000);
    }
    // The player: a ring, so that nothing under it is lost.
    let [x, y] = on.to(player);
    let size = letter_high * 0.85;
    pen.circle(x, y, size + 3.5 * ratio, 7.0 * ratio, BLACK);
    pen.circle(x, y, size + 2.0 * ratio, 4.0 * ratio, PLAYER);
}
