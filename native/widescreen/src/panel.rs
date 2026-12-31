// SPDX-License-Identifier: GPL-3.0-only
//! Status displays that are lines or columns of the console's picture, as a game draws them on the window or a plane.
//! They are kept as the console drew them, and placed at the edges of the bigger picture when its last line is drawn.
//! The map is shown where they were.
//!
//! A row of the picture has the palette of the moment it was drawn, and a display may have been drawn with another.
//! Colours missing from a row's palette go into the unused entries at its end, so that nothing changes for other
//! rows.

use crate::round::Round;
use core::ops::Range;
use mdengine::renderer::{Palette, Renderer, NO_DOT};

/// Lines at the top of the console's picture, or at the bottom, that are a status display.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Panel {
    pub lines: i32,
    pub bottom: bool,
    pub to: To,
}

/// Where the lines go in the bigger picture.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum To {
    /// They stay in the middle. When the screen cuts off rows, they move to the nearest row that shows.
    Middle,
    /// In the middle of the bigger picture, wherever the console's own picture lies in it, with black at both sides.
    Centred,
    /// At the top as a strip across the picture. The rest of each row takes the colour that most of the line has.
    Across,
    /// Split between both corners, when the picture is wider on both sides.
    Corners(Corners),
    /// At the bottom as one bar across the picture, laid out anew.
    Bar(&'static Bar),
    /// At the bottom across the picture, in parts that keep their distance from the edges in proportion. Each entry has
    /// its parts from a line of the panel on. Where there are none, a line has the colour of its last column.
    Parts(&'static [(i32, &'static [Part])]),
    /// At the bottom, in the middle; to both sides it goes on with the pattern its first columns make, this many wide.
    Tiled(i32),
}

/// Columns of a panel that stay together.
#[derive(Debug, PartialEq)]
pub struct Part {
    /// The first, and the one after the last.
    pub columns: [i32; 2],
    /// None: they keep the distance of their first column from the left edge. Otherwise that of this column from the
    /// right one.
    pub right: Option<i32>,
    /// The column whose colour goes on up to the next part.
    pub then: Option<i32>,
}

impl Part {
    /// Where it begins in a picture this wide, when the panel's own width is `own`.
    fn start(&self, own: i32, width: i32) -> i32 {
        let grown = |gap: i32| (2 * gap * width + own) / (2 * own);
        match self.right {
            None => grown(self.columns[0]),
            Some(end) => width - grown(own - end) - (end - self.columns[0]),
        }
    }
}

/// A panel with a border whose pattern repeats, and between its two parts a few pieces on one colour.
#[derive(Debug, PartialEq)]
pub struct Bar {
    /// Its lines; those under it are filled with their first column's colour.
    pub lines: i32,
    /// Lines of the border at the top, and as many at the bottom.
    pub border: i32,
    /// The columns after which the border repeats. The last of them may be doubled, to fit the width.
    pub repeat: i32,
    /// For each piece its first column and the one after its last, then the same of what is lit in it. The outer ones
    /// keep their distance from the edges, and the gaps between all are even.
    pub pieces: &'static [[i32; 4]],
}

impl Bar {
    /// Where the lit part of each piece begins in a bar this wide, when the panel's own width is `own`.
    fn starts(&self, own: i32, width: i32) -> Vec<i32> {
        let [Some(first), Some(last)] = [self.pieces.first(), self.pieces.last()] else { return Vec::new() };
        let lit: i32 = self.pieces.iter().map(|p| p[3] - p[2]).sum();
        let gap = (width - first[2] - (own - last[3]) - lit) as f64 / (self.pieces.len() - 1).max(1) as f64;
        let mut at = first[2] as f64;
        let mut next = |p: &[i32; 4]| {
            let start = (at + 0.5).floor() as i32;
            at += (p[3] - p[2]) as f64 + gap;
            start
        };
        self.pieces.iter().map(&mut next).collect()
    }

