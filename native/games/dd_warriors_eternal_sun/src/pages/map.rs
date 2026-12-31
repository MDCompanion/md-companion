// SPDX-License-Identifier: GPL-3.0-only
//! The Map page: a sheet of graph paper that fills in as the party walks, or the land above ground in the game's own art,
//! with the ways to the book's other pages beside it.

use super::art::square_at;
use super::book::{head, missing};
use super::{party, Ask, Leaf, Pages, P};
use crate::companion::{Book, How, SheetView, Spot, Views};
use crate::guide::ShownNote;
use crate::survey::Survey;
use mdpages::crawl::{self, Look, Party, Sheet, Shown, Square, Way};
use mdpages::map::{At, Follow, Map, Open};
use mdpages::ui::{Colour, Pen, Tap};
use mdpages::{Act, Room};

pub const GOLD: Colour = [0xff, 0xdc, 0x62, 255];
const GREEN: Colour = [0x7f, 0xd6, 0xa2, 255];
const RED: Colour = [0xfc, 0x88, 0x6a, 255];
const WALL: Colour = [0xef, 0xe4, 0xc7, 255];
const DOOR: Colour = [0xef, 0xab, 0x50, 255];
const WALKED: Colour = [0x48, 0x65, 0x68, 255];
const PAPER: Colour = [0x10, 0x16, 0x20, 255];
const LINE: Colour = [0x24, 0x30, 0x3c, 255];
const LAYOUT: Colour = [0x27, 0x38, 0x45, 255];

const COLOURS: Look = Look {
    paper: [0x08, 0x0b, 0x10, 255],
    line: [0x1b, 0x26, 0x30, 255],
    walked: WALKED,
    seen: [0x26, 0x3a, 0x40, 255],
    layout: [0x1c, 0x2a, 0x34, 255],
    wall: WALL,
    faint_wall: [0x8d, 0x8a, 0x80, 255],
    door: DOOR,
    hidden: [0xc7, 0x9b, 0xf0, 255],
    stairs: GREEN,
    pin: RED,
    party: GOLD,
    letter: [255; 4],
    way: GOLD,
};
/// Game pixels across the land's picture when it opens.
const ACROSS: f32 = 2400.0;
/// Half the side of a member's body in pixels: its place is the corner.
const HALF_BODY: i32 = 12;

/// The letter each note has on the sheet and in the list.
pub fn letter_of(i: usize) -> String {
    char::from(b'A' + (i % 26) as u8).to_string()
}

/// A floor's sheet as the shared first-person map takes it; none for the land.
pub fn crawl_of(sheet: &SheetView, notes: &[ShownNote]) -> Option<Sheet> {
    if sheet.land.is_some() {
        return None;
    }
    let square = |q: &crate::companion::SheetSquare| Square {
        x: q.x,
        y: q.y,
        how: match q.how {
            How::Walked => crawl::How::Walked,
            How::Seen => crawl::How::Seen,
            How::Layout => crawl::How::Layout,
        },
        sides: q.sides,
    };
    Some(Sheet {
        w: sheet.w,
        h: sheet.h,
        squares: sheet.squares.iter().map(square).collect(),
        party: sheet.party.map(|p| Party { x: p.x, y: p.y, facing: p.facing }),
        stairs: sheet.ways.clone(),
        pins: sheet.pins.iter().map(|p| [p.x, p.y]).collect(),
        letters: notes.iter().enumerate().map(|(i, n)| ([n.x - sheet.left, n.y - sheet.top], letter_of(i))).collect(),
    })
}

/// How far the stairs are, which way first, and the doors on it, in few words so that they stand large.
fn way_words(way: &Way) -> String {
    let [Some(from), Some(to)] = [way.path.first(), way.path.get(1)] else { return "At the stairs".into() };
    // Over the sheet's edge the floors join up.
    let first = match (to[0] - from[0], to[1] - from[1]) {
        (0, 1) | (0, ..=-2) => "south",
        (0, _) => "north",
        (1 | ..=-2, _) => "east",
        _ => "west",
    };
    let count = |n: i32, one: &str| format!("{n} {one}{}", if n == 1 { "" } else { "s" });
    let doors = if way.doors > 0 { format!(", {}", count(way.doors, "door")) } else { String::new() };
    format!("Way back: {}, {first}{doors}", count(way.steps() as i32, "step"))
}

