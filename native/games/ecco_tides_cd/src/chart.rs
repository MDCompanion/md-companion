// SPDX-License-Identifier: GPL-3.0-only
//! A notebook of the reef foreground. The camera is not the dolphin.
use super::level::Disc;
use mdpages::console::{colour, tile};
use mdpages::map::{Follow, Map, MapView, Open, UNSEEN};
use mdpages::ui::{Colour, Gesture, Land, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::ecco::Ecco;
use shared::follow::{Around, Follow as Timeline, Frame};
use shared::pages::Follows;
use std::cell::OnceCell;
use std::sync::Arc;
use widescreen::plane_cell;

// One chart pixel per foreground cell. Land stores pixels by 8x8 tile.
const W: usize = 32 * 16;
const H: usize = 16 * 16;
const WATER: Colour = [21, 76, 116, 255];
const NOTES: [(&str, Colour); 3] = [
    ("Return", [255, 192, 99, 255]),
    ("Explore", [121, 255, 196, 255]),
    ("Avoid", [255, 133, 174, 255]),
];
type Point = [i32; 2];

#[derive(Clone, Debug, PartialEq)]
pub(super) enum Ask {
    Pan,
    Overview,
    Set(usize),
    Clear(usize, Point),
}

pub(super) struct Chart {
    ratio: f32,
    view: MapView,
    pub(super) overview: bool,
    origin: Option<Point>,
    // Scenery beside the sampled picture, and the widths for the next after_frame call.
    sides: [i32; 2],
    incoming: [i32; 2],
    pending: Option<Point>,
    next_frame: Option<u64>,
    /// The level and map of the last sample, asked for when a hidden chart may return.
    level: Vec<u32>,
    marks: [Option<Point>; 3],
    dots: Vec<Colour>,
    land: OnceCell<Option<Arc<Land>>>,
    dirty: bool,
}

// Paint only terrain. A transparent foreground cell gets a water-coloured
// backing, never an inference that a passage is open.
fn sample(c: &Console, x: i32, y: i32) -> Colour {
    let entry = plane_cell(c.vdp, 0, x, y) as u16;
    let base = (entry as usize >> 13 & 3) * 16;
    let mut sum = [0u16; 3];
    for pixel in tile(&c.vdp.vram[..], entry) {
        let rgb = if pixel == 0 { WATER } else { colour(c.vdp.cram[base + pixel as usize]) };
        for i in 0..3 { sum[i] += rgb[i] as u16; }
    }
    [(sum[0] / 64) as u8, (sum[1] / 64) as u8, (sum[2] / 64) as u8, 255]
}

fn local([x, y]: Point) -> Point {
    [x.rem_euclid(W as i32 * 8), y.rem_euclid(H as i32 * 8)]
}

fn centre([x, y]: Point) -> [f32; 2] {
    [(x + 160) as f32 / 8.0, (y + 112) as f32 / 8.0]
}

fn index(col: i32, row: i32) -> usize {
    let (u, v) = (col as usize, row as usize);
    (v / 8 * (W / 8) + u / 8) * 64 + v % 8 * 8 + u % 8
}

// Only on recovery. Require matching detail across the view, not just open water.
fn same_reef(origin: Point, dots: &[Colour], read: impl Fn(i32, i32) -> Colour) -> bool {
    let [x, y] = local(origin);
    for side in [0, 20] {
        let mut colours = [WATER; 4];
        for dy in [3, 7, 11, 15, 19, 23] {
            for dx in [2, 7, 12, 17] {
                let (col, row) = (x / 8 + side + dx, y / 8 + dy);
                let old = dots[index(col, row)];
                if old == UNSEEN || old != read(col, row) { return false; }
                if old != WATER && !colours.contains(&old) {
                    if let Some(slot) = colours.iter_mut().find(|c| **c == WATER) { *slot = old; }
                }
            }
        }
        if colours.contains(&WATER) { return false; }
    }
    true
}

impl Chart {
    pub(super) fn new(ratio: f32) -> Self {
        Self { ratio, view: MapView::new(ratio), overview: false, origin: None, pending: None, next_frame: None, level: Vec::new(),
            sides: [0; 2], incoming: [0; 2],
            marks: [None; 3], dots: Vec::new(), land: OnceCell::new(), dirty: true }
    }

    /// Not in the opening reef, nor in a redraw of it.
    pub(super) fn is_idle(&self) -> bool {
        self.origin.is_none() && self.pending.is_none()
    }

    fn record(&mut self, c: &Console, origin: Point, sides: [i32; 2]) {
        // A strip can change without the camera moving.
        self.dirty |= self.sides != sides;
        self.sides = sides;
        if self.origin == Some(origin) { return; }
        self.origin = Some(origin);
        self.level = Disc::level_key(c.ram);
        self.dirty = true;
        self.dots.resize(W * H, UNSEEN);
        let [x, y] = local(origin);
        // Only complete cells in the original picture, regardless of Fill.
        for row in (y + 7) / 8..(y + 224) / 8 {
            for col in (x + 7) / 8..(x + 320) / 8 {
                let i = index(col, row);
                if self.dots[i] == UNSEEN {
                    self.dots[i] = sample(c, col, row);
                    self.land.take();
                }
            }
        }
    }
}

impl Follows for Chart {
    fn follow(&mut self) -> Option<&mut dyn Timeline> { Some(self) }
}

impl Timeline for Chart {
    fn open(&mut self, _: &[u8], _: u64, _: Around) { *self = Self::new(self.ratio); }
    fn jumped(&mut self, _: Frame, _: &str) { *self = Self::new(self.ratio); }
}

impl Game for Chart {
    type Ask = Ask;
    const STYLE: Style = Style { letters: [5.0, 6.0], look: &[], sheets: &["
        .reef { display:flex; flex-direction:column; height:100%; gap:.3em; color:#e8faff; font-size:calc(var(--mm) * 4.6); }
        .reef canvas { flex:1; min-height:45%; width:100%; }
        .reef .below { display:flex; flex-direction:column; gap:.3em; flex:0 1 auto; min-height:0; overflow:auto; }
        .reef .tools { display:flex; flex-wrap:wrap; gap:.35em; align-items:center; }
        .reef button { min-height:calc(var(--mm) * 10); background:#103550; color:#e8faff; border:2px solid #53caeb; border-radius:.45em; padding:0 .5em; }
        .reef .head { display:flex; flex-wrap:wrap; justify-content:space-between; gap:.3em; }
        .reef b { font-weight:bold; }
        .reef .low { color:#ff8578; }
        .reef .return { color:#ffc063; }
        .reef .explore { color:#79ffc4; }
        .reef .avoid { color:#ff85ae; }
    "] };

    fn beside(&mut self, sides: [i32; 2], _: &[i32]) {
        self.incoming = sides;
    }

    fn after_frame(&mut self, c: &Console, _: &mut Kept) {
        let sides = std::mem::take(&mut self.incoming);
        let previous = self.origin.or(self.pending);
        if previous.is_none() && c.frame % 4 != 0 { return; }
        let Some(origin) = crate::reef::camera(c.vdp, c.ram, c.more) else {
            if previous.is_some() { *self = Self::new(self.ratio); }
            return;
        };
        if let Some(prev) = previous {
            // Don't connect discontinuous cameras, including a wrapped edge.
            let jump = (0..2).any(|i| prev[i].abs_diff(origin[i]) > 192 ||
                local(prev)[i].abs_diff(local(origin)[i]) > 192);
            let elsewhere = self.pending.is_some() && self.level != Disc::level_key(c.ram);
            if self.next_frame != Some(c.frame) || jump || elsewhere {
                *self = Self::new(self.ratio);
            }
        }
        if c.frame % 4 == 0 {
            if crate::reef::matches(c.vdp, c.ram, c.more, 0, 0) {
                if self.pending.take().is_some() && !same_reef(origin, &self.dots, |x, y| sample(c, x, y)) {
                    *self = Self::new(self.ratio);
                }
                self.record(c, origin, sides);
            } else if self.origin.is_some() {
                // Hide immediately, even while swimming. A second missed sample discards the chart.
                self.pending = self.origin.take();
                self.dirty = true;
            } else if self.pending.is_some() {
                *self = Self::new(self.ratio);
            }
        }
        self.next_frame = c.frame.checked_add(1);
    }

    fn set_state(&mut self, _: &str, _: u64) { *self = Self::new(self.ratio); }
    fn changed(&mut self) -> bool { std::mem::take(&mut self.dirty) }
    fn entries(&self) -> Vec<Entry> { vec![Entry::new("reef", "Map")] }

    fn page<'a>(&'a self, _: &str, room: Room<'a>, p: &mut Page<'a, Act<Ask>>) {
        p.el("div", &["reef"], |p| {
            let Some(origin) = self.origin else {
                p.text(if self.pending.is_some() { "Checking the reef…" }
                    else { "The chart starts when the opening reef is visible." });
                return;
            };
            let land = self.land.get_or_init(|| {
                let grid = (0..(W * H / 64) as u16).collect();
                Land::new(W / 8, grid, self.dots.clone()).map(Arc::new)
            });
            let Some(land) = land else { return };
            let point = centre(local(origin));
            p.el("div", &["tools"], |p| {
                p.button(&[], Act::Do(Ask::Overview), |p| p.text(if self.overview { "Follow" } else { "Overview" }));
                p.text("White frame · game view");
            });
            p.grip(&[], Act::Do(Ask::Pan), move |pen| {
                let zoom = (pen.width / 96.0).min(pen.height / 64.0);
                let map = if self.overview {
                    Map::new("reef-all", land, None, Open::Fit)
                } else {
                    Map { follow: Follow::After(4.5), ..Map::new("reef", land, Some(point), Open::At(zoom)) }
                };
                self.view.draw(pen, room.now, &map, |pen, at| {
                    let [left, right] = self.sides.map(|n| n as f32 / 8.0);
                    let [x, y] = at.to([(point[0] - 20.0 - left).max(0.0), point[1] - 14.0]);
                    let [r, b] = at.to([(point[0] + 20.0 + right).min(W as f32), point[1] + 14.0]);
                    pen.edge(x, y, r - x, b - y, room.ratio, [255; 4]);
                    let [cx, cy] = at.to(point);
                    pen.circle(cx, cy, 0.8 * room.unit, 0.0, [255; 4]);
                    for (i, pin) in self.marks.iter().enumerate() {
                        if let Some(pos) = pin {
                            let [px, py] = at.to(centre(local(*pos)));
                            pen.circle(px, py, (2.0 + i as f32) * room.unit, room.unit, NOTES[i].1);
                        }
                    }
                });
            });
            // What stands under the map gives way to it, and scrolls when it does not fit.
            p.el("div", &["below"], |p| {
                p.el("div", &["tools"], |p| {
                    for (i, (name, _)) in NOTES.iter().enumerate() {
                        let (action, label) = match self.marks[i] {
                            Some(pos) => (Ask::Clear(i, pos), format!("Clear {name}")),
                            None => (Ask::Set(i), format!("+ {name}")),
                        };
                        p.button(&[], Act::Do(action), |p| p.text(&label));
                    }
                });
                for (i, mark) in self.marks.iter().enumerate() {
                    if let Some(pos) = mark {
                        let mut offset = Vec::new();
                        // Tenths of the original picture, which the player can judge by eye.
                        for (d, whole, a, b) in [(pos[0] - origin[0], 320, "left", "right"), (pos[1] - origin[1], 224, "up", "down")] {
                            let tenths = (d.abs() * 10 + whole / 2) / whole;
                            if tenths != 0 { offset.push(format!("{}.{} screens {}", tenths / 10, tenths % 10, if d < 0 { a } else { b })); }
                        }
                        let bearing = if offset.is_empty() { "near the white dot".into() } else { offset.join(", ") };
                        p.say("div", &[["return", "explore", "avoid"][i]], &format!("{} · {bearing}", NOTES[i].0));
                    }
                }
                p.say("div", &[], "+ marks the white dot at the original centre, even off screen. Marks can clear on redraw, scene change, exit or reload. Not a safe route.");
            });
        });
    }

    fn ask(&mut self, ask: Ask, _: &mut Kept) -> Option<&'static str> {
        self.origin?;
        match ask {
            Ask::Overview => {
                self.overview = !self.overview;
                self.view = MapView::new(self.ratio);
            }
            Ask::Set(i) if i < 3 && self.marks[i].is_none() => self.marks[i] = self.origin,
            Ask::Clear(i, pos) if i < 3 && self.marks[i] == Some(pos) => self.marks[i] = None,
            _ => return None,
        }
        self.dirty = true;
        None
    }

    fn moved(&mut self, ask: Ask, gesture: Gesture, now: f64) {
        if self.origin.is_some() && ask == Ask::Pan {
            self.view.moved(gesture, now);
            self.dirty = true;
        }
    }
    fn moving(&self, now: f64) -> bool { self.origin.is_some() && self.view.moving(now) }
}

#[test]
fn a_moved_view_recovers_only_over_recorded_terrain() {
    let world = |x: i32, y: i32| [x as u8, y as u8, 80, 255];
    let mut dots = vec![UNSEEN; W * H];
    for row in 0..28 {
        for col in 0..40 {
            dots[index(col, row)] = world(col, row);
        }
    }
    assert!(same_reef([16, 8], &dots, world));
    assert!(!same_reef([32, 0], &dots, world));
}

#[test]
fn a_redraw_needs_matching_terrain_on_both_sides() {
    let mut dots = vec![WATER; W * H];
    assert!(!same_reef([0, 0], &dots, |_, _| WATER));
    for x in [2, 7, 12, 17] {
        dots[index(x, 3)] = [x as u8, 20, 80, 255];
    }
    assert!(!same_reef([0, 0], &dots, |x, y| dots[index(x, y)]));
    for x in [22, 27, 32, 37] {
        dots[index(x, 3)] = [x as u8, 20, 80, 255];
    }
    assert!(same_reef([0, 0], &dots, |x, y| dots[index(x, y)]));
    assert!(!same_reef([0, 0], &dots, |x, y| if x == 37 { WATER } else { dots[index(x, y)] }));
}

#[test]
fn long_notes_leave_the_map_its_room() {
    use mdpages::ui::{Screen, Ui};
    let mut chart = Chart::new(2.0);
    chart.origin = Some([0, 0]);
    chart.dots = vec![WATER; W * H];
    chart.marks = [Some([320, 224]); 3];
    let screen = Screen { width: 1200.0, height: 480.0, unit: 8.0, ratio: 2.0 };
    let mut ui = Ui::<Act<Ask>>::new(screen, None, Chart::STYLE.sheets, (0.0, 0.0, "")).unwrap();
    ui.show(|p| chart.page("reef", Room::plain(screen, 0.0), p));
    assert!(ui.faults().is_empty());
    assert!(ui.rect(&Act::Do(Ask::Pan)).unwrap()[3] >= 0.45 * screen.height - 1.0);
    let below = ui.scrolled(|ask| matches!(ask, Act::Do(Ask::Clear(..))));
    assert!(below.is_some_and(|list| list.hidden > 0.0));
}
