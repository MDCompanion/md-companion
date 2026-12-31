// SPDX-License-Identifier: GPL-3.0-only
//! The Map: each area in the game's own art, a long one in rows and a tall one large; chests and ways on at a tap.

use super::{guide_button, note, sheets, Ask, Sight, P};
use crate::view::MapView as Seen;
use mdpages::map::{At, Follow, Folding, Map, Open, Point};
use mdpages::ui::{Colour, Pen};
use mdpages::Act;

/// The marks' letters, in layout units.
const LETTER: f32 = 5.0;
/// Between the rows of a long area.
const SEAM: Colour = [0x14, 0x3f, 0x30, 255];
/// Seconds after a touch before the map goes back to Adol.
const HOLD: f64 = 4.0;
const BLACK: Colour = [0, 0, 0, 255];
const GREEN: Colour = [0x5d, 0xff, 0x8a, 255];
const GOLD: Colour = [0xff, 0xe2, 0x5b, 255];

/// A letter or figure on its sign: a square for a chest, a circle for a way.
fn sign(pen: &mut Pen, at: &At, place: Point, letters: f32, words: &str, fill: Colour, square: bool) {
    let r = (letters * 0.72).round();
    let [x, y] = at.mark(place, r + 2.0);
    // Whole on the page where its place is at the edge of what is shown; none for what is further off.
    if x < -r || y < -r || x > pen.width + r || y > pen.height + r {
        return;
    }
    let x = x.min(pen.width - r - 2.0).max(r + 2.0);
    let y = y.min(pen.height - r - 2.0).max(r + 2.0);
    if square {
        pen.fill(x - r - 2.0, y - r - 2.0, 2.0 * r + 4.0, 2.0 * r + 4.0, BLACK);
        pen.fill(x - r, y - r, 2.0 * r, 2.0 * r, fill);
    } else {
        pen.circle(x, y, r + 2.0, r + 2.0, BLACK);
        pen.circle(x, y, r, r, fill);
    }
    let size = (letters / 10.0).floor().max(1.0) * 10.0;
    let wide = pen.width_of(words, size);
    pen.text(words, (x - wide / 2.0).round(), (y + size * 0.35).round(), size, BLACK);
}

fn marks(pen: &mut Pen, at: &At, v: &Seen, letters: f32) {
    for w in &v.ways {
        let fill = if w.next { GREEN } else if w.shut { [0xff, 0x8a, 0x7a, 255] } else { GOLD };
        sign(pen, at, [w.x.max(0) as f32, w.y.max(0) as f32], letters, &w.mark, fill, false);
    }
    for (i, c) in v.chests.iter().enumerate() {
        let fill = if c.open { [0xb8, 0xb8, 0xc4, 255] } else { GREEN };
        sign(pen, at, [c.x.max(0) as f32, c.y.max(0) as f32], letters, &(i + 1).to_string(), fill, true);
    }
    // Adol: a ring, so that what is under it stays in sight.
    if let Some(target) = at.target {
        let r = letters * 0.95;
        let [x, y] = at.mark(target, r + 3.0);
        pen.circle(x, y, r + 3.0, 7.0, BLACK);
        pen.circle(x, y, r + 2.0, 4.0, [0xff, 0x4a, 0x3d, 255]);
    }
}

pub fn map<'a>(p: &mut P<'a>, s: Sight<'a>) {
    let Some(v) = &s.v.map else {
        return note(p, if s.v.status.is_some() { "Waiting for the room..." } else { sheets::START });
    };
    let guide = s.v.guide;
    let tall = v.height > 128;
    let letters = LETTER * s.room.unit;
    let picture = s.pages.art.picture().filter(|picture| picture.key.split('#').next() == Some(v.key.as_str()));
    p.el("div", &["ys"], |p| {
        p.el("div", &["pair"], |p| {
            p.say("div", &["name"], v.name);
            p.say("div", &[], v.place);
        });
        match picture {
            None => p.say("div", &["room"], "Drawing the map..."),
            Some(picture) => p.grip(&["room"], Act::Do(Ask::Map), move |pen| {
                let open = if tall && !guide.whole { Open::Cover(1.0) } else { Open::Fit };
                let fold = if tall { Folding::No } else { Folding::Always };
                let here = Some([v.x as f32, v.y as f32]);
                let map = Map { follow: Follow::After(HOLD), fold, seam: SEAM, ..Map::new(&picture.key, &picture.land, here, open) };
                s.pages.view.draw(pen, s.room.now, &map, |pen, at| marks(pen, at, v, letters));
            }),
        }
        if !v.ways.is_empty() || !v.chests.is_empty() {
            p.el("div", &["list"], |p| {
                for w in &v.ways {
                    let how = if w.shut { ", shut" } else if w.fall { ", one way" } else { "" };
                    p.el("div", &["entry", if w.next { "next" } else { "" }], |p| {
                        let colour = if w.shut { "shut" } else if w.next { "next" } else { "way" };
                        p.say("div", &[colour], &w.mark);
                        p.say("div", &[], &format!("{}{how}", w.name));
                    });
                }
                for (i, c) in v.chests.iter().enumerate() {
                    p.el("div", &["entry"], |p| {
                        p.say("div", &["chest"], &(i + 1).to_string());
                        p.say("div", &[], &c.name);
                    });
                }
            });
        }
        if let Some(dark) = &v.dark {
            p.say("div", &["way"], &format!("Dark: choose the {dark} on the Items line of EQUIPMENT."));
        }
        p.el("div", &["bar"], |p| {
            guide_button(p, Ask::Marks, guide.marks, ["Show chests and ways", "Hide chests and ways"]);
            if tall {
                guide_button(p, Ask::Whole, guide.whole, ["Whole map", "Large map"]);
            }
        });
    });
}
