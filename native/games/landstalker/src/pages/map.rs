// SPDX-License-Identifier: GPL-3.0-only
//! The two maps: the plan of the room Nigel is in, and the place around it with its rooms joined. Both lie tilted as the
//! game shows them, or are seen from straight above. From above the grid is the room's own, so the top of the map is
//! up-right in the game: a pad whose Up walks up-right moves Nigel up the map.

use super::write::beside;
use super::{Ask, Sight, P};
use crate::area::{AreaView, MarkKind};
use crate::status::{step_kind, Diamond, Footing, RoomView, Step, WayOn};
use mdpages::map::Point;
use mdpages::ui::{Colour, Pen};
use mdpages::Act;
use shared::writer::{Letters, Writer, GAIN, GOLD};
use shared::zoom::{Land, Zoom};

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Look {
    #[default]
    Tilted,
    Top,
}

impl Look {
    pub fn read(words: Option<&str>) -> Look {
        if words == Some("top") { Look::Top } else { Look::Tilted }
    }

    pub fn name(self) -> &'static str {
        if self == Look::Top { "top" } else { "tilted" }
    }

    /// Where a place in cells lies on the map, in the map's own units: a cell is one unit square from above, and a diamond
    /// four units wide and two high when tilted.
    fn lay(self, x: f32, y: f32) -> Point {
        if self == Look::Top { [x, y] } else { [2.0 * (x - y), x + y] }
    }
}

/// A colour from its hue in degrees, and how strong and how light it is, from 0 to 1.
pub fn shade(hue: f32, strong: f32, light: f32) -> Colour {
    let a = strong * light.min(1.0 - light);
    let part = |t: f32| {
        let k = (t + hue / 30.0) % 12.0;
        (255.0 * (light - a * (k - 3.0).min(9.0 - k).clamp(-1.0, 1.0))).round() as u8
    };
    [part(0.0), part(8.0), part(4.0), 255]
}

const NIGEL: Colour = [0xff, 0xd3, 0x58, 255];
const WHITE: Colour = [255; 4];
const ITEM: Colour = [0xff, 0x89, 0xca, 255];

/// The floors in the colours of "From Nigel".
fn step_colour(step: Step) -> Colour {
    match step {
        Step::Level => shade(170.0, 0.36, 0.42),
        Step::Up => shade(105.0, 0.6, 0.52),
        Step::Wall => shade(20.0, 0.25, 0.2),
        Step::Drop => shade(215.0, 0.4, 0.34),
    }
}

/// Four arrows on the view from above, each pointing the way the game's picture has for that side.
fn compass(pen: &mut Pen) {
    let (w, h) = (pen.width, pen.height);
    let colour = pen.colour;
    let mut arrow = |x: f32, y: f32, dx: f32, dy: f32| {
        let long = w / 9.0;
        let (tip, tail) = ([x + dx * long, y + dy * long], [x - dx * long, y - dy * long]);
        pen.line(tail, tip, w / 28.0, colour);
        pen.line(tip, [tip[0] - dx * long * 1.2, tip[1]], w / 28.0, colour);
        pen.line(tip, [tip[0], tip[1] - dy * long * 1.2], w / 28.0, colour);
    };
    arrow(w / 2.0, h / 6.0, 1.0, -1.0);
    arrow(w / 6.0, h / 2.0, -1.0, -1.0);
    arrow(w * 5.0 / 6.0, h / 2.0, 1.0, 1.0);
    arrow(w / 2.0, h * 5.0 / 6.0, -1.0, 1.0);
}

/// Identify the active steering table. A cartridge may have refused a preference.
/// The console applies Tweaks before a frame. The unpatched cartridge at startup can't tell us this.
pub(super) fn steering(rom: &[u8]) -> Option<&'static str> {
    use shared::{facts::Edit, Bytes};
    let rule = crate::game::TWEAKS.iter().find(|t| t.id == "steering")?;
    for choice in rule.choices {
        let matches = |patched| choice.patch.edits.iter().all(|edit| {
            let Edit { at, expect, put } = *edit else { return false };
            let bytes = if patched { put } else { expect };
            rom.get(at as usize..).is_some_and(|r| r.starts_with(bytes))
        });
        if matches(true) {
            return Some(choice.label);
        }
        if matches(false) {
            return Some("Up depends on facing");
        }
    }
    // The French translation jumps to its own reader. Only name its known set of four
    // single-direction walkers in Up, Right, Down, Left order.
    if rom.u16(0x18fc) == 0x4ef9 && rom.address(0x18fe) == 0x1ffed0 {
        let walks = [1, 8, 2, 4].map(|index| rom.address(0x1ffefe + 4 * index));
        if walks == [0x1f7c, 0x1a48, 0x1c5c, 0x1df2] {
            return Some("Up walks up-left");
        }
    }
    None
}

