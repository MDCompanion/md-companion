// SPDX-License-Identifier: GPL-3.0-only
//! A picture bigger than the console's, for any game, with the game unchanged.
//!
//! The planes hold only what lies around the camera, but a game keeps its whole map in work RAM or in the cartridge.
//! The console's own picture stays in the middle. The area around it is drawn from that map, with the sprites there:
//! those of the VDP's sprite table that reach outside, and those a game left out because the console would not show
//! them.
//!
//! A game describes its picture through `Scene`. `Wide` does the rest and is the `mdengine::game::Game` given to the
//! console.
//!
//! The map is requested by rows of cells, each once a frame, and a line is redrawn only when the VDP's state, its
//! cells, its position or its sprites have changed. A game does not have to track changes for that.

mod boxes;
mod cells;
mod chip;
mod ownsize;
mod panel;
mod round;
mod sprites;
mod turn;
mod unseen;

pub use boxes::Moves;
pub use chip::{h_scroll, is_dark, mirrored, nearest, plane_cell, plane_row, v_scroll};
pub use ownsize::{OwnPiece, OwnSizes};
pub use panel::{Bar, Caps, Corners, Ends, Panel, Part, Places, To};
pub use round::{before, Around, Asked, Bank, Layer, Margins, Place, Round, Sprite};
pub use turn::{Change, Grow, HOLD_FRAMES};
pub use unseen::{Seen, Unseen};

use boxes::Boxes;
use cells::Rows;
use mdengine::game::{Game, Watches};
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::renderer::{draw_plane, fill, name_table_b, tile_row, tile_whole, Image, Renderer, NO_DOT, PAD};
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use panel::Panels;
use sprites::{Sprites, MIDDLE, ROUND};

/// Black, in `Scene::cover`.
pub const BLACK: u8 = NO_DOT;

/// The picture line at which the rows above and below the console's picture are drawn: in the middle, to use the
/// palette and the registers of the playfield rather than those of a status bar.
const MARGIN_ROWS_AT_LINE: i32 = 111;

/// The console as a game sees it, read-only.
#[derive(Clone, Copy)]
pub struct Machine<'a> {
    pub rom: &'a [u8],
    /// The 64 KB from $FF0000.
    pub ram: &'a [u8],
    pub vdp: &'a Vdp,
}

impl<'a> Machine<'a> {
    pub fn new(mem: &'a Mem, vdp: &'a Vdp) -> Self {
        Machine { rom: mem.rom(), ram: &mem.ram[..], vdp }
    }
}

/// What one game says about its picture. The default value stands for a console just switched on.
pub trait Scene: Default {
    /// Called before each frame that is shown, with memory as the last frame left it. Returns how much is shown around
    /// the console's picture, or None for the console's picture alone. Puts into `round` where the map is and what
    /// else is shown.
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins>;

    /// Called as the picture's first line is drawn, when the VDP holds what this picture shows. Returns whether the
    /// map may be drawn around it; if not, that area is black.
    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool;

    /// The sprites of the status display that belong to the parts `below` (`Asked::status_below`), found in the VDP's
    /// table at a picture's first line: X, Y, size and attribute as the table has them. They are left out of the
    /// picture, with or without a map around it. Not called while `below` is 0.
    fn status_pieces(_vdp: &Vdp, _below: u8) -> Vec<[i32; 4]> {
        Vec::new()
    }