    /// Draws the lines kept, from row `row` and column `left` on.
    fn draw(&self, to: &mut Target, saved: &SavedLines, lines: i32, row: i32, left: i32, width: i32) {
        let repeats = width / self.repeat;
        let odd = width - repeats * self.repeat;
        let starts = self.starts(saved.width as i32, width);
        for y in 0..lines {
            // To the picture's own edges, for the part of a pixel that a cut can leave in sight.
            to.spread(saved, y, 0, row + y, 0..to.width as i32);
            if y < self.border || (self.lines - self.border..self.lines).contains(&y) {
                let mut x = left;
                for k in 1..=repeats {
                    to.put(saved, y, 0..self.repeat, row + y, x);
                    let end = left + k * self.repeat + (2 * odd * k + repeats) / (2 * repeats);
                    to.spread(saved, y, self.repeat - 1, row + y, x + self.repeat..end);
                    x = end;
                }
            } else if y < self.lines {
                for (&[first, last, lit, _], start) in self.pieces.iter().zip(&starts) {
                    to.put(saved, y, first..last, row + y, left + start + first - lit);
                }
            }
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Corners {
    /// The columns before this one go to the left corner, the others to the right.
    pub split: i32,
    /// For a panel at the top: this many further lines, under it, stay in the middle, and move down with the corners
    /// when the screen cuts off rows.
    pub below: i32,
    /// For a panel at the bottom: this many of its last lines are empty on the console and are left out.
    pub blank: i32,
    pub ends: Ends,
}

/// How the parts in the corners end towards the map.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Ends {
    #[default]
    None,
    /// The map shows instead of the padding around each part: the pixels connected to the part's edges that have the
    /// colour of its first pixel.
    Float,
    /// In one part, the right one or else the left, the map shows instead of every pixel with the colour of the part's
    /// first one, also inside letters: a display that holds nothing but words on a plain ground.
    Clear {
        right: bool,
    },
    /// The columns just before the split are a spacer this wide. Each part ends in the panel's own first columns
    /// instead, mirrored for the left one. Without room for that the panel stays in the middle, inside what the
    /// screen shows.
    Closed(i32),
    /// The room between the parts takes, line by line, the colour of this column of the panel: one bar across the
    /// picture.
    Filled(i32),
    /// The room between the parts repeats, line by line, this many of the panel's first columns: a bar with a woven
    /// ground.
    Woven(i32),
    /// Extra columns of the panel drawn beside the parts, where there is room for them.
    Caps(&'static Caps),
}

/// Each entry is one added column: for each line, the number of the panel's column to copy. The last number also
/// serves the lines that follow.
#[derive(Debug, PartialEq)]
pub struct Caps {
    /// After the left part.
    pub left: &'static [&'static [i32]],
    /// Before the right part, except for the last `cover`, which cover its first columns.
    pub right: &'static [&'static [i32]],
    pub cover: i32,
}

/// What is moved in the current picture, and how.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Plan {
    panel: Option<Panel>,
    plane: Option<usize>,
    /// The lines moved, including `Corners::below`. `lines` is 0 when the panel stays where it is.
    first: i32,
    lines: i32,
    /// For a panel in the middle: how far it moves to the right, to stay inside what the screen shows.
    shift: i32,
    /// Columns at the right of the console's picture that go to the right edge.
    columns: i32,
    /// The size of the console's picture, and of the whole picture.
    size: (i32, i32),
    whole: (i32, i32),
    margins: (i32, i32),
    cut: (i32, i32),
}

/// Lines as the console drew them, one after another, each with its palette's number.
#[derive(Default)]
struct SavedLines {
    width: usize,
    dots: Vec<u8>,
    palettes: Vec<u8>,
}

/// The entries of palette `own` that have the colours of palette `theirs`, for pixels put into a row with other colours.
pub struct Places {
    own: u8,
    theirs: u8,
    /// `UNKNOWN` until it is looked up.
    of: [u16; 256],
}

const UNKNOWN: u16 = 256;

/// A pixel of a kept line that the panel's plane does not have.
const CLEAR: u8 = u8::MAX;

impl Default for Places {
    fn default() -> Self {
        Places { own: 0, theirs: 0, of: [UNKNOWN; 256] }
    }
}

#[derive(Default)]
pub(crate) struct Panels {
    plan: Plan,
    lines: SavedLines,
    columns: SavedLines,
    /// `Image::second`, for columns that are fitted to fewer rows than they have.
    second: Vec<u8>,
}

