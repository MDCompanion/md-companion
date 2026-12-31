// SPDX-License-Identifier: GPL-3.0-only
//! A chart of the scenery seen on this swim. One dot per 8 × 8 foreground cell.

use super::level::Level;
use super::{meters, part, percentage, warning, Ask, Reading, AIR_FULL, HEALTH_FULL};
use mdengine::renderer::{name_table_a, name_table_b};
use mdpages::console::{colour, tile};
use mdpages::map::{Follow, Map, MapView, Open, UNSEEN};
use mdpages::ui::{when, Colour, Land, Page};
use mdpages::{Act, Console, Room};
use shared::ecco::heard;
use shared::Bytes;
use std::cell::OnceCell;
use std::sync::Arc;

pub(super) const STYLE: &str = "
.bay { display: flex; flex-direction: column; height: 100%; gap: .3em; font-size: calc(var(--mm) * 4.6); color: #dfe4ec; }
.bay .head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: .3em; }
.bay b { color: #dfe4ec; font-weight: bold; }
.bay .water { color: #85e4ff; }
.bay .low, .eccos .danger { color: #ff8578; }
.bay button { color: #e5fbff; background: #163648; border: 2px solid #69bed5; border-radius: .4em; min-height: calc(var(--mm) * 10); padding: 0 .6em; }
.bay .tools { display: flex; flex-wrap: wrap; align-items: center; gap: .4em; }
.bay canvas { flex: 1; min-height: 45%; width: 100%; }
.bay .below { display: flex; flex-direction: column; gap: .3em; flex: 0 1 auto; min-height: 0; overflow: auto; }
";

// The opening bay only. The sub-CPU sets up the two plane records at $9EA8
// and $9EBC. Their map and block pointers address Program RAM.
const FRONT: i32 = 0x4484;
const BACK: i32 = 0x45a8;
const WIDTH: i32 = 64 * 16;
const HEIGHT: i32 = 8 * 16;
const WATER: i32 = 256;

struct Plane {
    record: i32,
    table: i32,
    x: i32,
    y: i32,
}

impl Plane {
    fn read(c: &Console, n: usize) -> Option<Self> {
        let (record, map, columns, rows, table) = if n == 0 {
            (FRONT, 0x69eb8, 64, 8, name_table_a(c.vdp))
        } else {
            (BACK, 0x6a10a, 48, 7, name_table_b(c.vdp))
        };
        let w = c.ram;
        if w.address(record + 24) != map || w.u16(record + 28) != columns * rows || w.u16(record + 30) != columns {
            return None;
        }
        // The VDP can be one scroll behind the new camera. Locate its copy
        // of the 512 × 256 plane nearest the game's current position.
        let near = |want: i32, seen: i32, size: i32| want + (seen - want + size / 2).rem_euclid(size) - size / 2;
        let scroll = (c.vdp.reg[13] as i32 & 63) * 1024 + 2 * n as i32;
        let x = near(w.s16(record + 8), -c.vdp.vram[..].u16(scroll), 512);
        let y = near(w.s16(record + 10), c.vdp.vsram[n] as i32, 256);
        (x >= 0 && y >= 0 && x + 320 <= columns * 128 && y + 224 <= rows * 128).then_some(Self { record, table, x, y })
    }

    // A cell counts only when the map and the displayed plane agree. At
    // $A1C0–$A1FC the game handles $FF separately from the two flip bits.
    fn cell(&self, c: &Console, x: i32, y: i32) -> Option<u16> {
        let (w, p, a) = (c.ram, c.more, self.record);
        let byte = p.u8(w.address(a + 24) + (y / 16) * w.u16(a + 30) + x / 16);
        let (block, h, v) = if byte == 255 {
            (0x363f8, false, false)
        } else {
            (w.address(a + 36 + 4 * (byte & 63)), byte & 128 != 0, byte & 64 != 0)
        };
        if !(0..=0x7fe00).contains(&block) || block & 1 != 0 {
            return None;
        }
        let col = (x & 15) ^ if h { 15 } else { 0 };
        let row = (y & 15) ^ if v { 15 } else { 0 };
        let entry = p.u16(block + (row * 16 + col) * 2) ^ (h as i32) << 11 ^ (v as i32) << 12;
        let held = c.vdp.vram[..].u16(self.table + 2 * ((y & 31) * 64 + (x & 63)));
        (entry == held).then_some(entry as u16)
    }
}

// Check each plane at its own scroll, including partially visible tiles.
// Neither plane may wrap to the far side of the bay in a margin.
pub(super) fn scenery_matches(c: &Console, left: i32, right: i32) -> bool {
    let Some(scene) = Scene::read(c) else { return false };
    for plane in [scene.front, scene.back] {
        let first = plane.x - left;
        let last = plane.x + 319 + right;
        if first < 0 || last >= c.ram.u16(plane.record + 30) * 128 {
            return false;
        }
        for row in plane.y / 8..=(plane.y + 223) / 8 {
            for col in first / 8..=last / 8 {
                if plane.cell(c, col, row).is_none() {
                    return false;
                }
            }
        }
    }
    true
}

struct Scene {
    front: Plane,
    back: Plane,
    ecco: [i32; 2],
}

impl Scene {
    fn read(c: &Console) -> Option<Self> {
        let w = c.ram;
        if w.len() != 0x40000 || c.more.len() != 0x80000 || w[0x4b0e] != 0 || w.u16(0x4a80) != WATER
            || c.vdp.reg[11] & 7 != 0 || c.vdp.reg[12] & 7 != 1 || c.vdp.reg[16] & 0x33 != 1
        {
            return None;
        }
        let front = Plane::read(c, 0)?;
        let back = Plane::read(c, 1)?;
        // $D43C projects Ecco into the picture. Read his own position,
        // since the camera looks ahead of him when he moves.
        let ecco = [0, 4].map(|i| w.u32(0x4c38 + i) as i32 >> 10);
        for (i, origin, length) in [(0, front.x, 320), (1, front.y, 224)] {
            let camera = w.u32(0x4c20 + 4 * i as i32) as i32;
            if camera != w.s16(FRONT + 8 + 2 * i as i32)
                || ecco[i] - camera != w.s16(0x4bd4 + 2 * i as i32)
                || !(origin..origin + length).contains(&ecco[i])
            {
                return None;
            }
        }
        Some(Scene { front, back, ecco })
    }

    fn entries(&self, c: &Console, x: i32, y: i32) -> Option<[u16; 2]> {
        // Sample the parallax layer where it passed behind this cell.
        let bx = (x * 8 + 4 - self.front.x + self.back.x) / 8;
        let by = (y * 8 + 4 - self.front.y + self.back.y) / 8;
        Some([self.front.cell(c, x, y)?, self.back.cell(c, bx, by)?])
    }
}

// Mean tile colours as on the cartridge chart. Keep scenery separate from
// moving sprites and never infer a path from a colour.
fn dot(c: &Console, entries: [u16; 2]) -> Colour {
    let mut behind = colour(c.vdp.cram[(c.vdp.reg[7] & 63) as usize]);
    for entry in entries.into_iter().rev() {
        let palette = (entry as usize >> 13 & 3) * 16;
        let mut sum = [0u16; 3];
        for index in tile(&c.vdp.vram[..], entry) {
            let pixel = if index == 0 { behind } else { colour(c.vdp.cram[palette + index as usize]) };
            for i in 0..3 {
                sum[i] += pixel[i] as u16;
            }
        }
        for i in 0..3 {
            behind[i] = (sum[i] / 64) as u8;
        }
    }
    behind
}

#[derive(Clone, Copy)]
struct Mark {
    point: [i32; 2],
    health: i32,
    lowest: i32,
    focused: bool,
}

pub(super) struct Bay {
    pub(super) view: MapView,
    ratio: f32,
    dots: Vec<Colour>,
    land: OnceCell<Option<Arc<Land>>>,
    ecco: Option<[i32; 2]>,
    mark: Option<Mark>,
    trail: std::collections::VecDeque<[i32; 2]>,
}

impl Bay {
    pub(super) fn new(ratio: f32) -> Self {
        Self { view: MapView::new(ratio), ratio, dots: Vec::new(), land: OnceCell::new(),
            ecco: None, mark: None, trail: Default::default() }
    }

    pub(super) fn mark_here(&mut self, current: Option<Reading>) {
        if let Some((point, s)) = self.ecco.zip(current) {
            self.mark = Some(Mark { point, health: s.health, lowest: s.health, focused: false });
        }
    }

    pub(super) fn focus_mark(&mut self, focused: bool) {
        if let Some(mark) = &mut self.mark {
            mark.focused = focused;
            self.view.centre();
        }
    }

    fn target(&self) -> Option<[i32; 2]> {
        self.mark.filter(|m| m.focused).map(|m| m.point).or(self.ecco)
    }

    pub(super) fn clear_mark(&mut self) {
        self.focus_mark(false);
        self.mark = None;
    }

    pub(super) fn dive_summary(&self) -> Option<String> {
        let mark = self.mark?;
        Some(format!("Health at mark {} · Lowest since {}",
            percentage(part(mark.health, HEALTH_FULL)), percentage(part(mark.lowest, HEALTH_FULL))))
    }

    pub(super) fn clear(&mut self) {
        *self = Self::new(self.ratio);
    }

    pub(super) fn observe(&mut self, c: &Console, current: Option<Reading>) -> bool {
        let scene = current.and_then(|_| Scene::read(c));
        let Some(scene) = scene.filter(|s| s.entries(c, s.ecco[0] / 8, s.ecco[1] / 8).is_some()) else {
            let changed = self.ecco.is_some();
            if changed {
                self.clear();
            }
            return changed;
        };
        let mut changed = self.ecco != Some(scene.ecco);
        if let (Some(mark), Some(s)) = (&mut self.mark, current) {
            mark.lowest = mark.lowest.min(s.health);
        }
        let first = self.ecco.is_none();
        // Retain samples of actual positions, not the camera or the cells
        // revealed around it. Never bridge a jump by inventing positions.
        if self.trail.back().is_none_or(|prev| {
            (prev[0] - scene.ecco[0]).abs().max((prev[1] - scene.ecco[1]).abs()) >= 12
        }) {
            if self.trail.len() >= 64 {
                self.trail.pop_front();
            }
            self.trail.push_back(scene.ecco);
        }
        self.ecco = Some(scene.ecco);
        if !first && c.frame % 4 != 0 {
            return changed;
        }
        if first {
            self.dots.resize((WIDTH * HEIGHT) as usize, UNSEEN);
        }
        // Only whole cells inside the console picture, in Land's 8 × 8
        // tile order. No interpolation between observations.
        let camera = &scene.front;
        for row in (camera.y + 7) / 8..(camera.y + 224) / 8 {
            for col in (camera.x + 7) / 8..(camera.x + 320) / 8 {
                let tile = row / 8 * (WIDTH / 8) + col / 8;
                let pixel = &mut self.dots[(tile * 64 + row % 8 * 8 + col % 8) as usize];
                if *pixel == UNSEEN {
                    if let Some(entries) = scene.entries(c, col, row) {
                        *pixel = dot(c, entries);
                        self.land.take();
                        changed = true;
                    }
                }
            }
        }
        changed
    }

    /// The bay is on the screen. Otherwise the map of the level stands here.
    pub(super) fn is_on(&self) -> bool {
        self.ecco.is_some()
    }

    pub(super) fn numbers<'a>(&self, level: &'a Level) -> Option<heard::Numbers<'a>> {
        if self.is_on() {
            level.heard.numbers(0, [WIDTH * 8, HEIGHT * 8])
        } else {
            level.whole.numbers(&level.heard)
        }
    }

    pub(super) fn page<'a>(&'a self, status: Option<Reading>, whole: &'a Level, display: super::DisplayChoices,
        numbers: Option<heard::Numbers<'a>>, room: Room<'a>, p: &mut Page<'a, Act<Ask>>) {
        p.el("div", &["bay"], |p| {
            let Some(([x, y], s)) = self.ecco.zip(status) else {
                if status.is_some() && whole.page(display.squares, display.log, numbers, room, p) {
                    return;
                }
                if let Some(s) = status {
                    p.say("b", &[when(warning(s).is_some(), "low")], &format!("Air {} · Health {}",
                        percentage(part(s.air, AIR_FULL)), percentage(part(s.health, HEALTH_FULL))));
                    if let Some(words) = warning(s) {
                        p.say("div", &["low"], words);
                    }
                }
                p.text("The map appears once Ecco swims in a level.");
                return;
            };
            let land = self.land.get_or_init(|| {
                let grid = (0..(WIDTH * HEIGHT / 64) as u16).collect();
                Land::new((WIDTH / 8) as usize, grid, self.dots.clone()).map(Arc::new)
            });
            let Some(land) = land else { return };
            p.el("div", &["head"], |p| {
                let air = part(s.air, AIR_FULL);
                let health = part(s.health, HEALTH_FULL);
                // At $17FBE the CD checks the level and at $17FD0 keeps air full in this bay.
                if s.air == AIR_FULL {
                    p.say("b", &[], "Air stays full here");
                } else {
                    p.say("b", &[when(air < meters::LOW, "low")], &format!("Air {}", percentage(air)));
                }
                p.say("b", &[when(health < meters::LOW, "low")], &format!("Health {}", percentage(health)));
                // Above the map, where it stays in sight.
                if let Some(words) = warning(s) {
                    p.say("b", &["low"], words);
                }
                if display.water {
                    let depth = y - WATER;
                    let height = match depth.cmp(&0) {
                        std::cmp::Ordering::Greater => format!("Waterline {depth} px above Ecco"),
                        std::cmp::Ordering::Less => format!("Waterline {} px below Ecco", -depth),
                        std::cmp::Ordering::Equal => "Ecco is at the waterline".into(),
                    };
                    p.say("span", &["water"], &height);
                }
            });
            p.grip(&[], Act::Do(Ask::Pan), move |pen| {
                let cells = |point: [i32; 2]| point.map(|v| v as f32 / 8.0);
                let near = (pen.width / 80.0).min(pen.height / 48.0);
                let map = Map { follow: Follow::After(4.5), ..Map::new("bay", land, self.target().map(cells), Open::At(near)) };
                self.view.draw(pen, room.now, &map, |pen, at| {
                    let [origin, level] = at.to([0.0, WATER as f32 / 8.0]);
                    let half_height = room.ratio.min(at.scale[1]);
                    let mut ticks = None;
                    if display.water && (0.0..pen.height).contains(&level) {
                        // Keep the ticks inside a continuous stretch of seen scenery.
                        // Draw them first so the swim trail and pins stay on top.
                        let [left, right] = water_span(land, origin, at.scale[0], pen.width);
                        let length = (room.unit * 4.0).min((right - left) / 4.0);
                        if length >= 4.0 * half_height {
                            let starts = [left, right - length];
                            for start in starts {
                                pen.fill(start, level - half_height, length, 2.0 * half_height, [133, 228, 255, 255]);
                            }
                            ticks = Some((starts, length));
                        }
                    }
                    let radius = 2.0 * room.unit;
                    if display.trail {
                        for (i, &sample) in self.trail.iter().rev().enumerate() {
                            let [tx, ty] = at.to(cells(sample));
                            pen.circle(tx, ty, radius * 0.22, 0.0, [129, 247, 233, 255 - i as u8 * 3]);
                        }
                    }
                    if let Some(mark) = self.mark {
                        let [tx, ty] = at.to(cells(mark.point));
                        pen.circle(tx, ty, radius * 1.5, radius * 0.35, [255, 158, 229, 255]);
                    }
                    if display.squares {
                        heard::squares(pen, at, &whole.heard, 8.0, &room);
                    }
                    let [cx, cy] = at.to(cells([x, y]));
                    if let Some(numbers) = &numbers {
                        let pin = self.mark.map(|m| at.to(cells(m.point)));
                        numbers.draw(pen, at, 8.0, &room, |[u, v], half| {
                            let near = |x: f32, y: f32, r: f32| (u - x).abs() <= half + r && (v - y).abs() <= half + r;
                            near(cx, cy, radius) || pin.is_some_and(|[a, b]| near(a, b, radius * 2.0))
                                || ticks.is_some_and(|(starts, length)| {
                                    (v - level).abs() <= half + half_height
                                        && starts.into_iter().any(|a| u + half >= a && u - half <= a + length)
                                })
                        });
                    }
                    pen.circle(cx, cy, radius, 0.0, [7, 13, 25, 255]);
                    pen.circle(cx, cy, radius * 0.72, 0.0, [255, 215, 95, 255]);
                });
            });
            // What stands under the map gives way to it, and scrolls when it does not fit.
            p.el("div", &["below"], |p| {
                p.el("div", &["tools"], |p| {
                    if let Some(mark) = self.mark {
                        let [mx, my] = mark.point;
                        p.button(&[], Act::Do(Ask::Clear), |p| p.text("Clear mark"));
                        let following = self.view.following();
                        if mark.focused && following {
                            p.button(&[], Act::Do(Ask::FocusMark(false)), |p| p.text("Follow Ecco"));
                        } else if mark.point != [x, y] || !following {
                            p.button(&[], Act::Do(Ask::FocusMark(true)), |p| p.text("Find mark"));
                        }
                        let mut offsets = Vec::new();
                        for (delta, minus, plus) in [(mx - x, "left", "right"), (my - y, "up", "down")] {
                            if delta != 0 {
                                offsets.push(format!("{} px {}", delta.abs(), if delta < 0 { minus } else { plus }));
                            }
                        }
                        let where_to = if offsets.is_empty() { "at Ecco".into() } else { format!("{} from Ecco", offsets.join(", ")) };
                        p.say("span", &[], &format!("Pink mark · {where_to}"));
                    } else {
                        let words = if display.since { "Mark position and health" } else { "Mark position" };
                        p.button(&[], Act::Do(Ask::Mark), |p| p.text(words));
                    }
                });
                if let Some(summary) = self.dive_summary().filter(|_| display.since) {
                    p.say("div", &[], &summary);
                }
                p.say("div", &[], &key_words(display.trail, display.water));
            });
        });
    }
}

// Longest visible run with both cells touching the waterline revealed.
// Only inspect the two rows at this height, even when zoomed all the way out.
fn water_span(land: &Land, origin: f32, scale: f32, width: f32) -> [f32; 2] {
    let row = (WATER / 8) as usize;
    let first = (-origin / scale).floor() as usize;
    let end = (((width - origin) / scale).ceil() as usize).min(land.width());
    let edge = |col: usize| (origin + col as f32 * scale).clamp(0.0, width);
    let mut left = edge(first);
    let mut best = [0.0, 0.0];
    for col in first..end {
        let right = edge(col + 1);
        if land.pixel(col, row - 1) == UNSEEN || land.pixel(col, row) == UNSEEN {
            left = right;
        } else if right - left > best[1] - best[0] {
            best = [left, right];
        }
    }
    best
}

fn key_words(trail: bool, water: bool) -> String {
    let dots = if trail { " Dots: recent swim." } else { "" };
    let ticks = if water { " Blue ticks: water level only." } else { "" };
    format!("Gold: Ecco.{dots}{ticks} Scenery does not show a safe route.")
}

#[test]
fn the_key_names_only_what_is_drawn() {
    assert_eq!(key_words(true, true),
        "Gold: Ecco. Dots: recent swim. Blue ticks: water level only. Scenery does not show a safe route.");
    assert_eq!(key_words(false, false), "Gold: Ecco. Scenery does not show a safe route.");
}

#[test]
fn finding_a_mark_moves_only_the_view() {
    let mut bay = Bay::new(1.0);
    bay.ecco = Some([100, 300]);
    bay.mark_here(Some(Reading { air: AIR_FULL, health: HEALTH_FULL }));
    bay.ecco = Some([1100, 350]);
    assert_eq!(bay.target(), bay.ecco);
    bay.focus_mark(true);
    assert_eq!(bay.target(), Some([100, 300]));
    assert_eq!(bay.ecco, Some([1100, 350]));
    bay.focus_mark(false);
    assert_eq!(bay.target(), bay.ecco);
    bay.focus_mark(true);
    bay.clear_mark();
    assert_eq!(bay.target(), bay.ecco);
    assert!(bay.dive_summary().is_none());
}

#[test]
fn long_notes_leave_the_map_its_room() {
    use mdpages::ui::{Screen, Ui};
    let mut bay = Bay::new(2.0);
    bay.ecco = Some([100, 300]);
    bay.mark_here(Some(Reading { air: AIR_FULL, health: HEALTH_FULL }));
    bay.ecco = Some([1100, 350]);
    bay.dots = vec![[0, 0, 0, 255]; (WIDTH * HEIGHT) as usize];
    let level = Level::new(2.0);
    let display = super::DisplayChoices { log: true, squares: true, numbers: true, trail: true, water: true, since: true };
    let screen = Screen { width: 1200.0, height: 400.0, unit: 8.0, ratio: 2.0 };
    let mut ui = Ui::<Act<Ask>>::new(screen, None, &[STYLE], (0.0, 0.0, "")).unwrap();
    let status = Some(Reading { air: AIR_FULL, health: HEALTH_FULL });
    ui.show(|p| bay.page(status, &level, display, None, Room::plain(screen, 0.0), p));
    assert!(ui.faults().is_empty());
    assert!(ui.rect(&Act::Do(Ask::Pan)).unwrap()[3] >= 0.45 * screen.height - 1.0);
    let below = ui.scrolled(|ask| matches!(ask, Act::Do(Ask::Clear)));
    assert!(below.is_some_and(|list| list.hidden > 0.0));
}
