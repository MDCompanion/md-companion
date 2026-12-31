// SPDX-License-Identifier: GPL-3.0-only
//! The page Map: the level, Kid as an arrow, and once asked the signs of what it still holds and of its ways out.

use super::{art, badge, tap, Ask, Pages, P};
use crate::levels::{By, Way, HELMETS, NAMES};
use crate::marks::{Kind, Mark, HELMET_SIGNS};
use crate::player::{Views, Whereabouts};
use mdpages::map::{At, Folding, Map, Open};
use mdpages::signs::arrow;
use mdpages::ui::{Colour, Pen};
use mdpages::{Act, Room};

/// The signs' letters, in layout units.
const LETTER: f32 = 5.2;
/// Pixels of the level across and down the map round Kid, at most.
const NEAR: [f32; 2] = [480.0, 320.0];

const BLACK: Colour = [0, 0, 0, 255];
const YELLOW: Colour = [0xff, 0xe2, 0x5b, 255];
const SEAM: Colour = [0x4a, 0x5a, 0xa8, 255];

/// The colours of a sign: its ground and its letter.
fn colours(kind: Kind) -> (Colour, Colour) {
    match kind {
        Kind::Flag => ([0x5d, 0xff, 0x8a, 255], BLACK),
        Kind::Pad => (YELLOW, BLACK),
        Kind::Arrive => (BLACK, YELLOW),
        Kind::Secret => ([0xff, 0x8d, 0xf0, 255], BLACK),
        Kind::Hidden => ([0xff, 0x9a, 0x5a, 255], BLACK),
        Kind::Helmet => ([0x8f, 0xd0, 0xff, 255], BLACK),
        Kind::Prize => ([255; 4], BLACK),
    }
}

/// Where a way leads, in words: the level, and the small room before it.
fn way_words(way: &Way) -> String {
    let ends: Vec<String> = way.ends.iter().map(|e| format!("{} {}", e.to + 1, NAMES[e.to as usize])).collect();
    let by = if way.over >= 0 { format!(" by {}", NAMES[way.over as usize]) } else { String::new() };
    ends.join(" or ") + &by
}

/// The key to the signs that are on this level's map, in the order they are looked for.
fn key(all: &[Mark], ways: &[Way]) -> Vec<(Kind, String, String)> {
    let signs = |kind: Kind| {
        let mut signs: Vec<&str> = all.iter().filter(|m| m.kind == kind).map(|m| &m.sign[..]).collect();
        signs.sort_unstable();
        signs.dedup();
        signs
    };
    let mut key: Vec<(Kind, String, String)> = Vec::new();
    let mut add = |kind: Kind, sign: &str, words: String| key.push((kind, sign.into(), words));
    for (kind, sign, words) in [(Kind::Flag, "F", "Flag"), (Kind::Arrive, "a", "Out of pad a"), (Kind::Hidden, "", "Hidden block")] {
        if !signs(kind).is_empty() {
            add(kind, sign, words.into());
        }
    }
    for sign in signs(Kind::Helmet) {
        let helmet = HELMET_SIGNS.iter().position(|s| *s == sign).unwrap_or(0);
        add(Kind::Helmet, sign, HELMETS[helmet].name.into());
    }
    for sign in signs(Kind::Prize) {
        add(Kind::Prize, sign, if sign == "L" { "Extra life" } else if sign == "T" { "Clock" } else { "Extra continue" }.into());
    }
    if !signs(Kind::Secret).is_empty() {
        add(Kind::Secret, "!", "Secret way. See Levels".into());
    }
    let pads: Vec<&Way> = ways.iter().filter(|w| w.by == By::Pad).collect();
    for sign in signs(Kind::Pad) {
        // A pad that stays in the level has a letter.
        if let Some(way) = sign.parse::<usize>().ok().and_then(|n| pads.get(n - 1)) {
            add(Kind::Pad, sign, way_words(way));
        }
    }
    key
}

