// SPDX-License-Identifier: GPL-3.0-only
//! The Map page: the area the party is in, drawn from its walls, or its ground outdoors. A tap on a square shows the
//! route and its number of steps; a second tap, or a long press, opens the pins. In a town the party can be sent
//! there. Full layout adds the squares not yet walked, dimmed.

use super::style::{button, can_walk, level, switch, unsaved, walk_line, walking, Sight, P};
use crate::layout::LayoutView;
use crate::pages::{Ask, Level, Picked, Switch, DOTS};
use crate::panels::{route_to, side_of, AutomapView, Pose, Square, SIDES, SIZE};
use crate::views::STOCK_PINS;
use crate::walk::way_for;
use crate::world::ground_colour;
use mdpages::map::{At, Map, Open, UNSEEN};
use mdpages::ui::{when, Colour, Land, Own, Pen};
use mdpages::Act;

/// Floor and wall colours: `BRIGHT` for walked squares, `DIM` for the others.
struct Colours {
    floor: Colour,
    wall: Colour,
    torch: Colour,
    door: Colour,
}
const BRIGHT: Colours = Colours { floor: [0x27, 0x30, 0x4a, 255], wall: [0xc9, 0xd1, 0xe4, 255], torch: [0xd9, 0xa5, 0x4a, 255], door: [0x6f, 0xb3, 0xe0, 255] };
const DIM: Colours = Colours { floor: [0x12, 0x17, 0x22, 255], wall: [0x59, 0x63, 0x7c, 255], torch: [0x6e, 0x57, 0x2f, 255], door: [0x4c, 0x82, 0xa6, 255] };
const WAY: Colour = [0x3f, 0x6b, 0x4a, 255];
const PICKED: Colour = [0x7f, 0xd0, 0x8f, 255];
const NOTE: Colour = [0xe0, 0x6f, 0xb0, 255];

/// The colour of a pin; any other note has `NOTE`.
fn pin_colour(text: &str) -> Option<Colour> {
    Some(match text {
        "locked" => [0xe0, 0xb1, 0x5a, 255],
        "come back" => [0x6f, 0xb3, 0xe0, 255],
        "danger" => [0xe0, 0x60, 0x60, 255],
        "shop" => [0x7f, 0xd0, 0x8f, 255],
        "quest" => [0xb0, 0x8a, 0xe8, 255],
        _ => return None,
    })
}

/// The area as it is drawn: the automap's, or the whole of it with Full layout on.
struct Area<'a> {
    cells: &'a [i32],
    outdoor: bool,
    party: Option<Pose>,
    /// "1" for each square walked; empty when every square shown was walked.
    walked: &'a [u8],
}

impl<'a> Area<'a> {
    fn of(map: &'a AutomapView, layout: &'a LayoutView) -> Self {
        if layout.cells.is_empty() {
            Area { cells: &map.cells, outdoor: map.outdoor, party: map.party, walked: &[] }
        } else {
            Area { cells: &layout.cells, outdoor: layout.outdoor, party: layout.party, walked: layout.visited.as_bytes() }
        }
    }

    fn walked(&self, at: usize) -> bool {
        self.walked.get(at).is_none_or(|&w| w == b'1')
    }

    fn colours(&self, at: usize) -> &'static Colours {
        if self.walked(at) { &BRIGHT } else { &DIM }
    }

    /// The colour of each square's floor or ground.
    fn floors(&self) -> Vec<Colour> {
        let floor = |(at, &cell): (usize, &i32)| {
            if cell < 0 {
                UNSEEN
            } else if !self.outdoor {
                self.colours(at).floor
            } else if self.walked(at) {
                ground_colour(cell)
            } else {
                let [r, g, b, _] = ground_colour(cell).map(|c| (f32::from(c) * 0.4).round() as u8);
                [r, g, b, 255]
            }
        };
        self.cells.iter().enumerate().map(floor).collect()
    }
}

