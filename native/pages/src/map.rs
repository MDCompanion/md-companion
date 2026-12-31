// SPDX-License-Identifier: GPL-3.0-only
//! A map on a page: it follows the player, is dragged with one finger, pinched with two, and comes back by itself.
//! A page keeps one `MapView`, shows it with `Page::grip`, and passes it the gestures of `Did::Moved`.

use mdui::{Colour, Gesture, Land, Pen, Unseen};
use std::cell::RefCell;
use std::sync::Arc;

pub type Point = [f32; 2];

/// The colour behind a map, and of what the player has not seen of it.
pub const UNSEEN: Colour = [11, 13, 18, 255];

/// How large a map opens.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Open {
    /// All of it at once.
    Fit,
    /// This many screen pixels to a game pixel; more if the whole map fits at that, up to the screen's ratio.
    At(f32),
    /// Fit this close view in map pixels, starting at a fraction of its scale. Keeping the span in map units
    /// lets the room change size without treating it as a new map or losing the close end of the pinch range.
    Span { close: Point, start: f32 },
    /// This many times the size that fills the room.
    Cover(f32),
    /// All of it, at a whole number of screen pixels to a game pixel, so that it stays sharp: at least the first number, even if
    /// only a part then shows, and at most the second.
    Sharp(f32, f32),
}

/// What becomes of a map that was dragged or pinched.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Follow {
    /// It returns to the player, and to the size it opened with, when they walk on.
    Walking,
    /// It returns this many seconds after the last touch and keeps its size: for a player who never stands still.
    After(f64),
    /// It stays.
    Never,
}

/// Whether a long map is cut into pieces, laid below or beside each other like lines of text.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Folding {
    No,
    /// Until it is pinched larger, and only where that shows it much larger than in one piece.
    Far,
    Always,
}

/// What is shown of a map now. Places are in game pixels from the corner of the whole land.
#[derive(Clone)]
pub struct Map<'a> {
    /// A new key is a new map: the view starts over.
    pub key: &'a str,
    pub land: &'a Arc<Land>,
    pub unseen: Option<&'a Arc<Unseen>>,
    /// Leaves out the empty edge.
    pub trim: bool,
    /// The place to keep in the middle, the player's, where there is one.
    pub target: Option<Point>,
    pub open: Open,
    pub follow: Follow,
    pub fold: Folding,
    /// Fills the gaps between the pieces of a folded map.
    pub seam: Colour,
    /// A pixel's width divided by its height.
    pub aspect: f32,
    /// The map wraps round: after its right end comes its left one.
    pub round: bool,
}

impl<'a> Map<'a> {
    /// A map that follows the player and is not folded.
    pub fn new(key: &'a str, land: &'a Arc<Land>, target: Option<Point>, open: Open) -> Map<'a> {
        Map { key, land, unseen: None, trim: false, target, open, follow: Follow::Walking, fold: Folding::No, seam: UNSEEN, aspect: 1.0, round: false }
    }
}

/// How a map is cut into pieces.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Fold {
    /// Of one piece.
    pub size: Point,
    pub pieces: usize,
    /// The pieces stand beside each other, not below.
    pub columns: bool,
    pub gap: f32,
}

impl Fold {
    /// The pieces that show a map largest in a room; one piece more must make it `worth` times as large.
    pub fn best([w, h]: Point, room: Point, most: usize, worth: f32, gap: f32) -> Fold {
        let columns = h > w;
        let mut best = Fold { size: [w, h], pieces: 1, columns, gap };
        for pieces in 2..=most {
            let part = (if columns { h } else { w } / pieces as f32 / 16.0).ceil() * 16.0;
            let next = Fold { size: if columns { [w, part] } else { [part, h] }, pieces, columns, gap };
            if fit(next.whole(), room) > fit(best.whole(), room) * worth {
                best = next;
            }
        }
        best
    }