pub(super) fn room<'a>(p: &mut P<'a>, s: Sight<'a>, v: &'a RoomView) {
    let look = s.pages.look;
    let top = look == Look::Top;
    p.el("div", &["land"], |p| {
        p.el("div", &["land-head"], |p| {
            p.say("div", &["title"], &format!("Room {}", v.room));
            if top {
                p.ornament(&["compass"], compass);
            }
            p.button(&[], Act::Do(Ask::Look), |p| p.text(if top { "View: Top-down" } else { "View: Tilted" }));
        });
        p.drawing(&["plan"], move |pen| draw_room(&mut Writer::new(pen, s.letters()), s, v));
    });
}

/// A height difference is never a prediction about how far a jump can carry Nigel.
fn footing(v: &RoomView, way: Option<&WayOn>) -> String {
    let on = match v.footing {
        Footing::Air => return "In the air".into(),
        Footing::Ladder => return "On a ladder".into(),
        Footing::Unknown => return String::new(),
        Footing::Floor => "On the floor",
        Footing::Object => "Gold outline underfoot",
    };
    let Some((way, height)) = way.and_then(|w| Some((w, w.height?))) else { return on.into() };
    if let Some(item) = way.item.as_ref().filter(|_| v.support == Some(0)) {
        // A named mark with a height is always the first visible object.
        return format!("Standing on the {}", item.name.to_ascii_lowercase());
    }
    let what = way.item.as_ref().map_or_else(|| "The floor at the ring".to_string(), |item| format!("The {} top", item.name.to_ascii_lowercase()));
    let difference = height - v.ground;
    let relative = match step_kind(height, v.ground) {
        Step::Level => "level with you",
        Step::Wall => "above jump height",
        Step::Up if difference == 16 => "one level up",
        Step::Up => "higher",
        Step::Drop if difference == -16 => "one level down",
        Step::Drop => "lower",
    };
    format!("{what} is {relative}.")
}

fn draw_room(p: &mut Writer, s: Sight, v: &RoomView) {
    let early = crate::tables::WAYPOINTS.get(v.room).is_some();
    let way = v.guide.as_ref().filter(|_| early || s.views.guide.is_some_and(|g| g.how));
    let mut key = Key::default();
    key.add(p, Symbol::Nigel, "Nigel");
    if let Some(way) = way {
        key.add(p, Symbol::Ring, if early { "Way on" } else { "Approx. exit" });
        if let Some(item) = &way.item {
            key.add(p, Symbol::Item, item.name);
        }
    }
    if s.pages.from_nigel {
        key.next_line();
    }
    // In a jump the colours still tell the heights from the ground under Nigel: a floor that changed its colours at every
    // jump would flash.
    let relative = s.pages.from_nigel;
    if relative {
        for (step, label) in [(Step::Level, "Level"), (Step::Up, "Higher"), (Step::Wall, "Too high"), (Step::Drop, "Lower")] {
            key.add(p, Symbol::Height(step), label);
        }
    } else {
        key.add(p, Symbol::Levels, "Lighter is higher");
    }
    let (wide, body) = (p.width(), p.body());
    let mode = s.pages.steering.unwrap_or("");
    let orientation = if s.pages.look == Look::Top { format!("Map top is up-right. {mode}") } else { mode.to_string() };
    let caption = match s.pages.levels_above_floor {
        Some(1) => "1 level above floor".into(),
        Some(n) => format!("{n} levels above floor"),
        None => footing(v, way),
    };
    let mut lines = p.lines(&caption, wide, body);
    if !orientation.is_empty() {
        lines.extend(p.lines(orientation.trim_end(), wide, body));
    }
    if let Some(way) = way {
        if early {
            lines.extend(p.lines(&way.hint, wide, body));
        } else {
            // The Goals page keeps the entire route, including the later doors and any locks.
            lines.push("See Goals for the route.".into());
        }
    }
    // Keep the same space for the footing while Nigel jumps. A long route can't crowd out the floor.
    let gap = (p.body() * 0.25).round();
    let captions = lines.len() as f32 * p.line();
    let high = (p.height() - captions - key.height(p) - gap).max(1.0);
    p.pen.within([0.0, 0.0, wide, high], |pen| {
        plan(pen, v, s.pages.look, relative, s.room.unit, high, way);
    });
    key.draw(p, high + gap);
    let mut y = high + gap + key.height(p);
    for (i, words) in lines.iter().enumerate() {
        let x = (wide - p.measure(words)) / 2.0;
        p.text(words, x, y, (i == 0).then_some(NIGEL));
        y += p.line();
    }
}

