// SPDX-License-Identifier: GPL-3.0-only
//! Map: streets, floors, the land and the caves, as far as the hero has seen them or the game revealed them; the signs on them
//! once the player asked. Towns: the whole land with the towns by name.

use super::style::{GOLD, SKY};
use super::{guide_button, how_button, is_road, Ask, Sight, P};
use crate::atlas::Sign;
use crate::automap::{Guide, Hero, LandView, MapView as Seen, Squares};
use mdpages::compare::wrap;
use mdpages::map::{At, Follow, Map, MapView, Open, Point};
use mdpages::signs::tick_in;
use mdpages::ui::{Colour, Land, Own, Pen};
use mdpages::Act;

/// Pixels of a square in the picture of a map.
pub const DOTS: f32 = 8.0;
/// Screen pixels of a square of the land close by.
const CLOSE: f32 = 20.0;
/// Under this a square is too small for marks with letters.
const FAR: f32 = 10.0;
/// Squares of a sector: the game's own area map shows one at a time.
const SECTOR: usize = 16;

const BLACK: Colour = [0, 0, 0, 255];
const WHITE: Colour = [255; 4];
/// Land not seen yet: near black. The frame round it shows how far the map goes.
const UNSEEN: Colour = [0x0a, 0x0b, 0x12, 255];
const FRAME: Colour = [0x5b, 0x5f, 0x7a, 255];
const STAIRS: Colour = [0xc9, 0xb3, 0xff, 255];
const DOOR: Colour = [0xff, 0x9f, 0x6a, 255];

/// Colours of the letters in `Squares`; the first is what is not known.
const COLOURS: [(u8, Colour); 12] = [
    (b' ', UNSEEN),
    (b'.', [0xa8, 0x90, 0x66, 255]),
    (b'T', [0x2f, 0x7a, 0x38, 255]),
    (b'^', [0x7d, 0x7d, 0x8c, 255]),
    (b'#', [0x5b, 0x5f, 0x7a, 255]),
    (b'H', [0xa0, 0x52, 0x2d, 255]),
    (b'c', STAIRS),
    (b'@', [0xf2, 0xd4, 0x88, 255]),
    (b'X', SKY),
    (b'o', DOOR),
    (b'D', [0x7e, 0xe8, 0xaa, 255]),
    (b'L', [0xd0, 0x93, 0x68, 255]),
];

pub fn land(squares: &Squares) -> Option<Land> {
    let tile = |letter: &u8| COLOURS.iter().position(|c| c.0 == *letter).unwrap_or(0) as u16;
    let tiles = COLOURS.iter().flat_map(|c| [c.1; 64]).collect();
    Land::new(squares.width, squares.letters.iter().map(tile).collect(), tiles)
}

fn sign_colour(kind: &str) -> Colour {
    match kind {
        "out" => SKY,
        "stairs" => STAIRS,
        "door" => DOOR,
        _ => GOLD,
    }
}

/// A sign in its square of `side` pixels.
fn mark(pen: &mut Pen, [x, y]: Point, side: f32, sign: &Sign) {
    pen.fill(x, y, side, side, BLACK);
    pen.fill(x + 2.0, y + 2.0, side - 4.0, side - 4.0, sign_colour(sign.kind));
    if sign.mark.is_empty() {
        return;
    }
    // In whole steps of the letters, so that they stay sharp.
    let share = if sign.mark.chars().count() > 1 { 0.6 } else { 0.85 };
    let size = ((side * share / 10.0).floor() * 10.0).max(10.0);
    let wide = pen.width_of(&sign.mark, size);
    pen.text(&sign.mark, x + (side - wide + size * 0.1) / 2.0, y + (side + size * 0.7) / 2.0, size, BLACK);
}

/// The middle of a square on the page.
fn middle(at: &At, x: i32, y: i32) -> Point {
    at.to([(x as f32 + 0.5) * DOTS, (y as f32 + 0.5) * DOTS])
}

/// A word on black, with its top left corner here.
fn label(pen: &mut Pen, words: &str, [x, y]: Point, letters: f32, colour: Colour) {
    let wide = pen.width_of(words, letters);
    pen.fill(x - 4.0, y - 4.0, wide + 6.0, letters * 0.95, BLACK);
    pen.text(words, x, y + letters * 0.7, letters, colour);
}