    /// Fills `row` with the nametable entries of cells `x`, `x` + 1 ... of row `y` of a layer's map (0 what plane A
    /// shows, 1 plane B), in that layer's own coordinates. The tile of an entry from $10000 on lies in `Round::bank`.
    /// `row` comes filled with 0, an empty cell.
    fn cells(&mut self, m: &Machine, round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]);

    /// The same cells in the primary layer's coordinates: `BLACK` where neither the map nor its sprites are shown, as
    /// past the map's edge. `row` comes filled with 0, for a cell that shows.
    fn cover(&mut self, _m: &Machine, _round: &Round, _x: i32, _y: i32, _row: &mut [u8]) {}

    /// Called at a picture's first line. None: `line` is not called. Otherwise a number that must change whenever
    /// `line` would draw something else from the same VDP state, `Round` and cells: an unchanged line is not
    /// redrawn, and `line` not called for it.
    fn lines(&self, _m: &Machine) -> Option<u64> {
        None
    }

    /// `line` is also called for the rows above and below the console's picture, except those that are covered whole.
    const ROWS_OUTSIDE: bool = false;

    /// Called for each line of the console's picture just drawn, with the columns beside it. The scene may change its
    /// pixels.
    fn line(&mut self, _m: &Machine, _round: &Round, _y: i32, _line: &mut Line) {}

    /// What lies at a position of the picture last drawn. The position is relative to the console's own picture, and
    /// may be outside it. A scene that moves displays returns where the game has them.
    fn spot(&self, _round: &Round, x: i32, y: i32) -> Spot {
        Spot { x, y, display: false }
    }

    /// See `Picture::on_world_map`.
    fn on_world_map(&self) -> Option<bool> {
        None
    }

    /// See `Picture::figures`.
    fn figures(&self) -> &[i32] {
        &[]
    }

    /// See `Picture::own_sizes`. A scene that has them empties them in `before_frame` and fills them in `ready`.
    fn own_sizes(&self) -> Option<&OwnSizes> {
        None
    }

    /// See `Picture::marks`, relative to the console's own picture.
    fn marks(&self, _m: &Machine) -> Vec<Mark> {
        Vec::new()
    }

    /// Called before the layers are placed for line `y` (not for the first), for a map whose lines need different
    /// `Layer`s. What it sets in `round.layers` stays for the lines that follow.
    fn before_line(&mut self, _m: &Machine, _round: &mut Round, _y: i32) {}

    /// The console was switched on. `reached` is called when the 68000 comes to an address registered here.
    fn power_on(&mut self, _mem: &Mem, _watches: &mut Watches) {}
    fn reached(&mut self, _cpu: &M68k, _board: &Board) {}

    /// The scene's part of a saved state: what cannot be read from the console again.
    fn keep(&mut self, _s: &mut Stream) {}
}

/// A place the player points at.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Spot {
    /// In pixels from the top-left corner of the console's own picture; may be outside it in widescreen.
    pub x: i32,
    pub y: i32,
    /// On a status display; the position is then the one where the game has it.
    pub display: bool,
}

/// A line of the picture for `Scene::line`. All four lists have the columns of the whole picture. In the last three,
/// bits 5 to 0 are the colour (the low four are 0 where there is nothing) and bit 7 is the priority.
pub struct Line<'a> {
    /// The colours shown.
    pub dots: &'a mut [u8],
    pub plane_a: &'a [u8],
    pub plane_b: &'a [u8],
    pub sprites: &'a [u8],
    /// The colour where nothing is.
    pub backdrop: u8,
}

/// The colour shown of three pixels, in the console's order of priority, or None when all are empty.
pub fn front(sprite: u8, a: u8, b: u8) -> Option<u8> {
    let order = [sprite, a, b];
    let seen = |least: u8| order.into_iter().find(|&d| d & 0x0f != 0 && d & 0x80 >= least);
    seen(0x80).or_else(|| seen(0)).map(|d| d & 0x3f)
}

/// Something in the game that a mark points at.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Mark {
    pub x: i32,
    pub y: i32,
    pub kind: MarkKind,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum MarkKind {
    /// Yellow.
    Exit,
    /// Light blue.
    Key,
}

/// The picture of a game, whichever game it is.
pub trait Picture: Game {
    /// The picture wanted from the next frame on.
    fn ask(&mut self, asked: Asked);

    /// What lies at a pixel of the picture last drawn, counted from its top-left corner.
    fn spot(&self, x: i32, y: i32) -> Spot;

