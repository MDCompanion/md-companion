// SPDX-License-Identifier: GPL-3.0-only
//! Turns the laid out boxes into the list of shapes, and records the targets and the scrollable areas.

use crate::input::{Area, Input, Target};
use crate::letters::GlyphCache;
use crate::look::clear_scale;
use crate::page::{Drawing, What, NOTHING};
use crate::place::{shown, Places, NO_PARAGRAPH};
use crate::shape::{faded, fill, intersect, Clip, Colour, List, Pen, Shape, ROUND};
use crate::style::{Computed, Sheet, Side};
use crate::text::{middle, Paragraph};
use taffy::prelude::*;

pub(crate) struct Painter<'a> {
    pub places: &'a Places,
    pub sheet: &'a Sheet,
    pub cache: &'a mut GlyphCache,
    /// The text written in drawings, each with the index of the drawing's element.
    pub written: &'a mut Vec<(u32, String)>,
    pub drawings: &'a [Drawing<'a>],
    pub list: &'a mut List,
    pub input: &'a mut Input,
    /// Screen pixels per `px`, for lines that no style describes.
    pub ratio: f32,
}

/// The content area of a box: top left corner and size.
struct Inside {
    at: [f32; 2],
    width: f32,
    height: f32,
}

fn inside(layout: &Layout, at: [f32; 2]) -> Inside {
    let (b, p) = (&layout.border, &layout.padding);
    Inside {
        at: [at[0] + b.left + p.left, at[1] + b.top + p.top],
        width: layout.size.width - b.left - b.right - p.left - p.right,
        height: layout.size.height - b.top - b.bottom - p.top - p.bottom,
    }
}