/// Writes names of places on a small map: under each, or over it where another name or the edge is in the way.
struct Names {
    /// Left, top, right and bottom of the map.
    room: [f32; 4],
    letters: f32,
    /// From a place to its name.
    off: f32,
    taken: Vec<[f32; 3]>,
}

impl Names {
    fn write(&mut self, pen: &mut Pen, words: &str, [x, y]: Point, colour: Colour) {
        let [left, top, right, bottom] = self.room;
        let high = self.letters;
        let wide = pen.width_of(words, high);
        let lx = (x - wide / 2.0).max(left + 4.0).min(right - wide - 4.0);
        let is_free = |at: f32| {
            let over = |t: &[f32; 3]| lx < t[0] + t[2] && t[0] < lx + wide && (at - t[1]).abs() < high;
            at > top && at + high <= bottom && !self.taken.iter().any(over)
        };
        let (under, over) = (y + self.off, y - self.off - high);
        let ly = [under, over, over - high, under + high].into_iter().find(|&at| is_free(at)).unwrap_or(under);
        self.taken.push([lx, ly, wide]);
        label(pen, words, [lx, ly], high, colour);
    }
}

fn hero(pen: &mut Pen, at: Point, facing: &str, side: f32) {
    let way = match facing {
        "east" => [1.0, 0.0],
        "south" => [0.0, 1.0],
        "west" => [-1.0, 0.0],
        _ => [0.0, -1.0],
    };
    arrow(pen, at, way, side, [0xff, 0x5a, 0x4a, 255]);
}

/// `way` is one long, right and down.
fn arrow(pen: &mut Pen, [x, y]: Point, way: Point, side: f32, colour: Colour) {
    let [sin, cos] = [way[0], -way[1]];
    let turned = |[a, b]: Point, side: f32| [x + (a * cos - b * sin) * side, y + (a * sin + b * cos) * side];
    let shape = [[0.0, -0.6], [0.45, 0.45], [-0.45, 0.45]];
    pen.polygon(&shape.map(|corner| turned(corner, side * 1.3)), BLACK);
    pen.polygon(&shape.map(|corner| turned(corner, side)), colour);
}

/// The way out on this floor of a cave, when the map has one and only one. The hero beside it is told so over the map.
fn far_exit(v: &Seen) -> Option<Point> {
    v.room.and_then(crate::atlas::cave_of)?;
    if v.place != "cave" || v.hero.is_none() || nearby_exit(v).is_some() {
        return None;
    }
    let mut exits = (0..).zip(v.rows.letters.iter()).filter(|exit| *exit.1 == b'X').map(|exit| exit.0);
    let (Some(exit), None) = (exits.next(), exits.next()) else { return None };
    let (x, y) = (exit % v.width, exit / v.width);
    // Signs can show another way out that he has not seen.
    let is_other = |sign: &Sign| sign.kind == "out" && (sign.x, sign.y) != (x, y);
    (!v.signs.iter().flatten().any(is_other)).then_some([x as f32 + 0.5, y as f32 + 0.5])
}

/// Where on the edge of a box of this size, `inside` it, to point at a mark `reach` round `at`, and which way. None while a
/// part of the mark is in the box.
fn on_edge(at: Point, size: Point, reach: f32, inside: f32) -> Option<(Point, Point)> {
    if (0..2).all(|i| at[i] + reach > 0.0 && at[i] - reach < size[i]) || size.iter().any(|&s| s < inside * 4.0) {
        return None;
    }
    let edge = [0, 1].map(|i| at[i].clamp(inside, size[i] - inside));
    let off = [0, 1].map(|i| at[i] - edge[i]);
    let far = off[0].hypot(off[1]);
    Some((edge, off.map(|o| o / far)))
}