/// Whether the panel's width and three times `ends` fit into what the screen shows, which leaves some of the map
/// between the two parts.
fn closed_ends_fit(ends: i32, width: i32, whole: i32, cut: i32) -> bool {
    width + 3 * ends <= whole - 2 * cut.min(whole - width)
}

impl Round {
    /// Whether `Ends::Closed` fits into this picture, around a console's picture of this width.
    pub fn closed_ends_fit(&self, ends: i32, width: i32) -> bool {
        closed_ends_fit(ends, width, self.margins.left + width + self.margins.right, self.cut.0)
    }
}

impl Panels {
    /// Called at a picture's first line. True when displays are moved differently than before: everything must be
    /// redrawn.
    pub fn begin(&mut self, round: &Round, console: &Renderer, width: i32) -> bool {
        let plan = Plan::of(round, console, width);
        let new = plan != self.plan;
        if new {
            self.plan = plan;
            self.lines = SavedLines::new(plan.size.0, plan.lines);
            self.columns = SavedLines::new(plan.columns, if plan.columns > 0 { plan.size.1 } else { 0 });
            self.second = Vec::new();
        }
        new
    }

    /// Nothing is moved, as in a picture without a map.
    pub fn none(&mut self) {
        *self = Panels::default();
    }

    pub fn any(&self) -> bool {
        self.plan.lines > 0 || self.plan.columns > 0
    }

    /// Columns at the picture's right edge that are not the map's.
    pub fn columns(&self) -> i32 {
        self.plan.columns
    }

    /// Whether console line `y` is moved as a whole.
    pub fn takes(&self, y: i32) -> bool {
        (self.plan.first..self.plan.first + self.plan.lines).contains(&y)
    }

    /// The lines of a strip across the picture. The map behind it is drawn along with the rows above the picture,
    /// because the game may still be moving its sprites while the strip's own lines are shown.
    pub fn strip(&self) -> Range<i32> {
        match self.plan.panel {
            Some(Panel { to: To::Across, .. }) => 0..self.plan.lines,
            _ => 0..0,
        }
    }

    /// The columns to be kept of console line `y`.
    pub fn wanted(&self, y: i32) -> Range<i32> {
        let width = self.plan.size.0;
        if self.takes(y) { 0..width } else { width - self.plan.columns..width }
    }

    /// Keeps `dots`, the columns `wanted` gave for line `y`.
    pub fn keep(&mut self, y: i32, dots: &[u8], palette: u8) {
        if self.takes(y) {
            self.lines.keep(y - self.plan.first, dots, palette);
        } else {
            self.columns.keep(y, dots, palette);
        }
    }

    /// The plane whose pixels alone are moved of line `y`.
    pub fn plane(&self, y: i32) -> Option<usize> {
        self.plan.plane.filter(|_| self.takes(y))
    }

    /// Whether moved line `y` lets the map show between its pixels, which may be others in the next picture: the row it
    /// goes to is then drawn anew.
    pub fn see_through(&self, y: i32) -> bool {
        let clear = matches!(self.plan.panel, Some(Panel { to: To::Corners(Corners { ends: Ends::Clear { .. }, .. }), .. }));
        self.takes(y) && (clear || self.plan.plane.is_some())
    }

    /// The same for one plane's line buffer: its pixels alone.
    pub fn keep_plane(&mut self, y: i32, pixels: Option<&[u8]>, palette: u8) {
        let own = |&pixel: &u8| if pixel & 15 != 0 { pixel & 63 } else { CLEAR };
        let dots: Vec<u8> = pixels.map_or(vec![CLEAR; self.lines.width], |all| all.iter().map(own).collect());
        self.lines.keep(y - self.plan.first, &dots, palette);
    }

    /// The row of the picture in which a line at the top goes.
    pub fn row(&self, y: i32) -> i32 {
        self.plan.cut.1 + y
    }

    pub fn second(&self) -> Option<&[u8]> {
        (!self.second.is_empty()).then_some(&self.second[..])
    }

