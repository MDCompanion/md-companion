// SPDX-License-Identifier: GPL-3.0-only
//! The marks on the level and the words that say what they are.

use crate::view::Place;
use mdpages::map::{At, Map, Point};
use mdpages::sheet::{letters, width};
use mdpages::ui::{Colour, Pen, SMALL_HIGH};
use mdpages::Room;
use shared::marks::{self, Look, Shape};

pub const STYLE: &str = "
.jp2 { display: flex; flex-direction: column; height: 100%; font-size: calc(var(--mm) * 5.2); line-height: 1.15; color: #fff; }
.jp2.beside { flex-direction: row; }
.jp2-room { flex: 1; min-height: 0; min-width: 0; }
.jp2-map { width: 100%; height: 100%; }
.jp2-wait { padding: 1em; }
.jp2-words { flex: none; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; padding: calc(var(--mm) * 1) 0.4em; }
.jp2-row { display: flex; align-items: center; justify-content: space-between; gap: 0.6em; }
.jp2-row.pickups { flex-wrap: wrap; row-gap: 0.2em; }
.jp2-line { display: flex; align-items: center; gap: 0.5em; padding-top: 0.2em; }
.jp2-mark { box-sizing: border-box; min-width: 1.45em; height: 1.45em; line-height: 1.45em; border-radius: 1em; text-align: center; font-weight: bold; color: #000; }
.jp2-name { flex: 1; }
.jp2-is { font-weight: bold; }
.jp2-open { font-weight: bold; color: #5dff8a; }
.jp2-mark.on { background: #5dff8a; }
.jp2-mark.out { background: #ffe25b; }
.jp2-mark.side { background: #7cc8ff; }
.jp2-mark.again { background: #ff9a7a; }
.jp2-mark.penguin { background: #fff; }
.jp2-mark.done { background: #8f8f9c; }
.jp2-mark.open { background: #5dff8a; }
.jp2-mark.shut { background: #d8413a; color: #fff; }
.jp2-mark.guard { background: #fff; }
.jp2-button { min-height: calc(var(--mm) * 12); padding: 0 0.8em; font-weight: bold; color: #fff; background: #7a1f1a; border: 2px solid #ffb9a8; border-radius: 0.4em; }
.jp2-button.on { background: #1c4a2c; border-color: #5dff8a; }
.jp2-button.energy { background: #103e4e; border-color: #60ffff; color: #60ffff; }
";

pub const LOOK: &str = "
.look .jp2, .look .jp2-map { font-family: game; color: var(--gs-text); font-size: var(--gs-body); }
.look .jp2-wait { font-size: var(--gs-head); }
.look .jp2-line, .look .jp2-line * { font-size: var(--gs-small); }
.look .jp2-doors { display: flex; flex-wrap: wrap; }
.look .jp2-doors .jp2-line { width: 50%; }
.look .jp2.beside .jp2-words { width: 45%; }
.look .jp2.beside .jp2-doors .jp2-line { width: 100%; }
.look .jp2-row { flex-wrap: wrap; row-gap: 0.2em; }
.look .jp2.beside .jp2-button { font-size: var(--gs-small); }
.look .jp2-button { font-family: game; border-radius: 0; }
.look .jp2-button:not(.on):not(.energy) { background: var(--gs-back); color: var(--gs-text); border-color: var(--gs-ice); }
.themed .pp-nav .pp-name, .themed .pp-list button, .themed .pp-list button.on { frame: none; border: 2px solid var(--gs-shadow); }
.themed .pp-list button.on { border-color: var(--gs-ice); color: var(--gs-ice); }
";

/// How far a sign stands over its place, in its own halves.
const PIN: f32 = 1.9;
const BLACK: Colour = [0, 0, 0, 0xff];
const WHITE: Colour = [0xff, 0xff, 0xff, 0xff];
const PLAYER: Colour = [0xff, 0x4a, 0x3d, 0xff];
const KINDS: [&str; 5] = ["on", "out", "side", "again", "penguin"];

/// The letter on the mark of a way out.
pub fn letter(kind: &str) -> &'static str {
    match kind {
        "on" => "E",
        "out" => "O",
        "side" => "S",
        "again" => "B",
        _ => "",
    }
}

fn colour(kind: &str) -> Colour {
    match kind {
        "on" => [0x5d, 0xff, 0x8a, 0xff],
        "out" => [0xff, 0xe2, 0x5b, 0xff],
        "side" => [0x7c, 0xc8, 0xff, 0xff],
        "again" => [0xff, 0x9a, 0x7a, 0xff],
        _ => WHITE,
    }
}

/// The key under the map: a line for each kind of mark on it.
pub fn key(at: &Place) -> Vec<(&'static str, String)> {
    let line = |kind: &'static str| {
        let these = at.spots.iter().filter(|s| s.kind == kind);
        these.clone().next()?;
        let words = match kind {
            _ if at.level == 0 => "Hidden door",
            "on" => "Exit to the next level",
            "out" => "Exit to the outside",
            "side" => "Side room",
            "again" => "Takes you back",
            _ => "Penguin: touch it to free it",
        };
        let waits = if these.clone().all(|s| s.waits) { ", once every penguin is free" } else { "" };
        Some((kind, format!("{words}{waits}")))
    };
    KINDS.iter().filter_map(|&kind| line(kind)).collect()
}

/// The line that always stands under the map of a level.
pub fn count(at: &Place) -> String {
    match at.penguins {
        1 => "1 penguin to free".into(),
        // A guardian's room has no exit of its own.
        0 if at.spots.iter().any(|s| s.kind == "on" || s.kind == "out") => "The exit is open".into(),
        0 => String::new(),
        n => format!("{n} penguins to free"),
    }
}

pub fn marks(pen: &mut Pen, on: &At, room: Room, at: &Place, show: bool, energy: &[Point], map: &Map) {
    let k = letters(room.unit);
    let letter_high = room.unit * 5.2;
    let r = letter_high * 0.72;
    let (ratio, height) = (room.ratio, pen.height);
    // Both alphabets have a seven-pixel capital. Measure in the one being worn, leaving
    // off the game's last pixel of tracking so each sign sits in the centre of its disc.
    let measure = |pen: &mut Pen, words: &str, dot: i32| match room.look {
        Some(face) => pen.width_of(words, face.em() * dot as f32) - dot as f32,
        None => width(words, dot) as f32,
    };
    let write = |pen: &mut Pen, words: &str, x: f32, y: f32, dot: i32, ink: Colour| {
        if let Some(face) = room.look {
            pen.text(words, x, y + (SMALL_HIGH * dot) as f32, face.em() * dot as f32, ink);
        } else {
            pen.small(words, x, y, dot as f32, ink);
        }
    };
    // Only the overview folds. Label the joins in the gaps left by the map itself.
    let rows = on.parts([0.0, 0.0, map.land.width() as f32, map.land.height() as f32]);
    for (i, pair) in rows.windows(2).enumerate() {
        let [left, top, wide, high] = pair[0];
        let gap = pair[1][1] - (top + high);
        let dot = k.min((gap / (SMALL_HIGH + 2) as f32) as i32);
        if dot * 2 < k {
            continue;
        }
        let words = format!("Row {} starts on the left", i + 2);
        let w = measure(pen, &words, dot);
        let h = (SMALL_HIGH * dot) as f32;
        let (cx, cy) = (left + wide / 2.0, top + high + gap / 2.0);
        // A door or an exit sign on its post can reach into the gap.
        let overlaps = |x: i32, y: i32, post: bool| {
            let [x, y] = on.to([x as f32, y as f32]);
            let pad = r + ratio;
            (x - cx).abs() < w / 2.0 + pad && (y - cy).abs() < h / 2.0 + pad + if post { r * PIN } else { 0.0 }
        };
        if w + 2.0 * ratio > wide || at.doors.iter().any(|d| overlaps(d.x, d.y, false))
            || show && at.spots.iter().any(|s| overlaps(s.x, s.y, s.kind != "penguin" && at.level != 0)) {
            continue;
        }
        write(pen, &words, (cx - w / 2.0).round(), (cy - h / 2.0).round(), dot, room.look.map_or(WHITE, |face| face.text));
    }
    // Keep the outlined plus inside its own piece, clear of the row labels.
    // Penguins, exit signs and the player ring take precedence over it.
    let across = rows.iter().fold(1.3 * r, |d, row| d.min(0.8 * row[2]).min(0.8 * row[3]));
    if across >= 5.0 {
        let look = Look { shape: Shape::Cross, colour: [0x60, 0xff, 0xff, 0xff], size: across };
        for &point in energy {
            marks::mark(pen, look, on.mark(point, across * 0.6), across, false);
        }
    }
    // `up`: the sign stands on a post, so that what is beside the exit stays in sight.
    let mark = |pen: &mut Pen, x: i32, y: i32, words: &str, [fill, ink]: [Colour; 2], up: bool| {
        let [x, mut y] = on.to([x as f32, y as f32]);
        if up {
            let post = r * PIN;
            // At the top of the page it hangs.
            let over = y > post + r && y <= height;
            pen.fill(x - 2.5 * ratio, if over { y - post } else { y }, 5.0 * ratio, post, fill);
            y += if over { -post } else { post };
        }
        pen.circle(x, y, r + 0.75 * ratio, 0.0, BLACK);
        pen.circle(x, y, r - 0.75 * ratio, 0.0, fill);
        let wide = measure(pen, words, k);
        write(pen, words, (x - wide / 2.0).round(), (y - (SMALL_HIGH * k) as f32 / 2.0).round(), k, ink);
    };
    for door in &at.doors {
        mark(pen, door.x, door.y, &door.mark, super::door_colour(door), false);
    }
    for s in at.spots.iter().filter(|_| show) {
        if s.kind == "penguin" {
            let [x, y] = on.to([s.x as f32, s.y as f32]);
            pen.circle(x, y, r * 0.5 + 0.75 * ratio, 0.0, BLACK);
            pen.circle(x, y, r * 0.5 - 0.75 * ratio, 0.0, WHITE);
        } else {
            mark(pen, s.x, s.y, letter(s.kind), [colour(s.kind), BLACK], at.level != 0);
        }
    }
    // Use the same moving target as the row highlight. Keep the whole ring in that row.
    let radius = letter_high * 0.85 + 3.5 * ratio;
    let (target, fit) = if rows.len() > 1 {
        let diameter = rows.iter().fold(2.0 * radius, |d, row| d.min(row[2]).min(row[3]));
        (on.target, diameter / (2.0 * radius))
    } else {
        (map.target, 1.0)
    };
    let Some(player) = target else { return };
    let [x, y] = on.mark(player, radius * fit);
    pen.circle(x, y, radius * fit, 7.0 * ratio * fit, BLACK);
    pen.circle(x, y, (radius - 1.5 * ratio) * fit, 4.0 * ratio * fit, PLAYER);
}
