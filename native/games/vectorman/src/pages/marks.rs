// SPDX-License-Identifier: GPL-3.0-only
//! What is drawn over the map, and the buttons and key under it.

use super::draw::*;
use crate::facts::DAY_NAMES;
use crate::status::{Asked, Seen, Status};
use mdpages::map::At;
use mdpages::sheet::Sheet;
use mdpages::ui::SMALL_HIGH;

fn set_colour(kind: &str) -> u32 {
    match kind {
        "weapon" => GOLD,
        "form" => GREEN,
        "body" => RED,
        "points" => CYAN,
        _ => 0xffffff,
    }
}

/// The colour of a way, what stands by it on the map and its word in the key.
fn way_look(kind: &str) -> (u32, &'static str, &'static str) {
    match kind {
        "out" => (GOLD, "Way out", "Out"),
        "through" => (0xff9af0, "Walk through", "Through"),
        "drill" => (GREEN, "Drill", "Morph"),
        "buggy" => (GREEN, "Buggy", "Morph"),
        "rocket" => (GREEN, "Rocket", "Morph"),
        _ => (GREEN, "Bomb", "Morph"),
    }
}

/// Left, top, width and height, in screen pixels.
type Area = [f32; 4];

fn fill(s: &mut Sheet, at: Area, rgb: u32) {
    s.fill(at.map(|side| side.round() as i32), rgb);
}

fn frame(s: &mut Sheet, [x, y, w, h]: Area, thick: f32, rgb: u32) {
    for side in [[x, y, w, thick], [x, y + h - thick, w, thick], [x, y, thick, h], [x + w - thick, y, thick, h]] {
        fill(s, side, rgb);
    }
}

/// The marks over the map; `k` the letters' size.
pub fn marks(s: &mut Sheet, at: &At, seen: &Seen, k: i32) {
    let scale = at.scale[0];
    let near = scale > 0.8;
    let kf = k as f32;
    for floor in &seen.floors {
        // A long floor can continue on the next row of the folded map.
        for [x, y, w, h] in at.parts([floor.x as f32, floor.y as f32, floor.w as f32, 4.0]) {
            let h = h.max(2.0);
            if !floor.one_way {
                fill(s, [x, y, w, h], STEEL);
                continue;
            }
            // Leave a gap between dashes, with a dash at each end of the platform.
            let count = (w / (24.0 * scale).clamp(10.0, 36.0)).round().max(1.0) as i32;
            let gap = w / (3 * count - 1) as f32;
            for i in 0..count {
                fill(s, [x + (3 * i) as f32 * gap, y, 2.0 * gap, h], CYAN);
            }
        }
    }
    for &[x, y] in &seen.photons {
        let [x, y] = at.to([x as f32, y as f32]);
        let r = (3.0 * scale).round().max(2.0);
        fill(s, [x - r - 1.0, y - r - 1.0, 2.0 * r + 2.0, 2.0 * r + 2.0], 0);
        fill(s, [x - r, y - r, 2.0 * r, 2.0 * r], CYAN);
    }
    let mut taken: Vec<Area> = Vec::new();
    // A word on black by a mark, moved up past the words already there.
    let mut tag = |s: &mut Sheet, text: &str, x: f32, y: f32, rgb: u32| {
        let (w, h) = ((s.width(text, k) + 4 * k) as f32, (SMALL_HIGH * k + 3 * k) as f32);
        let mut b = [(x - w / 2.0).round(), (y - h).round(), w, h];
        while taken.iter().any(|t| b[0] < t[0] + t[2] && t[0] < b[0] + b[2] && b[1] < t[1] + t[3] && t[1] < b[1] + b[3]) {
            b[1] -= h + 2.0;
        }
        taken.push(b);
        fill(s, b, 0);
        s.text(text, (b[0] + 2.0 * kf) as i32, (b[1] + (1.5 * kf).round()) as i32, k, rgb);
    };
    for way in &seen.ways {
        let (rgb, word, _) = way_look(way.kind);
        let a = at.to([way.x as f32, way.y as f32]);
        let b = at.to([(way.x + way.w) as f32, (way.y + way.h) as f32]);
        let least = 4.0 * kf;
        let area = [
            a[0].min((a[0] + b[0] - least) / 2.0).round(),
            a[1].min((a[1] + b[1] - least) / 2.0).round(),
            (b[0] - a[0]).max(least).round(),
            (b[1] - a[1]).max(least).round(),
        ];
        frame(s, [area[0] - 2.0, area[1] - 2.0, area[2] + 4.0, area[3] + 4.0], kf + 3.0, 0);
        frame(s, area, kf, rgb);
        if near {
            tag(s, word, area[0] + area[2] / 2.0, area[1] - 3.0, rgb);
        }
    }
    for set in &seen.sets {
        let [x, y] = at.to([set.x as f32, set.y as f32]);
        let rgb = set_colour(set.kind);
        let r = if near { 2.2 * kf } else { 1.7 * kf };
        fill(s, [x - r - 2.0, y - r - 2.0, 2.0 * r + 4.0, 2.0 * r + 4.0], 0);
        fill(s, [x - r, y - r, 2.0 * r, 2.0 * r], rgb);
        if near {
            tag(s, &set.tag, x, y - r - 3.0, rgb);
        }
    }
    // Vectorman: a ring of four corners, so that he and what is under him stay in sight.
    let Some(me) = seen.me else { return };
    let [px, py] = at.to([me.x as f32, me.y as f32]);
    let r = (5.5 * kf).max(26.0 * scale);
    for (thick, rgb) in [(kf + 4.0, 0), (kf, 0x39ff14)] {
        let o = (kf + 4.0 - thick) / 2.0;
        for sx in [-1.0, 1.0] {
            for sy in [-1.0, 1.0] {
                let (x, y) = (px + sx * (r - o), py + sy * (r - o));
                let arm = r * 0.7 - o;
                fill(s, [if sx < 0.0 { x } else { x - arm }, if sy < 0.0 { y } else { y - thick }, arm, thick], rgb);
                fill(s, [if sx < 0.0 { x } else { x - thick }, if sy < 0.0 { y } else { y - arm }, thick, arm], rgb);
            }
        }
    }
}