    /// Puts everything kept into the finished picture. Rows that were not redrawn may still hold it from the picture
    /// before.
    pub fn place(&mut self, console: &mut Renderer) {
        let plan = &self.plan;
        let mut to = Target {
            width: console.out_width as usize,
            dots: &mut console.dots,
            rows: &console.rows,
            palettes: &mut console.palettes,
            places: Places::default(),
        };
        if plan.columns > 0 {
            let x = plan.whole.0 - plan.columns;
            for y in 0..plan.size.1 {
                to.put(&self.columns, y, 0..plan.columns, plan.margins.1 + y, x);
            }
            let rows = plan.whole.1 - 2 * plan.cut.1;
            if (1..plan.size.1).contains(&rows) {
                fit(&mut to, &self.columns, plan, rows, &mut self.second);
            }
        }
        if let (Some(panel), 1..) = (plan.panel, plan.lines) {
            place_lines(&mut to, &self.lines, plan, panel);
        }
    }
}

impl Plan {
    fn of(round: &Round, console: &Renderer, width: i32) -> Plan {
        let mut plan = Plan {
            size: (width, console.picture_height),
            whole: (console.out_width, console.out_height),
            margins: (console.left, console.top),
            cut: round.cut,
            ..Plan::default()
        };
        if console.right > 0 {
            plan.columns = round.right_panel.clamp(0, width - round.hidden_left);
        }
        let Some(mut panel) = round.panel.filter(|p| p.lines > 0) else { return plan };
        let wider = console.left + console.right > 0;
        let (mut moves, mut below) = (true, 0);
        if let To::Corners(corners) = panel.to {
            moves = wider;
            if plan.cut.1 > 0 && !panel.bottom {
                below = corners.below;
            }
            if let (Ends::Closed(ends), false) = (corners.ends, panel.bottom) {
                if !closed_ends_fit(ends, width, plan.whole.0, plan.cut.0) {
                    let (first, last) = (plan.cut.0, plan.whole.0 - plan.cut.0 - width);
                    let x = if last >= first { console.left.clamp(first, last) } else { (plan.whole.0 - width) >> 1 };
                    plan.shift = x.clamp(0, plan.whole.0 - width) - console.left;
                    (panel.to, below) = (To::Middle, 0);
                }
            }
        }
        if let To::Centred | To::Bar(_) | To::Parts(_) | To::Tiled(_) = panel.to {
            moves = plan.whole.0 > width;
        }
        if panel.to == To::Middle {
            moves = plan.cut.1 > 0 || plan.shift != 0;
        }
        if moves {
            plan.lines = (panel.lines + below).min(plan.size.1);
            plan.first = if panel.bottom { plan.size.1 - plan.lines } else { 0 };
            plan.panel = Some(panel);
            plan.plane = round.panel_plane.filter(|_| !panel.bottom);
        }
        plan
    }
}

impl SavedLines {
    fn new(width: i32, lines: i32) -> SavedLines {
        let (width, lines) = (width as usize, lines as usize);
        SavedLines { width, dots: vec![NO_DOT; width * lines], palettes: vec![0; lines] }
    }

    fn keep(&mut self, y: i32, dots: &[u8], palette: u8) {
        let y = y as usize;
        self.dots[y * self.width..][..self.width].copy_from_slice(dots);
        self.palettes[y] = palette;
    }

    fn line(&self, y: i32) -> &[u8] {
        &self.dots[y as usize * self.width..][..self.width]
    }
}

/// The picture the displays are drawn into.
struct Target<'a> {
    width: usize,
    dots: &'a mut [u8],
    rows: &'a [u8],
    palettes: &'a mut [Palette],
    places: Places,
}

