// SPDX-License-Identifier: GPL-3.0-only
//! What a game's scene says about the area around the console's picture.
//!
//! Positions are counted from the top-left corner of the console's own picture.

use crate::boxes::Moves;
use crate::chip::{h_scroll, plane_size, v_scroll};
use crate::panel::Panel;
use mdengine::vdp::Vdp;
use std::collections::HashMap;
use std::ops::Range;

/// What the player wants to see. In `Round::asked` the size is never smaller than the console's picture.
#[derive(Clone, Copy, PartialEq)]
pub struct Asked {
    pub width: i32,
    pub height: i32,
    /// How much of the picture the screen shows: a zoom too big for the screen cuts off the rest evenly on both
    /// sides. A status display that is moved keeps its distance from the edges of what is shown.
    pub seen_width: i32,
    pub seen_height: i32,
    /// Status displays move to the edges of the bigger picture.
    pub displays_at_edges: bool,
    /// The parts of the game's status display that a second screen shows now, a bit each as `Scene::status_pieces`
    /// has them: they are left out of the picture. 0: nothing is.
    pub status_below: u8,
    /// The program draws `Picture::own_sizes` itself. Without it they stay in the picture.
    pub own_sizes: bool,
    /// The console's own picture keeps the console's limit, as in `Renderer::set_sprite_limit`. A bigger one never
    /// does.
    pub sprite_limit: bool,
}

impl Default for Asked {
    /// The console's picture alone.
    fn default() -> Self {
        Asked {
            width: 0,
            height: 0,
            seen_width: i32::MAX,
            seen_height: i32::MAX,
            displays_at_edges: true,
            status_below: 0,
            own_sizes: false,
            sprite_limit: true,
        }
    }
}

impl Asked {
    /// Whether there is anything to show around a console's picture of this size.
    pub fn beyond(&self, width: i32, height: i32) -> bool {
        self.width > width || self.height > height
    }

    /// The margins that put a console's picture of this size in the middle.
    pub fn centred(&self, width: i32, height: i32) -> Margins {
        let (w, h) = ((self.width - width).max(0), (self.height - height).max(0));
        Margins { left: w >> 1, right: w - (w >> 1), top: h >> 1, bottom: h - (h >> 1) }
    }

    /// Columns and rows the screen cuts off on each side of a picture of this size.
    pub(crate) fn cut(&self, width: i32, height: i32) -> (i32, i32) {
        let cut = |all: i32, seen: i32| if seen < all { (all - seen + 1) >> 1 } else { 0 };
        (cut(width, self.seen_width), cut(height, self.seen_height))
    }
}

/// Columns and rows shown around the console's picture.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Margins {
    pub left: i32,
    pub right: i32,
    pub top: i32,
    pub bottom: i32,
}

/// How many extra columns lie to the left of the console's picture. That is `own` wide and stands `at` pixels into a
/// stage `length` long; `spare` is the number of extra columns in all. They are split evenly while the stage goes on
/// to both sides. Near an end of the stage the picture stops there, and the rest lies on the other side. A stage
/// shorter than the picture is centred.
pub fn before(own: i32, spare: i32, length: i32, at: i32) -> i32 {
    let view = own + spare;
    let left = if length <= view { ((view - length) >> 1) + at } else { (at + view - length).max(at.min(spare >> 1)) };
    left.min(spare).max(0)
}

/// Where a layer's map lies: the map pixel at the top-left of the console's picture, and the scroll values the VDP
/// has when it shows that position. Memory may be a little ahead of the VDP or behind it, so the map is moved by the
/// difference between those values and the VDP's own. `x + scroll_x` and `y - scroll_y` must be multiples of 8, so
/// that the map lines up with the VDP's cells.
#[derive(Clone, Copy, Debug, Default)]
pub struct Layer {
    pub x: i32,
    pub y: i32,
    pub scroll_x: i32,
    pub scroll_y: i32,
}