/// The marks in the map's units: the ring's radius and line, half the item's square, Nigel's dot and its edge, the outline
/// of a thing.
struct Marks {
    ring: f32,
    ring_line: f32,
    item: f32,
    player: f32,
    player_line: f32,
    thing_line: f32,
}

const TILTED: Marks = Marks { ring: 2.0, ring_line: 0.7, item: 1.0, player: 1.5, player_line: 0.55, thing_line: 0.35 };
const FROM_ABOVE: Marks = Marks { ring: 0.8, ring_line: 0.25, item: 0.35, player: 0.5, player_line: 0.18, thing_line: 0.12 };

/// Left, top, width and height of the room in the map's units.
fn frame(v: &RoomView, look: Look) -> [f32; 4] {
    let (mut left, mut top, mut right, mut bottom) = (i32::MAX, i32::MAX, i32::MIN, i32::MIN);
    for [x, y] in v.cells().map(|(x, y, _)| [x, y]).chain([[v.x, v.y]]) {
        let [a, b] = if look == Look::Top { [x, y] } else { [x - y, x + y] };
        (left, right) = (left.min(a), right.max(a));
        (top, bottom) = (top.min(b), bottom.max(b));
    }
    let (wide, high) = ((right - left) as f32, (bottom - top) as f32);
    match look {
        Look::Top => [left as f32 - 1.0, top as f32 - 1.0, wide + 3.0, high + 3.0],
        Look::Tilted => [left as f32 * 2.0 - 3.0, top as f32 - 1.0, 2.0 * wide + 6.0, high + 4.0],
    }
}