    /// The size of all pieces with the gaps between them.
    pub fn whole(&self) -> Point {
        let all = |one: f32| one * self.pieces as f32 + self.gap * (self.pieces - 1) as f32;
        let [w, h] = self.size;
        if self.columns { [all(w), h] } else { [w, all(h)] }
    }

    /// The piece a place of the map is in.
    pub fn piece(&self, [x, y]: Point) -> usize {
        let at = if self.columns { y / self.size[1] } else { x / self.size[0] };
        (at.max(0.0) as usize).min(self.pieces - 1)
    }

    /// Where a place of a piece goes once the pieces are laid out.
    fn lay(&self, piece: usize, [x, y]: Point) -> Point {
        let n = piece as f32;
        let [w, h] = self.size;
        if self.columns { [x + n * (w + self.gap), y - n * h] } else { [x - n * w, y + n * (h + self.gap)] }
    }

    pub fn point(&self, at: Point) -> Point {
        self.lay(self.piece(at), at)
    }

    /// The place of the map that lies at a point of the folded one.
    fn back(&self, [x, y]: Point) -> Point {
        let [w, h] = self.size;
        let (along, step) = if self.columns { (x, w + self.gap) } else { (y, h + self.gap) };
        let n = (along / step).floor().clamp(0.0, (self.pieces - 1) as f32);
        if self.columns { [(x - n * step).clamp(0.0, w), y + n * h] } else { [x + n * w, (y - n * step).clamp(0.0, h)] }
    }
}

fn fit([w, h]: Point, room: Point) -> f32 {
    (room[0] / w).min(room[1] / h)
}

/// The rows of a wide, low map for `Folding::Far`, which would open at the scale `open`; none where the ordinary view is as
/// good.
fn far_fold(map: Point, room: Point, open: f32, ratio: f32) -> Option<Fold> {
    if map[1] * open > room[1] / 2.0 {
        return None;
    }
    let fold = Fold::best(map, room, 6, 1.0, FAR_GAP * ratio / open);
    let scale = fit(fold.whole(), room);
    (!fold.columns && fold.pieces > 1 && scale >= fit(map, room) * 1.2 && scale >= open * 0.45).then_some(fold)
}

/// The scale at which `Open::Fit` with `Folding::Far` shows a map of this size.
pub fn far_scale(map: Point, room: Point, ratio: f32) -> f32 {
    let whole = fit(map, room);
    far_fold(map, room, whole, ratio).map_or(whole, |fold| fit(fold.whole(), room))
}

/// Seconds to come back to the player.
const SNAP: f64 = 0.18;
/// Seconds after a step in which the map cannot be dragged: it would be back at once.
const STILL: f64 = 0.25;
/// The longest glide after a step, in seconds, and the longest step that is no jump, in game pixels.
const GLIDE: f64 = 0.15;
const STEP: f32 = 32.0;
/// The largest size a game pixel may be pinched to, in style sheet pixels (`px`).
const LARGEST: f32 = 3.0;
/// The gap between the pieces: in style-sheet pixels for `Folding::Far`, in game pixels for `Folding::Always`.
const FAR_GAP: f32 = 8.0;
const GAP: f32 = 24.0;

/// The scales a map may have: the smallest, the one it opens with, the largest.
#[derive(Clone, Copy)]
struct Limits {
    least: f32,
    open: f32,
    most: f32,
}

#[derive(Clone, Default)]
struct State {
    key: String,
    /// The part of the land shown when its empty edge is left out: left, top, width, height.
    cut: [f32; 4],
    /// The size of what is dragged: that part, or all its pieces with their gaps.
    size: Point,
    room: Point,
    open: Option<Open>,
    aspect: f32,
    round: bool,
    fold: Option<Fold>,
    /// The fold of a `Folding::Far` map, shown until it is pinched larger (`near`).
    far: Option<Fold>,
    near: bool,
    centre: Point,
    scale: f32,
    /// The scale it opens with in this room.
    opens: f32,
    following: bool,
    follow: Option<Follow>,
    target: Option<Point>,
    /// The target's glide since its last step: from where, since when, for how long.
    glide: Option<(Point, f64, f64)>,
    stepped: f64,
    /// The way back to the target: since when, from where and from which size.
    snap: Option<(f64, Point, f32)>,
    touched: f64,
    /// How often `MapView::moving` has said yes since the map was last drawn.
    asked: u32,
    /// Where everything was when it was drawn last.
    drawn: Option<At>,
}

