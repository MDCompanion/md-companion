// SPDX-License-Identifier: GPL-3.0-only
//! The Map page: the level in the game's own art, large round Aladdin, or whole and folded into rows, with what still lies
//! in it; what is easily missed, the hidden things and the way out after one tap.

use super::{Ask, Sight, P};
use crate::level::{LevelMap, FIND_IDS};
use mdpages::map::{At, Follow, Folding, Map, Open, Point};
use mdpages::ui::{when, Colour, Pen};
use mdpages::Act;
use shared::facts::Table;

/// Pixels of the level across the page as it opens: under three screens.
const ACROSS: f32 = 860.0;
/// The marks' letters, in layout units.
const LETTER: f32 = 5.0;
/// Seconds until the map goes back to Aladdin.
const HOLD: f64 = 4.0;
const BLACK: Colour = [0, 0, 0, 255];
/// Behind the pictures, as some of them are black.
const GROUND: Colour = [0x46, 0x58, 0x7c, 255];
const CALL: Colour = [0xff, 0xa3, 0x5c, 255];
const WAY: Colour = [0x5d, 0xff, 0x8a, 255];
const HERE: Colour = [255; 4];
const FLAG: Colour = [0xff, 0x6a, 0x5a, 255];

/// What the key says of a find, in the key's order; the plain things need no words.
static IN_KEY: Table<&'static str, &'static str> = Table(&[
    ("flute", "Flute"),
    ("scarab", "Scarab"),
    ("life", "Extra life"),
    ("genie", "Genie: a bonus try"),
    ("abu", "Abu's bonus game"),
    ("carpet", "Carpet: a ride on"),
    ("lamp", "Lamp: clears foes"),
    ("spare", "4, if you have none"),
]);
/// Easily missed: shown only when asked for.
static SECRETS: &[&str] = &["genie", "life", "abu", "flute", "scarab", "lamp", "carpet", "spare"];

/// The find whose picture stands for this one.
pub fn pictured(id: &'static str) -> &'static str {
    if id == "spare" { "apple" } else { id }
}

fn is_secret(id: &str) -> bool {
    SECRETS.contains(&id)
}

fn id_of(find: &[i32]) -> &'static str {
    FIND_IDS[find[2] as usize]
}

/// A sign on the map: what, where in the level, and whether it is not there yet.
struct Sign {
    id: &'static str,
    at: Point,
    hidden: bool,
}

/// Every sign this view shows, what is plain first, so that the others lie over it.
fn signs(m: &LevelMap, secrets: bool) -> Vec<Sign> {
    let at = |place: &[i32]| [place[0] as f32, place[1] as f32];
    let sign = |id, place: &[i32], hidden| Sign { id, at: at(place), hidden };
    let mut all: Vec<Sign> = m.things.chunks(3).map(|f| sign(id_of(f), f, false)).filter(|s| secrets || !is_secret(s.id)).collect();
    if secrets {
        all.extend(m.hidden.chunks(3).map(|f| sign(id_of(f), f, true)));
        all.extend(m.calls.chunks(3).map(|f| sign("call", f, false)));
        all.extend(m.statues.chunks(2).map(|f| sign("statue", f, false)));
        all.extend(m.end.iter().map(|f| sign("end", f, false)));
    }
    all.sort_by_key(|s| match s.id {
        "apple" => 0,
        id if is_secret(id) || id == "end" => 2,
        _ => 1,
    });
    all
}

/// A word on a coloured plate, kept inside the page.
fn word(pen: &mut Pen, [x, y]: Point, words: &str, letter: f32, edge: f32, colour: Colour) {
    let (w, h) = ((0.8 * words.len() as f32).max(1.4) * letter, 1.3 * letter);
    let keep = |at: f32, long: f32, room: f32| (at - long / 2.0).min(room - long).max(0.0);
    let (x, y) = (keep(x, w, pen.width), keep(y, h, pen.height));
    pen.fill(x - edge, y - edge, w + 2.0 * edge, h + 2.0 * edge, BLACK);
    pen.fill(x, y, w, h, colour);
    let long = pen.width_of(words, letter);
    pen.text(words, x + (w - long) / 2.0, y + h / 2.0 + letter * 0.36, letter, BLACK);
}