fn plan(pen: &mut Pen, v: &RoomView, look: Look, from_nigel: bool, unit: f32, room: f32, way: Option<&WayOn>) {
    let [left, top, wide, high] = frame(v, look);
    let from_above = look == Look::Top;
    // Keep the edge of a mark inside the drawing even on narrow ledges at the edge of a room.
    let pad = 2.5 * unit;
    let scale = |w: f32, h: f32, most: f32| {
        let fits = ((pen.width - pad * 2.0) / w).min((room - pad * 2.0) / h);
        fits.min(most * unit).floor().max(1.0)
    };
    // A tilted cell is four units wide, one from above a single unit: that one may grow as large.
    let k = scale(wide, high, if from_above { 16.0 } else { 4.0 });
    let corner = [((pen.width - wide * k) / 2.0).round(), ((room - high * k) / 2.0).round()];
    let at = |x: f32, y: f32| {
        let [a, b] = look.lay(x, y);
        [corner[0] + (a - left) * k, corner[1] + (b - top) * k]
    };
    let marks = if from_above {
        // From above the squares of a big room are small, and its marks with them. They are never drawn smaller than the
        // tilted view would draw them here.
        let [_, _, w, h] = frame(v, Look::Tilted);
        let grow = (TILTED.player * scale(w, h, 4.0) / (FROM_ABOVE.player * k)).max(1.0);
        let m = FROM_ABOVE;
        Marks {
            ring: m.ring * grow,
            ring_line: m.ring_line * grow,
            item: m.item * grow,
            player: m.player * grow,
            player_line: m.player_line * grow,
            ..m
        }
    } else {
        TILTED
    };
    let height = |level: i32| if from_nigel { step_colour(step_kind(level * 16, v.ground)) } else { floor_colour(level) };
    pen.fill(0.0, 0.0, pen.width, room, DARK);
    if from_above {
        // A thin dark line keeps the squares apart.
        let line = (k * 0.06).max(1.0).round();
        for (x, y, level) in v.cells() {
            let [a, b] = at(x as f32, y as f32);
            pen.fill(a, b, k, k, [0x16, 0x10, 0x1f, 255]);
            pen.fill(a, b, k - line, k - line, height(level));
        }
    } else {
        for (y, row) in (0..).zip(&v.rows) {
            // Cells of one height beside each other are one shape.
            let mut x = 0;
            for run in row.as_bytes().chunk_by(|a, b| a == b) {
                let from = x;
                x += run.len();
                if let Some(level) = char::from(run[0]).to_digit(16) {
                    let (x0, x1, y0) = (from as f32, x as f32 + LAP / k, y as f32);
                    let y1 = y0 + 1.0 + LAP / k;
                    pen.polygon(&[at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)], height(level as i32));
                }
            }
        }
    }
    // Give each change of level a dark seam and light the higher lip. Only compare
    // neighbouring floor cells, never the empty space outside a room.
    let thickness = (k * if from_above { 0.12 } else { 0.26 }).clamp(1.0, unit.max(1.0) * 0.45 + 1.0);
    for (y, row) in v.rows.iter().enumerate() {
        for (x, here) in row.bytes().enumerate().filter(|&(_, c)| c != b' ') {
            let (a, b) = (x as f32, y as f32);
            for (dx, dy) in [(1, 0), (0, 1)] {
                let Some(&next) = v.rows.get(y + dy).and_then(|r| r.as_bytes().get(x + dx)) else { continue };
                if next == b' ' || next == here {
                    continue;
                }
                let (dx, dy) = (dx as f32, dy as f32);
                let lip = if next > here { 1.0 } else { -1.0 };
                let offset = lip * thickness / (k * if from_above { 1.0 } else { 1.8 });
                let edge = |n: f32| (at(a + dx + dx * n, b + dy + dy * n), at(a + 1.0 + dx * n, b + 1.0 + dy * n));
                let (start, end) = edge(0.0);
                pen.line(start, end, thickness * 1.5, DARK);
                let (start, end) = edge(offset);
                pen.line(start, end, thickness, [0xbc, 0xee, 0xe4, 195]);
            }
        }
    }
    // Draw the support last so another object's footprint cannot cover its outline.
    let others = v.things.iter().enumerate().filter(|(i, _)| Some(*i) != v.support);
    let support = v.support.and_then(|i| v.things.get(i).map(|t| (i, t)));
    for (i, t) in others.chain(support) {
        let [x0, x1, y0, y1] = [t.x0, t.x1, t.y0, t.y1].map(|n| n as f32);
        let corners = [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];
        if from_nigel {
            pen.polygon(&corners, step_colour(step_kind(t.top, v.ground)));
        }
        let line = (marks.thing_line * k).max(1.5);
        let (width, colour) = if Some(i) == v.support { ((line * 2.0).max(2.0), NIGEL) } else { (line, [0xf4, 0xf1, 0xff, 255]) };
        for edge in 0..4 {
            if Some(i) == v.support {
                pen.line(corners[edge], corners[(edge + 1) % 4], width + 3.0, DARK);
            }
            pen.line(corners[edge], corners[(edge + 1) % 4], width, colour);
        }
    }
    let middle = |x: f32, y: f32| at(x + 0.5, y + 0.5);
    // The way onward and the marked item are kept on the tilted plan's own lines.
    let cell = |d: Diamond| middle((d.u + d.v) as f32 / 2.0, (d.v - d.u) as f32 / 2.0);
    let [nx, ny] = middle(v.x as f32, v.y as f32);
    let player = (marks.player * k).max(unit * 1.5);
    let edge = (marks.player_line * k / 2.0).max(unit * 0.4);
    if let Some(way) = way {
        let [x, y] = cell(way.target);
        // Leave the ring visible even when Nigel stands exactly on the mark.
        let thick = (marks.ring_line * k).max(unit * 0.55);
        let radius = (marks.ring * k).max(player + edge + thick);
        ring(pen, [x, y], radius, thick + 2.0, DARK);
        ring(pen, [x, y], radius, thick, WHITE);
        if let Some(item) = &way.item {
            let [x, y] = cell(Diamond { u: item.u, v: item.v });
            let half = (marks.item * k).max(unit * 1.1);
            if (x - nx).abs().max((y - ny).abs()) < player + edge {
                // Keep the pink corners visible when the dot covers the item.
                let side = player + edge + thick;
                pen.edge(x - side, y - side, 2.0 * side, 2.0 * side, thick, ITEM);
            } else {
                pen.fill(x - half - 2.0, y - half - 2.0, half * 2.0 + 4.0, half * 2.0 + 4.0, DARK);
                pen.fill(x - half, y - half, half * 2.0, half * 2.0, ITEM);
            }
        }
    }
    pen.circle(nx, ny, player + edge, 0.0, DARK);
    pen.circle(nx, ny, player, 0.0, NIGEL);
}