/// A map that has said it is moving this often without being drawn is not on the screen. More than the
/// few times it is asked between two layouts of a page.
const UNDRAWN: u32 = 60;

pub struct MapView {
    ratio: f32,
    state: RefCell<State>,
}

/// Where a map lies on the page.
#[derive(Clone)]
pub struct At {
    /// Pixels of the screen for one of the game, across and down.
    pub scale: Point,
    /// The target, on its way from one step to the next.
    pub target: Option<Point>,
    /// The page position of the cut land's corner.
    left: f32,
    top: f32,
    cut: [f32; 4],
    fold: Option<Fold>,
    room: Point,
}

impl At {
    /// Where a place of the land is on the page.
    pub fn to(&self, [x, y]: Point) -> Point {
        let own = [x - self.cut[0], y - self.cut[1]];
        self.lay(self.fold.map_or(own, |f| f.point(own)))
    }

    fn lay(&self, [x, y]: Point) -> Point {
        [self.left + x * self.scale[0], self.top + y * self.scale[1]]
    }

    /// The same for a mark of this radius, moved to lie wholly in its piece of a folded map.
    pub fn mark(&self, at: Point, radius: f32) -> Point {
        let to = self.to(at);
        let Some(fold) = self.fold else { return to };
        let own = [at[0] - self.cut[0], at[1] - self.cut[1]];
        let [x, y, w, h] = self.piece(fold, fold.piece(own));
        let keep = |at: f32, from: f32, long: f32| at.min(from + long - radius).max(from + radius);
        [keep(to[0], x, w), keep(to[1], y, h)]
    }

    /// Left, top, width and height of a piece on the page.
    fn piece(&self, fold: Fold, n: usize) -> [f32; 4] {
        let first = if fold.columns { [0.0, n as f32 * fold.size[1]] } else { [n as f32 * fold.size[0], 0.0] };
        let [x, y] = self.lay(fold.lay(n, first));
        let long = [(self.cut[2] - first[0]).min(fold.size[0]), (self.cut[3] - first[1]).min(fold.size[1])];
        [x, y, long[0] * self.scale[0], long[1] * self.scale[1]]
    }

    /// The boxes on the page that show a part of the land: one, or one for each piece it lies in where the
    /// map is folded.
    pub fn parts(&self, [x, y, w, h]: [f32; 4]) -> Vec<[f32; 4]> {
        let Some(fold) = self.fold else {
            let (a, b) = (self.to([x, y]).map(f32::round), self.to([x + w, y + h]).map(f32::round));
            return vec![[a[0], a[1], b[0] - a[0], b[1] - a[1]]];
        };
        let [x, y] = [x - self.cut[0], y - self.cut[1]];
        let part = |n: usize| {
            let shift = |at| self.lay(fold.lay(n, at));
            let (a, b) = (shift([x, y]), shift([x + w, y + h]));
            let [px, py, pw, ph] = self.piece(fold, n);
            let [x0, y0] = [a[0].max(px), a[1].max(py)];
            let [x1, y1] = [b[0].min(px + pw), b[1].min(py + ph)];
            (x1 > x0 && y1 > y0).then_some([x0, y0, x1 - x0, y1 - y0])
        };
        (0..fold.pieces).filter_map(part).collect()
    }

