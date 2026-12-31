// SPDX-License-Identifier: GPL-3.0-only
//! The small box beside one of the game's own lists, on a device with one screen: what the item under the cursor would
//! change. It is placed beside the picture or over it, never over the game's windows or text, and not shown where there is
//! no room. On a screen of 1080 rows the game's font is scaled four times or more.

use crate::page::{screen_size, Brush};
use crate::play::Play;
use mdhost::{Area, Canvas, Size};
use mdpages::beside::{Helper, STYLE};
use mdpages::ui::{when, Atlas, List, Look, Own, Page, Screen, Shape, Ui};

/// Left, top, width and height in pixels of the screen.
pub type Bounds = [f32; 4];

/// The shapes the box can have, of which the first that fits is used: characters in a line, and whether each note has a line
/// of its own.
const SHAPES: [(f32, bool); 3] = [(10.0, true), (22.0, false), (8.0, true)];

/// The contents of the box, and what it is placed beside.
#[derive(Clone, Debug, PartialEq)]
pub struct Shown {
    helper: Helper,
    /// The helper's `row` and `clear` on the screen.
    row: Bounds,
    clear: Vec<Bounds>,
    look: Option<Look>,
}

impl Shown {
    pub fn new(helper: Helper, look: Option<&Look>, on_screen: impl Fn(mdpages::beside::Rect) -> Bounds) -> Shown {
        Shown { row: on_screen(helper.row), clear: helper.clear.iter().map(|r| on_screen(*r)).collect(), look: look.cloned(), helper }
    }
}

pub struct Beside {
    screen: Size,
    ui: Ui<()>,
    look: Option<Look>,
    shown: Option<Shown>,
    brush: Brush,
    stale: bool,
    /// Where a finger can press something on the screen.
    targets: Vec<Bounds>,
    pub strip: Strip,
}

/// The page `Game::STRIP` in the empty space at the left of the picture.
#[derive(Default)]
pub struct Strip {
    pub at: Option<Area>,
    before: Vec<Shape>,
    brush: Brush,
    stale: bool,
}

impl Strip {
    /// Lays the page out again.
    fn update(&mut self, screen: Size, play: &mut Play, now: f64, targets: &[Bounds]) {
        let room = play.strip().map(|at| clear_of(at, targets)).and_then(|at| Some((at, strip_em(screen, at.width)?)));
        if let Some((at, em)) = room {
            play.pages().strip([at.width as f32, at.height as f32], em, now);
        }
        let at = room.map(|(at, _)| at);
        let drawn = play.pages().strip_drawn().filter(|_| at.is_some());
        let shapes = drawn.map_or(&[][..], |(list, _)| &list.shapes);
        if at != self.at || shapes != self.before {
            (self.at, self.before, self.stale) = (at, shapes.to_vec(), true);
        }
    }

    /// The page and its place, if there is something on it.
    pub fn drawn<'a>(&mut self, play: &'a mut Play) -> Option<(&'a List, &'a mut Atlas, Area)> {
        self.stale = false;
        let at = self.at.filter(|_| !self.before.is_empty())?;
        play.pages().strip_drawn().map(|(list, atlas)| (list, atlas, at))
    }
}

/// The widest part of the strip's space, from its top to its bottom, that no target reaches. It stays as far from one as
/// from the edge of the screen.
fn clear_of(at: Area, targets: &[Bounds]) -> Area {
    let (top, bottom, gap) = (at.y as f32, (at.y + at.height) as f32, at.x as f32);
    let end = (at.x + at.width) as f32;
    let mut taken: Vec<[f32; 2]> =
        targets.iter().filter(|t| t[1] < bottom && t[1] + t[3] > top).map(|t| [t[0] - gap, t[0] + t[2] + gap]).collect();
    taken.sort_by(|a, b| a[0].total_cmp(&b[0]));
    let (mut from, mut widest) = (gap, [gap, gap]);
    for [left, right] in taken.into_iter().chain([[end, end]]) {
        let to = left.min(end);
        if to - from > widest[1] - widest[0] {
            widest = [from, to];
        }
        from = from.max(right);
    }
    let x = widest[0].ceil() as i32;
    Area { x, width: widest[1].floor() as i32 - x, ..at }
}

