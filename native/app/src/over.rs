// SPDX-License-Identifier: GPL-3.0-only
//! The pages over the game on a device with one screen: what opens them, and where they are placed.
//!
//! A game with `squares` in its list entry has small square shortcut buttons at the edge of the screen, one for each of its
//! pages and one for the list of all. The page opens beside them, as large as a second screen, with the game round it. Any
//! other game shows one button after a touch, and the page fills the screen. A controller opens both.

use crate::page::{screen_size, Brush};
use crate::play::Play;
use mdhost::{Area, Canvas, Size};
use mdpages::ui::{when, Atlas, List, Look, Page, Screen, Ui};
use mdprogram::keys::Navigator;
use shared::pages::Squares;

/// A shortcut button's side as a share of the screen's height, and the smallest one, in `px` of the styles.
const SIDE: f32 = 7.0 / 69.0;
const LEAST: f32 = 32.0;
/// The least distance of the shortcut buttons from the top, in `px` of the styles.
const TOP: f32 = 62.0;
/// The column beside the game: its width in layout units, the pixels of a unit on 1080 rows, and the most it takes of the
/// screen's width. On 1920x1080 it leaves the game its full zoom.
const COLUMN: f32 = 79.0;
const UNIT: f32 = 8.13;
const SHARE: i32 = 3;
/// Seconds after a touch until the shortcut buttons turn faint and the single button disappears.
const PLAIN: f64 = 3.0;
/// The second screen the pages were made for, in millimetres.
const MADE_FOR: (f32, f32) = (91.0, 69.0);

/// The shortcut buttons, in pixels of the screen.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Column {
    side: f32,
    gap: f32,
    x: f32,
    /// The top of the first one.
    y: f32,
}

/// Lays out `count` shortcut buttons and the page beside them. None where they do not fit. `clear` is how far the game's
/// status displays reach into the edge from its top and its bottom, in pixels of the screen.
fn column(screen: Size, ratio: f32, at: Squares, clear: [f32; 2], count: usize) -> Option<(Column, Area)> {
    let (width, height) = (screen.width as f32, screen.height as f32);
    if width / height <= 4.0 / 3.0 + 0.01 {
        return None;
    }
    let between = |side: f32| (side * 0.12).round().max(4.0 * ratio);
    let many = count as f32;
    let mut side = (height * SIDE).round();
    let mut gap = between(side);
    let first = if clear[0] > 0.0 { clear[0] + gap } else { 0.0 }.max(TOP * ratio).ceil();
    let last = height - clear[1];
    let room = last - gap - first;
    if many * (side + gap) > room {
        side = (room / many - gap).floor();
        gap = between(side);
    }
    if side < LEAST * ratio {
        return None;
    }
    let x = if at.left { gap } else { width - gap - side };
    let y = if at.left || at.top { first } else { last - many * (side + gap) };
    let (mut wide, mut high) = if height >= 1080.0 { (1280.0, 960.0) } else { ((height * 1.2).round(), (height * 0.9).round()) };
    let most = if at.left { width - (x + side) - 2.0 * gap } else { x - 2.0 * gap };
    if wide > most {
        (wide, high) = (most.floor(), (most * 0.75).round());
    }
    let left = if at.left { x + side + gap } else { x - gap - wide };
    let page = Area { x: left as i32, y: ((height - high) / 2.0) as i32, width: wide as i32, height: high as i32 };
    (wide >= 200.0 * ratio).then_some((Column { side, gap, x, y }, page))
}

/// The size left for the game on this screen, and the column of pages at its right.
pub fn beside_game(screen: Size) -> (Size, Area) {
    let Size { width, height, .. } = screen;
    let column = ((COLUMN * unit(screen)) as i32).min(width / SHARE);
    (Size { width: width - column, ..screen }, Area { x: width - column, y: 0, width: column, height })
}

/// Pixels in a layout unit of that column.
fn unit(screen: Size) -> f32 {
    UNIT * screen.height as f32 / 1080.0
}

/// The page at the full height of the screen, and at most 16 to 9 wide.
fn whole(screen: Size) -> Area {
    let width = screen.width.min(screen.height * 16 / 9);
    Area { x: (screen.width - width) / 2, y: 0, width, height: screen.height }
}

