// SPDX-License-Identifier: GPL-3.0-only
//! Paragraphs: line breaking of text whose parts may have a style or an action of their own.

use crate::letters::{GlyphCache, PictureId};
use crate::style::{Computed, LineHeight};
use std::borrow::Cow;
use std::ops::Range;
use taffy::{AvailableSpace, Size};

/// A stretch of a paragraph in one style.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Run {
    pub style: u32,
    pub action: u32,
    pub set: u16,
    /// Space above and below the baseline, padding included.
    above: f32,
    below: f32,
    /// The padding in `above` and `below`.
    pub top: f32,
    pub bottom: f32,
}

/// A piece of text that is never broken over two lines.
#[derive(Debug)]
pub(crate) struct Word {
    pub run: u16,
    pub glyphs: Range<u32>,
    /// Set for a picture, with its height.
    pub picture: Option<(PictureId, f32)>,
    /// Left padding of an inline-block piece; `width` includes its padding on both sides.
    pub lead: f32,
    pub width: f32,
    /// The space before it when it is not the first of its line.
    gap: f32,
    /// It stays on the line of the word before it.
    glued: bool,
}

#[derive(Debug, Clone)]
pub(crate) struct Row {
    /// On the last permitted line, all words that are left.
    pub words: Range<usize>,
    pub width: f32,
    pub above: f32,
    pub height: f32,
}

#[derive(Debug, Default)]
pub(crate) struct Paragraph {
    /// Index of each glyph in its set, and its offset from the start of its word.
    pub glyphs: Vec<(u16, f32)>,
    pub words: Vec<Word>,
    pub runs: Vec<Run>,
    /// The least space a line has above and below the baseline.
    strut: (f32, f32),
    wrap: bool,
    /// The most lines, 0 for any number.
    lines: u16,
    widest_word: f32,
    whole: f32,
}

/// Height of the middle of a capital above the baseline.
pub(crate) fn middle(size: f32) -> f32 {
    size * 0.35
}

/// Space above and below the baseline for text of a style.
fn room(style: &Computed, cache: &GlyphCache, set: u16) -> (f32, f32) {
    let letters = cache.letters(set);
    let own = letters.ascent + letters.descent;
    let high = match style.line {
        LineHeight::Normal => own,
        LineHeight::Times(n) => n * style.size,
        LineHeight::Pixels(p) => p,
    };
    let above = letters.ascent + (high - own) / 2.0;
    (above, high - above)
}

impl Paragraph {
    pub fn new(style: &Computed, cache: &mut GlyphCache) -> Self {
        let set = cache.set(style.game_letters, style.bold, style.size);
        Paragraph { strut: room(style, cache, set), wrap: style.wrap, lines: style.lines, ..Paragraph::default() }
    }

    /// Adds text. `space` says whether the text before it ended in a space; returns the same for this text.
    pub fn add(&mut self, text: &str, id: u32, style: &Computed, action: u32, cache: &mut GlyphCache, mut space: bool) -> bool {
        let set = cache.set(style.game_letters, style.bold, style.size);
        let (above, below) = room(style, cache, set);
        let run = self.runs.len() as u16;
        self.runs.push(Run { style: id, action, set, above, below, top: 0.0, bottom: 0.0 });
        let blank = cache.find(set, ' ');
        let blank = cache.glyph(set, blank).advance;
        if self.wrap && !style.wrap {
            // Text that stays together on whatever line it lands.
            let whole = text.trim_matches(' ');
            space |= text.starts_with(' ');
            self.word(whole, run, set, cache, 0.0, blank, space, !space);
            return text.ends_with(' ');
        }
        let limit = style.fit_word.filter(|_| style.game_letters);
        for word in text.split_inclusive([' ', '\n']) {
            let trimmed = word.trim_end_matches([' ', '\n']);
            // A minus sign belongs to the amount. Do not leave it on a line by itself.
            let signed = limit.is_some() && trimmed.starts_with('-');
            for part in trimmed.split_inclusive(|c| c == '-' && !signed) {
                let glued = !space && part.as_ptr() == trimmed.as_ptr();
                let (part, at) = match limit {
                    Some(width) => self.fit_word(part, run, style, cache, width),
                    None => (Cow::Borrowed(part), run),
                };
                self.word(&part, at, self.runs[at as usize].set, cache, 0.0, blank, space, glued);
                space = false;
            }
            space |= trimmed.len() < word.len();
        }
        space
    }