fn floor_colour(level: i32) -> Colour {
    shade(170.0, 0.36, 0.27 + level as f32 * 0.03)
}

/// Shapes beside each other have smooth sides, through which the ground would shine: each reaches this many pixels under
/// the ones drawn after it.
const LAP: f32 = 0.7;

/// A circle's line of this thickness, half of it outside.
fn ring(pen: &mut Pen, [x, y]: Point, radius: f32, thick: f32, colour: Colour) {
    pen.circle(x, y, radius + thick / 2.0, thick, colour);
}

/// The key uses the same shapes as the map. Each symbol and its label stay on one line.
const MARKS: [(MarkKind, Colour, &str); 7] = [
    (MarkKind::Chest, [0xff, 0xd2, 0x00, 255], "Chest"),
    (MarkKind::Opened, [0xff, 0xd2, 0x00, 255], "Opened"),
    (MarkKind::Key, WHITE, "Key"),
    (MarkKind::Switch, [0xff, 0x9f, 0x4a, 255], "Switch"),
    (MarkKind::Lock, [0xff, 0x6b, 0x5e, 255], "Locked"),
    (MarkKind::Save, [0xc9, 0xb3, 0xff, 255], "Priest"),
    (MarkKind::Life, ITEM, "Life Stock"),
];
const FRESH: Colour = [0x5c, 0xe1, 0xe6, 255];
const AWAY: Colour = [0xc9, 0xb3, 0xff, 255];
const DARK: Colour = [0x0b, 0x09, 0x11, 255];

#[derive(Clone, Copy)]
enum Symbol {
    Nigel,
    Ring,
    Item,
    Levels,
    Height(Step),
    Way,
    Fresh,
    Exit,
    Numbers,
    Mark(MarkKind),
}

impl Symbol {
    fn draw(self, pen: &mut Pen, [x, y]: Point, m: f32) {
        let side = m * 2.0;
        match self {
            Self::Nigel => {
                pen.circle(x, y, m + 2.0, 0.0, DARK);
                pen.circle(x, y, m, 0.0, NIGEL);
            }
            Self::Ring => ring(pen, [x, y], m, m * 0.4, WHITE),
            Self::Item => pen.fill(x - m, y - m, side, side, ITEM),
            Self::Levels => {
                for (i, level) in [1, 7, 13].into_iter().enumerate() {
                    pen.fill(x - m * 1.5 + i as f32 * m, y - m, m, side, floor_colour(level));
                }
            }
            Self::Height(step) => {
                pen.fill(x - m, y - m, side, side, step_colour(step));
                pen.edge(x - m, y - m, side, side, 1.5, WHITE);
            }
            Self::Way => pen.line([x - m, y], [x + m, y], m * 0.55, GAIN),
            Self::Fresh => pen.fill(x - m, y - m, side, side, FRESH),
            Self::Exit => pen.polygon(&[[x, y - m], [x + m, y + m], [x - m, y + m]], AWAY),
            Self::Numbers => {}
            Self::Mark(kind) => draw_mark(pen, kind, [x, y], m * 0.85),
        }
    }
}

#[derive(Default)]
struct Key {
    entries: Vec<(Symbol, &'static str, usize, f32)>,
    widths: Vec<f32>,
}

impl Key {
    fn next_line(&mut self) {
        self.widths.push(0.0);
    }

    fn add(&mut self, p: &mut Writer, symbol: Symbol, label: &'static str) {
        let gap = p.body() * 0.72;
        let icon = if matches!(symbol, Symbol::Numbers) { 0.0 } else { p.body() * 1.22 };
        let width = icon + p.measure(label);
        if self.widths.last().is_none_or(|last| last + gap + width > p.width()) {
            self.next_line();
        }
        let row = self.widths.len() - 1;
        let x = if self.widths[row] > 0.0 { self.widths[row] + gap } else { 0.0 };
        self.entries.push((symbol, label, row, x + icon));
        self.widths[row] = x + width;
    }

