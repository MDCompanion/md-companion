// SPDX-License-Identifier: GPL-3.0-only
//! The glyph cache and the texture atlas. Glyphs and pictures share one texture, so that a page needs few draw calls.

use crate::land::{self, Laid, Land, Unseen};
use crate::look::{Look, FRAME};
use crate::shape::Colour;
use crate::small;
use ab_glyph::{Font, FontRef, PxScale, ScaleFont};
use std::collections::HashMap;
use std::sync::Arc;

/// A picture in the atlas.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct PictureId(u32);

/// One RGBA texture, filled from the top in rows of similar height (shelf packing).
pub struct Atlas {
    /// Unique for each atlas, so that a painter knows whose pixels it holds.
    #[cfg_attr(not(any(target_os = "android", target_os = "linux", target_os = "windows")), allow(dead_code))]
    pub(crate) number: u32,
    /// A picture was repainted since a painter last checked: equal shapes may look different.
    #[cfg_attr(not(any(target_os = "android", target_os = "linux", target_os = "windows")), allow(dead_code))]
    pub(crate) repainted: bool,
    pub pixels: Vec<u8>,
    /// The rows changed since the last upload.
    changed: std::ops::Range<usize>,
    /// The row being filled: top, height and first free column.
    shelf: [usize; 3],
    places: Vec<[u16; 4]>,
    /// Something did not fit.
    pub(crate) full: bool,
    /// The maps in use, which have textures of their own.
    pub(crate) lands: [Laid; land::SLOTS],
}

impl Atlas {
    pub const SIDE: usize = 1024;
    /// A white pixel, for plain boxes.
    pub const WHITE: [u16; 4] = [0, 0, 1, 1];

    fn new() -> Self {
        let pixels = vec![0; Self::SIDE * Self::SIDE * 4];
        let mut atlas = Atlas {
            number: land::number(),
            repainted: false,
            pixels,
            changed: 0..1,
            shelf: [0, 1, 1],
            places: Vec::new(),
            full: false,
            lands: Default::default(),
        };
        atlas.pixels[..4].fill(255);
        atlas
    }

    /// Reserves room for a picture; none when the atlas is full.
    fn room(&mut self, w: usize, h: usize) -> Option<[u16; 4]> {
        let [mut top, mut high, mut left] = self.shelf;
        // One free pixel between pictures, because a stretched one may be sampled at its very edge.
        if left + w + 1 > Self::SIDE || h > high {
            (top, high, left) = (top + high + 1, h, 0);
        }
        if w > Self::SIDE || top + h > Self::SIDE {
            self.full = true;
            return None;
        }
        self.shelf = [top, high, left + w + 1];
        self.changed = self.changed.start.min(top)..self.changed.end.max(top + h);
        Some([left as u16, top as u16, w as u16, h as u16])
    }

    fn add(&mut self, w: usize, h: usize, pixel: impl Fn(usize, usize) -> Colour) -> [u16; 4] {
        let Some(at) = self.room(w, h) else { return [0; 4] };
        for y in 0..h {
            for x in 0..w {
                let to = ((at[1] as usize + y) * Self::SIDE + at[0] as usize + x) * 4;
                self.pixels[to..to + 4].copy_from_slice(&pixel(x, y));
            }
        }
        at
    }

    fn picture(&mut self, w: usize, h: usize, pixel: impl Fn(usize, usize) -> Colour) -> PictureId {
        let at = self.add(w, h, pixel);
        self.places.push(at);
        PictureId(self.places.len() as u32 - 1)
    }

    /// Replaces the pixels of a picture.
    pub(crate) fn repaint(&mut self, picture: PictureId, pixel: impl Fn(usize, usize) -> Colour) {
        let [left, top, w, h] = self.place(picture).map(usize::from);
        for y in 0..h {
            for x in 0..w {
                let to = ((top + y) * Self::SIDE + left + x) * 4;
                self.pixels[to..to + 4].copy_from_slice(&pixel(x, y));
            }
        }
        self.changed = self.changed.start.min(top)..self.changed.end.max(top + h);
        self.repainted = true;
    }

    pub(crate) fn place(&self, picture: PictureId) -> [u16; 4] {
        self.places[picture.0 as usize]
    }

    /// Puts a map in a slot, and returns the `from` field of its shape.
    pub(crate) fn lay(&mut self, land: &Arc<Land>, unseen: Option<&Arc<Unseen>>) -> [u16; 4] {
        land::lay(&mut self.lands, land, unseen)
    }