fn land(floors: &[Colour]) -> Option<Land> {
    let side = SIZE as usize;
    Land::from_picture(side * DOTS, side * DOTS, |x, y| floors.get((side - 1 - y / DOTS) * side + x / DOTS).copied().unwrap_or(UNSEEN))
}

/// Left, top, right and bottom of a square on the page, in whole pixels.
fn sides(at: &At, square: Square) -> [f32; 4] {
    let dots = DOTS as f32;
    let [x, y] = [square.x as f32 * dots, (SIZE - 1 - square.y) as f32 * dots];
    let ([left, top], [right, bottom]) = (at.to([x, y]), at.to([x + dots, y + dots]));
    [left, top, right, bottom].map(f32::round)
}

fn walls(pen: &mut Pen, at: &At, area: &Area, thick: f32) {
    for (i, &cell) in area.cells.iter().enumerate().filter(|c| *c.1 >= 0) {
        let square = Square { x: i as i32 % SIZE, y: i as i32 / SIZE };
        let [left, top, right, bottom] = sides(at, square);
        let colours = area.colours(i);
        for side in SIDES {
            // Draws part of that side, between two fractions of its length.
            let mut part = |from: f32, to: f32, colour| {
                let along = |start: f32, end: f32| ((start + (end - start) * from).round(), ((end - start) * (to - from)).round());
                match *side {
                    "N" | "S" => {
                        let (x, long) = along(left, right);
                        pen.fill(x, if *side == "N" { top } else { bottom - thick }, long, thick, colour);
                    }
                    _ => {
                        let (y, long) = along(top, bottom);
                        pen.fill(if *side == "W" { left } else { right - thick }, y, thick, long, colour);
                    }
                }
            };
            match side_of(cell, side) {
                0 => {}
                // A door: a short bar in a gap of the wall.
                2 => {
                    part(0.0, 0.3, colours.wall);
                    part(0.3, 0.7, colours.door);
                    part(0.7, 1.0, colours.wall);
                }
                3 => part(0.0, 1.0, colours.torch),
                _ => part(0.0, 1.0, colours.wall),
            }
        }
    }
}

/// A white triangle that points the way the party faces.
fn party(pen: &mut Pen, at: &At, pose: Pose) {
    let [left, top, right, bottom] = sides(at, Square { x: pose.x, y: pose.y });
    let (x, y, cell) = ((left + right) / 2.0, (top + bottom) / 2.0, right - left);
    let [ax, ay] = match pose.facing {
        "S" => [0.0, 1.0],
        "E" => [1.0, 0.0],
        "W" => [-1.0, 0.0],
        _ => [0.0, -1.0],
    };
    // `grow` moves the three corners outwards, for the dark edge under the white triangle.
    let mut triangle = |grow: f32, colour| {
        let (tip, half, back) = (cell * 0.36 + grow * 2.6, cell * 0.252 + grow * 1.6, cell * 0.36 + grow);
        let corner = |ahead: f32, aside: f32| [x + ax * ahead - ay * aside, y + ay * ahead + ax * aside];
        pen.polygon(&[corner(tip, 0.0), corner(-back, half), corner(-back, -half)], colour);
    };
    triangle((cell / 32.0).max(1.0), [0x10, 0x10, 0x10, 255]);
    triangle(0.0, [255; 4]);
}

struct Marks {
    way: Vec<Square>,
    picked: Option<Square>,
}