    fn height(&self, p: &Writer) -> f32 {
        self.widths.len() as f32 * p.line()
    }

    fn draw(&self, p: &mut Writer, top: f32) {
        let body = p.body();
        for &(symbol, label, row, offset) in &self.entries {
            let x = (p.width() - self.widths[row]) / 2.0 + offset;
            let y = top + row as f32 * p.line();
            symbol.draw(p.pen, [x - body * 0.72, y + body * 0.55], body * 0.31);
            p.text(label, x, y, None);
        }
    }
}

// A tap changes the choice immediately, before a fresh reading of the room.
fn show_mark(guide: super::Guide, kind: MarkKind) -> bool {
    if kind == MarkKind::Life { guide.life } else { guide.marks }
}

fn area_key(p: &mut Writer, v: &AreaView, guide: super::Guide, roomy: bool) -> Key {
    let mut key = Key::default();
    key.add(p, Symbol::Nigel, "Nigel");
    if guide.how && !v.path.is_empty() {
        key.add(p, Symbol::Way, "Route");
    }
    if v.ways.iter().any(|w| w.fresh) {
        key.add(p, Symbol::Fresh, "Untried door");
    }
    if roomy && v.ways.iter().any(|w| !w.fresh) {
        key.add(p, Symbol::Exit, "Exit");
    }
    if roomy && !v.links.is_empty() {
        key.add(p, Symbol::Numbers, "Same number, same door");
    }
    for (kind, _, label) in MARKS {
        if show_mark(guide, kind) && v.marks.iter().any(|m| m.kind == kind) {
            key.add(p, Symbol::Mark(kind), label);
        }
    }
    key
}

/// How the area's map lies on the page. It is kept from one drawing to the next, for the fingers.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Lie {
    look: Look,
    /// The map's box on the page.
    pub at: Point,
    /// The rooms seen, in the map's units.
    pub land: Land,
}

impl Lie {
    fn new(v: &AreaView, look: Look, at: Point, room: Point) -> Lie {
        let step = v.step as f32;
        let mut land = [f32::INFINITY, f32::INFINITY, f32::NEG_INFINITY, f32::NEG_INFINITY];
        for r in &v.rooms {
            for (x, y, long, _) in runs(&r.rows) {
                let (x0, y0) = (r.x as f32 + x * step, r.y as f32 + y * step);
                for (x, y) in [(x0, y0), (x0 + long * step, y0), (x0, y0 + step), (x0 + long * step, y0 + step)] {
                    let [a, b] = look.lay(x, y);
                    land = [land[0].min(a), land[1].min(b), land[2].max(a), land[3].max(b)];
                }
            }
        }
        let (pad, across) = if look == Look::Top { (2.0, 24.0) } else { (5.0, 70.0) };
        let sides = [land[0] - pad, land[1] - pad, land[2] + pad, land[3] + pad];
        let nigel = look.lay(v.nigel.x as f32 + 0.5, v.nigel.y as f32 + 0.5);
        Lie { look, at, land: Land { sides, here: Some(nigel), room, most: room[0] / across } }
    }

    /// The zoom that shows the rooms round Nigel; none where all of the place shows as large.
    pub fn near(&self) -> Option<Zoom> {
        self.land.near((self.land.room[0] / if self.look == Look::Top { 56.0 } else { 170.0 }).round())
    }
}

/// The runs of a room's rows, without the empty ones: column, row, length and level.
fn runs(rows: &[String]) -> impl Iterator<Item = (f32, f32, f32, u32)> + '_ {
    (0..).zip(rows).flat_map(|(y, row)| {
        let mut x = 0;
        row.as_bytes().chunks_exact(2).filter_map(move |run| {
            let (from, long) = (x, i32::from(run[1]) - 48);
            x += long;
            char::from(run[0]).to_digit(16).map(|level| (from as f32, y as f32, long as f32, level))
        })
    })
}

pub fn area<'a>(p: &mut P<'a>, s: Sight<'a>, v: &'a AreaView) {
    let letters = s.letters();
    let guide = s.views.guide.unwrap_or_default();
    p.el("div", &["land"], |p| {
        p.grip(&["sheet"], Act::Do(Ask::Area), move |pen| draw_area(pen, letters, s, v));
        p.el("div", &["bar"], |p| {
            p.button(&[], Act::Do(Ask::Whole), |p| p.text(if s.pages.is_near.get() { "Whole place" } else { "Round Nigel" }));
            super::guide_button(p, Ask::Marks, guide.marks, "Show chests", "Hide chests");
            super::guide_button(p, Ask::How, guide.how, "Show way", "Hide way");
        });
    });
}