impl Layer {
    /// A map whose cells have the same coordinates on the plane, which repeats. At 0, 0 it is the plane itself,
    /// whatever its scroll.
    pub fn at(x: i32, y: i32) -> Layer {
        Layer { x, y, scroll_x: -x & 0x3ff, scroll_y: y & 0x3ff }
    }
}

/// A layer's map position in the picture the VDP is drawing.
#[derive(Clone, Copy, Debug, Default)]
pub struct Placed {
    pub x: i32,
    pub y: i32,
    /// `y` to the right of the console's picture: with scroll by columns it may differ.
    pub y_right: i32,
}

/// A sprite: its top-left corner, and size and attribute as the VDP keeps them.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Sprite {
    pub x: i32,
    pub y: i32,
    pub size: i32,
    pub attr: i32,
    /// Its tiles are in `Round::bank`, not in VRAM.
    pub bank: bool,
}

impl Sprite {
    pub fn width(&self) -> i32 {
        (self.size >> 2 & 3) * 8 + 8
    }

    pub fn height(&self) -> i32 {
        (self.size & 3) * 8 + 8
    }
}

/// What is done with a sprite of the VDP's list.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Place {
    /// Shown where the game put it.
    #[default]
    Game,
    /// Shown like this around the console's picture, and as the game has it inside.
    Round(Sprite),
    /// Shown like this everywhere, in front of `Scene::cover`: a status display moved to the edge of the bigger
    /// picture.
    Moved(Sprite),
    /// Not shown in this picture: it is part of an `OwnPiece`.
    OwnSize,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Around {
    /// The game's map. Black while the scene is not ready.
    #[default]
    Map,
    /// Both planes continued to the left and right, for a scene whose planes hold more than the console shows. Black
    /// above and below.
    Planes,
}

/// Everything a scene says about the picture. Values stay until the scene changes them.
pub struct Round {
    pub asked: Asked,
    /// The margins of the current frame.
    pub margins: Margins,
    /// Columns and rows of the picture the screen cuts off on each side.
    pub cut: (i32, i32),
    pub around: Around,
    /// The maps of plane A and plane B.
    pub layers: [Layer; 2],
    /// Where they are on the current line.
    pub at: [Placed; 2],
    /// The layer whose coordinates `Scene::cover` uses.
    pub primary: usize,
    /// By the sprite's number in the VDP's table.
    pub sprites: [Place; 80],
    /// How far each moved sprite is shifted inwards because of what the screen cuts off.
    pub(crate) shift: [(i32, i32); 80],
    /// What `Scene::status_pieces` gave for this picture.
    pub(crate) left_out: Vec<[i32; 4]>,
    /// Sprites the game left out, the first in front. Shown only around the console's picture, behind the VDP's.
    pub extras: Vec<Sprite>,
    /// Pieces shown everywhere like moved sprites, in front of the VDP's, the first in front: a status display that is
    /// laid out anew.
    pub overlay: Vec<Sprite>,
    /// Tiles that are not in VRAM.
    pub bank: Bank,
    /// Columns at the left of the console's picture that the game itself hides behind sprites, because a plane no
    /// wider than the screen has one stale column while it scrolls. The map is shown there, without those sprites.
    pub hidden_left: i32,
    /// The console's line from which it hides them; a status display above has all its columns.
    pub hidden_from: i32,
    /// The Y at which the game puts sprites that are not to be seen, as the VDP counts (128 is the first line). They
    /// are not shown around the console's picture.
    pub parked: Option<i32>,
    /// A status display made of whole lines of the console's picture, and where it goes. `Scene::ready` may still set
    /// it.
    pub panel: Option<Panel>,
    /// A panel at the top that is all this plane (0 with the window) has on its lines: only the plane's own pixels are
    /// moved, and the map shows between them. Not for `Ends` that fill or close.
    pub panel_plane: Option<usize>,
    /// Columns at the right of the console's picture that are a status display. They go to the right edge, on all the
    /// rows the screen shows. Not to be combined with `panel`.
    pub right_panel: i32,
    /// Windows of plane A that are moved. `Scene::ready` sets them anew for each picture.
    pub boxes: Vec<Moves>,
    /// The VDP scrolls by columns, and the map continues at the height of the nearest one.
    pub column_scroll: bool,
    /// The layers are placed for every line, as when the VDP scrolls by lines: for a game that changes the
    /// vertical scroll within the picture.
    pub each_line: bool,
    /// The console's lines that show the playfield. Those above, which a status display covers, are placed as the first
    /// one is. Those below are drawn from the map in their whole width: a game may leave rubbish there, on lines a
    /// television hides.
    pub lines: Range<i32>,
    /// The last line whose scroll the game sets. Those below it scroll as it does.
    pub last_scrolled: i32,
    /// With scroll by lines: the rows above and below use the colours of the first and the last line.
    pub edge_palettes: bool,
    /// For a game that turns the display off below its playfield to load graphics. From this line of the console's
    /// picture on, a line with the display off is drawn from the map, as the rows below the picture are.
    pub blank_from: i32,
    /// Around the console's picture only land that the player has seen before is shown (`Picture::hide_unseen`).
    pub hides_unseen: bool,
}