    /// Outlines a part of the land, such as what the console shows; split where a folded map is.
    pub fn frame(&self, pen: &mut Pen, part: [f32; 4], thick: f32, colour: Colour) {
        for [x, y, w, h] in self.parts(part) {
            pen.edge(x, y, w, h, thick, colour);
        }
    }

    /// The place of the land at a point of the page, if it has one there.
    pub fn place(&self, [x, y]: Point) -> Option<Point> {
        let on = [(x - self.left) / self.scale[0], (y - self.top) / self.scale[1]];
        let [px, py] = self.fold.map_or(on, |f| f.back(on));
        let [left, top, w, h] = self.cut;
        (px >= 0.0 && py >= 0.0 && px < w && py < h).then_some([px + left, py + top])
    }

    /// Whether a point of the page is in the map's box.
    pub fn inside(&self, [x, y]: Point) -> bool {
        x >= 0.0 && y >= 0.0 && x <= self.room[0] && y <= self.room[1]
    }
}

impl State {
    fn limits(&self, ratio: f32) -> Limits {
        let [w, h] = [self.size[0] * self.aspect, self.size[1]];
        let whole = fit([w, h], self.room);
        let largest = LARGEST * ratio;
        let mode = match self.open.unwrap_or(Open::Fit) {
            Open::Sharp(least, most) => Open::At(whole.floor().min(most).max(least)),
            other => other,
        };
        match mode {
            Open::Fit => Limits { least: whole, open: whole, most: largest.max(whole * LARGEST) },
            Open::At(scale) | Open::Sharp(scale, _) => {
                let open = scale.max(whole.min(ratio));
                Limits { least: whole.min(open), open, most: largest.max(open) }
            }
            Open::Span { close, start } => {
                let near = fit(close, self.room);
                let open = (near * start).max(whole);
                // A shorter room may lower the ceiling. Keep a zoom already chosen in the taller one.
                Limits { least: whole, open, most: largest.max(near).max(open).max(self.scale) }
            }
            Open::Cover(times) => {
                let cover = (self.room[0] / w).max(self.room[1] / h);
                Limits { least: cover, open: cover * times, most: largest.max(cover * times * LARGEST) }
            }
        }
    }

    /// The nearest centre that leaves no empty space beside the map; the middle where all of it shows.
    fn clamp(&self, [x, y]: Point, scale: f32) -> Point {
        let keep = |at: f32, long: f32, seen: f32| if seen >= long { long / 2.0 } else { at.clamp(seen / 2.0, long - seen / 2.0) };
        let [w, h] = self.size;
        let across = if self.round { x.rem_euclid(w) } else { keep(x, w, self.room[0] / (scale * self.aspect)) };
        [across, keep(y, h, self.room[1] / scale)]
    }

    /// A place of the land as `centre` and `size` count it, with the edge cut off and the pieces laid out.
    fn own(&self, [x, y]: Point) -> Point {
        let own = [x - self.cut[0], y - self.cut[1]];
        self.fold.map_or(own, |f| f.point(own))
    }

    fn target_at(&self, now: f64) -> Option<Point> {
        let to = self.target?;
        Some(match self.glide {
            Some((from, since, long)) if now < since + long => {
                let t = ((now - since) / long) as f32;
                [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]
            }
            _ => to,
        })
    }

    fn goal(&self, now: f64, scale: f32) -> Point {
        let middle = [self.size[0] / 2.0, self.size[1] / 2.0];
        self.clamp(self.target_at(now).map_or(middle, |t| self.own(t)), scale)
    }