fn chart<'a>(p: &mut P<'a>, s: Sight<'a>, edge: f32, marks: Marks) {
    let area = Area::of(s.map(), &s.pages.layout);
    let Some(land) = s.pages.area_land.from(area.floors(), |floors| land(floors)) else { return };
    let key = s.map().title.as_str();
    let own = Own { width: Some(edge), height: Some(edge), ..Own::default() };
    p.sized("div", &["chart"], own, |p| {
        p.grip(&[], Act::Do(Ask::Map), move |pen| {
            let target = area.party.map(|p| [p.x, SIZE - 1 - p.y].map(|n| (n as f32 + 0.5) * DOTS as f32));
            let thick = (0.3 * s.room.unit).round().max(2.0);
            s.pages.area.draw(pen, s.room.now, &Map::new(key, &land, target, Open::Fit), |pen, at| {
                let cell = DOTS as f32 * at.scale[0];
                if area.outdoor {
                    // A thin line separates squares of the same ground.
                    for n in 1..SIZE {
                        let [x, _, _, y] = sides(at, Square { x: n, y: n });
                        pen.fill(x - 1.0, 0.0, 1.0, pen.height, UNSEEN);
                        pen.fill(0.0, y - 1.0, pen.width, 1.0, UNSEEN);
                    }
                } else {
                    walls(pen, at, &area, thick);
                }
                for &step in &marks.way {
                    let [left, top, ..] = sides(at, step);
                    pen.fill((left + cell * 0.3).round(), (top + cell * 0.3).round(), (cell * 0.4).round(), (cell * 0.4).round(), WAY);
                }
                for note in &s.map().notes {
                    let [left, top, ..] = sides(at, Square { x: note.x, y: note.y });
                    let pin = pin_colour(&note.text);
                    pen.circle(left + cell * 0.78, top + cell * 0.24, cell * if pin.is_some() { 0.16 } else { 0.12 }, 0.0, pin.unwrap_or(NOTE));
                }
                if let Some(square) = marks.picked {
                    let [left, top, right, bottom] = sides(at, square);
                    let in_from = thick + 1.0;
                    pen.edge(left + in_from, top + in_from, right - left - 2.0 * in_from, bottom - top - 2.0 * in_from, thick, PICKED);
                }
                if let Some(pose) = area.party {
                    party(pen, at, pose);
                }
            });
        });
    });
}

/// The line for the square picked: where, how far, and its pin or note.
fn picked_line(map: &AutomapView, to: Square, way: Option<&Vec<Square>>) -> String {
    let how = match way {
        _ if map.party.is_some_and(|p| (p.x, p.y) == (to.x, to.y)) => "the party is here.".into(),
        Some(way) => format!("{} {}.", way.len(), if way.len() == 1 { "step" } else { "steps" }),
        None => "no way known yet.".into(),
    };
    let note = map.notes.iter().find(|n| (n.x, n.y) == (to.x, to.y)).map_or(String::new(), |n| format!(" Pin: {}.", n.text));
    format!("Square {}, {}: {how}{note}", to.x, to.y)
}

/// The line with Full layout on and no square picked. `usual`: how to use the map, or why it shows nothing.
fn layout_line(layout: &LayoutView, automap: bool, usual: &str) -> String {
    if !layout.why.is_empty() {
        return format!("{} {usual}", layout.why);
    }
    if layout.cells.is_empty() {
        return usual.into();
    }
    let record = if layout.record.is_empty() { String::new() } else { format!("{} ", layout.record) };
    format!("{record}Bright: walked. Dim: not yet. {}", if automap { usual } else { "Ways and pins need the Automap." })
}

/// The pins for the picked square, in place of the page.
fn pins(p: &mut P, map: &AutomapView, to: Square) {
    let note = map.notes.iter().find(|n| (n.x, n.y) == (to.x, to.y)).map(|n| n.text.as_str());
    let now = note.map_or(String::new(), |text| format!(" (now: {text})"));
    p.el("div", &["mm2 list"], |p| {
        p.say("div", &["title"], &format!("Pin on square {}, {}{now}", to.x, to.y));
        p.el("div", &["pins"], |p| {
            for &name in STOCK_PINS {
                button(p, &[], note == Some(name), Ask::Pin(name), name);
            }
            if note.is_some() {
                button(p, &[], false, Ask::Pin(""), "Remove pin");
            } else {
                p.say("button", &["off"], "Remove pin");
            }
            button(p, &[], false, Ask::Pins(false), "Back");
        });
    });
}