    /// Takes the range of rows that needs uploading.
    pub fn take_changed(&mut self) -> std::ops::Range<usize> {
        std::mem::replace(&mut self.changed, Self::SIDE..0)
    }

    /// Marks everything for upload, for a new surface.
    pub fn all_changed(&mut self) {
        self.changed = 0..self.shelf[0] + self.shelf[1];
    }
}

/// How a glyph is drawn, and its advance.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Glyph {
    pub from: [u16; 4],
    /// From the pen on the baseline to the top left corner of the picture, and its size on the screen.
    pub at: [f32; 2],
    pub size: [f32; 2],
    pub advance: f32,
}

/// The glyphs of one font at one size.
pub(crate) struct GlyphSet {
    kind: Kind,
    size: f32,
    /// Glyph index of each ASCII character, and of the others by character; `NONE` for one not made yet.
    common: [u16; 128],
    others: HashMap<char, u16>,
    glyphs: Vec<Glyph>,
    /// Above and below the baseline.
    pub ascent: f32,
    pub descent: f32,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) enum Kind {
    Game,
    Plain { bold: bool },
}

const NONE: u16 = u16::MAX;
/// The em of a game's font in its own pixels: eight above the baseline, two below.
const EM: f32 = 10.0;
/// The space between two words, in the game's pixels.
const SPACE: f32 = 4.0;

impl Look {
    /// Font size at which a source pixel occupies one screen pixel.
    pub fn em(&self) -> f32 {
        if self.wide.is_empty() { EM } else { 2.0 * EM }
    }
}

/// Characters that some games' fonts lack, drawn in the two-pixel strokes of such fonts.
const MARKS: [(char, [u8; 8]); 7] = [
    ('/', [0x03, 0x06, 0x0c, 0x18, 0x30, 0x60, 0xc0, 0]),
    ('+', [0, 0x18, 0x18, 0x7e, 0x18, 0x18, 0, 0]),
    (':', [0, 0x18, 0x18, 0, 0, 0x18, 0x18, 0]),
    (',', [0, 0, 0, 0, 0, 0x30, 0x30, 0x60]),
    ('(', [0x0c, 0x18, 0x30, 0x30, 0x30, 0x18, 0x0c, 0]),
    (')', [0x30, 0x18, 0x0c, 0x0c, 0x0c, 0x18, 0x30, 0]),
    ('%', [0xc2, 0xc6, 0x0c, 0x18, 0x30, 0x66, 0x86, 0]),
];

/// Width of the dotted underline in the atlas, on which every other pixel is a dot.
const DOTS: usize = 256;