/// Points from the edge of the picture at the way out beyond it.
fn point_out(pen: &mut Pen, s: Sight, v: &Seen, at: &At, cell: f32) {
    let to = |[x, y]: Point| at.to([x * DOTS, y * DOTS]);
    let Some(exit) = far_exit(v).map(to) else { return };
    let side = (s.letters() * 0.6).round();
    // As large as a sign is drawn.
    let mark = cell.max(s.letters() * 0.8);
    let Some((edge, way)) = on_edge(exit, [pen.width, pen.height], mark / 2.0, side) else { return };
    // Only over the map itself, and over no sign, nor the hero.
    let [from, till] = [to([0.0, 0.0]), to([v.width as f32, v.height as f32])];
    let is_on_map = (0..2).all(|i| (from[i]..till[i]).contains(&edge[i]));
    let is_near = |place: Point| (place[0] - edge[0]).abs().max((place[1] - edge[1]).abs()) < mark / 2.0 + side * 1.5;
    let is_taken = v.signs.iter().flatten().any(|sign| is_near(middle(at, sign.x, sign.y))) || at.target.is_some_and(|hero| is_near(at.to(hero)));
    if is_on_map && !is_taken {
        arrow(pen, edge, way, side, SKY);
    }
}

/// The map in `pen`'s box. `named`: with its signs and names.
pub fn draw(pen: &mut Pen, s: Sight, view: &MapView, open: Open, named: bool) {
    let v = &s.v.map;
    let Some(land) = &s.pages.here.land else { return };
    let target = v.hero.map(|Hero { x, y, .. }| [(x as f32 + 0.5) * DOTS, (y as f32 + 0.5) * DOTS]);
    let follow = if s.pages.track || !named { Follow::Walking } else { Follow::Never };
    let shown = Map { follow, ..Map::new(&s.pages.key, land, target, open) };
    pen.fill(0.0, 0.0, pen.width, pen.height, BLACK);
    view.draw(pen, s.room.now, &shown, |pen, at| {
        let cell = at.scale[0] * DOTS;
        let corner = at.to([0.0, 0.0]);
        let size = [v.width as f32 * cell, v.height as f32 * cell];
        if named {
            let square = |at: f32, corner: f32| (at - corner) / cell;
            let [w, h] = [pen.width, pen.height];
            s.pages.window.set([square(0.0, corner[0]), square(0.0, corner[1]), square(w, corner[0]), square(h, corner[1])]);
        }
        at.frame(pen, [0.0, 0.0, v.width as f32 * DOTS, v.height as f32 * DOTS], 2.0, FRAME);
        if is_road(v) && cell >= 4.0 {
            let edge = [255, 255, 255, 30];
            for x in (SECTOR..v.width as usize).step_by(SECTOR) {
                pen.fill((corner[0] + x as f32 * cell).floor(), corner[1], 1.0, size[1], edge);
            }
            for y in (SECTOR..v.height as usize).step_by(SECTOR) {
                pen.fill(corner[0], (corner[1] + y as f32 * cell).floor(), size[0], 1.0, edge);
            }
        }
        if named {
            signs(pen, s, v, at, cell);
            point_out(pen, s, v, at, cell);
        }
        // He glides from one square to the next with the map.
        if let (Some(place), Some(who)) = (at.target, v.hero) {
            hero(pen, at.to(place), who.facing, cell.max(s.room.unit));
        }
    });
}