    fn update(&mut self, map: &Map, room: Point, now: f64, ratio: f32) {
        self.asked = 0;
        let other = map.key != self.key || self.open != Some(map.open);
        if map.key != self.key {
            let whole = [0.0, 0.0, map.land.width() as f32, map.land.height() as f32];
            self.cut = if map.trim { trimmed(map.land) } else { whole };
            self.key = map.key.to_string();
        }
        let part = [self.cut[2], self.cut[3]];
        (self.room, self.aspect, self.round) = (room, map.aspect, map.round);
        (self.open, self.follow) = (Some(map.open), Some(map.follow));
        self.fold = (map.fold == Folding::Always).then(|| Fold::best(part, room, 8, 1.1, GAP)).filter(|f| f.pieces > 1);
        self.size = self.fold.map_or(part, |f| f.whole());
        let limits = self.limits(ratio);
        // Span uses the room to set the initial zoom only. Even a chosen zoom equal to that starting
        // scale should survive a line of text appearing or disappearing beside the map.
        let at_open = self.scale == std::mem::replace(&mut self.opens, limits.open);
        if at_open && !matches!(map.open, Open::Span { .. }) {
            self.scale = limits.open;
        }
        self.far = (map.fold == Folding::Far).then(|| far_fold(part, room, limits.open, ratio)).flatten();
        if other {
            (self.following, self.near) = (true, false);
            (self.glide, self.snap, self.target) = (None, None, map.target);
            self.scale = limits.open;
            self.centre = self.goal(now, self.scale);
            return;
        }
        if self.target != map.target {
            let from = self.target_at(now);
            self.glide = from.zip(map.target).and_then(|(from, to)| {
                let near = (to[0] - from[0]).hypot(to[1] - from[1]) <= STEP;
                near.then(|| (from, now, GLIDE.min(now - self.stepped)))
            });
            (self.stepped, self.target) = (now, map.target);
            if map.follow == Follow::Walking && !self.following {
                (self.following, self.snap) = (true, Some((now, self.centre, self.scale)));
            }
        }
        if let Follow::After(hold) = map.follow {
            self.following |= now >= self.touched + hold;
        }
        self.scale = self.scale.clamp(limits.least, limits.most);
        if let Some((since, from, size)) = self.snap {
            let left = (1.0 - ((now - since) / SNAP) as f32).clamp(0.0, 1.0).powi(3);
            self.scale = limits.open + (size - limits.open) * left;
            let goal = self.goal(now, limits.open);
            let way = [goal[0] + (from[0] - goal[0]) * left, goal[1] + (from[1] - goal[1]) * left];
            self.centre = self.clamp(way, self.scale);
            self.snap = self.snap.filter(|_| left > 0.0);
        } else if self.following {
            if map.follow == Follow::Walking {
                self.scale = limits.open;
            }
            self.centre = self.goal(now, self.scale);
        } else {
            self.centre = self.clamp(self.centre, self.scale);
        }
    }

    fn at(&self, now: f64) -> At {
        let far = self.far.filter(|_| !self.near);
        let fold = far.or(self.fold);
        let (scale, centre) = match far {
            Some(f) => (fit(f.whole(), self.room), f.whole().map(|side| side / 2.0)),
            None => (self.scale, self.centre),
        };
        let scale = [scale * self.aspect, scale];
        // On a whole pixel, so that the map stays sharp.
        let corner = |i: usize| (self.room[i] / 2.0 - centre[i] * scale[i]).round();
        At { scale, target: self.target_at(now), left: corner(0), top: corner(1), cut: self.cut, fold, room: self.room }
    }
}

impl MapView {
    /// `ratio` is that of the screen (`Screen::ratio`).
    pub fn new(ratio: f32) -> MapView {
        MapView { ratio, state: RefCell::default() }
    }