/// What a floor's sheet says of the full layout, when the player asked for it.
fn layout_note(sheet: &SheetView) -> &'static str {
    match (sheet.layer == "full", sheet.full, sheet.checked) {
        (false, ..) => "",
        (_, true, _) => "Full layout shown.",
        (_, _, true) => "The full layout shows while you are here.",
        _ => "Full layout unavailable. This area is not checked yet.",
    }
}

pub const NOWHERE: &str = "No map in this scene.";

pub fn map<'a>(p: &mut P<'a>, pages: &'a Pages, v: &'a Views, room: Room<'a>) {
    let found = v.card.as_ref().filter(|c| c.kind == "found");
    p.el("div", &["wotes", "whole"], |p| {
        p.el("div", &["upper"], |p| match &v.map {
            _ if v.book.on => sheet_page(p, pages, v, room),
            Some(near) => ground(p, near),
            None => p.say("div", &[], NOWHERE),
        });
        if let Some(card) = found {
            party::card(p, card);
        }
    });
}

fn sheet_page<'a>(p: &mut P<'a>, pages: &'a Pages, v: &'a Views, room: Room<'a>) {
    let book = &v.book;
    let sheet = book.sheet.as_ref();
    let title = sheet.map_or("Map", |s| s.title);
    let at = sheet.and_then(|s| Some((s, s.party.filter(|p| p.facing >= 0)?)));
    let place = at.map_or(String::new(), |(s, p)| format!("  {}, {}", s.left + p.x, s.top + p.y));
    p.say("b", &[], &format!("{title}{place}"));
    let floor = sheet.and_then(|s| crawl_of(s, &book.notes));
    let way = floor.as_ref().and_then(|f| f.way_back(&f.stairs));
    let lines = floor.as_ref().filter(|f| f.party.is_some()).map(|f| {
        let back = way.as_ref().map(way_words);
        back.into_iter().chain([format!("Ahead: {}", f.ahead())]).collect::<Vec<_>>()
    });
    let turns = lines.is_some();
    p.el("div", &["bookrow"], |p| {
        p.el("div", &["chart"], |p| match (sheet, floor) {
            (Some(sheet), Some(floor)) => {
                let turn = if pages.facing { floor.facing() } else { 0 };
                let shown = floor.turn(turn);
                let way = way.map(|way| floor.turn_way(&way, turn));
                p.grip(&[], Act::Do(Ask::Map), move |pen| {
                    let (sheet_shown, way) = (&shown, way.as_ref());
                    pages.floor.draw(pen, &Shown { key: &sheet.key, sheet: sheet_shown, turn, way, look: &COLOURS, track: pages.track, whole: false });
                });
            }
            (Some(sheet), None) => {
                let here = v.land.at.filter(|_| book.here.as_ref() == Some(&sheet.key));
                p.grip(&[], Act::Do(Ask::Map), move |pen| land(pen, pages, sheet, here, room));
            }
            _ => {}
        });
        p.el("div", &["bookside"], |p| side(p, pages, v, turns));
    });
    if let Some(lines) = lines {
        p.el("div", &["bookline"], |p| lines.iter().for_each(|line| p.say("span", &[], line)));
    }
    if let Some(note) = sheet.filter(|s| s.land.is_none()).map(layout_note).filter(|note| !note.is_empty()) {
        p.say("div", &["small"], note);
    }
    missing(p, book);
}

fn side(p: &mut P, pages: &Pages, v: &Views, turns: bool) {
    let book = &v.book;
    let button = |p: &mut P, words: &str, ask: Ask| p.button(&[], Act::Do(ask), |p| p.text(words));
    if book.sheet.is_some() {
        button(p, if pages.track { "Track: On" } else { "Track: Off" }, Ask::Track);
    }
    if turns {
        button(p, if pages.facing { "Facing" } else { "North" }, Ask::Heading);
    }
    button(p, "Journal", Ask::Leaf(Leaf::Journal));
    if book.note_level != "off" {
        button(p, "Notes", Ask::Leaf(Leaf::Notes));
    }
    if v.map.as_ref().is_some_and(|m| m.facing.is_none()) {
        button(p, "Near", Ask::Leaf(Leaf::Near));
    }
    let Some(sheet) = &book.sheet else { return };
    if let Some(party) = sheet.party {
        button(p, "Pin", Ask::Leaf(Leaf::Pin(sheet.key.clone(), [sheet.left + party.x, sheet.top + party.y])));
    }
    if book.places.len() > 1 {
        // The place shown before or after this one in the order they were first entered.
        let at = book.places.iter().position(|p| p.key == sheet.key);
        let beside = |step: isize| at.and_then(|at| book.places.get(at.checked_add_signed(step)?));
        p.el("div", &["pair"], |p| {
            for (words, place) in [("<", beside(-1)), (">", beside(1))] {
                match place {
                    Some(place) => button(p, words, Ask::Look(Some(place.key.clone()))),
                    None => p.el("button", &["off"], |p| p.text(words)),
                }
            }
        });
        if book.here.as_ref() != Some(&sheet.key) {
            button(p, "Here", Ask::Look(None));
        }
    }
}