fn draw_area(pen: &mut Pen, letters: Letters, s: Sight, v: &AreaView) {
    let p = &mut Writer::new(pen, letters);
    let look = s.pages.look;
    let guide = s.views.guide.unwrap_or_default();
    let path = if guide.how { &v.path[..] } else { &[] };
    let top = (p.head() * 1.35).round();
    let body = p.body();
    let lay = |p: &mut Writer, roomy: bool| {
        let key = area_key(p, v, guide, roomy);
        let high = (p.height() - top - key.height(p) - body * 0.3).max(40.0);
        (Lie::new(v, look, [0.0, top], [p.width(), high]), key)
    };
    let first = lay(p, true);
    let zoom = s.pages.zoom.unwrap_or_else(|| first.0.near());
    // Numbers and the doors out of the place only where they have room to stand apart.
    let roomy = first.0.land.plan(zoom).cell * if look == Look::Top { 8.0 } else { 16.0 } >= body * 1.4;
    let (lie, key) = if roomy { first } else { lay(p, false) };
    s.pages.show_lie(lie, zoom.is_some());
    let plan = lie.land.plan(zoom);
    let [wide, high] = lie.land.room;
    let k = plan.cell;
    let at = |x: f32, y: f32| {
        let [a, b] = look.lay(x, y);
        [wide / 2.0 + (a - plan.centre[0]) * k, top + high / 2.0 + (b - plan.centre[1]) * k]
    };
    p.pen.fill(0.0, top, wide, high, DARK);
    p.pen.within([0.0, top, wide, high], |pen| {
        let p = &mut Writer::new(pen, letters);
        draw_floors(p.pen, v, look, k, &at, [wide, top, top + high]);
        // Seen from above the squares are one unit, tilted they are two high.
        let one = k * if look == Look::Top { 1.0 } else { 2.0 };
        let m = if roomy { (one * 0.9).min(body * 0.36).max(body * 0.2) } else { body * 0.17 };
        let inside = |[x, y]: Point, r: f32| x >= r && x <= wide - r && y >= top + r && y <= top + high - r;
        let block = |p: &mut Writer, [x, y]: Point, half: f32, colour| p.fill(x - half, y - half, half * 2.0, half * 2.0, colour);
        for w in &v.ways {
            let [x, y] = at(w.x as f32 + 0.5, w.y as f32 + 0.5);
            if !inside([x, y], m) {
                continue;
            }
            if w.fresh {
                block(p, [x, y], m + 2.0, DARK);
                block(p, [x, y], m, FRESH);
            } else if roomy {
                p.pen.polygon(&[[x, y - m * 1.2], [x + m * 1.2, y + m], [x - m * 1.2, y + m]], AWAY);
            }
        }
        let thick = (m * 0.5).max(4.0);
        for hop in path {
            let end = |[x, y]: [f64; 2]| at(x as f32 + 0.5, y as f32 + 0.5);
            p.pen.line(end(hop.from), end(hop.to), thick, GAIN);
        }
        if let Some(next) = path.first().map(|hop| at(hop.to[0] as f32 + 0.5, hop.to[1] as f32 + 0.5)).filter(|&c| inside(c, m * 2.0)) {
            ring(p.pen, next, m * 1.8, thick, GAIN);
        }
        for t in v.marks.iter().filter(|t| show_mark(guide, t.kind)) {
            let c = at(t.x as f32 + 0.5, t.y as f32 + 0.5);
            if inside(c, m) {
                draw_mark(p.pen, t.kind, c, m);
            }
        }
        for l in v.links.iter().filter(|_| roomy) {
            let [x, y] = at(l.x as f32 + 0.5, l.y as f32 + 0.5);
            let words = l.n.to_string();
            let long = p.measure(&words);
            if inside([x, y], long.max(body) * 0.7) {
                p.fill(x - long / 2.0 - 4.0, y - body * 0.65, long + 8.0, body * 1.3, DARK);
                p.text(&words, x - long / 2.0, y - body * 0.55, Some(WHITE));
            }
        }
        let [x, y] = at(v.nigel.x as f32 + 0.5, v.nigel.y as f32 + 0.5);
        if inside([x, y], 0.0) {
            p.pen.circle(x, y, m * 1.35, 0.0, DARK);
            p.pen.circle(x, y, m, 0.0, NIGEL);
        }
    });
    let head = p.head();
    let end = p.sized(&format!("{} ", v.name), 0.0, 0.0, None, head);
    let told = format!("{} of {} rooms seen", v.seen, v.total);
    if end + p.measure(&told) <= wide {
        let y = beside(p);
        p.right(&told, wide, y, Some(GOLD));
    }
    key.draw(p, top + high + body * 0.3);
}