    /// Draws the map over the pen's box, then what `marks` draws on it. `now` is in seconds.
    pub fn draw(&self, pen: &mut Pen, now: f64, map: &Map, marks: impl FnOnce(&mut Pen, &At)) {
        let mut state = self.state.borrow_mut();
        state.update(map, [pen.width.max(1.0), pen.height.max(1.0)], now, self.ratio);
        let at = state.at(now);
        let far = state.far.is_some() && !state.near;
        state.drawn = Some(at.clone());
        drop(state);
        pen.fill(0.0, 0.0, pen.width, pen.height, UNSEEN);
        let [cx, cy, cw, ch] = at.cut;
        let whole = [map.land.width() as f32 * at.scale[0], map.land.height() as f32 * at.scale[1]];
        // Lays the whole land so that the wanted part comes to the given corner, and shows only that part.
        let land = |pen: &mut Pen, part: [f32; 4], x: f32, y: f32| {
            pen.within(part, |pen| pen.land(map.land, map.unseen, [x - cx * at.scale[0], y - cy * at.scale[1], whole[0], whole[1]], UNSEEN));
        };
        if let Some(fold) = at.fold {
            let own = at.target.map(|t| fold.piece([t[0] - cx, t[1] - cy]));
            if map.seam != UNSEEN {
                let [x, y] = at.lay([0.0, 0.0]);
                let [w, h] = fold.whole();
                pen.fill(x, y, w * at.scale[0], h * at.scale[1], map.seam);
            }
            for n in 0..fold.pieces {
                let part = at.piece(fold, n);
                let [x, y] = at.lay(fold.lay(n, [0.0, 0.0]));
                land(pen, part, x, y);
                if far && own.is_some_and(|own| own != n) {
                    pen.fill(part[0], part[1], part[2], part[3], [UNSEEN[0], UNSEEN[1], UNSEEN[2], 64]);
                }
            }
        } else {
            let wide = cw * at.scale[0];
            let mut left = at.left;
            while map.round && left > 0.0 {
                left -= wide;
            }
            loop {
                land(pen, [left, at.top, wide, ch * at.scale[1]], left, at.top);
                left += wide;
                if !map.round || left >= pen.width {
                    break;
                }
            }
        }
        marks(pen, &at);
    }

    /// A finger, two fingers or the wheel moved the map.
    pub fn moved(&self, gesture: Gesture, now: f64) {
        let s = &mut *self.state.borrow_mut();
        let walking = s.follow == Some(Follow::Walking) && s.target.is_some() && now - s.stepped < STILL;
        if s.key.is_empty() || walking && s.stepped > 0.0 {
            return;
        }
        let far = s.far.filter(|_| !s.near);
        if far.is_some() && gesture.zoom == 1.0 {
            return;
        }
        let [x, y] = [0, 1].map(|i| gesture.at[i] - s.room[i] / 2.0);
        if let Some(fold) = far {
            // From the pieces to the ordinary view, with the same place under the fingers.
            let scale = fit(fold.whole(), s.room);
            let middle = fold.whole().map(|side| side / 2.0);
            let under = fold.back([middle[0] + x / scale, middle[1] + y / scale]);
            s.scale = scale;
            s.centre = [under[0] - x / scale, under[1] - y / scale];
        }
        let limits = s.limits(self.ratio);
        let scale = (s.scale * gesture.zoom).clamp(limits.least, limits.most);
        s.near = s.far.is_some_and(|f| scale > fit(f.whole(), s.room) * 1.02);
        let shift = |i: usize, off: f32, wide: f32| s.centre[i] + off / (s.scale * wide) - (off + gesture.by[i]) / (scale * wide);
        let centre = [shift(0, x, s.aspect), shift(1, y, 1.0)];
        s.centre = s.clamp(centre, scale);
        (s.scale, s.following, s.snap, s.touched, s.asked) = (scale, false, None, now, 0);
    }

    /// The place of the land at a point of the map as it was drawn last: what a tap means.
    pub fn place(&self, at: Point) -> Option<Point> {
        self.state.borrow().drawn.as_ref()?.place(at)
    }

    /// False from when the player drags the map until it follows them again.
    pub fn following(&self) -> bool {
        self.state.borrow().following
    }

    /// Back to the player at once. The size stays, but with `Follow::Walking` it is the opening one again.
    pub fn centre(&self) {
        let mut s = self.state.borrow_mut();
        (s.following, s.snap) = (true, None);
    }