/// The land above ground: its picture under a cover over what is not seen, or squares until the game has given one.
fn land(pen: &mut Pen, pages: &Pages, sheet: &SheetView, here: Option<Spot>, room: Room) {
    let Some((land, cover)) = pages.art.land() else { return squares(pen, sheet) };
    let target = here.map(|at| [at.px + HALF_BODY, at.py + HALF_BODY].map(|v| v as f32));
    let follow = if pages.track { Follow::Walking } else { Follow::Never };
    let map = Map { unseen: Some(cover), follow, ..Map::new("land", land, target, Open::At(pen.width / ACROSS)) };
    pages.land.draw(pen, room.now, &map, |pen, at| {
        pages.art.walls(pen, at);
        marks(pen, at, sheet, room.unit);
    });
}

/// The stairs found, the player's pins and the party.
fn marks(pen: &mut Pen, at: &At, sheet: &SheetView, unit: f32) {
    let Some(land) = &sheet.land else { return };
    let square = crate::places::SQUARE as f32;
    let side = (2.2 * unit).max(square * at.scale[0] * 0.6).round();
    let edge = (0.4 * unit).round().max(2.0);
    let mut mark = |[x, y]: [f32; 2], colour| {
        let (left, top) = ((x - side / 2.0).round(), (y - side / 2.0).round());
        pen.fill(left - edge, top - edge, side + 2.0 * edge, side + 2.0 * edge, [0, 0, 0, 255]);
        pen.fill(left, top, side, side, colour);
    };
    let middle = |[x, y]: [i32; 2]| at.to([(x as f32 + 0.5) * square, (y as f32 + 0.5) * square]);
    land.ways.iter().for_each(|&way| mark(middle(way), GREEN));
    land.pins.iter().for_each(|pin| mark(middle([pin.x, pin.y]), RED));
    if let Some(party) = at.target {
        mark(at.to(party), GOLD);
    }
}

/// The land as squares with the ground of each: for the two seconds until its picture is made.
fn squares(pen: &mut Pen, sheet: &SheetView) {
    const CELLS: usize = 6;
    let s = (pen.width / sheet.w as f32).min(pen.height / sheet.h as f32).floor().max(1.0);
    let corner = |x: i32, y: i32| [x as f32 * s, y as f32 * s];
    pen.fill(0.0, 0.0, sheet.w as f32 * s, sheet.h as f32 * s, PAPER);
    for q in &sheet.squares {
        let [x, y] = corner(q.x, q.y);
        let (free, blocked) = if q.how == How::Walked { (WALKED, [0x22, 0x30, 0x3a, 255]) } else { (LAYOUT, [0x11, 0x18, 0x20, 255]) };
        pen.fill(x, y, s, s, free);
        let edge = |i: usize| (i as f32 * s / CELLS as f32).round();
        for (i, _) in q.ground.iter().flat_map(|g| g.bytes().enumerate()).filter(|c| c.1 == b'#') {
            let (cx, cy) = (i % CELLS, i / CELLS);
            pen.fill(x + edge(cx), y + edge(cy), edge(cx + 1) - edge(cx), edge(cy + 1) - edge(cy), blocked);
        }
        pen.fill(x, y, s, 1.0, LINE);
        pen.fill(x, y, 1.0, s, LINE);
    }
    let mut mark = |x: i32, y: i32, colour| {
        let [cx, cy] = corner(x, y).map(|at| at + s / 2.0);
        let half = (s * 0.6).round();
        pen.fill(cx - half, cy - half, 2.0 * half, 2.0 * half, colour);
    };
    sheet.ways.iter().for_each(|&[x, y]| mark(x, y, GREEN));
    sheet.pins.iter().for_each(|pin| mark(pin.x, pin.y, RED));
    sheet.party.iter().for_each(|p| mark(p.x, p.y, GOLD));
}