fn signs(pen: &mut Pen, s: Sight, v: &Seen, at: &At, cell: f32) {
    let letters = s.letters();
    let signs = v.signs.as_deref().unwrap_or_default();
    let towns = v.towns.iter().flatten().filter(|town| v.goal.is_none_or(|goal| goal.name != town.name));
    let places = v.goal.iter().map(|goal| (goal, GOLD)).chain(towns.map(|town| (town, WHITE)));
    if is_road(v) && cell < FAR {
        let dot = (letters * 0.3).round();
        for sign in signs {
            let [x, y] = middle(at, sign.x, sign.y).map(|at| at - dot / 2.0);
            pen.fill(x - 2.0, y - 2.0, dot + 4.0, dot + 4.0, BLACK);
            pen.fill(x, y, dot, dot, sign_colour(sign.kind));
        }
        let [left, top] = at.to([0.0, 0.0]);
        let room = [left.max(0.0), top.max(0.0), (left + v.width as f32 * cell).min(pen.width), (top + v.height as f32 * cell).min(pen.height)];
        let mut names = Names { room, letters, off: letters * 0.3, taken: Vec::new() };
        places.for_each(|(place, colour)| names.write(pen, place.name, middle(at, place.x, place.y), colour));
        return;
    }
    let side = cell.max((letters * 0.8).round()).round();
    for sign in signs {
        let corner = middle(at, sign.x, sign.y).map(|at| (at - side / 2.0).round());
        mark(pen, corner, side, sign);
    }
    for (place, colour) in places {
        let [x, y] = middle(at, place.x, place.y);
        if x < 0.0 || y < 0.0 || x > pen.width || y > pen.height {
            continue;
        }
        let wide = pen.width_of(place.name, letters);
        // Over the gate, for he stands under it when he leaves.
        let top = if y - cell < letters { y + cell } else { y - cell * 0.7 - letters * 0.85 };
        label(pen, place.name, [(x - wide / 2.0).max(4.0).min(pen.width - wide - 4.0), top], letters, colour);
    }
}

/// Words from `x` on, as many lines as they take; returns where the next line goes.
fn paragraph(pen: &mut Pen, words: &str, [x, y]: Point, letters: f32) -> f32 {
    let wide = pen.width - x;
    let lines = wrap(words, letters, wide, &mut |words, size| pen.width_of(words, size));
    let mut y = y;
    for line in lines {
        pen.text(&line, x, y + letters * 0.7, letters, pen.colour);
        y += (letters * 1.14).round();
    }
    y
}

/// Beside the map: each sign in the picture and what it is, or what a cave's colours are while signs are off.
fn list(pen: &mut Pen, s: Sight) {
    let v = &s.v.map;
    let letters = s.letters();
    let Some(signs) = &v.signs else {
        let mut y = 0.0;
        for (colour, words) in [(SKY, "Way out"), (STAIRS, "Stairs"), (DOOR, "Door")] {
            pen.fill(0.0, y, letters * 0.8, letters * 0.8, colour);
            pen.text(words, letters * 1.4, y + letters * 0.75, letters, pen.colour);
            y += (letters * 1.3).round();
        }
        paragraph(pen, "Show signs marks ways out, stairs, gates and chests, seen or not.", [0.0, y + letters * 0.4], letters);
        return;
    };
    let [left, top, right, bottom] = s.pages.window.get();
    let within = |at: i32, from: f32, to: f32| (from..=to).contains(&(at as f32 + 0.5));
    let shown: Vec<&Sign> = signs.iter().filter(|sign| within(sign.x, left, right) && within(sign.y, top, bottom)).collect();
    if shown.is_empty() {
        let none = if v.place == "cave" { "No signs in this view" } else { "No chest on this part of the land" };
        paragraph(pen, none, [0.0, 0.0], letters);
        return;
    }
    let side = (letters * 1.05).round();
    let mut y = 0.0;
    for (n, sign) in shown.iter().enumerate() {
        // Ways out, and stairs to the same floor, are told once.
        if sign.kind != "chest" && shown[..n].iter().any(|other| other.words == sign.words) {
            continue;
        }
        if y + letters > pen.height {
            return;
        }
        mark(pen, [0.0, y], side, sign);
        y = paragraph(pen, &sign.words, [side * 1.4, y + letters * 0.15], letters) + letters * 0.1;
    }
    if shown.iter().any(|sign| sign.kind == "chest") && y + letters * 2.0 < pen.height {
        paragraph(pen, "(west): stand on the mark, face west", [0.0, y], letters);
    }
}

/// Use only this floor's visible squares and the signs the player asked for.
fn nearby_exit(v: &Seen) -> Option<&'static str> {
    let Hero { x, y, facing } = v.hero?;
    let (dx, dy) = match facing {
        "north" => (0, -1),
        "east" => (1, 0),
        "south" => (0, 1),
        "west" => (-1, 0),
        _ => return None,
    };
    let directions = [(dx, dy, "ahead"), (-dy, dx, "on your right"), (dy, -dx, "on your left"), (-dx, -dy, "behind you")];
    directions.into_iter().find_map(|(across, down, side)| {
        let (x, y) = (x + across, y + down);
        if !(0..v.width).contains(&x) || !(0..v.height).contains(&y) {
            return None;
        }
        let exit = v.rows.at(x, y) == b'X' || v.signs.iter().flatten().any(|s| s.kind == "out" && s.x == x && s.y == y);
        exit.then_some(side)
    })
}