impl Default for Round {
    fn default() -> Self {
        Round {
            asked: Asked::default(),
            margins: Margins::default(),
            cut: (0, 0),
            around: Around::Map,
            layers: [Layer::default(); 2],
            at: [Placed::default(); 2],
            primary: 0,
            sprites: [Place::Game; 80],
            shift: [(0, 0); 80],
            left_out: Vec::new(),
            extras: Vec::new(),
            overlay: Vec::new(),
            bank: Bank::default(),
            hidden_left: 0,
            hidden_from: 0,
            parked: None,
            panel: None,
            panel_plane: None,
            right_panel: 0,
            boxes: Vec::new(),
            column_scroll: false,
            each_line: false,
            lines: 0..i32::MAX,
            last_scrolled: i32::MAX,
            edge_palettes: false,
            blank_from: i32::MAX,
            hides_unseen: false,
        }
    }
}

impl Round {
    /// Computes where the VDP shows the layers on picture line `line`.
    pub(crate) fn place(&mut self, vdp: &Vdp, line: i32) {
        let line = line.max(self.lines.start).min(self.last_scrolled);
        let (width, height) = plane_size(vdp);
        // The shortest way around the plane from one scroll value to another.
        let way = |from: i32, to: i32, cells: i32| ((to - from + cells * 4) & (cells * 8 - 1)) - cells * 4;
        let last = if vdp.h40() { 38 } else { 30 };
        for (plane, (layer, at)) in self.layers.iter().zip(&mut self.at).enumerate() {
            let v = v_scroll(vdp, plane);
            at.x = layer.x + way(h_scroll(vdp, plane, line), layer.scroll_x, width);
            at.y = layer.y + way(layer.scroll_y, v, height);
            let right = if vdp.reg[11] & 4 != 0 { v_scroll(vdp, last + plane) } else { v };
            at.y_right = at.y + way(v, right, height);
        }
    }

    /// Computes `shift`: how far the displays at the edges move inwards because the screen cuts off the edges.
    /// Sprites that touch, or have no more than a cell between them, are one display and move together.
    pub(crate) fn keep_displays_in(&mut self, width: i32, height: i32) {
        self.shift = [(0, 0); 80];
        if self.cut == (0, 0) {
            return;
        }
        let mut left: Vec<usize> = (0..80).filter(|&n| matches!(self.sprites[n], Place::Moved(_))).collect();
        let sprite = |all: &[Place; 80], n: usize| match all[n] {
            Place::Moved(s) => s,
            _ => Sprite::default(),
        };
        while let Some(n) = left.pop() {
            let mut group = vec![n];
            let mut next = 0;
            let (mut x0, mut y0, mut x1, mut y1) = (i32::MAX, i32::MAX, i32::MIN, i32::MIN);
            while let Some(&n) = group.get(next) {
                next += 1;
                let s = sprite(&self.sprites, n);
                (x0, y0) = (x0.min(s.x), y0.min(s.y));
                (x1, y1) = (x1.max(s.x + s.width()), y1.max(s.y + s.height()));
                left.retain(|&other| {
                    let o = sprite(&self.sprites, other);
                    let across = o.x <= s.x + s.width() + 8 && o.x + o.width() >= s.x - 8;
                    let near = across && o.y <= s.y + s.height() + 8 && o.y + o.height() >= s.y - 8;
                    if near {
                        group.push(other);
                    }
                    !near
                });
            }
            let dx = step_in(self.margins.left + x0, x1 - x0, width, self.cut.0);
            let dy = step_in(self.margins.top + y0, y1 - y0, height, self.cut.1);
            for n in group {
                self.shift[n] = (dx, dy);
            }
        }
    }
}