impl Target<'_> {
    /// Copies columns `from` of line `y` to the picture's row `row`, starting at column `x`. Rows outside the picture
    /// are skipped.
    fn put(&mut self, saved: &SavedLines, y: i32, from: Range<i32>, row: i32, x: i32) {
        let line = &saved.line(y)[from.start as usize..from.end.max(from.start) as usize];
        let Some(&own) = self.rows.get(row as usize) else { return };
        let theirs = saved.palettes[y as usize];
        let at = row as usize * self.width + x as usize;
        if own == theirs && !line.contains(&CLEAR) {
            self.dots[at..at + line.len()].copy_from_slice(line);
            return;
        }
        for (n, &dot) in line.iter().enumerate().filter(|(_, dot)| **dot != CLEAR) {
            self.dots[at + n] = self.places.find(self.palettes, own, theirs, dot);
        }
    }

    /// Fills columns `to` of row `row` with the pixel at `column` of line `y`.
    fn spread(&mut self, saved: &SavedLines, y: i32, column: i32, row: i32, to: Range<i32>) {
        let Some(&own) = self.rows.get(row as usize) else { return };
        let dot = saved.line(y)[column as usize];
        let dot = self.places.find(self.palettes, own, saved.palettes[y as usize], dot);
        self.fill(row, to, dot);
    }

    /// Fills columns `to` of row `row` with a dot of the row's palette.
    fn fill(&mut self, row: i32, to: Range<i32>, dot: u8) {
        if (row as usize) < self.rows.len() {
            self.dots[row as usize * self.width..][to.start as usize..to.end as usize].fill(dot);
        }
    }

    fn colours<'b>(&'b self, saved: &'b SavedLines, y: i32) -> impl Iterator<Item = u32> + 'b {
        let palette = &self.palettes[saved.palettes[y as usize] as usize];
        saved.line(y).iter().map(|&dot| palette[dot as usize])
    }
}

impl Places {
    /// The entry of palette `own` with the colour that palette `theirs` has for `dot`.
    #[inline]
    pub fn find(&mut self, palettes: &mut [Palette], own: u8, theirs: u8, dot: u8) -> u8 {
        if own == theirs {
            return dot;
        }
        if (own, theirs) != (self.own, self.theirs) {
            *self = Places { own, theirs, of: [UNKNOWN; 256] };
        }
        let known = &mut self.of[dot as usize];
        if *known == UNKNOWN {
            let colour = palettes[theirs as usize][dot as usize];
            *known = place(&mut palettes[own as usize], colour) as u16;
        }
        *known as u8
    }
}

/// The palette entry with this colour. A missing colour is put into an unused entry; when none is left the nearest
/// one is taken.
fn place(palette: &mut Palette, colour: u32) -> usize {
    if let Some(at) = palette.iter().position(|&c| c == colour) {
        return at;
    }
    // Unused entries are black; black itself always has the entry `NO_DOT`.
    let black = palette[NO_DOT as usize];
    let free = NO_DOT as usize + 1;
    if let Some(at) = palette[free..].iter().position(|&c| c == black) {
        palette[free + at] = colour;
        return free + at;
    }
    let far = |c: u32| (0..3).map(|n| (c >> (n * 8) & 0xff).abs_diff(colour >> (n * 8) & 0xff)).sum::<u32>();
    (0..palette.len()).min_by_key(|&n| far(palette[n])).unwrap_or(0)
}