/// A label for each title: its first letter; its first two where two titles share the first; and where these are alike
/// too, the first and the one that tells them apart.
fn labels(titles: &[String]) -> Vec<String> {
    let all: Vec<Vec<char>> = titles.iter().map(|t| t.to_uppercase().chars().filter(|c| c.is_alphanumeric()).collect()).collect();
    let first: Vec<char> = all.iter().map(|c| c.first().copied().unwrap_or('?')).collect();
    let shared = |c: char| first.iter().filter(|f| **f == c).count() > 1;
    let two: Vec<String> = all.iter().zip(&first).map(|(c, &f)| if shared(f) { c.iter().take(2).collect() } else { f.to_string() }).collect();
    let apart = |i: usize| {
        let alike: Vec<&Vec<char>> = (0..all.len()).filter(|&j| two[j] == two[i]).map(|j| &all[j]).collect();
        let differs = |n: &usize| alike.iter().enumerate().all(|(a, c)| alike[..a].iter().all(|other| other.get(*n) != c.get(*n)));
        (1..all[i].len()).find(|n| alike.len() > 1 && differs(n)).map(|n| format!("{}{}", first[i], all[i][n]))
    };
    (0..all.len()).map(|i| apart(i).unwrap_or_else(|| two[i].clone())).collect()
}