    /// To the smallest size or to the one it opened with, and back to the player.
    pub fn zoom_to(&self, all: bool) {
        let mut s = self.state.borrow_mut();
        let limits = s.limits(self.ratio);
        s.scale = if all { limits.least } else { limits.open };
        (s.near, s.following, s.snap) = (false, true, None);
    }

    /// Whether the map has a key that begins so, and is shown larger than its smallest size.
    pub fn is_near(&self, key: &str) -> bool {
        let s = self.state.borrow();
        !s.key.is_empty() && s.key.starts_with(key) && s.scale > s.limits(self.ratio).least * 1.01
    }

    /// Whether it looks different a frame later with nothing new from the game: a glide or the way back is under way.
    /// Only drawing ends the wait and the way back, so a map that is asked and never drawn stops saying so.
    pub fn moving(&self, now: f64) -> bool {
        let mut s = self.state.borrow_mut();
        let back = matches!(s.follow, Some(Follow::After(hold)) if !s.following && now >= s.touched + hold);
        let moving = back || s.snap.is_some() || s.glide.is_some_and(|(_, since, long)| now < since + long);
        let still = moving && s.asked < UNDRAWN;
        s.asked += u32::from(still);
        still
    }
}

/// A land of more pixels than this is not searched for an empty edge.
const TRIM: usize = 1 << 21;
/// Pixels of the empty edge that stay.
const MARGIN: usize = 8;

/// What is left of a land without the rows and columns at its edges that are all of one colour.
fn trimmed(land: &Land) -> [f32; 4] {
    let (w, h) = (land.width(), land.height());
    let whole = [0.0, 0.0, w as f32, h as f32];
    if w * h > TRIM {
        return whole;
    }
    let empty = land.pixel(0, 0);
    let row = |y: &usize| (0..w).any(|x| land.pixel(x, *y) != empty);
    let column = |x: &usize| (0..h).any(|y| land.pixel(*x, y) != empty);
    let (Some(top), Some(low)) = ((0..h).find(row), (0..h).rev().find(row)) else { return whole };
    let (Some(left), Some(right)) = ((0..w).find(column), (0..w).rev().find(column)) else { return whole };
    let (x, y) = (left.saturating_sub(MARGIN), top.saturating_sub(MARGIN));
    let (x1, y1) = ((right + 1 + MARGIN).min(w), (low + 1 + MARGIN).min(h));
    [x as f32, y as f32, (x1 - x) as f32, (y1 - y) as f32]
}

#[cfg(test)]
mod tests {
    use super::*;

    const ROOM: Point = [1000.0, 600.0];

    fn view(size: [usize; 2], map: impl Fn(&mut Map)) -> (MapView, impl Fn(&MapView, Option<Point>, f64) -> At) {
        let land = Arc::new(Land::from_picture(size[0], size[1], |x, _| [x as u8, 0, 0, 255]).unwrap());
        let shown = move |view: &MapView, target: Option<Point>, now: f64| {
            let mut one = Map::new("a", &land, target, Open::At(2.0));
            map(&mut one);
            let mut state = view.state.borrow_mut();
            state.update(&one, ROOM, now, 2.0);
            state.at(now)
        };
        (MapView::new(2.0), shown)
    }

    fn near(a: Point, b: Point) -> bool {
        (a[0] - b[0]).abs() < 1.0 && (a[1] - b[1]).abs() < 1.0
    }