fn place_lines(to: &mut Target, saved: &SavedLines, plan: &Plan, panel: Panel) {
    let (width, whole) = (plan.size.0, plan.whole.0);
    let (cut_x, cut_y) = plan.cut;
    let corners = match panel.to {
        To::Middle => {
            let first = if panel.bottom { plan.whole.1 - cut_y - plan.lines } else { cut_y };
            for y in 0..plan.lines {
                to.put(saved, y, 0..width, first + y, plan.margins.0 + plan.shift);
            }
            return;
        }
        To::Centred => {
            let first = if panel.bottom { plan.whole.1 - cut_y - plan.lines } else { cut_y };
            for y in 0..plan.lines {
                to.fill(first + y, 0..whole, NO_DOT);
                to.put(saved, y, 0..width, first + y, (whole - width) >> 1);
            }
            return;
        }
        To::Across => {
            for y in 0..plan.lines {
                let column = most(to.colours(saved, y));
                to.spread(saved, y, column, cut_y + y, 0..whole);
                to.put(saved, y, 0..width, cut_y + y, (whole - width) >> 1);
            }
            return;
        }
        To::Bar(bar) => {
            return bar.draw(to, saved, plan.lines, plan.whole.1 - cut_y - plan.lines, cut_x, whole - 2 * cut_x);
        }
        To::Parts(all) => {
            let (row, seen) = (plan.whole.1 - cut_y - plan.lines, whole - 2 * cut_x);
            for y in 0..plan.lines {
                to.spread(saved, y, width - 1, row + y, 0..whole);
                let parts = all.iter().rev().find(|(from, _)| y >= *from).map_or(&[][..], |(_, parts)| parts);
                for (n, part) in parts.iter().enumerate() {
                    let (x, [from, end]) = (cut_x + part.start(width, seen), part.columns);
                    to.put(saved, y, from..end, row + y, x);
                    if let (Some(column), Some(next)) = (part.then, parts.get(n + 1)) {
                        let from = x + end - from;
                        to.spread(saved, y, column, row + y, from..from.max(cut_x + next.start(width, seen)));
                    }
                }
            }
            return;
        }
        To::Tiled(period) => {
            let (row, middle) = (plan.whole.1 - cut_y - plan.lines, (whole - width) >> 1);
            for y in 0..plan.lines {
                for x in (0..middle).chain(middle + width..whole) {
                    to.spread(saved, y, (x - middle).rem_euclid(period), row + y, x..x + 1);
                }
                to.put(saved, y, 0..width, row + y, middle);
            }
            return;
        }
        To::Corners(corners) => corners,
    };
    let split = corners.split.clamp(0, width);
    let below = if panel.bottom { 0 } else { (plan.lines - panel.lines).max(0) };
    for y in plan.lines - below..plan.lines {
        to.put(saved, y, 0..width, cut_y + y, plan.margins.0);
    }
    let blank = if panel.bottom { corners.blank.clamp(0, plan.lines) } else { 0 };
    let lines = plan.lines - below - blank;
    let first = if panel.bottom { plan.whole.1 - cut_y - lines } else { cut_y };
    let side = cut_x.min(whole - width);
    // Where the panel's column 0 would be, for the right part.
    let right = whole - side - width;
    match corners.ends {
        Ends::Float => {
            for part in [0..split, split..width] {
                let left = if part.start < split { side } else { right };
                float(to, saved, lines, part, first, left, false);
            }
        }
        Ends::Clear { right: clear } => {
            for (part, left, clear) in [(0..split, side, !clear), (split..width, right, clear)] {
                if clear {
                    float(to, saved, lines, part, first, left, true);
                    continue;
                }
                for y in 0..lines {
                    to.put(saved, y, part.clone(), first + y, left + part.start);
                }
            }
        }
        Ends::Closed(ends) => {
            let ends = ends.clamp(0, split.min(width - split));
            for y in 0..lines {
                to.put(saved, y, 0..split - ends, first + y, side);
                to.put(saved, y, split..width, first + y, right + split);
                to.put(saved, y, 0..ends, first + y, right + split - ends);
                for k in 0..ends {
                    let x = side + split - 1 - k;
                    to.spread(saved, y, k, first + y, x..x + 1);
                }
            }
        }
        Ends::None | Ends::Filled(_) | Ends::Woven(_) | Ends::Caps(_) => {
            for y in 0..lines {
                if let Ends::Filled(column) = corners.ends {
                    to.spread(saved, y, column, first + y, side + split..right + split);
                }
                if let Ends::Woven(wide) = corners.ends {
                    for at in side + split..right + split {
                        to.spread(saved, y, (at - side).rem_euclid(wide), first + y, at..at + 1);
                    }
                }
                to.put(saved, y, 0..split, first + y, side);
                to.put(saved, y, split..width, first + y, right + split);
            }
        }
    }
    if let Ends::Caps(caps) = corners.ends {
        let cover = caps.cover.clamp(0, (caps.right.len() as i32).min(width - split));
        let before = right + split - (caps.right.len() as i32 - cover);
        let room = whole - 2 * side - width >= 2 * ((caps.left.len() + caps.right.len()) as i32 - cover);
        for y in (0..lines).filter(|_| room) {
            for (at, columns) in [(side + split, caps.left), (before, caps.right)] {
                for (x, column) in (at..).zip(columns) {
                    let own = column[(y as usize).min(column.len() - 1)].clamp(0, width - 1);
                    to.spread(saved, y, own, first + y, x..x + 1);
                }
            }
        }
    }
}