#[derive(Clone, Debug, Default, PartialEq)]
struct Edge {
    /// For each shortcut button the page it opens, "" for the list of all, and its label. Empty without shortcut buttons.
    squares: Vec<(&'static str, String)>,
    on: Option<usize>,
    one: bool,
    open: bool,
    faint: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Pressed {
    Page(&'static str),
    /// The single button.
    One,
    All,
}

pub struct Over {
    screen: Size,
    column: Option<Column>,
    /// The number of shortcuts the fixed page area was laid out beside.
    reserved: Option<usize>,
    /// Where the page is.
    pub page: Area,
    /// The choice for the shortcuts: "on", "off" or "hidden".
    shortcuts: String,
    clear: [f32; 2],
    pub open: bool,
    /// The page stays beside the game, and `open` means that the controller is for the page.
    pub docked: bool,
    /// The game is paused for the pages.
    pub holds: bool,
    pub navigator: Navigator,
    /// Fingers that went down outside the page.
    pub beside: Vec<i32>,
    ui: Ui<usize>,
    look: Option<Look>,
    brush: Brush,
    edge: Edge,
    stale: bool,
    touched: f64,
    /// The single button does not disappear: the player has nothing else to open the pages with.
    pub stays: bool,
}

impl Over {
    pub fn new(screen: Size, shortcuts: String, docked: bool, play: &mut Play) -> Over {
        let ratio = screen_size(screen).ratio;
        let count = play.panels().len() + 1;
        let clear = play.displays_at_shortcuts(screen);
        let place = play.squares().filter(|_| shortcuts == "on" && !docked).and_then(|at| column(screen, ratio, at, clear, count));
        let alone = || if docked { beside_game(screen).1 } else { whole(screen) };
        let (column, page) = place.map_or_else(|| (None, alone()), |(column, page)| (Some(column), page));
        Over {
            screen,
            column,
            reserved: column.map(|_| count),
            page,
            shortcuts,
            clear,
            open: false,
            docked,
            holds: false,
            navigator: Navigator::default(),
            beside: Vec::new(),
            ui: new_ui(screen, column, None),
            look: None,
            brush: Brush::default(),
            edge: Edge::default(),
            stale: true,
            touched: f64::NEG_INFINITY,
            stays: false,
        }
    }

    /// Whether it was made for this screen, this choice of shortcuts and these displays (`Play::displays_at_shortcuts`).
    pub fn is_for(&self, screen: Size, shortcuts: &str, docked: bool, clear: [f32; 2]) -> bool {
        self.screen == screen && self.shortcuts == shortcuts && self.docked == docked && self.clear == clear
    }

    /// Whether the page is visible.
    pub fn shows(&self) -> bool {
        self.open || self.docked
    }

    /// The page's size, with a density that makes it about as large as the second screen the pages were made for.
    pub fn room(&self) -> Size {
        let Area { width, height, .. } = self.page;
        let per_mm = if self.docked { crate::panels::per_mm(unit(self.screen)) } else { (width as f32 / MADE_FOR.0).min(height as f32 / MADE_FOR.1) };
        Size { width, height, per_mm }
    }

    pub fn touched(&mut self, now: f64) {
        self.touched = now;
    }

    /// Updates the buttons at the edge, every frame. They are laid out again only when they changed.
    pub fn update(&mut self, play: &mut Play, now: f64) {
        let quiet = now - self.touched >= PLAIN && !self.stays;
        let mut edge = Edge { open: self.open, ..Edge::default() };
        if let (Some(reserved), Some(at)) = (self.reserved, play.squares()) {
            let nav = play.pages().nav();
            let pages: Vec<_> = nav.entries().iter().filter(|e| e.kind == mdpages::Kind::Page).collect();
            let count = pages.len() + 1;
            if count != self.edge.squares.len() {
                // A shop can add a page mid-game. Never widen the buttons into the existing page.
                self.column = column(self.screen, screen_size(self.screen).ratio, at, self.clear, count.max(reserved)).map(|(mut c, _)| {
                    if !at.left && !at.top {
                        c.y += reserved.saturating_sub(count) as f32 * (c.side + c.gap);
                    }
                    c
                });
            }
            if self.column.is_some() {
                let titles: Vec<String> = pages.iter().map(|e| e.title.clone()).collect();
                edge.squares = pages.iter().map(|e| e.id).zip(labels(&titles)).chain([("", "+".to_string())]).collect();
                let shown = edge.squares.iter().position(|(id, _)| *id == nav.shown() && !nav.list);
                edge.on = self.open.then(|| shown.unwrap_or(edge.squares.len() - 1));
                edge.faint = quiet && !self.open;
            }
        }
        if self.column.is_none() {
            edge.one = self.shortcuts != "hidden" && !self.shows() && !quiet;
        }
        let resized = edge.squares.len() != self.edge.squares.len();
        if resized {
            // A release belongs to the old shortcut, not the one that moved under the finger.
            self.beside.clear();
        }
        if resized || play.pages().look() != self.look.as_ref() {
            self.look = play.pages().look().cloned();
            self.ui = new_ui(self.screen, self.column, self.look.clone());
            self.stale = true;
        }
        if edge != self.edge {
            self.edge = edge;
            self.stale = true;
        }
    }

    pub fn stale(&self) -> bool {
        self.stale
    }

    /// Where a finger presses a button at the edge, faint ones too: left, top, width and height.
    pub fn targets(&mut self) -> Vec<[f32; 4]> {
        // Laid out now, not at the next draw. That one still sees `stale` and draws them.
        if self.stale {
            self.lay_out();
        }
        (0..self.edge.squares.len().max(self.edge.one.into())).filter_map(|n| self.ui.rect(&n)).collect()
    }

    fn lay_out(&mut self) {
        let Over { ui, edge, look, column, docked, .. } = self;
        ui.show(|p| describe(p, edge, look.is_some(), column.is_some() || *docked));
    }

    /// The button at this point of the screen.
    pub fn at(&self, x: f32, y: f32) -> Option<Pressed> {
        let n = *self.ui.under(x, y)?;
        Some(match self.edge.squares.get(n) {
            None => Pressed::One,
            Some(("", _)) => Pressed::All,
            Some((page, _)) => Pressed::Page(page),
        })
    }

    pub fn on_page(&self, x: f32, y: f32) -> bool {
        let Area { x: left, y: top, width, height } = self.page;
        self.shows() && (left as f32..(left + width) as f32).contains(&x) && (top as f32..(top + height) as f32).contains(&y)
    }

    /// The shapes under the page: what dims the game, and the buttons at the edge.
    pub fn drawn(&mut self) -> (&List, &mut Atlas) {
        if std::mem::take(&mut self.stale) {
            self.lay_out();
        }
        self.ui.drawn()
    }

    pub fn draw(&mut self, canvas: &mut dyn Canvas) {
        self.drawn();
        if !self.ui.list().shapes.is_empty() {
            self.brush.over(self.ui.drawn(), canvas);
        }
    }

    pub fn ready(&mut self, canvas: &dyn Canvas) {
        self.drawn();
        self.brush.ready(self.ui.drawn().1, canvas);
    }
}

fn describe(p: &mut Page<usize>, edge: &Edge, themed: bool, beside: bool) {
    let dims = when(edge.open, if beside { "beside" } else { "whole" });
    p.el("div", &["over", when(themed, "themed"), dims], |p| {
        p.el("div", &["column"], |p| {
            for (n, (_, letters)) in edge.squares.iter().enumerate() {
                let names = ["tab", when(edge.on == Some(n), "on"), when(edge.faint, "faint"), when(letters.chars().count() > 1, "two")];
                p.press("div", &names, n, |p| p.text(letters));
            }
        });
        if edge.one {
            // The icon: a window with two panes.
            p.press("div", &["one"], 0, |p| {
                p.ornament(&["panes"], |pen| {
                    let (w, h, thick) = (pen.width, pen.height, (pen.width / 8.0).round());
                    pen.edge(0.0, 0.0, w, h, thick, pen.colour);
                    pen.line([0.0, h * 0.68], [w, h * 0.68], thick, pen.colour);
                });
            });
        }
    });
}

fn new_ui(screen: Size, column: Option<Column>, look: Option<Look>) -> Ui<usize> {
    let view = screen_size(screen);
    let Column { side, gap, x, y } = column.unwrap_or(Column { side: 1.0, gap: 0.0, x: 0.0, y: 0.0 });
    // The game's font is scaled in whole steps of ten pixels: one character about half as high as the button, two about
    // three quarters as wide.
    let game = |fits: f32| 10.0 * fits.floor().max(1.0);
    let style = format!(
        "
.over {{ position: relative; width: 100%; height: 100%; }}
.beside {{ background: rgba(0,0,0,0.3); }}
.whole {{ background: rgba(5,7,12,0.94); }}
.column {{ position: absolute; left: {x}dot; top: {y}dot; display: flex; flex-direction: column; gap: {gap}dot; }}
.tab {{ box-sizing: border-box; width: {side}dot; height: {side}dot; display: flex; align-items: center; justify-content: center; border: {line}dot solid rgba(255,255,255,0.33); border-radius: {round}dot; background: rgba(11,13,18,0.85); color: #fff; font-weight: 700; font-size: {plain}dot; line-height: 1; opacity: 0.8; }}
.two {{ font-size: {small}dot; }}
.tab.on {{ background: #192a44; border-color: #6aa3ff; opacity: 1; }}
.faint {{ opacity: 0.3; }}
.one {{ position: absolute; right: 10px; top: {TOP}px; box-sizing: border-box; width: 44px; height: 44px; display: flex; align-items: center; justify-content: center; border: 1px solid rgba(255,255,255,0.2); border-radius: 10px; background: rgba(11,13,18,0.8); color: #fff; opacity: 0.65; }}
.panes {{ width: 18px; height: 15px; }}
",
        line = (2.0 * view.ratio).round(),
        round = (side * 0.1).round(),
        plain = (side * 0.55).round(),
        small = (side * 0.4).round(),
    );
    let dress = format!(
        "
.themed .tab {{ font-family: game; font-weight: normal; background: var(--gs-back); color: var(--gs-text); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); font-size: {}dot; }}
.themed .two {{ font-size: {}dot; }}
.themed .tab.on {{ background: var(--gs-text); color: var(--gs-back); border-color: var(--gs-light); frame: none; }}
",
        game(side * 0.5 / 7.0),
        game(side * 0.75 / 16.0),
    );
    let unit = 3.0 * view.ratio;
    let screen = Screen { width: view.width, height: view.height, unit, ratio: view.ratio };
    Ui::new(screen, look, &[&style], (5.0, 5.0, &dress)).expect("the styles are our own")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn letters_tell_pages_apart() {
        let of = |titles: &[&str]| labels(&titles.iter().map(|t| t.to_string()).collect::<Vec<_>>());
        assert_eq!(of(&["Map", "Party", "Items"]), ["M", "P", "I"]);
        assert_eq!(of(&["Map", "Mission", "Build"]), ["MA", "MI", "B"]);
        assert_eq!(of(&["Match", "Market"]), ["MT", "MR"]);
    }

    #[test]
    fn the_page_stands_beside_the_squares() {
        let screen = Size { width: 1920, height: 1080, per_mm: 15.7 };
        let (column_, page) = column(screen, 2.5, Squares::default(), [0.0; 2], 4).unwrap();
        assert_eq!(page, Area { x: 504, y: 60, width: 1280, height: 960 });
        assert!(column_.x + column_.side + column_.gap == 1920.0 && column_.y + 4.0 * (column_.side + column_.gap) == 1080.0);
        let (_, page) = column(screen, 2.5, Squares { left: true, top: false }, [0.0; 2], 4).unwrap();
        assert_eq!(page.x, 136);
        // The column leaves the game a scale of four.
        assert_eq!(beside_game(screen), (Size { width: 1280, ..screen }, Area { x: 1280, y: 0, width: 640, height: 1080 }));
        // No room beside it.
        assert!(column(Size { width: 1280, height: 960, per_mm: 14.0 }, 2.2, Squares::default(), [0.0; 2], 4).is_none());
        // Displays in both corners.
        let (column_, _) = column(screen, 2.5, Squares::default(), [240.0, 200.0], 5).unwrap();
        assert!(column_.y > 240.0 && column_.y + 5.0 * (column_.side + column_.gap) <= 880.0);
    }
}