    /// For a Tweak that is a mark (`Tweak::mark`): what to mark in the picture last drawn, in its pixels. A mark may lie
    /// outside. Of each kind only the first counts. Called after a frame, only while the Tweak is on.
    fn marks(&self, _m: &Machine) -> Vec<Mark> {
        Vec::new()
    }

    /// How many columns to the left and to the right of the console's own picture the screen shows a scene in, counted
    /// from its edges outwards on the line in the middle: black and what a zoom cuts off end them. For the picture last
    /// drawn; 0 where a picture does not tell.
    fn sides(&self) -> [i32; 2] {
        [0; 2]
    }

    /// The figures drawn in that picture, those beside the console's own included, by the addresses of the game's records
    /// in work RAM. Empty for a game that does not tell.
    fn figures(&self) -> &[i32] {
        &[]
    }

    /// The pieces to be drawn over the picture last drawn, while `Asked::own_sizes` is on. None for a game that never has
    /// any.
    fn own_sizes(&self) -> Option<&OwnSizes> {
        None
    }

    /// Called before each frame with what the player has seen of the map, if the rest is to be black around the
    /// console's picture; None when all of it shows.
    fn hide_unseen(&mut self, _seen: Option<Seen>) {}

    /// Whether the player is on the world map, which may have a zoom of its own. None for a game that has none.
    fn on_world_map(&self) -> Option<bool> {
        None
    }

    /// The part of the picture last drawn that is worth showing alone, as x, y, width and height in its pixels: the
    /// window of a game that draws its world in one and its menus around it. With View on Fill the screen shows only
    /// this part, enlarged, while the pages are in view, as they show what it leaves out; see also `rest_is_empty`.
    /// None while something else in the picture has to be read, and for every other game.
    fn part(&self) -> Option<[usize; 4]> {
        None
    }

    /// Whether nothing is to be seen in what `part` leaves out. The part is then shown without the pages too, wherever
    /// that makes it larger.
    fn rest_is_empty(&self) -> bool {
        false
    }
}

/// The console's own picture, for a game that has no other.
impl Picture for Renderer {
    fn ask(&mut self, asked: Asked) {
        self.set_sprite_limit(asked.sprite_limit);
    }

    fn spot(&self, x: i32, y: i32) -> Spot {
        Spot { x, y, display: false }
    }
}

pub struct Wide<S> {
    pub scene: S,
    asked: Asked,
    round: Round,
    /// None while the picture is the console's alone.
    margins: Option<Margins>,
    /// Holds the picture, its colours and the line buffers; draws the console's picture when that is shown alone.
    console: Renderer,
    /// The area around the console's picture comes from the map in the current frame.
    map_drawn: bool,
    /// The display was off or all black as the current frame began.
    dark: bool,
    /// `Scene::lines` of the current frame.
    lines: Option<u64>,
    /// The rows being drawn come from the map in their whole width: those from `Round::blank_from` on.
    whole_rows: bool,
    frame: u32,
    layers: [Rows<i32>; 2],
    cover: Rows<u8>,
    sprites: Sprites,
    /// Status displays that are lines or columns of the console's picture.
    panels: Panels,
    boxes: Boxes,
    /// For each row of the picture a hash of the cells, positions and sprites it was drawn from.
    drawn: Vec<u64>,
    unseen: Unseen,
}

impl<S: Scene> Default for Wide<S> {
    fn default() -> Self {
        Wide {
            scene: S::default(),
            asked: Asked::default(),
            round: Round::default(),
            margins: None,
            console: Renderer::new(),
            map_drawn: false,
            dark: false,
            lines: None,
            whole_rows: false,
            frame: 0,
            layers: [Rows::new(), Rows::new()],
            cover: Rows::new(),
            sprites: Sprites::default(),
            panels: Panels::default(),
            boxes: Boxes::default(),
            drawn: Vec::new(),
            unseen: Unseen::default(),
        }
    }
}

impl<S: Scene> Picture for Wide<S> {
    fn ask(&mut self, asked: Asked) {
        if asked != self.asked {
            self.asked = asked;
            self.console.set_sprite_limit(asked.sprite_limit);
            self.drawn.fill(0);
        }
    }