/// The buttons under the map and one line that says what the marks are.
pub fn under(p: &mut Draw, s: &Status, seen: &Seen, asked: Asked) {
    let pad = p.mm(1.2);
    let w = p.s.w - 2 * pad;
    let high = p.mm(BUTTON);
    let whole = if asked.whole { "Near me" } else { "Whole map" };
    p.row([pad, 0, w, high], &[("TV sets", asked.sets), ("Ways", asked.ways), ("Photons", asked.photons), (whole, false)]);
    let y = high + p.mm(1.3);
    // What a mark is called, its colour, and whether it is drawn as a frame.
    let mut key: Vec<(&str, u32, bool)> = Vec::new();
    if asked.sets && asked.whole {
        let sets = [("Weapon", GOLD), ("Morph", GREEN), ("Energy", RED), ("Points", CYAN), ("Restart", 0xffffff)];
        key.extend(sets.map(|(name, rgb)| (name, rgb, false)));
    }
    if asked.ways {
        if seen.ways.is_empty() {
            key.push(("No ways to show", WHITE, false));
        }
        // The names stand on the map itself when it is near.
        for way in seen.ways.iter().filter(|_| asked.whole) {
            let (rgb, _, name) = way_look(way.kind);
            if !key.iter().any(|&(other, ..)| other == name) {
                key.push((name, rgb, true));
            }
        }
    }
    if key.is_empty() {
        let day = format!("Day {}", s.day + 1);
        let left = if s.photons_of != 0 { format!("Photons {} of {}", s.photons, s.photons_of) } else { day };
        let name = DAY_NAMES[s.day as usize].to_string();
        let right = if s.sets_of != 0 { format!("TV sets {} of {}", s.sets, s.sets_of) } else { name };
        p.words(&left, pad, y, WHITE, w / 2, 0.0);
        p.words(&right, pad + w, y, WHITE, w / 2, 1.0);
        return;
    }
    let unit = p.mm(1.0);
    let all = |p: &Draw, k: i32| key.iter().map(|&(name, ..)| p.s.width(name, k) + (SMALL_HIGH + 2) * k + unit).sum::<i32>();
    let mut k = p.word;
    while k > 1 && all(p, k) > w + unit {
        k -= 1;
    }
    let mut x = pad + ((w + unit - all(p, k)) / 2).max(0);
    for &(name, rgb, framed) in &key {
        let mark = [x, y, SMALL_HIGH * k, SMALL_HIGH * k];
        if framed {
            p.s.frame(mark, k, rgb);
        } else {
            p.s.fill(mark, rgb);
        }
        p.s.text(name, x + (SMALL_HIGH + 2) * k, y, k, WHITE);
        x += p.s.width(name, k) + (SMALL_HIGH + 2) * k + unit;
    }
}