/// How far a display at `at`, `size` long, moves to stay visible: inwards from its nearest edge, by the cut.
fn step_in(at: i32, size: i32, all: i32, cut: i32) -> i32 {
    if cut == 0 {
        return 0;
    }
    let step = if 2 * at + size < all { cut } else { -cut };
    // A tall display near the middle can hit the opposite edge after a full step.
    if size > all - 2 * cut {
        step
    } else {
        step.min(all - cut - at - size).max(cut - at)
    }
}

/// 2,048 tiles supplied by the scene, 32 bytes each, laid out as in VRAM: for things the game has not loaded
/// yet.
pub struct Bank {
    tiles: Box<[u8; 0x10000]>,
    /// Counts the changes.
    pub(crate) version: u32,
    used: usize,
    /// The first tile of each thing in the bank, by its key.
    places: HashMap<u32, i32>,
}

impl Default for Bank {
    fn default() -> Self {
        Bank { tiles: vec![0; 0x10000].try_into().unwrap(), version: 0, used: 0, places: HashMap::new() }
    }
}

impl Bank {
    pub fn tiles(&self) -> &[u8; 0x10000] {
        &self.tiles
    }

    /// For a scene that arranges the bank itself, without `place`.
    pub fn tiles_mut(&mut self) -> &mut [u8] {
        self.version += 1;
        &mut self.tiles[..]
    }

    /// The first tile of thing `key`. `load` supplies its tiles when they are not in the bank yet; None when it has
    /// none. A full bank is started over: a thing placed earlier in the same picture may then show wrong tiles, once.
    pub fn place(&mut self, key: u32, load: impl FnOnce() -> Option<Vec<u8>>) -> Option<i32> {
        if let Some(&at) = self.places.get(&key) {
            return Some(at);
        }
        let tiles = load().filter(|t| !t.is_empty() && t.len() <= self.tiles.len())?;
        if self.used + tiles.len() > self.tiles.len() {
            self.places.clear();
            self.used = 0;
        }
        let to = self.used;
        self.tiles_mut()[to..][..tiles.len()].copy_from_slice(&tiles);
        let at = (self.used / 32) as i32;
        self.used += tiles.len().next_multiple_of(32);
        self.places.insert(key, at);
        Some(at)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_stage_ends_where_the_picture_does() {
        let left = |length, at| before(320, 160, length, at);
        assert_eq!([left(4000, 0), left(4000, 30), left(4000, 2000)], [0, 30, 80]);
        assert_eq!([left(4000, 3680), left(4000, 3650)], [160, 130]);
        // Shorter than the picture: centred.
        assert_eq!(left(400, 40), 80);
    }

    #[test]
    fn a_display_comes_in_whole() {
        let mut round = Round { margins: Margins { left: 80, right: 80, top: 23, bottom: 23 }, cut: (48, 27), ..Round::default() };
        // A label and its digits with a cell between them, top-left; another piece, bottom-right.
        for (n, (x, y)) in [(-70, -20), (-54, -20), (380, 230)].into_iter().enumerate() {
            round.sprites[n] = Place::Moved(Sprite { x, y, ..Sprite::default() });
        }
        round.keep_displays_in(480, 270);
        assert_eq!(round.shift[..4], [(48, 27), (48, 27), (-48, -27), (0, 0)]);
    }
}
