// SPDX-License-Identifier: GPL-3.0-only
//! The Map page: the whole battlefield in the game's own art, with every base in its owner's colour (an HQ larger), every
//! unit as a dot, both mechs ringed, and a thin white box for the part the console shows. It is dragged and pinched, and
//! follows the player's mech a few seconds after the last touch. A tap flies the jet there; "Lift" or "Drop" first makes
//! the next tap lift the own unit there or put down the carried one; with "Look" it only names a unit. The player's units
//! short of fuel or shots carry an F or an A, each base the men it still takes, a base under attack a yellow frame.

use super::{Ask, Mode, Pages, BAD, P};
use crate::figures::{short_of, unit_kind, Short, INFANTRY, MEN};
use crate::panels::{order_name, unit_name, Unit, SQUARE_PIXELS, VIEW};
use crate::reader::HzViews;
use mdpages::map::{At, Follow, Map, Open, Point};
use mdpages::sheet::Sheet;
use mdpages::ui::{small_width, when, Colour, Look, Own, Pen, SMALL_HIGH};
use mdpages::{Act, Room};

pub const STYLE: &str = "
.hz { --lit: #ffd36b; --edge: #333a4a; display: flex; gap: calc(var(--u) * 3); width: 100%; height: 100%; color: #dfe4ec; font-size: calc(var(--u) * 5); line-height: calc(var(--u) * 5.2); }
.hz .box { flex: none; }
.hz .map { width: 100%; height: 100%; }
.hz .side { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: var(--u); }
.hz button { min-height: calc(var(--u) * 10); box-sizing: border-box; border: 2px solid var(--edge); border-radius: calc(var(--u) * 1.5); background: #1b202b; color: #dfe4ec; padding: 0 var(--u); }
.hz .modes { display: flex; flex-wrap: wrap; gap: var(--u); }
.hz .modes button { flex: 1 0 auto; }
.hz .modes button.lit { border-color: var(--lit); }
.hz .key { display: flex; flex-direction: column; gap: calc(var(--u) * 0.6); }
.hz .key div { display: flex; align-items: center; gap: calc(var(--u) * 1.5); white-space: nowrap; overflow: hidden; }
.hz .sign { flex: none; width: calc(var(--u) * 3.6); height: calc(var(--u) * 3.6); }
.hz .note { flex: 1; min-height: 0; overflow: hidden; }
.hz.tall { flex-direction: column; }
.hz.tall .side { flex-direction: row; flex-wrap: wrap; align-content: flex-start; }
.hz.tall .note, .hz.tall .key { flex-basis: 100%; }
";

pub const LOOK: &str = "
.look .hz { color: var(--gs-text); }
.look .hz button { background: var(--gs-back); color: var(--gs-text); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); }
.look .hz button.lit { color: var(--gs-figure); }
.look .hz .sign { width: calc(var(--u) * 5); height: calc(var(--u) * 5); }
";

const WHITE: Colour = [255; 4];
const BLACK: Colour = [0, 0, 0, 255];
/// Nobody's, the player's (red), the other side's (blue), as the game paints their mechs and units; the blue light enough
/// to read as words.
pub const SIDES: [Colour; 3] = [[0xc8, 0xc8, 0xc8, 255], [0xff, 0x40, 0x40, 255], [0x4f, 0xc3, 0xff, 255]];
/// Short of something, and a base of the player's under attack.
const WARN: Colour = [0xff, 0xe1, 0x4d, 255];

/// The column beside the map, in layout units; on a much taller page the same height goes under it.
const SIDE: f32 = 30.0;
/// Seconds from the last touch until the map follows the mech again.
const HOLD: f64 = 5.0;
/// A tap this near a unit is meant for it, in layout units.
const FINGER: f32 = 4.0;

/// The unit on the ground nearest to (x, y) within `reach` pixels of the battlefield. A unit's place is its top left corner.
pub fn unit_at(units: &[Unit], x: i32, y: i32, reach: f32) -> Option<&Unit> {
    let far = |u: &Unit| ((u.x + 8 - x) as f32).hypot((u.y + 8 - y) as f32);
    let near = units.iter().filter(|u| !u.carried).map(|u| (far(u), u)).filter(|(far, _)| *far <= reach.max(16.0));
    near.min_by(|a, b| a.0.total_cmp(&b.0)).map(|(_, u)| u)
}

/// A named unit in short lines: what it is, its order, and what it has left.
fn unit_lines(views: &HzViews, u: &Unit) -> Vec<String> {
    let left = |label: &str, now: i32, full: i32| format!("{label} {}%", ((now * 100 + full - 1) / full.max(1)).min(100));
    let mut lines = vec![format!("{} {}", if u.side == 1 { "Your" } else { "Their" }, unit_name(u.r#type))];
    lines.extend(unit_kind(u.r#type).filter(|_| u.r#type != INFANTRY).map(String::from));
    lines.push(order_name(u.order));
    if let Some(f) = views.figures.iter().find(|f| f.r#type == u.r#type) {
        lines.push(left("Armour", u.armour, f.armour));
        lines.extend((f.drives.is_some() && f.speed > 0.0).then(|| left("Fuel", u.fuel, f.fuel)));
        lines.extend(f.gun.map(|_| format!("Shots {}", u.ammo)));
        lines.extend(f.missile.map(|_| format!("Missiles {}", u.missiles)));
    }
    lines
}

fn rgb([r, g, b, _]: Colour) -> u32 {
    u32::from_be_bytes([0, r, g, b])
}

/// The largest scale of the game's letters at which a mark's letter, `width` pixels wide at each scale, has a dot of room
/// all round in a box of `w` by `h`.
fn room_for(width: impl Fn(i32) -> i32, w: i32, h: i32) -> Option<i32> {
    (1..=h / (SMALL_HIGH + 2)).rev().find(|&k| width(k) + 2 * k <= w)
}

/// Letters on a ground, `dot` pixels to each of theirs, `gap` to the right of a place, or to its left where the page's
/// edge would cut them. In the game's look they are its own letters on its ground.
fn sign(pen: &mut Pen, words: &str, [x, y]: Point, gap: f32, dot: f32, colour: Colour, look: Option<&Look>) {
    let k = dot as i32;
    let wide = Sheet::dressed_over(pen, look).width(words, k) as f32 + 2.0 * dot;
    let x = if x + gap + wide > pen.width { x - gap - wide } else { x + gap };
    let y = y - (SMALL_HIGH as f32 * dot / 2.0).round();
    pen.fill(x, y - dot, wide, (SMALL_HIGH + 2) as f32 * dot, look.map_or(BLACK, |l| l.back));
    match look {
        Some(_) => Sheet::dressed_over(pen, look).text(words, (x + dot).round() as i32, y.round() as i32, k, rgb(colour)),
        None => pen.small(words, x + dot, y, dot, colour),
    }
}

/// Bases, units, both mechs and the console's view, sized in layout units until the map is so large that they grow with it.
fn marks(pen: &mut Pen, at: &At, views: &HzViews, unit: f32, named: Option<i32>, look: Option<&Look>) {
    let battle = &views.battle;
    let square = SQUARE_PIXELS as f32 * at.scale[0];
    let size = |least: f32, share: f32| (least * unit).max(square * share).round();
    let place = |x: i32, y: i32| at.to([x as f32, y as f32]).map(f32::round);
    let edge = (0.3 * unit).round().max(1.0);
    // Size 4 on a handheld's second screen.
    let dot = (0.5 * unit).floor().max(1.0);
    let ring = |pen: &mut Pen, [x, y]: Point, radius: f32, colour| pen.circle(x, y, radius + edge, edge * 2.0, colour);
    for p in &battle.posts {
        let n = if p.hq { size(3.2, 1.2) } else { size(2.2, 0.8) };
        let [x, y] = place(p.x, p.y);
        let rim = if p.attacked { edge * 3.0 } else { edge };
        let mut fill = |n: f32, colour| pen.fill((x - n / 2.0).floor(), (y - n / 2.0).floor(), n, n, colour);
        fill(n + rim * 2.0, if p.attacked { WARN } else { BLACK });
        fill(n, SIDES[p.owner]);
        // The men still missing: the player's for a base to take, theirs for one of the player's they are getting into.
        let (men, colour) = match (p.hq, p.owner, p.men[1]) {
            (true, ..) | (_, 1, 0) => (0, WHITE),
            (_, 1, theirs) => (MEN - theirs, SIDES[2]),
            _ => (MEN - p.men[0], WHITE),
        };
        if men > 0 {
            sign(pen, &men.to_string(), [x, y], n / 2.0 + rim, dot, colour, look);
        }
    }
    let spot = size(1.1, 0.35);
    for u in battle.units.iter().filter(|u| !u.carried) {
        let to = place(u.x, u.y);
        pen.circle(to[0], to[1], spot / 2.0, 0.0, SIDES[u.side]);
        if named == Some(u.slot) {
            ring(pen, to, spot / 2.0 + edge * 3.0, WARN);
        }
        let figures = views.figures.iter().find(|f| f.r#type == u.r#type).filter(|_| u.side == 1 && u.armour > 0);
        let (fuel, shots) = figures.map_or_else(Default::default, |f| short_of(f, u));
        let letters: String = [(fuel, 'F'), (shots, 'A')].into_iter().filter(|s| s.0 != Short::No).map(|s| s.1).collect();
        if !letters.is_empty() {
            sign(pen, &letters, to, spot, dot, if [fuel, shots].contains(&Short::Empty) { BAD } else { WARN }, look);
        }
    }
    let mech = size(2.4, 0.7) / 2.0;
    for (s, colour) in battle.sides.iter().flatten().zip(&SIDES[1..]).filter(|(s, _)| !s.destroyed) {
        let to = place(s.x, s.y);
        pen.circle(to[0], to[1], mech, 0.0, *colour);
        ring(pen, to, mech, WHITE);
    }
    if let Some(c) = battle.camera {
        let part = [c.x, c.y, VIEW[0], VIEW[1]].map(|v| v as f32);
        at.frame(pen, part, (0.25 * unit).round().max(1.0), WHITE);
    }
}

/// The colours of the map: a square filled, an empty one, or a letter.
fn key<'a>(p: &mut P<'a>, look: Option<&'a Look>) {
    let rows = [
        ("Yours", SIDES[1], ""),
        ("Other side", SIDES[2], ""),
        ("Free base", SIDES[0], ""),
        ("Original view", WHITE, "frame"),
        ("Attacked", WARN, "frame"),
        ("Low fuel", WARN, "F"),
        ("Few shots", WARN, "A"),
        ("Men it takes", WHITE, "4"),
    ];
    for (label, colour, sort) in rows {
        p.el("div", &[], |p| {
            p.drawing(&["sign"], move |pen| {
                let (w, h) = (pen.width.floor(), pen.height.floor());
                match sort {
                    "" => pen.fill(0.0, 0.0, w, h, colour),
                    "frame" => pen.edge(0.0, 0.0, w, h, (w / 9.0).round().max(1.0), colour),
                    letter => {
                        let ground = look.map_or(BLACK, |l| l.back);
                        pen.fill(0.0, 0.0, w, h, ground);
                        if look.is_some() {
                            let mut sheet = Sheet::dressed_over(pen, look);
                            if let Some(k) = room_for(|k| sheet.width(letter, k), w as i32, h as i32) {
                                let x = (w as i32 - sheet.width(letter, k)) / 2;
                                return sheet.text(letter, x, (h as i32 - SMALL_HIGH * k) / 2, k, rgb(colour));
                            }
                        }
                        let dot = (h / SMALL_HIGH as f32).floor().max(1.0);
                        pen.small(letter, ((w - small_width(letter) as f32 * dot) / 2.0).floor(), 0.0, dot, colour);
                    }
                }
            });
            p.text(label);
        });
    }
}

pub fn map<'a>(p: &mut P<'a>, pages: &'a Pages, views: &'a HzViews, room: Room<'a>) {
    let battle = &views.battle;
    let picture = pages.picture().filter(|_| battle.on);
    let tall = room.height > room.width * 1.2;
    let beside = (SIDE + 3.0) * room.unit;
    let side = if tall { room.width.min(room.height - beside) } else { room.height.min(room.width - beside) }.max(1.0).floor();
    let named = pages.named.and_then(|(slot, _)| battle.units.iter().find(|u| u.slot == slot));
    p.el("div", &["hz", when(tall, "tall")], |p| {
        let Some(picture) = picture else {
            return p.say("div", &["note"], if battle.on { "Drawing the battlefield..." } else { "Shown during a battle." });
        };
        p.sized("div", &["box"], Own { width: Some(side), height: Some(side), ..Own::default() }, |p| {
            p.grip(&["map"], Act::Do(Ask::Map), move |pen| {
                let me = battle.sides.as_ref().map(|s| &s[0]).filter(|s| !s.destroyed);
                let target = me.map(|s| [s.x as f32, s.y as f32]);
                let map = Map { follow: Follow::After(HOLD), ..Map::new(&picture.key, &picture.land, target, Open::Fit) };
                pages.view.draw(pen, room.now, &map, |pen, at| {
                    pages.finger.set(FINGER * room.unit / at.scale[0]);
                    marks(pen, at, views, room.unit, named.map(|u| u.slot), room.look);
                });
            });
        });
        p.el("div", &["side"], |p| {
            p.button(&[], Act::Do(Ask::WholeMap), |p| p.text("Whole map"));
            p.el("div", &["modes"], |p| {
                for (mode, label) in [(Mode::Fly, "Fly"), (Mode::Lift, "Lift"), (Mode::Drop, "Drop"), (Mode::Look, "Look")] {
                    p.button(&[when(pages.mode == mode, "lit")], Act::Do(Ask::Mode(mode)), |p| p.text(label));
                }
            });
            // A unit named, or a line of news, takes the key's place.
            let lines = match (pages.mode, named) {
                (Mode::Lift, _) => vec!["Tap one of your units (red dot) to lift it.".into()],
                (Mode::Drop, _) => vec!["Tap open ground to put the carried unit down.".into()],
                (_, Some(unit)) => unit_lines(views, unit),
                (Mode::Look, None) => vec!["Tap a unit to see what it is and does.".into()],
                (Mode::Fly, None) => Some(views.note.clone()).filter(|n| !n.is_empty()).into_iter().collect(),
            };
            if lines.is_empty() {
                p.el("div", &["key"], |p| key(p, room.look));
            } else {
                p.el("div", &["note"], |p| lines.iter().for_each(|line| p.say("div", &[], line)));
            }
        });
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_mark_s_letter_keeps_a_dot_of_room_or_stays_the_app_s() {
        // A made-up letter of 8 dots.
        let wide = |k| 8 * k;
        assert_eq!(room_for(wide, 40, 40), Some(4));
        assert_eq!(room_for(wide, 39, 40), Some(3));
        assert_eq!(room_for(wide, 40, 35), Some(3));
        assert_eq!(room_for(wide, 9, 40), None);
        assert_eq!(room_for(wide, 40, 8), None);
    }
}