pub fn map<'a>(p: &mut P<'a>, s: Sight<'a>) {
    let (map, layout, unit) = (s.map(), &s.pages.layout, s.room.unit);
    let picked = s.pages.picked.filter(|t: &Picked| map.on && t.area == map.area).map(|t| t.square);
    if let Some(to) = picked.filter(|_| s.pages.pins) {
        return pins(p, map, to);
    }
    // The route a walk would take, or what is left of one under way.
    let going = walking(&s);
    let way = match (map.party, picked) {
        _ if going => Some(s.walk().way.clone()),
        (Some(_), Some(to)) if can_walk(&s) => way_for(map, to),
        (Some(at), Some(to)) => route_to(&map.cells, Square { x: at.x, y: at.y }, to, map.outdoor, &[]),
        _ => None,
    };
    let (width, height) = (s.room.width, s.room.height);
    let wide = width >= height * 1.25;
    // In the game's font the words beside the map need a wider column.
    let side = unit * if s.room.look.is_some() { 60.0 } else { 30.0 };
    let edge = if wide { height.min(width - side) } else { width.min(height - unit * 46.0) }.floor();
    let shown = (map.on || !layout.cells.is_empty()) && edge >= SIZE as f32;
    let usual = if !shown {
        map.why
    } else if can_walk(&s) {
        "Tap a square, then Walk there. Tap again or hold for pins."
    } else {
        "Tap a square for directions. Tap again or hold for pins."
    };
    let line = match picked {
        Some(to) if shown => picked_line(map, to, way.as_ref()),
        None if layout.on => layout_line(layout, map.on, usual),
        _ => usual.into(),
    };
    p.el("div", &["mm2 map", when(!wide, "tall")], |p| {
        let reached = way.is_some();
        if shown {
            let picked = if going { s.walk().target } else { picked };
            chart(p, s, edge, Marks { way: way.unwrap_or_default(), picked });
        }
        p.el("div", &["side"], |p| {
            p.say("div", &["title"], if map.on { &map.title } else { "Automap" });
            let calendar = s.calendar();
            let party = map.party.filter(|_| map.on).map(|p| format!("x {}, y {}, facing {}", p.x, p.y, p.facing));
            let about = party.iter().chain([&calendar.text]).chain(&calendar.warnings);
            let about: Vec<&str> = about.map(String::as_str).filter(|words| !words.is_empty()).collect();
            p.say("div", &["small"], &about.join(". "));
            unsaved(p, &s);
            p.say("div", &["small grow"], &line);
            let walk = walk_line(&s, picked.is_some());
            if !walk.is_empty() {
                p.say("div", &["small walkline", s.walk().state], walk);
            }
            p.el("div", &["buttons"], |p| {
                if going {
                    button(p, &[], true, Ask::StopWalk, "Stop walking");
                }
                if let Some(to) = picked {
                    let here = map.party.is_some_and(|p| (p.x, p.y) == (to.x, to.y));
                    if s.walk().on && !going {
                        if can_walk(&s) && !here && reached {
                            button(p, &[], false, Ask::Walk, "Walk there");
                        } else {
                            p.say("button", &["off"], "Walk there");
                        }
                    }
                    button(p, &[], false, Ask::Pins(true), "Pin");
                    return button(p, &[], false, Ask::Clear, "Clear");
                }
                let short = Some("Skill").filter(|_| s.settings.automap == "with");
                level(p, &s, &["wholerow"], false, Level::Automap, "Automap", short);
                switch(p, &["wholerow sharedrow"], s.settings.layout, Switch::Layout, "Full layout");
                switch(p, &["wholerow sharedrow"], s.settings.walk, Switch::Walk, "Tap to walk");
            });
        });
    });
}