    fn spot(&self, x: i32, y: i32) -> Spot {
        self.scene.spot(&self.round, x - self.round.margins.left, y - self.round.margins.top)
    }

    fn on_world_map(&self) -> Option<bool> {
        self.scene.on_world_map()
    }

    fn marks(&self, m: &Machine) -> Vec<Mark> {
        let Margins { left, top, .. } = self.round.margins;
        self.scene.marks(m).into_iter().map(|mark| Mark { x: mark.x + left, y: mark.y + top, ..mark }).collect()
    }

    fn sides(&self) -> [i32; 2] {
        if self.margins.is_none() || !self.map_drawn || self.dark {
            return [0; 2];
        }
        let r = &self.console;
        let row = (r.top + MARGIN_ROWS_AT_LINE) * r.out_width;
        let line = &r.dots[row as usize..(row + r.out_width) as usize];
        let (left, right) = (&line[..r.left as usize], &line[(r.left + r.width) as usize..]);
        let shown = |drawn: usize, room: i32| (drawn as i32).min(room - self.round.cut.0).max(0);
        [
            shown(left.iter().rev().take_while(|&&dot| dot != BLACK).count(), r.left),
            shown(right.iter().take_while(|&&dot| dot != BLACK).count(), r.right - self.panels.columns()),
        ]
    }

    fn figures(&self) -> &[i32] {
        self.scene.figures()
    }

    fn own_sizes(&self) -> Option<&OwnSizes> {
        self.scene.own_sizes()
    }

    fn hide_unseen(&mut self, seen: Option<Seen>) {
        self.unseen.set(seen);
    }
}

impl<S: Scene> Game for Wide<S> {
    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        *self = Wide { asked: self.asked, ..Wide::default() };
        self.console.set_sprite_limit(self.asked.sprite_limit);
        self.scene.power_on(mem, watches);
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.scene.reached(cpu, board);
    }

    fn before_frame(&mut self, vdp: &mut Vdp, mem: &Mem) {
        let m = Machine::new(mem, vdp);
        let console = &mut self.console;
        self.round.asked = Asked {
            width: self.asked.width.max(console.width),
            height: self.asked.height.max(console.picture_height),
            ..self.asked
        };
        self.round.hides_unseen = self.unseen.hides;
        let margins = self.scene.before_frame(&m, &mut self.round).filter(|&m| m != Margins::default());
        if margins != self.margins {
            self.margins = margins;
            self.round.margins = margins.unwrap_or_default();
            let Margins { left, right, top, bottom } = self.round.margins;
            (console.left, console.right, console.top, console.bottom) = (left, right, top, bottom);
            self.resize();
        }
    }

    fn render_line(&mut self, vdp: &mut Vdp, mem: &Mem, y: i32) {
        if y == 0 {
            let below = self.asked.status_below;
            self.round.left_out = if below == 0 { Vec::new() } else { S::status_pieces(vdp, below) };
            self.console.leave_out(&self.round.left_out);
        }
        if self.margins.is_none() {
            return self.console.render_line(vdp, mem, y);
        }
        let m = Machine::new(mem, vdp);
        if y == 0 {
            self.begin(&m);
        }
        let fresh = !self.console.up_to_date(vdp, y);
        if !self.map_drawn {
            if fresh {
                self.alone(&m, y);
            }
            return;
        }
        let height = self.console.picture_height;
        let per_line = vdp.reg[11] & 3 != 0 || self.round.each_line;
        if y > 0 {
            self.scene.before_line(&m, &mut self.round, y);
        }
        if per_line {
            self.round.place(vdp, y);
        }
        if fresh && self.panels.any() {
            self.hold(&m, y);
        }
        let strip = self.panels.strip();
        // Such a line keeps the map drawn there before the display went off.
        let blank = !per_line && y > MARGIN_ROWS_AT_LINE && y >= self.round.blank_from && vdp.reg[1] & 0x40 == 0;
        if per_line || !strip.contains(&y) && !blank {
            self.map_row(&m, y, fresh);
        }
        let Margins { top, bottom, .. } = self.round.margins;
        if per_line && self.round.edge_palettes {
            if y == 0 {
                self.map_rows(&m, -top..0, fresh);
            } else if y == height - 1 {
                self.map_rows(&m, height..height + bottom, fresh);
            }
        } else if y == MARGIN_ROWS_AT_LINE {
            if per_line {
                self.round.place(vdp, 0);
            }
            self.map_rows(&m, -top..0, fresh);
            if per_line {
                self.round.place(vdp, height - 1);
            }
            self.map_rows(&m, height..height + bottom, fresh);
            if !per_line {
                self.map_rows(&m, strip, fresh);
                self.whole_rows = true;
                self.map_rows(&m, self.round.blank_from.max(MARGIN_ROWS_AT_LINE + 1)..height, fresh);
                self.whole_rows = false;
            }
        }
        if y == height - 1 && self.console.changed {
            if self.panels.any() {
                self.panels.place(&mut self.console);
            }
            self.boxes.place(&mut self.console);
        }
    }

    fn image(&self) -> Image<'_> {
        let image = self.console.image();
        Image { second: self.panels.second().unwrap_or(image.second), ..image }
    }

    fn keep(&mut self, s: &mut Stream) {
        self.scene.keep(s);
    }
}