/// The square a tap on the map means, by its place on the floor or the land: only one that is walked or seen.
pub fn tapped(pages: &Pages, book: &Book, tap: Tap) -> Option<(String, [i32; 2])> {
    let sheet = book.sheet.as_ref()?;
    let square = if let Some(land) = &sheet.land {
        pages.art.land()?;
        let [x, y] = square_at(pages.land.place(tap.at)?);
        let cell = y * crate::places::LAND_SIDE + x;
        land.seen.0.get(cell as usize).filter(|seen| **seen).map(|_| [x, y])?
    } else {
        let floor = crawl_of(sheet, &[])?;
        let turn = if pages.facing { floor.facing() } else { 0 };
        let [x, y] = floor.turned_back(pages.floor.square(tap.at)?, turn);
        sheet.squares.iter().any(|q| [q.x, q.y] == [x, y]).then_some([sheet.left + x, sheet.top + y])?
    };
    Some((sheet.key.clone(), square))
}

const FACINGS: [&str; 4] = ["North", "East", "South", "West"];

/// The ground close by, or the squares found on this floor, with the line that says what the colours are.
pub fn ground<'a>(p: &mut P<'a>, v: &'a Survey) {
    let (title, key) = match v.facing {
        None => ("Nearby ground".to_string(), "Gold marks the leader. Green ground is open terrain."),
        Some(facing) => (
            format!("Dungeon · {} · {}, {}", FACINGS[facing as usize & 3], v.x, v.y),
            "Gold points ahead. Green: found floor. Ivory: walls. Amber: special edges.",
        ),
    };
    p.say("b", &[], &title);
    p.el("div", &["near"], |p| p.drawing(&[], move |pen| draw_ground(pen, v)));
    p.say("div", &["small"], key);
}

pub fn near<'a>(p: &mut P<'a>, v: &'a Views) {
    p.el("div", &["wotes"], |p| {
        head(p, "Close by");
        if let Some(survey) = &v.map {
            ground(p, survey);
        }
    });
}

fn draw_ground(pen: &mut Pen, v: &Survey) {
    let (w, h) = (v.width, v.height);
    let s = (pen.width / w as f32).min(pen.height / h as f32).floor().max(1.0);
    let left = ((pen.width - s * w as f32) / 2.0).round();
    pen.fill(left, 0.0, w as f32 * s, h as f32 * s, PAPER);
    let thick = (s / 8.0).round().max(1.0);
    let edges = |x: i32, y: i32| {
        let v = v.cells.get((y % h * w + x % w) as usize).copied().unwrap_or(0) & 15;
        (v % 3, v / 3)
    };
    for (x, y) in (0..h).flat_map(|y| (0..w).map(move |x| (x, y))).filter(|&(x, y)| v.cells[(y * w + x) as usize] & 16 != 0) {
        let (px, py) = (left + x as f32 * s, y as f32 * s);
        pen.fill(px, py, s, s, WALKED);
        let far = s - thick;
        let sides = [
            (edges(x, y).0, [px, py, s, thick]),
            (edges(x, y).1, [px, py, thick, s]),
            (edges(x, y + 1).0, [px, py + far, s, thick]),
            (edges(x + 1, y).1, [px + far, py, thick, s]),
        ];
        for (kind, [x, y, w, h]) in sides.into_iter().filter(|side| side.0 != 0) {
            pen.fill(x, y, w, h, if kind == 2 { DOOR } else { WALL });
        }
    }
    let [cx, cy] = [left + (v.x as f32 + 0.5) * s, (v.y as f32 + 0.5) * s];
    let Some(facing) = v.facing else { return pen.fill(cx - s * 0.44, cy - s * 0.44, s * 0.88, s * 0.88, GOLD) };
    let turn = |[x, y]: [f32; 2]| match facing {
        0 => [cx + x * s, cy + y * s],
        1 => [cx - y * s, cy + x * s],
        2 => [cx - x * s, cy - y * s],
        _ => [cx + y * s, cy - x * s],
    };
    pen.polygon(&[[0.0, -0.46], [0.39, 0.38], [0.0, 0.2], [-0.39, 0.38]].map(turn), GOLD);
}