    /// Only the overlong word gets smaller. Keep its baseline and line height, so fitting a name
    /// or a cash figure does not push the last row off the bottom of the strip.
    fn fit_word<'a>(&mut self, text: &'a str, run: u16, style: &Computed, cache: &mut GlyphCache, limit: f32) -> (Cow<'a, str>, u16) {
        let original = self.runs[run as usize];
        let mut set = original.set;
        let em = cache.look.as_ref().map_or(10.0, |look| look.em());
        let mut scale = (style.size / em).floor();
        let word = loop {
            let mut x = 0.0;
            let mut prefix = 0;
            let dot = cache.find(set, '.');
            let dots = 3.0 * cache.glyph(set, dot).advance;
            let fits = text.char_indices().all(|(i, c)| {
                let index = cache.find(set, c);
                let glyph = cache.glyph(set, index);
                let right = x + glyph.at[0] + glyph.size[0];
                x += glyph.advance;
                if right.max(x) + dots <= limit {
                    prefix = i + c.len_utf8();
                }
                right.max(x) <= limit
            });
            if fits {
                break Cow::Borrowed(text);
            }
            if scale <= 2.0 {
                // Never show part of an amount as though it were the whole value.
                if text.contains(|c: char| c.is_ascii_digit()) {
                    break Cow::Borrowed("...");
                }
                break Cow::Owned(format!("{}...", &text[..prefix]));
            }
            scale -= 1.0;
            set = cache.set(true, style.bold, scale * em);
        };
        let mut at = run;
        if set != original.set {
            at = self.runs.len() as u16;
            self.runs.push(Run { set, ..original });
        }
        (word, at)
    }

    /// Adds an inline-block piece. `pad` is its padding: left, right, above and below.
    pub fn add_piece(&mut self, text: &str, id: u32, style: &Computed, action: u32, cache: &mut GlyphCache, space: bool, pad: [f32; 4]) {
        let set = cache.set(style.game_letters, style.bold, style.size);
        let (above, below) = room(style, cache, set);
        let run = self.runs.len() as u16;
        self.runs.push(Run { style: id, action, set, above: above + pad[2], below: below + pad[3], top: pad[2], bottom: pad[3] });
        let blank = cache.find(set, ' ');
        let blank = cache.glyph(set, blank).advance;
        self.word(text, run, set, cache, pad[0], blank, space, !space);
        if let Some(word) = self.words.last_mut() {
            word.width += pad[1];
        }
    }

    /// Adds a picture, centred on the letters around it.
    pub fn add_picture(&mut self, picture: PictureId, [width, height]: [f32; 2], id: u32, style: &Computed, action: u32, cache: &mut GlyphCache, space: bool) {
        let set = cache.set(style.game_letters, style.bold, style.size);
        let middle = middle(style.size);
        let run = self.runs.len() as u16;
        self.runs.push(Run { style: id, action, set, above: height / 2.0 + middle, below: height / 2.0 - middle, top: 0.0, bottom: 0.0 });
        let blank = cache.find(set, ' ');
        let gap = if space { cache.glyph(set, blank).advance } else { 0.0 };
        let at = self.glyphs.len() as u32;
        let glued = !space && !self.words.is_empty();
        self.words.push(Word { run, glyphs: at..at, picture: Some((picture, height)), lead: 0.0, width, gap, glued });
    }

    #[allow(clippy::too_many_arguments)]
    fn word(&mut self, text: &str, run: u16, set: u16, cache: &mut GlyphCache, lead: f32, blank: f32, space: bool, glued: bool) {
        if text.is_empty() {
            return;
        }
        let from = self.glyphs.len() as u32;
        let mut x = lead;
        for letter in text.chars() {
            let index = cache.find(set, letter);
            self.glyphs.push((index, x));
            x += cache.glyph(set, index).advance;
        }
        let glued = glued && !self.words.is_empty();
        let gap = if space { blank } else { 0.0 };
        self.words.push(Word { run, glyphs: from..self.glyphs.len() as u32, picture: None, lead, width: x, gap, glued });
    }

    /// Call once all words are added.
    pub fn finish(&mut self) {
        let mut stuck = 0.0f32;
        self.widest_word = 0.0;
        self.whole = 0.0;
        for (i, word) in self.words.iter().enumerate() {
            stuck = if word.glued { stuck + word.width } else { word.width };
            self.widest_word = self.widest_word.max(stuck);
            self.whole += word.width + if i > 0 { word.gap } else { 0.0 };
        }
    }

    /// True when the words of `other` are exactly where these are, so that no new layout is needed.
    pub fn same_places(&self, other: &Paragraph) -> bool {
        self.words.len() == other.words.len()
            && self.runs.len() == other.runs.len()
            && self.words.iter().zip(&other.words).all(|(a, b)| a.width == b.width && a.gap == b.gap && a.glued == b.glued && a.run == b.run)
    }

    /// The lines in a box of the finished layout.
    pub fn rows(&self, width: f32) -> impl Iterator<Item = Row> + '_ {
        // A box and its padding are rounded to whole pixels: it must not get more lines than were measured for it.
        self.rows_within(width + 2.0)
    }

    fn rows_within(&self, width: f32) -> impl Iterator<Item = Row> + '_ {
        let width = if self.wrap { width } else { f32::INFINITY };
        let mut next = 0;
        let mut count = 0;
        std::iter::from_fn(move || {
            count += 1;
            let width = if count == self.lines { f32::INFINITY } else { width };
            let from = next;
            let first = self.words.get(from)?;
            let run = &self.runs[first.run as usize];
            let mut row = Row { words: from..from, width: first.width, above: self.strut.0.max(run.above), height: 0.0 };
            let mut below = self.strut.1.max(run.below);
            next = from + 1;
            while let Some(word) = self.words.get(next) {
                if !word.glued {
                    // The word and all that are glued to it must fit.
                    let stuck = self.words[next + 1..].iter().take_while(|w| w.glued).map(|w| w.width).sum::<f32>();
                    if row.width + word.gap + word.width + stuck > width {
                        break;
                    }
                }
                let run = &self.runs[word.run as usize];
                row.width += word.gap + word.width;
                row.above = row.above.max(run.above);
                below = below.max(run.below);
                next += 1;
            }
            row.words.end = next;
            row.height = row.above + below;
            Some(row)
        })
    }

    /// The gap before a word on its row.
    pub fn gap(&self, row: &Row, word: usize) -> f32 {
        if word == row.words.start { 0.0 } else { self.words[word].gap }
    }

    pub fn measure(&self, known: Size<Option<f32>>, space: Size<AvailableSpace>) -> Size<f32> {
        let width = known.width.unwrap_or(match space.width {
            AvailableSpace::MinContent if self.wrap => self.widest_word,
            AvailableSpace::Definite(w) if self.wrap => w.min(self.whole).max(self.widest_word),
            _ => self.whole,
        });
        // A little more, for rounding errors.
        let height = || self.rows_within(width + 0.1).map(|r| r.height).sum();
        Size { width: width.ceil(), height: known.height.unwrap_or_else(height) }
    }
}