fn marks(pen: &mut Pen, at: &At, s: &Sight, m: &LevelMap) {
    let ratio = s.room.ratio;
    let scale = at.scale[0];
    let letter = (LETTER * s.room.unit * if scale < 0.7 { 0.75 } else { 1.0 }).round();
    let place = |[x, y]: Point| at.to([x.clamp(0.0, m.width as f32 - 1.0), y.clamp(0.0, m.height as f32 - 1.0)]);
    let far = 60.0 * ratio;
    for sign in signs(m, s.pages.secrets) {
        let [x, y] = place(sign.at);
        if x < -far || y < -far || x > pen.width + far || y > pen.height + far {
            continue;
        }
        let id = sign.id;
        match id {
            "end" => word(pen, [x, y], "END", letter, 2.0 * ratio, WAY),
            "call" => word(pen, [x, y], "?", letter, 2.0 * ratio, CALL),
            "statue" => word(pen, [x, y], "!", letter, 2.0 * ratio, CALL),
            _ => {
                let figure = s.pages.art.figure(pictured(id));
                let Some((figure, picture)) = figure.and_then(|(f, key)| Some((f, s.room.picture(&key)?))) else { continue };
                // As large as in the game, but never too small to know: the big ones shrink more on the whole level.
                let least = if id == "apple" || id == "gem" { 11.0 } else { 22.0 } * ratio;
                let (w, h) = (figure.width as f32, figure.height as f32);
                let k = scale.max((least / w.min(h)).min(1.5 * ratio));
                let (w, h) = (w * k, h * k);
                let (left, top) = ((x - w / 2.0).round(), (y - h / 2.0).round());
                if sign.hidden || is_secret(id) {
                    let edge = 3.0 * ratio;
                    let around = |pen: &mut Pen, by: f32, colour| pen.fill(left - by, top - by, w + 2.0 * by, h + 2.0 * by, colour);
                    around(pen, 2.0 * edge, BLACK);
                    around(pen, 1.5 * edge, if sign.hidden || id == "spare" { CALL } else { WAY });
                    around(pen, 0.5 * edge, GROUND);
                }
                pen.picture(picture, left, top, w, h);
            }
        }
    }
    // Where a lost life starts again: a flag.
    let [x, y] = place(m.again.map(|v| v as f32));
    let (pole, wide, high) = (1.7 * letter, 0.8 * letter, 0.6 * letter);
    let top = y - pole;
    pen.fill(x - 3.0 * ratio, top - 2.0 * ratio, 6.0 * ratio, pole + 2.0 * ratio, BLACK);
    pen.fill(x - 3.0 * ratio, top - 2.0 * ratio, wide + 6.0 * ratio, high + 4.0 * ratio, BLACK);
    pen.fill(x - ratio, top, 2.0 * ratio, pole, HERE);
    pen.fill(x + ratio, top, wide, high, FLAG);
    let Some([x, y]) = at.target.map(|t| at.to(t)) else { return };
    // Round his middle: his place is at his feet.
    let radius = (0.7 * letter).max(30.0 * scale);
    for (colour, thick) in [(BLACK, 9.0 * ratio), (HERE, 4.0 * ratio)] {
        pen.circle(x, y - 22.0 * scale, radius + thick / 2.0, thick, colour);
    }
}