/// Screen pixels to a pixel of the game's font.
fn font_scale(screen: Size) -> f32 {
    (screen.height as f32 / 270.0).floor().max(2.0)
}

/// The least height on the glass, in millimetres, of the strip's letters when they are smaller than usual.
const LEAST_MM: f32 = 1.5;

/// The size of the plain letters of the strip's page in a space this wide: the usual, or else the largest whole step below
/// it that fits. None where that would be too small to read.
fn strip_em(screen: Size, width: i32) -> Option<f32> {
    let usual = font_scale(screen);
    // The pages need 65 pixels of width for each step.
    let k = (width as f32 / 65.0).floor().min(usual);
    (k == usual || (k >= 2.0 && 10.0 * k >= LEAST_MM * screen.per_mm)).then_some(10.0 * k)
}

fn new_ui(screen: Size, look: Option<Look>) -> Ui<()> {
    let (view, k) = (screen_size(screen), font_scale(screen));
    let widths: String = SHAPES.iter().map(|(letters, _)| format!(".letters{letters} {{ max-width: {}dot; }}\n", (letters * 8.0 + 8.0) * k)).collect();
    let style = format!(
        "{STYLE}{widths}
.at {{ width: 100%; height: 100%; display: flex; flex-direction: column; align-items: flex-start; }}
.at > div {{ flex: none; display: flex; align-items: flex-start; }}
.helper {{ flex: none; box-sizing: border-box; padding: {pad}dot; background: #0b0d18; color: #eceff6; border: {line}dot solid #8a94b8; border-radius: {k}dot; font-size: {letters}dot; line-height: 1.1; }}
",
        pad = 3.0 * k,
        line = k,
        letters = 9.0 * k,
    );
    let dress = format!(
        "
.themed {{ font-family: game; font-weight: normal; font-size: {}dot; padding: {}dot; background: var(--gs-back); color: var(--gs-text); border: none; border-radius: 0; frame: {}dot; }}
",
        10.0 * k,
        4.0 * k,
        8.0 * (k - 2.0).max(1.0),
    );
    let screen = Screen { width: view.width, height: view.height, unit: k, ratio: view.ratio };
    Ui::new(screen, look, &[&style], (10.0, 10.0, &dress)).expect("the styles are our own")
}

fn describe(p: &mut Page<()>, helper: &Helper, themed: bool, (letters, apart): (f32, bool), [x, y]: [f32; 2]) {
    let space = |width, height| Own { width: Some(width), height: Some(height), ..Own::default() };
    p.el("div", &["at"], |p| {
        p.sized("div", &[], space(1.0, y), |_| {});
        p.el("div", &[], |p| {
            p.sized("div", &[], space(x, 1.0), |_| {});
            p.press("div", &["helper", when(themed, "themed"), &format!("letters{letters}")], (), |p| helper.describe(p, apart));
        });
    });
}

/// Adds to what the box must not cover: the strip and everything that can be pressed.
fn keep_clear(clear: &mut Vec<Bounds>, strip: Option<Area>, targets: &[Bounds]) {
    clear.extend(strip.map(|Area { x, y, width, height }| [x, y, width, height].map(|n| n as f32)));
    clear.extend_from_slice(targets);
}

/// The free place nearest to `row` for a box of this size, `gap` from the edges of the screen and from all of `clear`.
pub fn place([width, height]: [f32; 2], screen: [f32; 2], row: Bounds, clear: &[Bounds], gap: f32) -> Option<[f32; 2]> {
    let most = [screen[0] - gap - width, screen[1] - gap - height];
    if most[0] < gap || most[1] < gap {
        return None;
    }
    let size = [width, height];
    // Level with the row, at an edge of the screen, or next to something it must not cover.
    let along = |n: usize| -> Vec<f32> {
        let beside = clear.iter().flat_map(|c| [c[n] - gap - size[n], c[n] + c[n + 2] + gap]);
        beside.chain([gap, most[n], row[n] + (row[n + 2] - size[n]) / 2.0]).map(|at| at.clamp(gap, most[n]).round()).collect()
    };
    let free = |[x, y]: &[f32; 2]| {
        clear.iter().all(|c| x + width <= c[0] || c[0] + c[2] <= *x || y + height <= c[1] || c[1] + c[3] <= *y)
    };
    let far = |at: [f32; 2]| -> f32 {
        let apart = |n: usize| (row[n] - at[n] - size[n]).max(at[n] - row[n] - row[n + 2]).max(0.0);
        let middles = |n: usize| (at[n] + size[n] / 2.0 - row[n] - row[n + 2] / 2.0).abs();
        // Of two as near, the one more level with the row.
        apart(0).hypot(apart(1)) + (middles(0) + middles(1)) / 100.0
    };
    let down = along(1);
    let all = along(0).into_iter().flat_map(|x| down.iter().map(move |&y| [x, y]));
    all.filter(free).min_by(|a, b| far(*a).total_cmp(&far(*b)))
}

impl Beside {
    pub fn new(screen: Size) -> Beside {
        let (ui, brush, targets, strip) = (new_ui(screen, None), Brush::default(), Vec::new(), Strip::default());
        Beside { screen, ui, look: None, shown: None, brush, stale: false, targets, strip }
    }

    pub fn is_for(&self, screen: Size) -> bool {
        self.screen == screen
    }

    /// To be called after a frame of play, or while the game is paused, with what can be pressed on the screen.
    pub fn update(&mut self, play: &mut Play, now: f64, targets: Vec<Bounds>) {
        // At once when they changed: neither may lie over one.
        let moved = targets != self.targets;
        self.targets = targets;
        // The pages read the game after every fourth frame.
        let (number, _) = play.frame_number();
        if moved || number % 16 == 0 {
            self.strip.update(self.screen, play, now, &self.targets);
        }
        if moved || number % 4 == 0 {
            let mut shown = play.helper();
            if let Some(shown) = &mut shown {
                keep_clear(&mut shown.clear, self.strip.at, &self.targets);
            }
            self.show(shown);
        }
    }

    /// Shows this, or nothing. It is laid out only when it changed.
    fn show(&mut self, shown: Option<Shown>) {
        if shown == self.shown {
            return;
        }
        (self.shown, self.stale) = (shown, true);
        let Some(shown) = &self.shown else { return self.ui.show(|_| {}) };
        if shown.look != self.look {
            self.look = shown.look.clone();
            self.ui = new_ui(self.screen, self.look.clone());
        }
        let (themed, screen) = (self.look.is_some(), [self.screen.width as f32, self.screen.height as f32]);
        for shape in SHAPES {
            self.ui.show(|p| describe(p, &shown.helper, themed, shape, [0.0; 2]));
            let Some([.., width, height]) = self.ui.rect(&()) else { break };
            if let Some(at) = place([width, height], screen, shown.row, &shown.clear, 2.0 * font_scale(self.screen)) {
                return self.ui.show(|p| describe(p, &shown.helper, themed, shape, at));
            }
        }
        self.ui.show(|_| {});
    }

    pub fn stale(&self) -> bool {
        self.stale || self.strip.stale
    }

    pub fn drawn(&mut self) -> (&List, &mut Atlas) {
        self.stale = false;
        self.ui.drawn()
    }

    pub fn draw(&mut self, play: Option<&mut Play>, canvas: &mut dyn Canvas) {
        self.stale = false;
        let mut brush = std::mem::take(&mut self.strip.brush);
        if let Some((list, atlas, at)) = play.and_then(|play| self.strip.drawn(play)) {
            brush.inside((list, atlas), at, canvas);
        }
        self.strip.brush = brush;
        if !self.ui.list().shapes.is_empty() {
            self.brush.over(self.ui.drawn(), canvas);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::place::{ConsoleSize, PictureSettings};

    #[test]
    fn the_strip_takes_smaller_letters_where_the_usual_do_not_fit() {
        let own = ConsoleSize { width: 320, height: 224 };
        // The space at the left of the console's own picture on Fit, as `Play::strip` measures it, and the letters there.
        let strip = |width, height, per_mm, tv| {
            let screen = Size { width, height, per_mm };
            let left = PictureSettings { fill: false, zoom: 0, tv, whole: false }.area(screen, own, 320, 224).x;
            let width = left - 2 * (left as f32 * 0.06).round() as i32;
            (width, strip_em(screen, width))
        };
        // A monitor of 1080 rows, one step down on a TV's shape and two with square pixels.
        assert_eq!(strip(1920, 1080, 3.6, true), (224, Some(30.0)));
        assert_eq!(strip(1920, 1080, 3.6, false), (166, Some(20.0)));
        // A handheld of 1080 rows: a second step down would be too small.
        assert_eq!(strip(1920, 1080, 15.8, true), (224, Some(30.0)));
        assert_eq!(strip(1920, 1080, 15.8, false), (166, None));
        // 800 rows: no room.
        assert_eq!(strip(1280, 800, 8.5, true), (103, None));
        assert_eq!(strip(1280, 800, 8.5, false), (60, None));
        // 720 rows: the usual letters on a TV's shape, as before.
        assert_eq!(strip(1280, 720, 10.5, true), (150, Some(20.0)));
        assert_eq!(strip(1280, 720, 10.5, false), (109, None));
        // 1440 rows.
        assert_eq!(strip(2560, 1440, 4.3, true), (299, Some(40.0)));
        assert_eq!(strip(2560, 1440, 4.3, false), (221, Some(30.0)));
        // Where the usual letters fit they stay, whatever the screen's density. No space, no page.
        let dense = Size { width: 1280, height: 720, per_mm: 20.0 };
        assert_eq!([strip_em(dense, 150), strip_em(dense, 0), strip_em(dense, -40)], [Some(20.0), None, None]);
    }

    #[test]
    fn the_box_does_not_cover_what_can_be_pressed() {
        let screen = [1920.0, 1080.0];
        let list = [900.0, 200.0, 700.0, 400.0];
        let row = [920.0, 300.0, 600.0, 40.0];
        let found = |strip, targets: &[Bounds]| {
            let mut clear = vec![list];
            keep_clear(&mut clear, strip, targets);
            place([280.0, 200.0], screen, row, &clear, 8.0)
        };
        // No targets: its best place. A button there sends it to the next one, and one over every place leaves none.
        assert_eq!(found(None, &[]), Some([612.0, 220.0]));
        assert_eq!(found(None, &[[600.0, 240.0, 110.0, 110.0]]), Some([612.0, 358.0]));
        assert_eq!(found(None, &[[0.0, 0.0, 1920.0, 1080.0]]), None);
    }

    #[test]
    fn the_strip_narrows_beside_the_buttons_at_the_left() {
        // The strip's space on 1440 rows, and two square buttons at the edge.
        let space = Area { x: 20, y: 20, width: 299, height: 1400 };
        let squares = [[18.0, 200.0, 146.0, 146.0], [18.0, 364.0, 146.0, 146.0]];
        assert_eq!(clear_of(space, &squares), Area { x: 184, y: 20, width: 135, height: 1400 });
        let screen = Size { width: 2560, height: 1440, per_mm: 4.3 };
        assert_eq!(strip_em(screen, 135), Some(20.0));
        // On 1080 rows too little is left.
        let space = Area { x: 15, y: 15, width: 224, height: 1050 };
        let left = clear_of(space, &[[13.0, 200.0, 110.0, 110.0]]);
        assert_eq!((left.x, left.width), (138, 101));
        assert_eq!(strip_em(Size { width: 1920, height: 1080, per_mm: 3.6 }, left.width), None);
        // None, or only the menu button at the far corner: as it was.
        assert_eq!(clear_of(space, &[]), space);
        assert_eq!(clear_of(space, &[[1785.0, 25.0, 110.0, 110.0]]), space);
    }

    #[test]
    fn the_box_takes_the_nearest_free_place() {
        let screen = [1920.0, 1080.0];
        let list = [900.0, 200.0, 700.0, 400.0];
        let row = [920.0, 300.0, 600.0, 40.0];
        // Beside the list where the row is nearer, level with it.
        assert_eq!(place([280.0, 200.0], screen, row, &[list], 8.0), Some([612.0, 220.0]));
        // Below what is there already.
        let portrait = [560.0, 100.0, 300.0, 300.0];
        assert_eq!(place([352.0, 160.0], screen, row, &[list, portrait], 8.0), Some([540.0, 408.0]));
        // A window over the whole picture, and bars too narrow.
        assert_eq!(place([352.0, 160.0], screen, row, &[[188.0, 0.0, 1543.0, 1080.0]], 8.0), None);
    }
}