/// The line over the map; its name is in the row below the page.
fn line(v: &Seen) -> String {
    if v.local.is_some() {
        return "Green: entrance  Copper: closed  Blue: exit".into();
    }
    let facing = v.hero.map_or(String::new(), |hero| format!("Facing {}", hero.facing));
    if v.place == "cave" {
        let Some(cave) = v.room.and_then(crate::atlas::cave_of).filter(|_| v.hero.is_some()) else {
            return match nearby_exit(v) {
                Some(side) => format!("{facing}. Exit {side}."),
                None => facing,
            };
        };
        let here = format!("Floor {} · {facing}", cave.floor);
        if let Some(side) = nearby_exit(v) {
            return format!("{here} · Exit {side}");
        }
        // The map can be zoomed past a known way out. Count only the revealed floor,
        // never the optional signs, which can include places the player has not seen.
        let mapped = match (v.rows.letters.contains(&b'X'), v.rows.letters.contains(&b'c')) {
            (true, true) => "Exit and stairs mapped",
            (true, false) => "Exit mapped",
            (false, true) => "Stairs mapped",
            (false, false) => return here,
        };
        return format!("{here} · {mapped}");
    }
    let known = format!("{} of 128 parts of the land mapped", v.revealed);
    match v.place {
        "town" => format!("In a town, shown at its gate  {known}"),
        _ => format!("{facing}  {known}"),
    }
}

/// Units taken by the line over the map and the buttons under it.
const AROUND: f32 = 22.0;

pub fn map<'a>(p: &mut P<'a>, s: Sight<'a>) {
    let (v, guide, whole) = (&s.v.map, s.guide(), s.pages.whole);
    let [wide, high] = [s.room.width, s.room.height - AROUND * s.room.unit];
    let has_list = v.local.is_none() && (v.place == "cave" || v.signs.is_some() && !whole) && wide > high * 1.45;
    p.el("div", &["sov"], |p| {
        p.say("div", &[], &line(v));
        if whole && is_road(v) && v.signs.is_some() {
            p.say("div", &["gold"], "Gold square: a chest. Close by names them.");
        }
        p.el("div", &["stage"], |p| {
            p.grip(&["land"], Act::Do(Ask::Map), move |pen| {
                let fit = (pen.width / v.width as f32).min(pen.height / v.height as f32);
                let close = if is_road(v) { CLOSE } else { CLOSE.max(fit * 2.0) };
                draw(pen, s, &s.pages.view, if whole { Open::Fit } else { Open::At(close / DOTS) }, true);
            });
            if has_list {
                let side = Own { width: Some((wide - high * 1.02).max(s.letters() * 9.0).round()), ..Own::default() };
                p.sized("div", &["signs"], side, |p| p.drawing(&[], move |pen| list(pen, s)));
            }
        });
        p.el("div", &["bar"], |p| {
            // Indoors nothing is marked.
            if !matches!(v.local, Some("Indoors" | "Upstairs")) {
                guide_button(p, guide.signs, Guide { signs: !guide.signs, ..guide }, ["Show signs", "Hide signs"]);
            }
            p.button(&[], Act::Do(Ask::Whole), |p| p.text(if whole { "Close by" } else { "Whole map" }));
            p.button(&[], Act::Do(Ask::Centre), |p| p.text("Centre"));
            p.button(&["track"], Act::Do(Ask::Track), |p| {
                p.el("span", &["check"], |p| {
                    if s.pages.track {
                        p.ornament(&["sign"], tick_in);
                    }
                });
                p.text("Track");
            });
        });
    });
}