/// The floors of the rooms seen: Nigel's last, over a neighbour that shares a wall with it. `sides` are the right end, the
/// top and the bottom of the map's box; what lies outside is left out.
fn draw_floors(pen: &mut Pen, v: &AreaView, look: Look, scale: f32, at: &dyn Fn(f32, f32) -> Point, sides: [f32; 3]) {
    let step = v.step as f32;
    let (others, here): (Vec<_>, Vec<_>) = v.rooms.iter().partition(|r| !r.here);
    for r in others.into_iter().chain(here) {
        for (x, y, long, level) in runs(&r.rows) {
            let (x, y) = (r.x as f32 + x * step, r.y as f32 + y * step);
            let level = level as f32;
            let colour = if r.here { shade(170.0, 0.36, 0.3 + level * 0.03) } else { shade(228.0, 0.24, 0.26 + level * 0.025) };
            let lap = if look == Look::Top { 0.0 } else { LAP / scale };
            let (x1, y1) = (x + long * step + lap, y + step + lap);
            let corners = [at(x, y), at(x1, y), at(x1, y1), at(x, y1)];
            let all = |out: &dyn Fn(&Point) -> bool| corners.iter().all(out);
            if all(&|c| c[1] < sides[1]) || all(&|c| c[1] > sides[2]) || all(&|c| c[0] < 0.0) || all(&|c| c[0] > sides[0]) {
                continue;
            }
            if look == Look::Top {
                let ([x0, y0], [x1, y1]) = (corners[0].map(f32::round), corners[2].map(f32::round));
                pen.fill(x0, y0, x1 - x0, y1 - y0, colour);
            } else {
                pen.polygon(&corners, colour);
            }
        }
    }
}

fn draw_mark(pen: &mut Pen, kind: MarkKind, [x, y]: Point, m: f32) {
    let colour = MARKS.iter().find(|k| k.0 == kind).map_or(WHITE, |k| k.1);
    let mut block = |half: f32, colour| pen.fill((x - half).round(), (y - half).round(), (half * 2.0).round(), (half * 2.0).round(), colour);
    match kind {
        MarkKind::Lock => {
            for (thick, colour) in [(m * 0.9, DARK), (m * 0.5, colour)] {
                pen.line([x - m, y - m], [x + m, y + m], thick, colour);
                pen.line([x + m, y - m], [x - m, y + m], thick, colour);
            }
        }
        MarkKind::Switch => {
            pen.circle(x, y, m + 2.0, 0.0, DARK);
            pen.circle(x, y, m, 0.0, colour);
        }
        MarkKind::Key => {
            // A key has a bow and a tooth even when its colour can't be distinguished from a chest.
            for (thick, ink) in [(m * 0.42 + 3.0, DARK), (m * 0.42, colour)] {
                ring(pen, [x - m * 0.6, y], m * 0.5, thick, ink);
                pen.line([x - m * 0.1, y], [x + m, y], thick, ink);
                pen.line([x + m * 0.85, y], [x + m * 0.85, y + m * 0.65], thick, ink);
            }
        }
        MarkKind::Save => {
            for (thick, ink) in [(m * 0.6 + 3.0, DARK), (m * 0.6, colour)] {
                pen.line([x, y - m], [x, y + m], thick, ink);
                pen.line([x - m * 0.8, y - m * 0.25], [x + m * 0.8, y - m * 0.25], thick, ink);
            }
        }
        // Round its chest.
        MarkKind::Life => block(m * 1.6, colour),
        kind => {
            block(m + 2.0, DARK);
            block(m, colour);
            if kind == MarkKind::Opened {
                block(m * 0.55, DARK);
            }
        }
    }
}
