// SPDX-License-Identifier: GPL-3.0-only
//! What the pages of the Ecco games share: the map's picture with Ecco and the console's screen on it, the Status page, and
//! their styles.

use super::chart::{Chart, Status, Views};
use mdpages::map::At;
use mdpages::signs::arrow;
use mdpages::ui::{when, Land, Own, Page, Pen};
use mdpages::Room;
use std::sync::Arc;

pub const NO_MAP: &str = "Swim into a level to see the map.";

/// A meter with less than this part of what is full is red.
pub const LOW: f64 = 0.25;

pub const STYLE: &str = "
.eccomap { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); width: 100%; height: 100%; font-size: calc(var(--mm) * 5); line-height: 1.22; }
.eccomap .chart { flex: 1; min-height: 0; }
.eccos { display: flex; flex-direction: column; gap: calc(var(--mm) * 3); width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 5); line-height: 1.25; color: #dfe4ec; }
.eccos .level { font-size: calc(var(--mm) * 6); font-weight: 650; }
.eccos .row { display: grid; grid-template-columns: calc(var(--mm) * 19) 1fr calc(var(--mm) * 14); align-items: center; gap: calc(var(--mm) * 2); }
.eccos .bar { height: calc(var(--mm) * 6); border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1); background: #0b0d12; overflow: hidden; }
.eccos .fill { height: 100%; }
.eccos .air .fill { background: #5fb8ff; }
.eccos .health .fill { background: #f2d488; }
.eccos .low .fill { background: #ff6a5a; }
.eccos .pc { text-align: right; }
";

/// With the look of `look`. The games draw no windows, so buttons and the bottom row have plain borders.
pub const LOOK: &str = "
.themed .pp-nav { border-top: 2px solid var(--gs-border); background: var(--gs-deep); }
.themed .pp-nav .pp-name, .themed .pp-list button, .themed .pp-list button.on { border: 2px solid var(--gs-border); background: var(--gs-back); frame: none; }
.themed .pp-list button { background: var(--gs-deep); }
.themed .pp-list button.on { border-color: var(--gs-text); color: var(--gs-text); }
.look .eccos { color: var(--gs-text); gap: calc(var(--mm) * 4); }
.look .eccos .level { font-size: var(--gs-head); }
.look .eccos .row { grid-template-columns: calc(var(--gs-body) * 4.8) 1fr calc(var(--gs-head) * 3.3); gap: calc(var(--mm) * 2.5); }
.look .eccos .pc { font-size: var(--gs-head); line-height: 1.2; }
.look .eccos .bar { height: calc(var(--mm) * 7); border: 2px solid var(--gs-border); border-radius: 0; background: var(--gs-deep); }
.look .eccos .air .fill { background: var(--gs-air); }
.look .eccos .health .fill { background: var(--gs-health); }
.look .eccos .low .fill { background: #ff6a5a; }
";

/// The level's picture for the pages, made once for each map.
pub struct Sheet {
    /// See `Chart::land`.
    finer: usize,
    land: Option<Arc<Land>>,
    of: Chart,
}

impl Sheet {
    pub fn new(finer: usize) -> Sheet {
        Sheet { finer, land: None, of: Chart::default() }
    }

    pub fn update(&mut self, chart: &Chart) {
        if chart.on && (self.of.key != chart.key || self.of.colours != chart.colours) {
            self.land = chart.land(self.finer).map(Arc::new);
            self.of = chart.clone();
        }
    }

    pub fn land(&self) -> Option<(&str, &Arc<Land>)> {
        Some((self.of.key.as_deref()?, self.land.as_ref()?))
    }

    /// Pixels of the level to one of the picture.
    pub fn step(&self) -> f32 {
        self.of.square as f32 / self.finer as f32
    }
}

/// Ecco's place in the picture, for `Map::target`. `step`: `Sheet::step`.
pub fn target(chart: &Chart, step: f32) -> Option<[f32; 2]> {
    chart.at.map(|at| [at.x, at.y].map(|n| n as f32 / step))
}

/// Outlines what the console shows.
pub fn screen(pen: &mut Pen, at: &At, chart: &Chart, step: f32, room: &Room) {
    let Some(s) = chart.screen else { return };
    let part = [s.x, s.y, s.width, s.height].map(|n| n as f32 / step);
    at.frame(pen, part, room.ratio.round().max(1.0), [255; 4]);
}

/// Draws Ecco as an arrow `length` pixels long with its tip at his place.
pub fn ecco(pen: &mut Pen, at: &At, chart: &Chart, length: f32) {
    let (Some(target), Some(place)) = (at.target, chart.at) else { return };
    let ([x, y], angle) = (at.to(target), place.angle as f32);
    let (sin, cos) = angle.to_radians().sin_cos();
    // `arrow` counts from a point 45 parts of 100 behind the tip.
    arrow(pen, [x - 0.45 * length * cos, y - 0.45 * length * sin], angle, length);
}

pub fn percent(part: f64) -> String {
    format!("{}%", (part * 100.0 + 0.5).floor())
}

pub fn level_name(s: &Status) -> String {
    if s.name.is_empty() { format!("Level {}", s.level) } else { s.name.clone() }
}

pub fn status<A: Clone + PartialEq>(p: &mut Page<A>, views: Option<&Views>) {
    status_and(p, views, |_| {});
}

/// With what a game adds below the meters.
pub fn status_and<A: Clone + PartialEq>(p: &mut Page<A>, views: Option<&Views>, more: impl FnOnce(&mut Page<A>)) {
    p.el("div", &["eccos"], |p| {
        let Some(s) = views.and_then(|v| v.status.as_ref()) else {
            return p.say("div", &["note"], "Status appears as Ecco swims through a level.");
        };
        p.say("div", &["level"], &level_name(s));
        for (name, kind, part) in [("Air", "air", s.air), ("Health", "health", s.health)] {
            p.el("div", &["row", kind, when(part < LOW, "low")], |p| {
                p.say("div", &[], name);
                p.el("div", &["bar"], |p| fill(p, part));
                p.say("div", &["pc"], &percent(part));
            });
        }
        more(p);
    });
}

/// The filled part of a meter.
pub fn fill<A: Clone + PartialEq>(p: &mut Page<A>, part: f64) {
    p.sized("div", &["fill"], Own::percent(part as f32 * 100.0), |_| {});
}