impl<S: Scene> Wide<S> {
    /// The picture's size has changed: all of it is redrawn.
    fn resize(&mut self) {
        self.console.allocate();
        self.drawn = vec![0; self.console.out_height as usize];
    }

    /// At a picture's first line: decides whether the map is drawn around it, and computes where it lies.
    fn begin(&mut self, m: &Machine) {
        let size = (if m.vdp.h40() { 320 } else { 256 }, m.vdp.picture_lines);
        if size != (self.console.width, self.console.picture_height) {
            (self.console.width, self.console.picture_height) = size;
            self.resize();
        }
        self.console.begin(m.vdp);
        self.frame = self.frame.wrapping_add(1);
        self.dark = is_dark(m.vdp);
        let round = &mut self.round;
        round.cut = round.asked.cut(self.console.out_width, self.console.out_height);
        // Scroll by columns is not a plainly scrolled map, and neither is an interlaced picture.
        let plain = (m.vdp.reg[11] & 4 == 0 || round.column_scroll) && m.vdp.reg[12] & 6 != 6;
        round.place(m.vdp, 0);
        let map = round.around == Around::Map && plain && self.scene.ready(m, round);
        if map {
            round.keep_displays_in(self.console.out_width, self.console.out_height);
            round.place(m.vdp, 0);
            self.lines = self.scene.lines(m);
        }
        let width = self.width(m.vdp);
        let moved = map && self.panels.begin(&self.round, &self.console, width);
        if !map && self.panels.any() {
            self.panels.none();
        }
        let moved = self.boxes.begin(if map { &self.round.boxes } else { &[] }) || moved;
        if map != self.map_drawn || moved {
            self.map_drawn = map;
            self.console.clear();
            self.drawn.fill(0);
        }
        self.sprites.forget();
    }

    /// The width the VDP is producing now, at most the width the picture has room for.
    fn width(&self, vdp: &Vdp) -> i32 {
        self.console.width.min(if vdp.h40() { 320 } else { 256 })
    }

    /// Draws line `y` without a map: the console's picture with black around it, or with its planes continued.
    fn alone(&mut self, m: &Machine, y: i32) {
        let (left, right) = (self.console.left, self.console.left + self.width(m.vdp));
        let planes = self.round.around == Around::Planes;
        let (from, to) = if planes { (0, right + self.console.right) } else { (left, right) };
        let row = self.console.top + y;
        if m.vdp.reg[12] & 6 == 6 {
            return self.console.console_row(m.vdp, y, row, from, to, true, !planes || left == 0);
        }
        self.console.colour_row(m.vdp, row);
        let base = row * self.console.out_width;
        fill(&mut self.console.dots, base, base + from, BLACK);
        fill(&mut self.console.dots, base + to, base + self.console.out_width, BLACK);
        let backdrop = m.vdp.reg[7] & 0x3f;
        if m.vdp.reg[1] & 0x40 == 0 {
            return fill(&mut self.console.dots, base + from, base + to, backdrop);
        }
        self.sprites.look(m, &self.round, false);
        self.console_part(m.vdp, y, base, from, to);
        if !planes || left == 0 {
            self.blank_left(m.vdp, base, from);
        }
    }