fn signs(pen: &mut Pen, at: &At, all: &[Mark], room: Room) {
    let ratio = room.ratio;
    let usual = LETTER * room.unit;
    let r = usual * 0.7;
    // Keep the posts and grouping at their original scale. Use the key's whole pixels for the story font.
    let (letter, gap, baseline) = if room.look.is_some() {
        (pen.size, pen.size * 0.1, pen.size * 0.3)
    } else {
        (usual, 0.0, usual * 0.36)
    };
    let mut drawn: Vec<([f32; 2], &Mark)> = Vec::new();
    for kind in Kind::ALL {
        for m in all.iter().filter(|m| m.kind == kind) {
            let [x, y] = at.to([m.x as f32, m.y as f32]);
            let (fill, ink) = colours(kind);
            if kind == Kind::Hidden {
                let half = (5.0 * ratio).max(8.0 * at.scale[0]);
                for (colour, thick) in [(BLACK, 5.0 * ratio), (fill, 3.0 * ratio)] {
                    let long = 2.0 * half + thick;
                    pen.edge(x - long / 2.0, y - long / 2.0, long, long, thick, colour);
                }
                continue;
            }
            // One sign for several of a kind side by side.
            if drawn.iter().any(|(to, d)| d.kind == kind && d.sign == m.sign && (to[0] - x).hypot(to[1] - y) < 2.2 * r) {
                continue;
            }
            drawn.push(([x, y], m));
            // The sign stands on a post, so that the place itself stays in sight; at the top of the page it hangs.
            let top = if y > 3.0 * r { y - 1.9 * r } else { y + 1.9 * r };
            let (edge, thick) = if kind == Kind::Arrive { (ink, 3.0 * ratio) } else { (BLACK, 1.5 * ratio) };
            pen.fill(x - 2.0 * ratio, y.min(top), 4.0 * ratio, 1.9 * r, if kind == Kind::Arrive { ink } else { fill });
            // The story font advances one extra pixel after the last letter. Centre the ink, as in the key.
            // A pad number wider than one tile needs a longer sign, including at the map's rim.
            let long = pen.width_of(&m.sign, letter) - gap;
            let extra = if room.look.is_some() { ((long - letter * 0.8) / 2.0).max(0.0) } else { 0.0 };
            let x = x.min(pen.width - r - thick - extra).max(r + thick + extra);
            for (colour, radius) in [(edge, r + thick / 2.0), (fill, r - thick / 2.0)] {
                pen.circle(x - extra, top, radius, radius, colour);
                if extra > 0.0 {
                    pen.fill(x - extra, top - radius, 2.0 * extra, 2.0 * radius, colour);
                    pen.circle(x + extra, top, radius, radius, colour);
                }
            }
            pen.text(&m.sign, x - long / 2.0, top + baseline, letter, ink);
        }
    }
}

fn kid(pen: &mut Pen, at: &At, place: &Whereabouts, room: Room) {
    let [x, y, w, h] = [place.screen.x, place.screen.y, place.size[0].min(320), place.size[1].min(224)].map(|n| n as f32);
    // White with black on both sides.
    let out = 1.25 * room.ratio / at.scale[0];
    at.frame(pen, [x - out, y - out, w + 2.0 * out, h + 2.0 * out], 5.0 * room.ratio, BLACK);
    at.frame(pen, [x, y, w, h], 2.5 * room.ratio, [255; 4]);
    let Some([x, y]) = at.target.map(|t| at.to(t)) else { return };
    arrow(pen, [x, y - 16.0 * at.scale[1]], 90.0, (4.0 * room.unit).round());
}

impl Pages {
    pub(super) fn map<'a>(&'a self, p: &mut P<'a>, v: &'a Views, room: Room<'a>) {
        let note = |p: &mut P, words: &str| p.el("div", &["kid-map"], |p| p.say("div", &[], words));
        let Some(place) = &v.at else { return note(p, "Start a level") };
        // After a block breaks the picture before it stays until the new one is here.
        let made = self.land.picture().filter(|made| made.key.starts_with(&art::key_of(place.level)));
        let Some(made) = made else { return note(p, "Reading the level…") };
        let asked = v.asked;
        p.el("div", &["kid-map"], |p| {
            p.el("div", &["taps"], |p| {
                tap(p, "Kid", !asked.whole, Ask::Whole(false));
                tap(p, "Level", asked.whole, Ask::Whole(true));
                p.el("div", &["gap"], |_| {});
                tap(p, if asked.signs { "Hide signs" } else { "Show signs" }, asked.signs, Ask::Signs);
            });
            p.grip(&["room"], Act::Do(Ask::Map), move |pen| {
                let [width, height] = place.size.map(|n| n as f32);
                let near = (pen.width / width.min(NEAR[0])).min(pen.height / height.min(NEAR[1]));
                let (open, fold) = if asked.whole { (Open::Fit, Folding::Always) } else { (Open::At(near), Folding::No) };
                let key = format!("{} {}", v.scene, place.level);
                let here = [place.kid.x as f32, place.kid.y as f32];
                let map = Map { fold, seam: SEAM, ..Map::new(&key, &made.land, Some(here), open) };
                self.view.draw(pen, room.now, &map, |pen, at| {
                    if asked.signs {
                        signs(pen, at, &v.marks, room);
                    }
                    kid(pen, at, place, room);
                });
            });
            let key = if asked.signs { key(&v.marks, &v.here) } else { Vec::new() };
            if !key.is_empty() {
                p.el("div", &["keys"], |p| {
                    for (kind, sign, words) in &key {
                        p.el("div", &["item"], |p| {
                            badge(p, *kind, sign);
                            p.say("span", &[], words);
                        });
                    }
                });
            }
        });
    }
}