/// A column with the colour that more than half of the line has (majority vote).
fn most(colours: impl Iterator<Item = u32>) -> i32 {
    let (mut most, mut at, mut votes) = (0, 0, 0);
    for (x, colour) in (0..).zip(colours) {
        if votes == 0 {
            (most, at) = (colour, x);
        }
        votes += if colour == most { 1 } else { -1 };
    }
    at
}

/// Draws the columns `part` of the first `lines` lines without their padding (`Ends::Float`), from row `row` on.
/// `left` is where the panel's column 0 would be. `enclosed`: also without what else has its colour (`Ends::Clear`).
fn float(to: &mut Target, saved: &SavedLines, lines: i32, part: Range<i32>, row: i32, left: i32, enclosed: bool) {
    if part.is_empty() || lines <= 0 {
        return;
    }
    let (wide, high) = (part.len(), lines as usize);
    let colours: Vec<u32> =
        (0..lines).flat_map(|y| to.colours(saved, y).skip(part.start as usize).take(wide)).collect();
    let mut padding: Vec<bool> = colours.iter().map(|&colour| enclosed && colour == colours[0]).collect();
    let mut next = Vec::new();
    let seed = |padding: &mut [bool], next: &mut Vec<usize>, i: usize| {
        if !padding[i] && colours[i] == colours[0] {
            padding[i] = true;
            next.push(i);
        }
    };
    for i in (0..wide).flat_map(|x| [x, (high - 1) * wide + x]).chain((0..high).flat_map(|y| [y * wide, (y + 1) * wide - 1])) {
        seed(&mut padding, &mut next, i);
    }
    while let Some(i) = next.pop() {
        let x = i % wide;
        let across = [(x > 0).then(|| i - 1), (x + 1 < wide).then_some(i + 1)];
        let down = [i.checked_sub(wide), Some(i + wide).filter(|&i| i < colours.len())];
        for i in across.into_iter().chain(down).flatten() {
            seed(&mut padding, &mut next, i);
        }
    }
    for (y, padding) in (0..).zip(padding.chunks_exact(wide)) {
        let mut x = 0;
        // Copy each run that is not padding.
        while let Some(from) = padding[x..].iter().position(|&p| !p).map(|n| x + n) {
            let end = padding[from..].iter().position(|&p| p).map_or(wide, |n| from + n);
            let own = part.start + from as i32..part.start + end as i32;
            to.put(saved, y, own.clone(), row + y, left + own.start);
            x = end;
        }
    }
}