fn whole_land(pen: &mut Pen, s: Sight, v: &LandView) {
    let Some(land) = &s.pages.world.land else { return };
    let letters = s.letters();
    let foot = (letters * 1.14).round();
    let [columns, rows] = [v.squares.width as f32, v.squares.letters.len() as f32 / v.squares.width.max(1) as f32];
    let cell = (pen.width / columns).min((pen.height - foot) / rows);
    let (left, size) = (((pen.width - cell * columns) / 2.0).round(), [cell * columns, cell * rows]);
    pen.land(land, None, [left, 0.0, size[0], size[1]], UNSEEN);
    let at = |x: i32, y: i32| [left + (x as f32 + 0.5) * cell, (y as f32 + 0.5) * cell];
    let dot = |pen: &mut Pen, [x, y]: Point, size: f32, colour| {
        let [x, y] = [(x - size / 2.0).round(), (y - size / 2.0).round()];
        pen.fill(x - 3.0, y - 3.0, size + 6.0, size + 6.0, BLACK);
        pen.fill(x, y, size, size, colour);
    };
    let side = (letters * 0.4).round();
    let mut names = Names { room: [left, 0.0, left + size[0], size[1]], letters, off: side * 0.8, taken: Vec::new() };
    for town in &v.towns {
        dot(pen, at(town.x, town.y), side, if town.been { WHITE } else { [0xb9, 0xbf, 0xd6, 255] });
    }
    if let Some(goal) = v.goal {
        dot(pen, at(goal.x, goal.y), side * 1.5, GOLD);
        names.write(pen, goal.name, at(goal.x, goal.y), GOLD);
    }
    for town in v.towns.iter().filter(|town| v.goal.is_none_or(|goal| goal.name != town.name)) {
        names.write(pen, town.name, at(town.x, town.y), if town.been { WHITE } else { [0xc9, 0xcf, 0xe6, 255] });
    }
    if let Some(hero) = v.hero {
        dot(pen, at(hero.x, hero.y), side, [0xff, 0x5a, 0x4a, 255]);
    }
    let base = pen.height - foot + letters * 0.9;
    let x = pen.text("Red: you", 0.0, base, letters, [0xff, 0x8a, 0x7a, 255]) + letters;
    let x = pen.text("White: a town you know", x, base, letters, WHITE) + letters;
    if v.goal.is_some() {
        pen.text("Gold: next", x, base, letters, GOLD);
    }
}

pub fn towns<'a>(p: &mut P<'a>, s: Sight<'a>, v: &'a LandView) {
    let guide = s.guide();
    p.el("div", &["sov"], |p| {
        p.el("div", &["stage"], |p| p.drawing(&["land"], move |pen| whole_land(pen, s, v)));
        p.el("div", &["bar"], |p| {
            guide_button(p, guide.towns, Guide { towns: !guide.towns, ..guide }, ["Name every town", "Only towns I know"]);
            how_button(p, guide, ["Show the next goal", "Hide the next goal"]);
        });
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_edge_points_only_at_the_one_way_out_that_is_mapped() {
        let cave = |letters: &str, signs| Seen {
            place: "cave",
            room: Some(0),
            width: 4,
            height: 2,
            rows: Squares { width: 4, letters: letters.as_bytes().to_vec().into() },
            hero: Some(Hero { x: 0, y: 0, facing: "east" }),
            signs,
            ..Seen::default()
        };
        assert_eq!(far_exit(&cave("..     X", None)), Some([3.5, 1.5]));
        // None mapped, two, one beside him, and nobody there.
        assert_eq!(["..      ", "..  X  X", ".X      "].map(|letters| far_exit(&cave(letters, None))), [None; 3]);
        assert_eq!(far_exit(&Seen { hero: None, ..cave("..     X", None) }), None);
    }

    #[test]
    fn it_stands_inside_the_edge_and_only_for_what_is_outside() {
        let size = [200.0, 100.0];
        assert_eq!(on_edge([205.0, 50.0], size, 10.0, 8.0), None);
        assert_eq!(on_edge([300.0, 50.0], size, 10.0, 8.0), Some(([192.0, 50.0], [1.0, 0.0])));
        assert_eq!(on_edge([50.0, -40.0], size, 10.0, 8.0), Some(([50.0, 8.0], [0.0, -1.0])));
    }
}