    /// Draws the console's picture line `y`, for output columns `from` to `to` of the row that begins at `base`.
    fn console_part(&mut self, vdp: &Vdp, y: i32, base: i32, from: i32, to: i32) {
        self.console_layers(vdp, y, from, to);
        self.sprites.draw(&mut self.console.sprites, vdp, &self.round, y, true, &[(from, to, MIDDLE)]);
        self.console.compose(vdp, base, from, to);
    }

    /// Keeps the part of line `y` that belongs to a moved status display. It is drawn in the line's own row, which is
    /// then redrawn.
    fn hold(&mut self, m: &Machine, y: i32) {
        let vdp = m.vdp;
        let left = self.console.left;
        let row = self.console.top + y;
        let base = row * self.console.out_width;
        let wanted = self.panels.wanted(y);
        let (from, to) = (left + wanted.start, left + wanted.end);
        if from == to {
            return;
        }
        self.drawn[row as usize] = 0;
        self.console.colour_row(vdp, row);
        let on = vdp.reg[1] & 0x40 != 0;
        if self.panels.see_through(y) {
            // What was between the pixels in the picture before has to go.
            if let Some(drawn) = self.drawn.get_mut(self.panels.row(y) as usize) {
                *drawn = 0;
            }
        }
        if let Some(plane) = self.panels.plane(y) {
            if on {
                self.console_layers(vdp, y, from, to);
            }
            let r = &self.console;
            let pixels = &[&r.plane_a, &r.plane_b][plane][from as usize + PAD..to as usize + PAD];
            return self.panels.keep_plane(y, on.then_some(pixels), r.rows[row as usize]);
        }
        if !on {
            fill(&mut self.console.dots, base + from, base + to, vdp.reg[7] & 0x3f);
        } else {
            self.sprites.look(m, &self.round, true);
            self.console_part(vdp, y, base, from, to);
            if left == 0 {
                self.blank_left(vdp, base, from);
            }
        }
        let dots = &self.console.dots[(base + from) as usize..(base + to) as usize];
        self.panels.keep(y, dots, self.console.rows[row as usize]);
    }

    /// Draws both planes, and the window, as the VDP shows them.
    fn console_layers(&mut self, vdp: &Vdp, y: i32, from: i32, to: i32) {
        let width = self.width(vdp);
        let r = &mut self.console;
        draw_plane(vdp, &mut r.cells, r.left, &mut r.plane_b, y, None, name_table_b(vdp), 1, from, to);
        r.draw_plane_a_or_window(vdp, y, None, width, from, to);
    }

    /// Register 0 bit 5: the first eight columns of the console's picture show the backdrop.
    fn blank_left(&mut self, vdp: &Vdp, base: i32, from: i32) {
        if vdp.reg[0] & 0x20 != 0 {
            let left = self.console.left;
            fill(&mut self.console.dots, base + from.max(left), base + left + 8, vdp.reg[7] & 0x3f);
        }
    }

    fn map_rows(&mut self, m: &Machine, rows: core::ops::Range<i32>, fresh: bool) {
        for y in rows {
            self.map_row(m, y, fresh);
        }
    }