/// All glyphs in use, and the atlas they are in.
pub(crate) struct GlyphCache {
    pub atlas: Atlas,
    pub look: Option<Look>,
    /// The game's font at its own size: place in the atlas, offset from the pen, and advance.
    tiles: HashMap<char, ([u16; 4], [f32; 2], f32)>,
    /// The nine tiles of the game's window frame, as one picture.
    pub frame: [u16; 4],
    /// How far the frame's lines and its shading reach in, in the game's pixels.
    pub depth: (f32, f32),
    pub dots: [u16; 4],
    plain: [FontRef<'static>; 2],
    sets: Vec<GlyphSet>,
    /// Glyphs of the built-in small font, each made when first used.
    small: HashMap<char, [u16; 4]>,
}

impl GlyphCache {
    pub fn new(look: Option<Look>) -> Self {
        let mut atlas = Atlas::new();
        let mut tiles = HashMap::new();
        let mut frame = [0; 4];
        if let Some(look) = &look {
            let missing = MARKS.iter().filter(|(c, _)| !look.letters.is_empty() && !look.letters.iter().any(|(l, _)| l == c));
            let low = |rows: &[u8; 8]| std::array::from_fn(|i| if i < 8 { rows[i] } else { 0 });
            let base = if look.tall { 8 } else { 7 };
            let own = |&(c, rows): &(char, [u8; 8])| {
                // The marks above have their baseline under the seventh row.
                let mut rows: [u8; 16] = low(&rows);
                rows.rotate_right(base - 7);
                (c, rows)
            };
            let all: Vec<_> = look.letters.iter().copied().chain(missing.map(own)).collect();
            // Digits share the width of the widest, so that a number keeps its width when it changes. A look with the
            // accent "close-figures" sets them as close as its letters instead.
            let close = look.accents.iter().any(|(name, _)| name == "close-figures");
            let digits = all.iter().filter(|(c, _)| c.is_ascii_digit());
            let widest = digits.map(|(_, rows)| ends(rows).1).max().unwrap_or(0) as f32;
            // Leaning letters need more room between them, or their strokes run together.
            let gap = if look.slant == [0; 8] { 1.0 } else { 2.0 };
            for (letter, rows) in &all {
                let (first, end) = ends(rows);
                let top = rows.iter().take_while(|r| **r == 0).count().min(15);
                let high = 16 - top - rows.iter().rev().take_while(|r| **r == 0).count().min(15 - top);
                let slant = |y: usize| usize::from(look.slant.get(top + y).copied().unwrap_or(0));
                let lean = (0..high).map(slant).max().unwrap_or(0);
                let wide = (end - first) as usize;
                let lit = |x: usize, y: usize| (0..wide).contains(&x.wrapping_sub(slant(y))) && rows[top + y] >> (7 - first as usize - (x - slant(y))) & 1 == 1;
                let from = atlas.add(wide + lean, high, |x, y| [255, 255, 255, if lit(x, y) { 255 } else { 0 }]);
                let up = top as f32 - base as f32;
                // A letter starts at its first lit column; a digit of the common width keeps its offset.
                let one = if letter.is_ascii_digit() && !close { (from, [first as f32, up], widest + gap) } else { (from, [0.0, up], (end - first) as f32 + gap) };
                tiles.entry(*letter).or_insert(one);
            }
            // Two-tile cells already include the game's bearings and spacing. In particular a
            // punctuation mark can advance just one tile without shrinking the rest of the font.
            // A letter wider than sixteen dots goes on in the next entry.
            for (n, &(letter, rows, advance)) in look.wide.iter().enumerate() {
                if let Some(&(_, more, rest)) = look.wide.get(n + 1).filter(|next| next.0 == letter && advance == 16) {
                    let row = |y: usize| u32::from(rows[y]) << 16 | u32::from(more[y]);
                    let from = atlas.add(32, 16, |x, y| [255, 255, 255, if row(y) & (0x8000_0000 >> x) != 0 { 255 } else { 0 }]);
                    tiles.entry(letter).or_insert((from, [0.0, -16.0], f32::from(advance + rest)));
                    continue;
                }
                let from = if rows == [0; 16] {
                    [0; 4]
                } else {
                    atlas.add(16, 16, |x, y| [255, 255, 255, if rows[y] & (0x8000u16 >> x) != 0 { 255 } else { 0 }])
                };
                tiles.entry(letter).or_insert((from, [0.0, -16.0], f32::from(advance)));
            }
            // Many games have capitals only, which then also serve as small letters.
            for small in 'a'..='z' {
                if let Some(&capital) = tiles.get(&small.to_ascii_uppercase()) {
                    tiles.entry(small).or_insert(capital);
                }
            }
            frame = atlas.add(FRAME, FRAME, |x, y| look.at(x, y));
        }
        let dots = atlas.add(DOTS, 1, |x, _| [255, 255, 255, if x % 2 == 0 { 255 } else { 0 }]);
        let font = |bytes| FontRef::try_from_slice(bytes).expect("the built-in font is valid");
        let plain = [font(notosans::REGULAR_TTF), font(notosans::BOLD_TTF)];
        GlyphCache { atlas, depth: look.as_ref().map_or((0.0, 0.0), Look::depth), look, tiles, frame, dots, plain, sets: Vec::new(), small: HashMap::new() }
    }

    /// Place of a glyph of the small font in the atlas. A space or an unknown character has no height, but its width counts.
    pub fn small(&mut self, letter: char) -> [u16; 4] {
        let GlyphCache { small, atlas, .. } = self;
        *small.entry(letter).or_insert_with(|| match small::letter(letter) {
            Some((rows, wide)) => atlas.add(wide as usize, rows.len(), |x, y| [255, 255, 255, if rows[y] << x & 0x80 != 0 { 255 } else { 0 }]),
            None => [0, 0, small::small_width(" ") as u16, 0],
        })
    }