impl Painter<'_> {
    /// Draws a box and all in it. `from` is the position of its parent. Returns the index of the box after it.
    pub fn draw(&mut self, at: usize, from: [f32; 2], clip: Clip, fade: f32) -> usize {
        let places = self.places;
        let placed = &places.boxes[at];
        let node = &places.nodes()[placed.node as usize];
        let layout = places.layout(at);
        let here = [from[0] + layout.location.x, from[1] + layout.location.y];
        let to = [here[0], here[1], layout.size.width, layout.size.height];
        let style = shown(placed, places.nodes(), self.sheet);
        let fade = fade * style.map_or(1.0, |s| s.opacity);
        if let Some(style) = style {
            self.ground(at, to, style, layout, clip, fade);
            if node.action != NOTHING && !node.spots {
                self.input.targets.push(Target { rect: to, clip, action: node.action, area: self.input.within, grip: node.grip });
            }
        }
        let room = inside(layout, here);
        match node.what {
            What::Picture(id) if !placed.bare => {
                let from = self.cache.atlas.place(id);
                self.put(clip, fade, Shape { from, ..fill([room.at[0], room.at[1], room.width, room.height], [255; 4]) });
            }
            What::Drawing(n) if !placed.bare => {
                let own = self.sheet.style(node.style);
                // A drawing is clipped to its box, because one that can be dragged may reach past it.
                let sides = [room.at[0], room.at[1], room.at[0] + room.width, room.at[1] + room.height];
                self.drawings[n as usize](&mut Pen {
                    list: self.list,
                    cache: self.cache,
                    written: self.written,
                    spots: node.spots.then_some((&mut *self.input, node.action)),
                    node: placed.node,
                    clip: intersect(clip, sides.map(|side| side.round() as i32)),
                    at: room.at,
                    fade,
                    game_letters: own.game_letters,
                    bold: own.bold,
                    width: room.width,
                    height: room.height,
                    size: own.size,
                    colour: own.colour,
                });
            }
            _ => {}
        }
        let (mut clip, mut origin) = (clip, here);
        let outer = self.input.within;
        if let Some(style) = style.filter(|s| s.clips) {
            let (width, height) = self.extent(at, layout);
            let own = [
                here[0] + layout.border.left,
                here[1] + layout.border.top,
                here[0] + layout.size.width - layout.border.right,
                here[1] + layout.size.height - layout.border.bottom,
            ];
            // No clip is needed when all contents fit.
            if width > own[2] - own[0] + 0.5 || height > own[3] - own[1] + 0.5 {
                clip = intersect(clip, own.map(|side| side.round() as i32));
            }
            if style.scrolls {
                let hidden = (height - (own[3] - own[1])).max(0.0).ceil();
                origin[1] -= self.input.enter(Area { rect: own, style: node.style, nth: 0, hidden, at: 0.0 }, style.from_end);
            }
        }
        let mut next = at + 1;
        if placed.paragraph == NO_PARAGRAPH {
            while next < placed.end as usize {
                next = self.draw(next, origin, clip, fade);
            }
        } else {
            let words = &places.paragraphs[placed.paragraph as usize];
            let around = self.sheet.style(self.style_around(at));
            let moved = Inside { at: [room.at[0], room.at[1] + origin[1] - here[1]], ..room };
            self.words(words, moved, around, clip, fade);
        }
        if self.input.within != outer {
            self.bar(style.map_or([255; 4], |s| s.colour), clip);
            self.input.within = outer;
        }
        next
    }

    fn style_around(&self, at: usize) -> u32 {
        // Text between boxes has the style of the element it is in.
        self.places.nodes()[self.places.boxes[at].node as usize].style
    }

    /// Size of a box's contents, measured from the corner of its padding box.
    fn extent(&self, at: usize, layout: &Layout) -> (f32, f32) {
        let placed = &self.places.boxes[at];
        let (b, p) = (&layout.border, &layout.padding);
        if placed.paragraph != NO_PARAGRAPH {
            let room = inside(layout, [0.0; 2]);
            let (w, h) = extent_of(&self.places.paragraphs[placed.paragraph as usize], room.width);
            return (w + p.left + p.right, h + p.top + p.bottom);
        }
        let (mut width, mut height) = (0.0f32, 0.0f32);
        let mut next = at + 1;
        while next < placed.end as usize {
            let one = self.places.layout(next);
            let child = &self.places.boxes[next];
            let (mut w, mut h) = (one.size.width, one.size.height);
            if child.paragraph != NO_PARAGRAPH {
                let room = inside(one, [0.0; 2]);
                let words = extent_of(&self.places.paragraphs[child.paragraph as usize], room.width);
                w = w.max(room.at[0] + words.0);
                h = h.max(room.at[1] + words.1);
            }
            width = width.max(one.location.x + w - b.left);
            height = height.max(one.location.y + h + one.margin.bottom - b.top);
            next = child.end as usize;
        }
        (width, height + p.bottom)
    }

    fn put(&mut self, clip: Clip, fade: f32, shape: Shape) {
        self.list.push(clip, Shape { colour: faded(shape.colour, fade), ..shape });
    }

    /// Background, border and the game's frame.
    fn ground(&mut self, at: usize, to: [f32; 4], style: &Computed, layout: &Layout, clip: Clip, fade: f32) {
        let [x, y, w, h] = to;
        if style.round > 0.0 {
            self.put(clip, fade, Shape { kind: ROUND, round: style.round, ..fill(to, style.back) });
        } else {
            self.put(clip, fade, fill(to, style.back));
        }
        let b = &layout.border;
        if style.round > 0.0 && b.top > 0.0 {
            self.put(clip, fade, Shape { kind: ROUND, round: style.round, thick: b.top, ..fill(to, style.border) });
        } else {
            let middle = h - b.top - b.bottom;
            for side in [
                [x, y, w, b.top],
                [x, y + h - b.bottom, w, b.bottom],
                [x, y + b.top, b.left, middle],
                [x + w - b.right, y + b.top, b.right, middle],
            ] {
                if side[2] > 0.0 && side[3] > 0.0 {
                    self.put(clip, fade, fill(side, style.border));
                }
            }
        }
        if style.frame > 0.0 {
            let mut scale = (style.frame / 8.0).round().max(1.0);
            if let Some(look) = &self.cache.look {
                if self.places.nodes()[self.places.boxes[at].node as usize].action != NOTHING {
                    scale = clear_scale(self.cache.depth, scale, self.letter_gap(at, to));
                }
                if scale == 0.0 {
                    // No room for the frame at any scale: a plain outline instead.
                    let line = look.light();
                    self.put(clip, fade, Shape { kind: ROUND, thick: (2.0 * self.ratio).floor(), ..fill(to, line) });
                    return;
                }
            }
            self.frame(to, scale, clip, fade);
        }
    }

    /// The least space between a button's edge and its letters and pictures, on any of its four sides.
    fn letter_gap(&self, at: usize, to: [f32; 4]) -> f32 {
        let boxes = &self.places.boxes;
        let mut gap = f32::INFINITY;
        // The enclosing boxes, each with the end of its subtree and its top left corner.
        let mut open: Vec<(usize, [f32; 2])> = vec![(boxes[at].end as usize, [0.0; 2])];
        for i in at..boxes[at].end as usize {
            while open.last().is_some_and(|o| o.0 <= i) {
                open.pop();
            }
            let layout = self.places.layout(i);
            let from = open.last().map_or([0.0; 2], |o| o.1);
            let corner = if i == at { [0.0; 2] } else { [from[0] + layout.location.x, from[1] + layout.location.y] };
            open.push((boxes[i].end as usize, corner));
            let room = inside(layout, corner);
            let placed = &boxes[i];
            if matches!(self.places.nodes()[placed.node as usize].what, What::Picture(_)) && !placed.bare && room.width > 0.0 && room.height > 0.0 {
                let [x, y] = room.at;
                gap = gap.min(x).min(y).min(to[2] - x - room.width).min(to[3] - y - room.height);
            }
            if placed.paragraph == NO_PARAGRAPH {
                continue;
            }
            let mut y = room.at[1];
            let side = self.sheet.style(self.style_around(i)).side;
            let words = &self.places.paragraphs[placed.paragraph as usize];
            for row in words.rows(room.width) {
                let base = y + row.above;
                y += row.height;
                if base < 0.0 || base > to[3] {
                    continue;
                }
                let spare = room.width - row.width;
                let mut x = room.at[0]
                    + match side {
                        Side::Start => 0.0,
                        Side::Middle => (spare / 2.0).max(0.0),
                        Side::End => spare,
                    };
                // Where the ink of the row begins and ends, placed as `words` places it.
                let (mut first, mut last) = (f32::INFINITY, f32::NEG_INFINITY);
                for w in row.words.clone() {
                    let word = &words.words[w];
                    let run = &words.runs[word.run as usize];
                    x += words.gap(&row, w);
                    let left = x.round();
                    if let Some((_, high)) = word.picture {
                        let top = base - middle(self.sheet.style(run.style).size) - high / 2.0;
                        gap = gap.min(top).min(to[3] - top - high);
                        (first, last) = (first.min(left), last.max(left + word.width));
                    }
                    for &(index, offset) in &words.glyphs[word.glyphs.start as usize..word.glyphs.end as usize] {
                        let glyph = self.cache.glyph(run.set, index);
                        if glyph.size[0] > 0.0 {
                            let ink = (left + offset).round() + glyph.at[0];
                            (first, last) = (first.min(ink), last.max(ink + glyph.size[0]));
                        }
                    }
                    x += word.width;
                }
                // A row without ink keeps no frame away.
                if first > last {
                    continue;
                }
                let size = self.sheet.style(words.runs[words.words[row.words.start].run as usize].style).size;
                // Letters have one blank pixel of ten above them and one below.
                gap = gap.min(base - size * 0.7).min(to[3] - base - size * 0.1);
                // Words too wide for their box are cut or spill over: the sides then count as the box's padding.
                gap = gap.min(first.max(room.at[0])).min(to[2] - last.min(room.at[0] + room.width));
            }
        }
        gap.max(0.0)
    }

    /// The nine tiles of the game's window frame.
    fn frame(&mut self, to: [f32; 4], scale: f32, clip: Clip, fade: f32) {
        let Some(look) = &self.cache.look else { return };
        let mut put = |shape: Shape| self.list.push(clip, Shape { colour: faded(shape.colour, fade), ..shape });
        let [x, y, w, h] = to;
        let edge = (8.0 * scale).min(w / 2.0).min(h / 2.0);
        let [left, top, ..] = self.cache.frame;
        let columns = [(x, edge), (x + edge, w - 2.0 * edge), (x + w - edge, edge)];
        let rows = [(y, edge), (y + edge, h - 2.0 * edge), (y + h - edge, edge)];
        for (r, (y, h)) in rows.into_iter().enumerate() {
            for (c, (x, w)) in columns.into_iter().enumerate() {
                if w <= 0.0 || h <= 0.0 {
                    continue;
                }
                // A tile that is the same along the direction it fills is stretched; any other is repeated in whole tiles.
                let (cx, cy) = (c * 8, r * 8);
                let along = c == 1 && (0..64).any(|i| look.at(cx + i % 8, cy + i / 8) != look.at(cx, cy + i / 8));
                let down = r == 1 && (0..64).any(|i| look.at(cx + i % 8, cy + i / 8) != look.at(cx + i % 8, cy));
                let across = if along { (w / edge).round().max(1.0) } else { 1.0 };
                let deep = if down { (h / edge).round().max(1.0) } else { 1.0 };
                let from = [left + cx as u16, top + cy as u16, 8, 8];
                let plain = (1..64).all(|i| look.at(cx + i % 8, cy + i / 8) == look.at(cx, cy));
                if plain {
                    put(fill([x, y, w, h], look.at(cx, cy)));
                    continue;
                }
                for i in 0..across as usize {
                    for j in 0..deep as usize {
                        let (x0, x1) = ((i as f32 * w / across).round(), ((i + 1) as f32 * w / across).round());
                        let (y0, y1) = ((j as f32 * h / deep).round(), ((j + 1) as f32 * h / deep).round());
                        put(Shape { from, ..fill([x + x0, y + y0, x1 - x0, y1 - y0], [255; 4]) });
                    }
                }
            }
        }
    }

    fn words(&mut self, paragraph: &Paragraph, room: Inside, around: &Computed, clip: Clip, fade: f32) {
        let mut y = room.at[1];
        for row in paragraph.rows(room.width) {
            let spare = room.width - row.width;
            // On a line too long for its box, the right edge that leaves room for the ellipsis.
            let mut end = f32::INFINITY;
            let mut ellipsis = None;
            if around.ellipsis && spare < -0.6 {
                let set = self.cache.set(around.game_letters, around.bold, around.size);
                let dot = self.cache.find(set, '.');
                let wide = self.cache.glyph(set, dot).advance;
                end = room.at[0] + room.width - 3.0 * wide;
                ellipsis = Some((set, dot, wide));
            }
            let mut last = room.at[0];
            let mut x = room.at[0]
                + match around.side {
                    Side::Start => 0.0,
                    Side::Middle => (spare / 2.0).max(0.0),
                    Side::End => spare,
                }
                .max(if ellipsis.is_some() { 0.0 } else { f32::NEG_INFINITY });
            let base = (y + row.above).round();
            let on_show = y + row.height > clip[1] as f32 && y < clip[3] as f32;
            y += row.height;
            for w in row.words.clone() {
                let word = &paragraph.words[w];
                let run = &paragraph.runs[word.run as usize];
                x += paragraph.gap(&row, w);
                if x >= end {
                    break;
                }
                let style = self.sheet.style(run.style);
                if run.action != NOTHING {
                    let rect = [x, base - row.above, word.width, row.height];
                    self.input.targets.push(Target { rect, clip, action: run.action, area: self.input.within, grip: false });
                }
                if on_show {
                    let letters = self.cache.letters(run.set);
                    let colour = faded(style.colour, fade);
                    // Only an inline-block piece draws a background here; any other element's is drawn with its box.
                    if run.top + run.bottom + word.lead > 0.0 && style.back[3] > 0 {
                        let top = base - letters.ascent - run.top;
                        let high = letters.ascent + letters.descent + run.top + run.bottom;
                        self.list.push(clip, fill([x, top, word.width, high], faded(style.back, fade)));
                    }
                    let left = x.round();
                    if let Some((picture, high)) = word.picture {
                        let from = self.cache.atlas.place(picture);
                        let top = (base - middle(style.size) - high / 2.0).round();
                        self.list.push(clip, Shape { from, ..fill([left, top, word.width, high], faded([255; 4], fade)) });
                        last = x + word.width;
                    }
                    for &(index, at) in &paragraph.glyphs[word.glyphs.start as usize..word.glyphs.end as usize] {
                        let glyph = self.cache.glyph(run.set, index);
                        if left + at + glyph.advance > end {
                            break;
                        }
                        last = left + at + glyph.advance;
                        if glyph.size[0] > 0.0 {
                            let to = [(left + at).round() + glyph.at[0], base + glyph.at[1], glyph.size[0], glyph.size[1]];
                            self.list.push(clip, Shape { from: glyph.from, ..fill(to, colour) });
                        }
                    }
                    if style.dotted {
                        self.underline([x + word.lead, base], word.width - 2.0 * word.lead, style.size, colour, clip);
                    }
                }
                x += word.width;
            }
            if let (Some((set, dot, wide)), true) = (ellipsis, on_show) {
                let (glyph, colour) = (self.cache.glyph(set, dot), faded(around.colour, fade));
                for i in 0..3 {
                    let to = [(last + i as f32 * wide).round() + glyph.at[0], base + glyph.at[1], glyph.size[0], glyph.size[1]];
                    self.list.push(clip, Shape { from: glyph.from, ..fill(to, colour) });
                }
            }
        }
    }

    /// The dotted underline of a word.
    fn underline(&mut self, [x, base]: [f32; 2], width: f32, size: f32, colour: Colour, clip: Clip) {
        let dot = (size / 10.0).floor().max(1.0);
        let [left, top, most, _] = self.cache.dots;
        let count = ((width / dot).floor() as u16).min(most);
        let from = [left, top, count, 1];
        self.list.push(clip, Shape { from, ..fill([x.round(), base + dot, count as f32 * dot, dot], colour) });
    }

    /// The scroll bar at a list's right edge.
    fn bar(&mut self, colour: Colour, clip: Clip) {
        let Some(area) = self.input.within.and_then(|n| self.input.areas.get(n)) else { return };
        if area.hidden <= 0.0 {
            return;
        }
        let [_, top, right, bottom] = area.rect;
        let high = bottom - top;
        let long = (high * high / (high + area.hidden)).max(high / 12.0);
        let wide = (2.0 * self.ratio).round();
        let y = top + (high - long) * area.at / area.hidden;
        self.list.push(clip, fill([right - wide, y.round(), wide, long.round()], faded(colour, 0.5)));
    }
}

fn extent_of(words: &Paragraph, width: f32) -> (f32, f32) {
    words.rows(width).fold((0.0, 0.0), |(w, h), row| (f32::max(w, row.width), h + row.height))
}