    /// Draws row `y` of the picture when there is a map: the console's picture in the middle and the map beside it.
    /// `y` is counted from the console's first line, and may lie above or below its lines. `fresh`: the VDP's state
    /// has changed since the row was drawn.
    fn map_row(&mut self, m: &Machine, y: i32, fresh: bool) {
        let vdp = m.vdp;
        self.sprites.look(m, &self.round, true);
        let (left, out_width) = (self.console.left, self.console.out_width);
        let inside = (0..self.console.picture_height).contains(&y);
        // The map ends where a status display takes the right edge.
        let end = out_width - self.panels.columns();
        // The columns the console draws: none in a row above or below its lines, or in one whose line is moved.
        let (from, to) = if !inside {
            (end, end)
        } else if self.whole_rows || self.panels.takes(y) || y >= self.round.lines.end {
            (left, left)
        } else {
            let hidden = if y >= self.round.hidden_from { self.round.hidden_left } else { 0 };
            (left + hidden, left + self.width(vdp) - self.panels.columns())
        };
        let now = self.gather(m, y, from, to);
        let row = self.console.top + y;
        let drawn = &mut self.drawn[row as usize];
        if !fresh && *drawn == now {
            return;
        }
        *drawn = now;
        self.console.changed = true;
        self.console.colour_row(vdp, row);
        let base = row * out_width;
        let backdrop = vdp.reg[7] & 0x3f;
        if !inside {
            fill(&mut self.console.dots, base + end, base + out_width, BLACK);
        }
        if vdp.reg[1] & 0x40 == 0 {
            return fill(&mut self.console.dots, base, base + end, backdrop);
        }
        if inside {
            self.console_layers(vdp, y, from, to);
        } else if self.covered(y) {
            // Neither the map nor its sprites are visible.
            self.console.sprites.fill(0);
            return self.put_cover(y, base, 0, end);
        }
        for layer in 0..2 {
            self.map_layer(vdp, layer, y, 0, from);
            self.map_layer(vdp, layer, y, to, end);
        }
        let spans = [(0, from, ROUND), (from, to, MIDDLE), (to, end, ROUND)];
        self.sprites.draw(&mut self.console.sprites, vdp, &self.round, y, inside, &spans);
        self.console.compose(vdp, base, 0, end);
        if from < to && left == 0 {
            self.blank_left(vdp, base, from);
        }
        self.put_cover(y, base, 0, from);
        self.put_cover(y, base, to, end);
        if inside && self.boxes.any() {
            self.lift(vdp, y, base);
        }
        if (inside || S::ROWS_OUTSIDE) && self.lines.is_some() {
            let columns = PAD..PAD + out_width as usize;
            let mut line = Line {
                dots: &mut self.console.dots[base as usize..(base + out_width) as usize],
                plane_a: &self.console.plane_a[columns.clone()],
                plane_b: &self.console.plane_b[columns.clone()],
                sprites: &self.console.sprites[columns],
                backdrop,
            };
            self.scene.line(m, &self.round, y, &mut line);
        }
    }

    /// Keeps what the windows show on line `y`, and draws the map where they were.
    fn lift(&mut self, vdp: &Vdp, y: i32, base: i32) {
        let on: Vec<_> = self.boxes.on(y).collect();
        for (n, columns) in on {
            let (from, to) = (self.console.left + columns.start, self.console.left + columns.end);
            self.boxes.keep(n, y, &self.console.dots[(base + from) as usize..(base + to) as usize]);
            self.map_layer(vdp, 0, y, from, to);
            self.console.compose(vdp, base, from, to);
        }
    }