    #[test]
    fn it_follows_is_pinched_and_comes_back() {
        let (view, show) = view([2000, 1600], |_| {});
        assert!(near(show(&view, Some([900.0, 700.0]), 1.0).to([900.0, 700.0]), [500.0, 300.0]));
        // Two fingers twice as far apart, and a drag of 30: what was under them went along.
        let under = show(&view, Some([900.0, 700.0]), 2.0);
        let at = [(100.0 - under.left) / 2.0, (200.0 - under.top) / 2.0];
        view.moved(Gesture { at: [100.0, 200.0], by: [30.0, 0.0], zoom: 2.0 }, 2.0);
        let after = show(&view, Some([900.0, 700.0]), 2.1);
        assert_eq!(after.scale, [4.0, 4.0]);
        assert!(near(after.to(at), [130.0, 200.0]));
        assert!(near(after.place([130.0, 200.0]).unwrap(), at));
        assert!(!view.moving(2.1));
        // The player walks on.
        show(&view, Some([904.0, 700.0]), 3.0);
        assert!(view.moving(3.05));
        let back = show(&view, Some([904.0, 700.0]), 3.5);
        assert_eq!(back.scale, [2.0, 2.0]);
        assert!(near(back.to([904.0, 700.0]), [500.0, 300.0]));
        // Never beyond an edge.
        let edge = show(&view, Some([0.0, 0.0]), 4.0);
        assert!(near(edge.to([0.0, 0.0]), [0.0, 0.0]));
    }

    #[test]
    fn a_whole_map_stays_whole_when_its_room_changes() {
        let land = Arc::new(Land::from_picture(2000, 1600, |_, _| [0, 0, 0, 255]).unwrap());
        let map = Map { follow: Follow::After(4.0), ..Map::new("a", &land, None, Open::Fit) };
        let mut state = State::default();
        let mut scale = |room: Point| {
            state.update(&map, room, 1.0, 2.0);
            state.scale
        };
        assert_eq!([scale([1000.0, 800.0]), scale([1000.0, 400.0]), scale([1000.0, 800.0])], [0.5, 0.25, 0.5]);
    }

    #[test]
    fn a_long_map_lies_in_rows_until_it_is_pinched() {
        let (view, show) = view([6000, 104], |m| (m.fold, m.follow) = (Folding::Far, Follow::After(4.0)));
        let rows = show(&view, Some([5900.0, 60.0]), 1.0);
        let fold = rows.fold.unwrap();
        assert!(fold.pieces > 1 && rows.scale[0] < 2.0);
        let place = [fold.size[0] * 1.5, 80.0];
        let under = rows.to(place);
        assert!(rows.inside(under) && rows.inside(rows.to([5990.0, 100.0])));
        view.moved(Gesture { at: under, by: [0.0, 0.0], zoom: 3.0 }, 1.0);
        let open = show(&view, Some([5900.0, 60.0]), 1.1);
        assert!(open.fold.is_none(), "{:?} {:?}", open.scale, rows.scale);
        // Within a pixel of the game, as both views stand on whole pixels of the screen.
        assert!((open.to(place)[0] - under[0]).abs() < open.scale[0], "{:?} {under:?} {:?}", open.to(place), open.scale);
        // Four seconds later it is back at the player.
        assert!(!view.moving(4.9) && view.moving(5.1));
        assert!(near([show(&view, Some([5000.0, 60.0]), 5.4).to([5000.0, 60.0])[0], 0.0], [500.0, 0.0]));
    }

    #[test]
    fn a_map_no_longer_drawn_stops_asking_and_a_drawn_one_comes_back() {
        let (view, show) = view([2000, 1600], |_| {});
        let at = Some([904.0, 700.0]);
        show(&view, Some([900.0, 700.0]), 1.0);
        view.moved(Gesture { at: [100.0, 200.0], by: [30.0, 0.0], zoom: 2.0 }, 2.0);
        show(&view, at, 3.0);
        // Drawn between the questions, it is never cut off.
        for _ in 0..2 * UNDRAWN {
            show(&view, at, 3.05);
            assert!(view.moving(3.05));
        }
        // Drawn a last time, then another page is up.
        show(&view, at, 3.05);
        let asked = (0..1000).filter(|_| view.moving(10.0)).count();
        assert_eq!(asked, UNDRAWN as usize);
        // The map is up again.
        assert!(near(show(&view, at, 10.0).to([904.0, 700.0]), [500.0, 300.0]));
        assert!(!view.moving(10.0));
    }
}