/// The map's key, with only what this level still has.
fn key(p: &mut P, s: &Sight, m: &LevelMap) {
    let mut sign = |sign: &str, words: &str| {
        p.el("span", &["line"], |p| {
            p.say("b", &[], sign);
            p.say("span", &[], words);
        });
    };
    if !m.calls.is_empty() {
        sign("?", "Touch: hidden things appear");
    }
    if !m.statues.is_empty() {
        sign("!", "Hit it: the way opens");
    }
    let there = |id: &str| {
        let has = |list: &[i32]| list.chunks(3).any(|f| id_of(f) == id);
        has(&m.things) || id == "life" && has(&m.hidden)
    };
    for &(id, words) in IN_KEY.0.iter().filter(|(id, _)| there(id)) {
        p.el("span", &["line"], |p| {
            if !s.picture(p, pictured(id), 6.0, 9.0) {
                p.say("b", &[], "");
            }
            p.say("span", &[], words);
        });
    }
}

/// What is left in the level, in words.
fn left(m: &LevelMap) -> String {
    let count = |id: &str| m.things.chunks(3).filter(|f| id_of(f) == id).count();
    let some = |n: usize, one: &str, more: &str| (n > 0).then(|| format!("{n} {}", if n == 1 { one } else { more }));
    let parts = [
        some(count("flute"), "flute", "flutes"),
        some(m.halves as usize, "scarab half", "scarab halves"),
        Some(format!("{} gems", count("gem"))),
        Some(format!("{} apples", count("apple"))),
    ];
    parts.into_iter().flatten().collect::<Vec<_>>().join(", ")
}

pub fn map<'a>(p: &mut P<'a>, s: Sight<'a>) {
    let (Some(m), Some(picture)) = (&s.view.map, s.pages.art.level()) else {
        return p.el("div", &["al"], |p| {
            let (head, note) = match (s.view.on, s.view.ride) {
                (true, true) => (s.view.level, "No map on the straight carpet ride."),
                (true, false) => (s.view.level, "Loading map."),
                _ => ("Not in a level", "Enter a level to see the map."),
            };
            p.say("h3", &[], head);
            p.say("div", &["note"], note);
        });
    };
    let (whole, secrets) = (s.pages.whole, s.pages.secrets);
    p.el("div", &["al al-map"], |p| {
        p.el("div", &["al-top"], |p| {
            p.say("h3", &[], s.view.level);
            p.say("span", &[], &left(m));
        });
        p.grip(&["al-room"], Act::Do(Ask::Map), move |pen| {
            let near = (pen.width / ACROSS).max((pen.height / m.height as f32).min(2.0 * s.room.ratio));
            let (open, fold) = if whole { (Open::Fit, Folding::Always) } else { (Open::At(near), Folding::No) };
            let key = format!("{} {whole}", picture.key);
            let here = [m.x.clamp(0, m.width) as f32, m.y.clamp(0, m.height) as f32];
            let map = Map { follow: Follow::After(HOLD), fold, ..Map::new(&key, &picture.land, Some(here), open) };
            s.pages.view.draw(pen, s.room.now, &map, |pen, at| marks(pen, at, &s, m));
        });
        p.el("div", &["al-taps"], |p| {
            p.button(&["al-tap"], Act::Do(Ask::Whole), |p| p.text(if whole { "Near me" } else { "Whole map" }));
            let words = if secrets { "Hide secrets" } else { "Show secrets" };
            p.button(&["al-tap", when(secrets, "on")], Act::Do(Ask::Secrets), |p| p.text(words));
        });
        // The whole level has all the room there is: the key stands beside the near view.
        if secrets && !whole {
            p.el("div", &["al-key"], |p| key(p, &s, m));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_gem_lies_under_a_secret() {
        let find = |id: &str, x: i32| [x, 0, FIND_IDS.iter().position(|&known| known == id).unwrap() as i32];
        let things = [find("life", 1), find("gem", 2), find("apple", 3)].concat();
        let level = LevelMap { things, ..LevelMap::default() };
        assert_eq!(signs(&level, true).iter().map(|s| s.id).collect::<Vec<_>>(), ["apple", "gem", "life"]);
    }
}