    /// Requests the map's cells of row `y`, except for output columns `from` to `to`, which the console draws.
    /// Returns a hash of them and of everything else in the row that does not come from the VDP.
    fn gather(&mut self, m: &Machine, y: i32, from: i32, to: i32) -> u64 {
        let count = (self.console.out_width >> 3) as usize + 2;
        let round = &self.round;
        let inside = 0..self.console.picture_height;
        // A row of cells that reaches beyond the console's lines is needed whole.
        let hole = |ox: i32, world_y: i32| {
            let top = y - (world_y & 7);
            if self.boxes.on(y).next().is_some() || !(inside.contains(&top) && inside.contains(&(top + 7))) {
                return count..count;
            }
            let start = ((ox + from + 7) >> 3) - (ox >> 3);
            start as usize..(((ox + to) >> 3) - (ox >> 3)).max(start) as usize
        };
        let mut sum = cells::mix(cells::mix(self.sprites.sum, round.bank.version as u64), self.lines.unwrap_or(0));
        for layer in 0..2 {
            let at = round.at[layer];
            let ox = at.x - self.console.left;
            for world_y in [at.y + y, at.y_right + y] {
                let row = self.layers[layer].ask(self.frame, ox >> 3, world_y >> 3, count, hole(ox, world_y), |x, y, row| {
                    self.scene.cells(m, round, layer, x, y, row);
                });
                sum = cells::mix(cells::mix(sum, row.sum), world_y as u64);
            }
            sum = cells::mix(sum, at.x as u64);
        }
        let at = round.at[round.primary];
        let (ox, world_y) = (at.x - self.console.left, at.y + y);
        let row = self.cover.ask(self.frame, ox >> 3, world_y >> 3, count, hole(ox, world_y), |x, y, row| {
            self.scene.cover(m, round, x, y, row);
            if self.unseen.hides {
                (x..).zip(row).filter(|(x, _)| self.unseen.hidden(*x, y)).for_each(|(_, cover)| *cover = BLACK);
            }
        });
        // Never 0, which marks a row that has not been drawn.
        cells::mix(sum, row.sum) | 1
    }

    /// Draws one layer of the map into its line buffer, for output columns `from` to `to` of row `y`.
    fn map_layer(&mut self, vdp: &Vdp, layer: usize, y: i32, from: i32, to: i32) {
        if to <= from {
            return;
        }
        let at = self.round.at[layer];
        let world_y = y + if from >= self.console.left { at.y_right } else { at.y };
        let ox = at.x - self.console.left; // the map pixel at output column 0
        let line = if layer == 0 { &mut self.console.plane_a } else { &mut self.console.plane_b };
        let row = self.layers[layer].row(world_y >> 3);
        let entries = &row.cells[((ox + from >> 3) - (ox >> 3)) as usize..];
        // Whole tiles reach up to seven columns past both ends; what was there is put back afterwards.
        let ends = [from as usize, to as usize + PAD];
        let held = ends.map(|at| <[u8; PAD]>::try_from(&line[at..at + PAD]).unwrap());
        let first = from - (ox + from & 7);
        for (n, &entry) in entries[..((to - first + 7) >> 3) as usize].iter().enumerate() {
            let i = first + n as i32 * 8;
            let tiles = if entry > 0xffff { self.round.bank.tiles() } else { &vdp.vram };
            tile_whole(line, i, tile_row(tiles, entry, world_y & 7));
        }
        for (at, held) in ends.into_iter().zip(held) {
            line[at..at + PAD].copy_from_slice(&held);
        }
    }

    /// The whole of row `y` is covered, and there is no moved display, which would show in front.
    fn covered(&self, y: i32) -> bool {
        let cover = self.cover.row((self.round.at[self.round.primary].y + y) >> 3);
        !self.sprites.moved && cover.cells.iter().all(|&c| c != 0)
    }

    /// Draws the cover over output columns `from` to `to` of row `y`.
    fn put_cover(&mut self, y: i32, base: i32, from: i32, to: i32) {
        let at = self.round.at[self.round.primary];
        let ox = at.x - self.console.left;
        let row = self.cover.row((at.y + y) >> 3);
        if row.sum == 0 {
            return;
        }
        let cover = &row.cells;
        let mut i = from;
        while i < to {
            let end = to.min(i + 8 - (ox + i & 7));
            let colour = cover[((ox + i >> 3) - (ox >> 3)) as usize];
            if colour != 0 {
                for i in i..end {
                    // A moved status display stays in front.
                    let s = self.console.sprites[i as usize + PAD];
                    let display = s & sprites::DISPLAY != 0 && s & 0x0f != 0;
                    self.console.dots[(base + i) as usize] = if display { s & 0x3f } else { colour };
                }
            }
            i = end;
        }
    }
}