/// Fits the kept columns to the `rows` rows the screen shows, fewer than they have. Two lines that share a row are
/// averaged, like the two fields of an interlaced picture, so that a stroke one line thick still shows.
fn fit(to: &mut Target, saved: &SavedLines, plan: &Plan, rows: i32, second: &mut Vec<u8>) {
    let x = plan.whole.0 - plan.columns;
    let lines = plan.size.1;
    let end = |row: i32| (2 * row * lines + rows) / (2 * rows);
    for row in 0..rows {
        to.put(saved, end(row), 0..plan.columns, plan.cut.1 + row, x);
    }
    second.clear();
    second.extend_from_slice(to.dots);
    let mut other = Target { width: to.width, dots: second, rows: to.rows, palettes: to.palettes, places: Places::default() };
    for row in 0..rows {
        other.put(saved, end(row + 1) - 1, 0..plan.columns, plan.cut.1 + row, x);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_bar_fills_its_width_and_its_pieces_keep_even_gaps() {
        static BAR: Bar = Bar { lines: 3, border: 1, repeat: 4, pieces: &[[0, 2, 1, 2], [3, 5, 3, 5], [6, 8, 6, 7]] };
        let mut saved = SavedLines::new(8, 3);
        saved.keep(0, &[1, 2, 3, 4, 1, 2, 3, 4], 0);
        saved.keep(1, &[0, 11, 0, 12, 13, 0, 14, 0], 0);
        saved.keep(2, &[1, 2, 3, 4, 1, 2, 3, 4], 0);
        let mut dots = [9; 13 * 3];
        let mut palettes: Vec<Palette> = vec![[0; 256]];
        let mut to = Target { width: 13, dots: &mut dots, rows: &[0; 3], palettes: &mut palettes, places: Places::default() };
        assert_eq!(BAR.starts(8, 13), [1, 6, 11]);
        BAR.draw(&mut to, &saved, 3, 0, 0, 13);
        assert_eq!(dots[..13], [1, 2, 3, 4, 1, 2, 3, 4, 4, 1, 2, 3, 4]);
        assert_eq!(dots[13..26], [0, 11, 0, 0, 0, 0, 12, 13, 0, 0, 0, 14, 0]);
        assert_eq!(dots[26..], dots[..13]);
    }

    #[test]
    fn parts_keep_their_distance_in_proportion() {
        let part = |columns, right| Part { columns, right, then: None }.start(320, 480);
        assert_eq!([part([0, 48], None), part([48, 160], None), part([160, 192], Some(208)), part([280, 312], Some(312))], [0, 72, 264, 436]);
    }

    #[test]
    fn a_part_with_words_alone_shows_the_map_around_and_inside_them() {
        // Two parts of four columns, both on ground 1. In each a letter 7 encloses a dot of the ground.
        let line = |word: [u8; 3]| [1, word[0], word[1], word[2], 1, word[0], word[1], word[2]];
        let mut saved = SavedLines::new(8, 3);
        for (y, word) in [[7, 7, 7], [7, 1, 7], [7, 7, 7]].into_iter().enumerate() {
            saved.keep(y as i32, &line(word), 0);
        }
        let mut palettes: Vec<Palette> = vec![std::array::from_fn(|n| n as u32)];
        let plan = Plan { lines: 3, size: (8, 3), whole: (10, 3), ..Plan::default() };
        let mut drawn = |right| {
            // The map is 9 all over.
            let mut dots = [9; 30];
            let mut to = Target { width: 10, dots: &mut dots, rows: &[0; 3], palettes: &mut palettes, places: Places::default() };
            let to_corners = To::Corners(Corners { split: 4, ends: Ends::Clear { right }, ..Corners::default() });
            place_lines(&mut to, &saved, &plan, Panel { lines: 3, bottom: false, to: to_corners });
            dots
        };
        let dots = drawn(true);
        assert_eq!(dots[..10], [1, 7, 7, 7, 9, 9, 9, 7, 7, 7]);
        assert_eq!(dots[10..20], [1, 7, 1, 7, 9, 9, 9, 7, 9, 7]);
        assert_eq!(dots[20..], dots[..10]);
        let dots = drawn(false);
        assert_eq!(dots[..10], [9, 7, 7, 7, 9, 9, 1, 7, 7, 7]);
        assert_eq!(dots[10..20], [9, 7, 9, 7, 9, 9, 1, 7, 1, 7]);
    }

    #[test]
    fn a_display_keeps_its_colours() {
        const BLACK: u32 = 0xff00_0000;
        let colour = |row: usize, n: usize| BLACK | (row as u32 + 1) << 8 | n as u32 + 1;
        let palette = |row| std::array::from_fn(|n| if n < 64 { colour(row, n) } else { BLACK });
        let mut palettes: Vec<Palette> = vec![palette(0), palette(1)];
        palettes[0][9] = colour(1, 5);
        let mut saved = SavedLines::new(4, 1);
        saved.keep(0, &[5, 7, NO_DOT, 7], 1);
        let mut dots = [0; 8];
        // Row 0's palette lacks one of the colours, and has its first black at 64; row 1 has the display's own
        // palette.
        let mut to = Target { width: 4, dots: &mut dots, rows: &[0, 1], palettes: &mut palettes, places: Places::default() };
        for row in [0, 1, 0, 2] {
            to.put(&saved, 0, 0..4, row, 0);
        }
        assert_eq!(dots, [9, 193, 64, 193, 5, 7, NO_DOT, 7]);
        assert_eq!((palettes[0][193], palettes[0][194]), (colour(1, 7), BLACK));
        // With no entry free, the nearest colour is taken.
        palettes[0][193..].fill(colour(0, 0));
        assert_eq!(place(&mut palettes[0], colour(0, 63) + 9), 63);
    }
}