    /// Index of a set of glyphs, made when first used.
    pub fn set(&mut self, game: bool, bold: bool, size: f32) -> u16 {
        let kind = if game && !self.tiles.is_empty() { Kind::Game } else { Kind::Plain { bold } };
        // Tabs and page styles can request intermediate sizes. Measure and paint at the same whole scale.
        let size = match &self.look {
            Some(look) if kind == Kind::Game && !look.wide.is_empty() => (size / look.em()).floor().max(1.0) * look.em(),
            _ => size,
        };
        if let Some(at) = self.sets.iter().position(|s| s.kind == kind && s.size == size) {
            return at as u16;
        }
        let (ascent, descent) = match kind {
            // Letters two tiles high may reach further below the baseline, which is under their eighth row.
            Kind::Game if self.look.as_ref().is_some_and(|l| l.letters.iter().any(|(_, rows)| rows[10..] != [0; 6])) => (size * 0.8, size * 0.8),
            Kind::Game => (size * 0.8, size * 0.2),
            Kind::Plain { bold } => {
                let font = self.font(bold, size);
                (font.0.as_scaled(font.1).ascent(), -font.0.as_scaled(font.1).descent())
            }
        };
        self.sets.push(GlyphSet { kind, size, common: [NONE; 128], others: HashMap::new(), glyphs: Vec::new(), ascent, descent });
        self.sets.len() as u16 - 1
    }

    fn font(&self, bold: bool, size: f32) -> (&FontRef<'static>, PxScale) {
        let font = &self.plain[usize::from(bold)];
        // `size` is the em size, as in a style sheet.
        let scale = font.pt_to_px_scale(size * 72.0 / 96.0).unwrap_or(PxScale::from(size));
        (font, scale)
    }

    pub fn letters(&self, set: u16) -> &GlyphSet {
        &self.sets[set as usize]
    }

    pub fn glyph(&self, set: u16, index: u16) -> &Glyph {
        &self.sets[set as usize].glyphs[index as usize]
    }

    pub fn find(&mut self, set: u16, letter: char) -> u16 {
        let own = &self.sets[set as usize];
        let known = match own.common.get(letter as usize) {
            Some(&at) => at,
            None => own.others.get(&letter).copied().unwrap_or(NONE),
        };
        if known != NONE { known } else { self.make(set, letter) }
    }

    fn make(&mut self, set: u16, letter: char) -> u16 {
        let (kind, size) = (self.sets[set as usize].kind, self.sets[set as usize].size);
        let glyph = match (kind, self.tiles.get(&letter)) {
            (Kind::Game, Some(&(from, at, advance))) => {
                let k = size / self.look.as_ref().map_or(EM, Look::em);
                Glyph { from, at: at.map(|n| n * k), size: [from[2] as f32 * k, from[3] as f32 * k], advance: advance * k }
            }
            (Kind::Game, None) if letter == ' ' => {
                Glyph { from: [0; 4], at: [0.0; 2], size: [0.0; 2], advance: SPACE * size / EM }
            }
            // A character missing from the game's font comes from the plain one.
            (Kind::Game, None) => self.plain_glyph(false, size, letter),
            (Kind::Plain { bold }, _) => self.plain_glyph(bold, size, letter),
        };
        let own = &mut self.sets[set as usize];
        let index = own.glyphs.len() as u16;
        own.glyphs.push(glyph);
        match own.common.get_mut(letter as usize) {
            Some(at) => *at = index,
            None => drop(own.others.insert(letter, index)),
        }
        index
    }

    fn plain_glyph(&mut self, bold: bool, size: f32, letter: char) -> Glyph {
        let (font, scale) = self.font(bold, size);
        let glyph = font.glyph_id(letter).with_scale(scale);
        let advance = font.as_scaled(scale).h_advance(glyph.id);
        let Some(outline) = font.outline_glyph(glyph) else {
            return Glyph { from: [0; 4], at: [0.0; 2], size: [0.0; 2], advance };
        };
        let bounds = outline.px_bounds();
        let (w, h) = (bounds.width() as usize, bounds.height() as usize);
        let mut cover = vec![0u8; w * h];
        outline.draw(|x, y, c| cover[y as usize * w + x as usize] = (c.clamp(0.0, 1.0) * 255.0).round() as u8);
        let from = self.atlas.add(w, h, |x, y| [255, 255, 255, cover[y * w + x]]);
        Glyph { from, at: [bounds.min.x, bounds.min.y], size: [w as f32, h as f32], advance }
    }

    pub fn picture(&mut self, w: usize, h: usize, pixel: impl Fn(usize, usize) -> Colour) -> PictureId {
        self.atlas.picture(w, h, pixel)
    }
}

/// The first lit column of a letter and the one after its last.
fn ends(rows: &[u8; 16]) -> (u32, u32) {
    let lit = rows.iter().fold(0, |all, r| all | r);
    if lit == 0 { (0, 0) } else { (lit.leading_zeros(), 8 - lit.trailing_zeros()) }
}
