// SPDX-License-Identifier: GPL-3.0-only
//! The Map page: the whole level, and on it the glyphs Ecco has met, or all if the player asks for them, where he heard a
//! message, his last breath while air is low, the player's mark, and optional "Show the way" objective guidance (off by default).
//!
//! The map's key stands beside the map where a narrow level leaves room. Elsewhere a button lays it over the map.

use super::{Ask, Pages, TidesViews};
use crate::guide::{GuideView, Mark};
use crate::way;
use mdpages::map::{At, Follow, Map, Open, Point};
use mdpages::ui::{when, Colour, Own, Page, Pen};
use mdpages::{Act, Room};
use shared::ecco::pages::{self as common};

/// Seconds until the map goes back to Ecco.
const HOLD: f64 = 4.5;
/// In layout units: the row under the map with its gap, the extra allowance when the objective strip is open, the least
/// room at the map's side and the least height for the key to stand there, and the least room under a wide level for the
/// mark's button.
const FOOT: f32 = 13.2;
const WAY_BAR: f32 = 23.0;
const SIDE: f32 = 34.0;
const SIDE_HIGH: f32 = 80.0;
const LOW: f32 = 13.0;

pub const STYLE: &str = "
.tides { position: relative; }
.tides .stage { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
.tides .way { flex: none; display: flex; flex-direction: column; gap: calc(var(--mm) * 0.6); padding: calc(var(--mm) * 1.2) calc(var(--mm) * 1.8); background: #0d1a1f; border: 2px solid #2c5b52; border-radius: calc(var(--mm) * 1.2); }
.tides .way.plain { background: #141821; border-color: #333a4a; }
.tides .way .goal { color: #5affb8; font-weight: bold; }
.tides .way.done .goal { color: #7ad97a; }
.tides .way.plain .goal { color: #dfe4ec; font-weight: normal; }
.tides .way .progress { color: #b7c4d6; font-size: calc(var(--mm) * 4.4); }
.tides .foot { flex: none; height: calc(var(--mm) * 12); display: flex; align-items: center; gap: calc(var(--mm) * 2); }
.tides .foot .note { flex: 1 1 0; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tides button { flex: none; min-height: calc(var(--mm) * 12); box-sizing: border-box; padding: 0 calc(var(--mm) * 2); background: #1b202b; border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); }
.tides button.on { border-color: #5affb8; color: #5affb8; }
.tides .actions { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); }
.tides .side { position: absolute; right: 0; bottom: 0; display: flex; flex-direction: column; box-sizing: border-box; }
.tides .side.open { gap: var(--mm); padding: var(--mm); background: #0b0d12; border: 2px solid #333a4a; }
.tides .side.beside { left: 0; top: 0; bottom: 0; justify-content: space-between; gap: calc(var(--mm) * 2); }
.tides .key { display: flex; flex-direction: column; gap: calc(var(--mm) * 0.8); min-height: 0; }
.tides .entry { display: flex; align-items: center; gap: calc(var(--mm) * 1.2); }
.tides .sign { flex: none; width: calc(var(--mm) * 5); height: calc(var(--mm) * 5); }
";

pub const LOOK: &str = "
.look .tides button { background: var(--gs-deep); border: 2px solid var(--gs-border); border-radius: 0; }
.look .tides button.on { border-color: var(--gs-text); color: var(--gs-text); }
.look .tides .side.open { background: var(--gs-back); border-color: var(--gs-border); }
.look .tides .way { background: var(--gs-deep); border: 2px solid var(--gs-border); border-radius: 0; }
.look .tides .way.done { border-color: var(--gs-air); }
.look .tides .way.plain { background: var(--gs-back); border-color: var(--gs-border); }
.look .tides .way .goal { color: var(--gs-text); }
.look .tides .way .progress { color: var(--gs-text); }
";

/// Which marks the player wants to see.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Show {
    Off,
    #[default]
    Met,
    All,
}

impl Show {
    pub fn of(value: Option<&str>) -> Show {
        match value {
            Some("off") => Show::Off,
            Some("all") => Show::All,
            _ => Show::Met,
        }
    }

    fn has(self, m: &Mark) -> bool {
        self == Show::All || self == Show::Met && (m.seen || m.met || m.open)
    }
}

/// The kinds of marks, in the order of the map's key.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Kind {
    /// A glyph the game has not shown the kind of.
    Seen,
    Barrier,
    Key,
    Opened,
    Clue,
    Breath,
    Pin,
    /// Optional "Show the way" destination reticle.
    Goal,
}

const KINDS: [Kind; 7] = [Kind::Seen, Kind::Barrier, Kind::Key, Kind::Opened, Kind::Clue, Kind::Breath, Kind::Pin];

impl Kind {
    fn of(m: &Mark, show: Show) -> Kind {
        if show != Show::All && !m.met && !m.open {
            Kind::Seen
        } else if m.kind == "key" {
            Kind::Key
        } else if m.open {
            Kind::Opened
        } else {
            Kind::Barrier
        }
    }

    fn colour(self) -> Colour {
        match self {
            Kind::Seen => [255; 4],
            Kind::Barrier => [0xff, 0x5a, 0x4a, 255],
            Kind::Key => [0xff, 0xd8, 0x4a, 255],
            Kind::Opened => [0x7a, 0xd9, 0x7a, 255],
            Kind::Clue => [0xc9, 0xa2, 0xff, 255],
            Kind::Breath => [0x7f, 0xe3, 0xff, 255],
            Kind::Pin => [0xff, 0x7a, 0xd9, 255],
            Kind::Goal => [0x5a, 0xff, 0xb8, 255],
        }
    }

    /// Its words in the key, and the word of the line under the map that says the same.
    fn words(self) -> (&'static str, &'static str) {
        match self {
            Kind::Seen => ("Glyph seen", "Diamond:"),
            Kind::Barrier => ("Barrier glyph", "Red:"),
            Kind::Key => ("Key glyph", "Yellow:"),
            Kind::Opened => ("Opened barrier", "Green:"),
            Kind::Clue => ("Clue heard", "Square:"),
            Kind::Breath => ("Last breath", "Ring:"),
            Kind::Pin => ("Your mark", "Cross:"),
            Kind::Goal => ("Destination", "Goal:"),
        }
    }

    /// Draws it at a place, `r` pixels high to each side, with a dark edge.
    fn draw(self, pen: &mut Pen, [x, y]: Point, r: f32, thick: f32) {
        const BLACK: Colour = [0, 0, 0, 255];
        for (thick, colour) in [(thick * 3.0, BLACK), (thick, self.colour())] {
            let mut path = |points: &[Point], thick: f32| {
                points.windows(2).for_each(|p| pen.line(p[0], p[1], thick, colour));
            };
            match self {
                Kind::Clue => {
                    let half = (r * 0.55).round() + thick / 2.0;
                    pen.edge(x.round() - half, y.round() - half, half * 2.0, half * 2.0, thick, colour);
                }
                Kind::Breath => pen.circle(x, y, r * 0.8 + thick / 2.0, thick, colour),
                Kind::Pin => {
                    let far = r * 0.7;
                    path(&[[x - far, y - far], [x + far, y + far]], thick);
                    path(&[[x + far, y - far], [x - far, y + far]], thick);
                }
                Kind::Goal => {
                    let (ring, inner, outer) = (r * 0.68, r * 0.82, r * 1.12);
                    pen.circle(x, y, ring, thick, colour);
                    for [dx, dy] in [[1.0, 0.0], [-1.0, 0.0], [0.0, 1.0], [0.0, -1.0]] {
                        pen.line([x + dx * inner, y + dy * inner], [x + dx * outer, y + dy * outer], thick, colour);
                    }
                }
                _ => {
                    let corners = [[x, y - r], [x + r * 0.7, y], [x, y + r], [x - r * 0.7, y], [x, y - r]];
                    path(&corners, thick);
                    if colour != BLACK && matches!(self, Kind::Barrier | Kind::Key) {
                        pen.polygon(&corners[..4], colour);
                    }
                }
            }
        }
    }
}

const PLAIN: &str = "Arrow: Ecco. Box: screen.";

/// The line under the map: the most pressing thing first.
fn note(guide: &GuideView, air: f64, show: Show) -> &'static str {
    let kinds = || guide.marks.iter().filter(|m| show.has(m)).map(|m| Kind::of(m, show));
    if air < common::LOW && guide.last_air.is_some() {
        "Air low. Ring: last breath."
    } else if guide.key_held {
        "Key song: opens a barrier."
    } else if kinds().any(|k| k == Kind::Barrier) {
        "Red: needs a key song."
    } else if kinds().any(|k| k != Kind::Seen) {
        "Yellow: key. Green: open."
    } else if kinds().next().is_some() {
        "Diamond: a glyph seen."
    } else if !guide.clues.is_empty() {
        "Square: a clue. See Clues."
    } else {
        PLAIN
    }
}

/// The kinds of marks on the map now that `note` does not name, and whether the arrow and the box still need words.
fn key(guide: &GuideView, air: f64, show: Show, note: &str) -> (Vec<Kind>, bool) {
    let is_on = |kind: &Kind| match kind {
        Kind::Clue => !guide.clues.is_empty(),
        Kind::Breath => guide.last_air.is_some() && air < 0.5,
        Kind::Pin => guide.pin.is_some(),
        _ => guide.marks.iter().any(|m| show.has(m) && Kind::of(m, show) == *kind),
    };
    (KINDS.into_iter().filter(|k| is_on(k) && !note.contains(k.words().1)).collect(), note != PLAIN)
}

fn marks(pen: &mut Pen, at: &At, views: &TidesViews, show: Show, room: &Room) {
    let guide = &views.guide;
    let air = views.swim.status.as_ref().map_or(1.0, |s| s.air);
    let square = views.swim.map.square as f64;
    let (r, thick) = ((2.4 * room.unit).round().max(6.0), room.ratio.round().max(1.0));
    let mut draw = |kind: Kind, x: f64, y: f64| kind.draw(pen, at.to([(x / square) as f32, (y / square) as f32]), r, thick);
    for m in guide.marks.iter().filter(|m| show.has(m)) {
        draw(Kind::of(m, show), m.x.into(), m.y.into());
    }
    guide.clues.iter().for_each(|c| draw(Kind::Clue, c.x, c.y));
    guide.last_air.iter().filter(|_| air < 0.5).for_each(|p| draw(Kind::Breath, p.x, p.y));
    guide.pin.iter().for_each(|p| draw(Kind::Pin, p.x, p.y));
}

/// Draws a directional pointer along the visible map border toward an off-screen destination.
fn draw_edge_pointer(pen: &mut Pen, ptr: way::EdgePointer, size: f32, thick: f32) {
    const BLACK: Colour = [0, 0, 0, 255];
    let [x, y] = ptr.at;
    let (sin, cos) = ptr.angle.to_radians().sin_cos();
    let pt = |ahead: f32, side: f32| [x + ahead * cos - side * sin, y + ahead * sin + side * cos];
    let shape = |grow: f32| {
        let tip = size * 0.65 + grow * 1.7;
        let back = -size * 0.45 - grow;
        let half = size * 0.52 + grow * 1.2;
        [pt(tip, 0.0), pt(back, half), pt(-size * 0.20 - grow, 0.0), pt(back, -half)]
    };
    pen.polygon(&shape(thick * 1.5), BLACK);
    pen.polygon(&shape(0.0), Kind::Goal.colour());
}

fn draw_goal_reticle(pen: &mut Pen, at: Point, r: f32, thick: f32, dot: bool) {
    const BLACK: Colour = [0, 0, 0, 255];
    Kind::Goal.draw(pen, at, (r * 1.65).max(11.0), thick);
    if dot {
        let pip = (r * 0.30).max(2.5);
        pen.circle(at[0], at[1], pip + thick, 0.0, BLACK);
        pen.circle(at[0], at[1], pip, 0.0, Kind::Goal.colour());
    }
}

fn way_label(show_way: bool) -> &'static str {
    if show_way { "Hide the way" } else { "Show the way" }
}

impl Pages {
    pub(super) fn map<'a>(&'a self, p: &mut Page<'a, Act<Ask>>, views: &'a TidesViews, room: Room<'a>) {
        let chart = &views.swim.map;
        let guide = &views.guide;
        let show = self.show;
        let show_way = self.show_way;
        let air = views.swim.status.as_ref().map_or(1.0, |s| s.air);
        let level = views.swim.status.as_ref().map(|s| (s.level, s.name.as_str()));
        let number = level.map(|l| l.0);
        let offered = way::offers(self.known, number, guide);
        let arrow = way::has_arrow(number.unwrap_or(0));
        let objective = way::guidance(show_way, self.known, level, guide);
        let goal_target = objective.as_ref().and_then(|o| o.target);
        let extra = if objective.is_some() { WAY_BAR } else { 0.0 };
        let high = (room.height - (FOOT + extra) * room.unit).max(1.0);
        let (wide, tall) = (chart.width as f32, chart.height as f32);
        let scale = (room.width / wide).min(high / tall);
        let (at_side, under) = ((room.width - wide * scale) / 2.0, (high - tall * scale) / 2.0);
        let beside = at_side >= SIDE * room.unit && high >= SIDE_HIGH * room.unit;
        let open = !beside && self.key_open;
        let line = note(guide, air, show);
        let (mut kinds, plain) = key(guide, air, show, if beside { line } else { "" });
        if goal_target.is_some() {
            kinds.push(Kind::Goal);
        }
        p.el("div", &["eccomap tides"], |p| {
            if let Some(obj) = &objective {
                p.el("div", &["way", when(obj.completed, "done"), when(!obj.supported, "plain")], |p| {
                    p.say("div", &["goal"], &obj.summary);
                    if let Some(progress) = way::progress_line(number.unwrap_or(0), obj) {
                        p.say("div", &["progress"], &progress);
                    }
                });
            }
            p.el("div", &["stage"], |p| {
                p.grip(&["chart"], Act::Do(Ask::Map), move |pen| {
                    let Some((key, land)) = self.sheet.land() else { return };
                    let step = self.sheet.step();
                    let map = Map { follow: Follow::After(HOLD), ..Map::new(key, land, common::target(chart, step), Open::Fit) };
                    self.view.draw(pen, room.now, &map, |pen, at| {
                        common::screen(pen, at, chart, step, &room);
                        let (r, thick) = ((2.4 * room.unit).round().max(6.0), room.ratio.round().max(1.0));
                        let dest = goal_target.map(|[tx, ty]| {
                            let square = chart.square as f64;
                            (tx, ty, at.to([(tx / square) as f32, (ty / square) as f32]))
                        });
                        if let Some((tx, ty, pt)) = dest.filter(|&(_, _, pt)| at.inside(pt)) {
                            let occupied = show != Show::Off
                                && guide.marks.iter().any(|m| {
                                    show.has(m) && (f64::from(m.x) - tx).abs() < 16.0 && (f64::from(m.y) - ty).abs() < 16.0
                                });
                            draw_goal_reticle(pen, pt, r, thick, !occupied);
                        }
                        if show != Show::Off {
                            marks(pen, at, views, show, &room);
                        }
                        let length = (3.0 * room.unit).max(96.0 / step * at.scale[0]).round();
                        common::ecco(pen, at, chart, length);
                        if let Some((_, _, pt)) = dest.filter(|&(_, _, pt)| arrow && !at.inside(pt)) {
                            let origin = at.target.map(|t| at.to(t)).unwrap_or([pen.width * 0.5, pen.height * 0.5]);
                            let margin = (3.6 * room.unit).round().max(10.0);
                            if let Some(ptr) = way::edge_pointer(pt, origin, [pen.width, pen.height], margin) {
                                draw_edge_pointer(pen, ptr, (3.2 * room.unit).round().max(10.0), thick);
                            }
                        }
                    });
                });
                if show != Show::Off && (beside || open || under >= LOW * room.unit) {
                    let own = if beside { Own { width: Some(at_side - room.unit), ..Own::default() } } else { Own::default() };
                    p.sized("div", &["side", when(beside, "beside"), when(open, "open")], own, |p| {
                        if beside || open {
                            p.el("div", &["key"], |p| {
                                for kind in kinds {
                                    p.el("div", &["entry"], |p| {
                                        p.ornament(&["sign"], move |pen| {
                                            let middle = [pen.width / 2.0, pen.height / 2.0];
                                            kind.draw(pen, middle, pen.height * 0.4, room.ratio.round().max(1.0));
                                        });
                                        p.say("span", &[], kind.words().0);
                                    });
                                }
                                if plain {
                                    p.el("div", &["entry"], |p| p.say("span", &[], PLAIN));
                                }
                            });
                        }
                        let (ask, words) = if guide.pin.is_some() { (Ask::Unpin, "Clear mark") } else { (Ask::Pin, "Mark here") };
                        p.el("div", &["actions"], |p| {
                            if beside && offered {
                                p.button(&[when(show_way, "on")], Act::Do(Ask::Way), |p| p.text(way_label(show_way)));
                            }
                            p.button(&[], Act::Do(ask), |p| p.text(words));
                        });
                    });
                }
            });
            if show == Show::Off {
                return p.el("div", &["foot"], |p| {
                    p.say("div", &["note"], "Arrow: Ecco; white box: the screen");
                    if offered {
                        p.button(&[when(show_way, "on")], Act::Do(Ask::Way), |p| p.text(way_label(show_way)));
                    }
                });
            }
            p.el("div", &["foot"], |p| {
                p.say("div", &["note"], line);
                if !beside {
                    if offered {
                        p.button(&[when(show_way, "on")], Act::Do(Ask::Way), |p| p.text(way_label(show_way)));
                    }
                    p.button(&[], Act::Do(Ask::Key), |p| p.text("Key"));
                }
            });
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_glyph_only_seen_keeps_its_secret() {
        let glyph = |met, open| Mark { kind: "barrier", id: 1, x: 0, y: 0, open, seen: true, met };
        let guide = GuideView { marks: vec![glyph(false, false)], ..GuideView::default() };
        assert_eq!(note(&guide, 1.0, Show::Met), "Diamond: a glyph seen.");
        assert_eq!(note(&guide, 1.0, Show::All), "Red: needs a key song.");
        assert_eq!(key(&guide, 1.0, Show::Met, ""), (vec![Kind::Seen], true));
        assert_eq!(Kind::of(&glyph(true, true), Show::Met), Kind::Opened);
    }

    #[test]
    fn goal_marker_is_distinct_from_ordinary_landmarks() {
        assert_eq!(way_label(false), "Show the way");
        assert_eq!(way_label(true), "Hide the way");
        assert_eq!(Kind::Goal.words().0, "Destination");
        for kind in KINDS {
            assert_ne!(Kind::Goal.colour(), kind.colour());
        }
    }
}
