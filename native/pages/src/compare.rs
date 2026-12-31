// SPDX-License-Identifier: GPL-3.0-only
//! What an item would change, before it is bought or equipped: a table of the values now and after, better ones green,
//! worse ones red, drawn as large as the room allows.

use mdui::{readable, Colour, Pen};

/// One figure now and after. `now` is empty where only the figure after is known.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Cell {
    pub now: String,
    pub after: String,
    /// Better above 0, worse below, the same at 0.
    pub dir: i32,
    /// No arrow behind it.
    pub plain: bool,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Row {
    pub label: String,
    /// A smaller line under the label.
    pub what: String,
    pub cells: Vec<Cell>,
    /// The row the game points at.
    pub on: bool,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Table {
    pub title: String,
    pub sub: String,
    pub price: String,
    pub purse: String,
    /// The money is not enough.
    pub short: bool,
    /// Several figures a row, each under its own head. Otherwise there is one, with two heads: now and after.
    pub many: bool,
    pub heads: Vec<String>,
    pub rows: Vec<Row>,
    pub verdict: String,
    /// As `Cell::dir`, for the verdict.
    pub tone: i32,
    /// The last ones are left out when room is short.
    pub notes: Vec<String>,
}
say::fields!(Cell { now, after, dir, plain });
say::fields!(Row { label, what, cells, on });
say::fields!(Table { title, sub, price, purse, short, many, heads, rows, verdict, tone, notes });

/// Font sizes in whole steps: a font size is ten times this many pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Scales {
    pub small: f32,
    pub body: f32,
    pub head: f32,
}

impl Scales {
    /// For text of `body` and headings of `head` layout units, `unit` pixels each.
    pub fn of(unit: f32, body: f32, head: f32) -> Scales {
        let size = |units: f32| (unit * units / 10.0).floor().max(1.0);
        let body = size(body);
        Scales { small: small_for(body), body, head: body.max(size(head)) }
    }

    /// Starts with larger letters; they still shrink until the table fits.
    pub fn larger(self, by: f32) -> Scales {
        Scales { small: small_for(self.body + by), body: self.body + by, head: self.head + by }
    }
}

/// Small print for rows of this size: one step smaller, but at least 4 where the rows are that large.
fn small_for(body: f32) -> f32 {
    body.min(4f32.max(body - 1.0))
}

pub const GAIN: Colour = [0x8b, 0xe9, 0xa0, 255];
pub const LOSS: Colour = [0xff, 0xaa, 0xa5, 255];

#[derive(Clone, Copy, PartialEq)]
enum Tone {
    Text,
    Dim,
    Good,
    Bad,
    /// As `Bad`, on the band of the head.
    Owing,
    Line,
    Band,
}

fn tone_of(dir: i32) -> Tone {
    match dir {
        1.. => Tone::Good,
        0 => Tone::Text,
        _ => Tone::Bad,
    }
}

/// Arrows of 7 by 7 pixels, the highest bit on the left.
const UP: [u8; 7] = [0, 0x10, 0x38, 0x7c, 0xfe, 0, 0];
const DOWN: [u8; 7] = [0, 0xfe, 0x7c, 0x38, 0x10, 0, 0];
const TO: [u8; 7] = [0, 0x10, 0x18, 0xfc, 0x18, 0x10, 0];
/// The width of an arrow as a share of the font size.
const MARK: f32 = 0.7;

enum Op {
    Text { x: f32, y: f32, px: f32, tone: Tone, text: String },
    Rect { x: f32, y: f32, w: f32, h: f32, tone: Tone },
    Mark { x: f32, y: f32, px: f32, tone: Tone, mark: [u8; 7] },
}

type Measure<'a> = &'a mut dyn FnMut(&str, f32) -> f32;

pub fn wrap(text: &str, px: f32, width: f32, measure: Measure) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    for word in text.split(' ') {
        if let Some(last) = lines.last_mut() {
            let longer = format!("{last} {word}");
            if measure(&longer, px) <= width {
                *last = longer;
                continue;
            }
        }
        lines.push(word.to_string());
    }
    lines
}

/// The table laid out, and its extent.
struct Placed {
    ops: Vec<Op>,
    widest: f32,
    height: f32,
}

impl Placed {
    fn text(&mut self, words: &str, x: f32, y: f32, px: f32, tone: Tone, measure: Measure) -> f32 {
        if !words.is_empty() {
            self.ops.push(Op::Text { x: x.round(), y: y.round(), px, tone, text: words.to_string() });
        }
        let end = x + measure(words, px);
        self.widest = self.widest.max(end);
        end
    }

    fn mark(&mut self, mark: [u8; 7], x: f32, y: f32, px: f32, tone: Tone) {
        self.ops.push(Op::Mark { x: x.round(), y: y.round(), px, tone, mark });
    }
}

type Words<'a> = (&'a str, f32, Tone);

fn place(v: &Table, width: f32, s: Scales, notes: usize, narrow: bool, stretch: f32, measure: Measure) -> Placed {
    let mut out = Placed { ops: Vec::new(), widest: 0.0, height: 0.0 };
    let [small, body, head] = [s.small, s.body, s.head].map(|k| k * 10.0);
    let pad = body * 0.5;
    // Words at the left and at the right end of a line, or under each other where they do not fit.
    let ends = |out: &mut Placed, left: Words, right: Words, y: f32, measure: Measure| -> f32 {
        let w = measure(right.0, right.1);
        let tall = left.1.max(right.1);
        let left_end = pad + measure(left.0, left.1);
        let beside = !right.0.is_empty();
        if if beside { left_end + body + w + pad <= width } else { left_end + pad <= width } {
            out.text(left.0, pad, y + (tall - left.1) * 0.7, left.1, left.2, measure);
            if beside {
                out.text(right.0, width - pad - w, y + (tall - right.1) * 0.7, right.1, right.2, measure);
            }
            return tall * 1.15;
        }
        let lines = wrap(left.0, left.1, width - 2.0 * pad, measure);
        for (i, line) in lines.iter().enumerate() {
            out.text(line, pad, y + i as f32 * left.1 * 1.15, left.1, left.2, measure);
        }
        let under = lines.len() as f32 * left.1;
        if beside {
            out.text(right.0, pad, y + under * 1.15, right.1, right.2, measure);
        }
        (under + if beside { right.1 } else { 0.0 }) * 1.15
    };

    out.ops.push(Op::Rect { x: 0.0, y: 0.0, w: width, h: 0.0, tone: Tone::Band });
    let mut y = body * 0.3;
    y += ends(&mut out, (&v.title, head, Tone::Text), (&v.price, head, Tone::Text), y, measure);
    let purse = (&*v.purse, if v.short { body } else { small }, if v.short { Tone::Owing } else { Tone::Dim });
    y += ends(&mut out, (&v.sub, small, Tone::Dim), purse, y, measure);
    y += body * 0.2;
    if let Op::Rect { h, .. } = &mut out.ops[0] {
        *h = y.round();
    }
    y += body * 0.3;

    let line = (s.body / 2.0).round().max(1.0);
    if !v.rows.is_empty() {
        y = rows(&mut out, v, width, [small, body, pad, line], narrow, stretch, y, measure);
        out.ops.push(Op::Rect { x: 0.0, y: y.round(), w: width, h: line, tone: Tone::Line });
        y += body * 0.4;
    }

    let (bar, from) = (out.ops.len(), y);
    let tone = if v.tone == 0 { Tone::Dim } else { tone_of(v.tone) };
    out.ops.push(Op::Rect { x: 0.0, y: y.round(), w: (body * 0.2).round().max(2.0), h: 0.0, tone });
    y += body * 0.1;
    for line in wrap(&v.verdict, head, width - 2.0 * pad, measure) {
        out.text(&line, pad, y, head, if v.tone < 0 { Tone::Bad } else { Tone::Text }, measure);
        y += head * 1.1;
    }
    for note in &v.notes[..notes] {
        y += small * 0.15;
        for line in wrap(note, small, width - 2.0 * pad, measure) {
            out.text(&line, pad, y, small, Tone::Dim, measure);
            y += small * 1.15;
        }
    }
    if let Op::Rect { h, .. } = &mut out.ops[bar] {
        *h = (y - from).round();
    }
    out.height = y;
    out
}

/// The rows with their heads; returns where they end.
#[allow(clippy::too_many_arguments)]
fn rows(out: &mut Placed, v: &Table, width: f32, [small, body, pad, line]: [f32; 4], narrow: bool, stretch: f32, mut y: f32, measure: Measure) -> f32 {
    struct Column {
        now: f32,
        after: f32,
    }
    let most = |all: &mut dyn Iterator<Item = f32>| all.fold(0.0, f32::max);
    let gap = body * 0.6;
    let one = !v.many;
    let mark = MARK * body;
    let label = most(&mut v.rows.iter().map(|r| measure(&r.label, body)));
    let what = most(&mut v.rows.iter().map(|r| measure(&r.what, small)));
    let mut labels = label.max(what);
    let mut columns: Vec<Column> = (0..v.rows[0].cells.len())
        .map(|i| Column {
            now: most(&mut v.rows.iter().map(|r| measure(&r.cells[i].now, body))),
            after: most(&mut v.rows.iter().map(|r| measure(&r.cells[i].after, body))),
        })
        .collect();
    let mut heads: Vec<Vec<String>> = v.heads.iter().map(|h| vec![h.clone()]).collect();
    if one && heads.len() == 2 && !narrow {
        // A head may break into lines where the room is short, but never narrower than its longest word.
        let c = &mut columns[0];
        let full = [measure(&v.heads[0], small), measure(&v.heads[1], small)];
        let mut least = [c.now, c.after];
        for (least, head) in least.iter_mut().zip(&v.heads) {
            *least = most(&mut head.split(' ').map(|word| measure(word, small))).max(*least);
        }
        let rest = width - 2.0 * pad - labels - gap * 2.4 - if c.now > 0.0 { gap * 0.5 + mark + gap } else { 0.0 } - mark;
        let spare = (rest - least[0] - least[1]).max(0.0);
        let want = [0, 1].map(|i| (full[i] - least[i]).max(0.0));
        let first = want[0].min((spare / 2.0).max(spare - want[1]));
        let wides = [least[0] + first, least[1] + want[1].min(spare - first)];
        [c.now, c.after] = wides;
        heads = [0, 1].map(|i| wrap(&v.heads[i], small, wides[i] + 0.5, measure)).into();
    }
    let before = |c: &Column| if c.now > 0.0 { c.now + gap * 0.5 + mark + gap } else { 0.0 };
    let wides: Vec<f32> = columns
        .iter()
        .enumerate()
        .map(|(i, c)| (before(c) + c.after + gap * 0.5 + mark).max(if one { 0.0 } else { measure(&v.heads[i], small) }))
        .collect();
    let figures: f32 = wides.iter().map(|w| gap * 1.4 + w).sum();
    // Where even that is too wide the figures go under the label.
    let over = narrow && pad * 2.0 + labels + figures > width;
    let behind = if over { label + gap } else { 0.0 };
    if over {
        labels = 0.0;
        out.widest = out.widest.max(pad * 2.0 + behind + what);
    }
    let total = labels + figures;
    out.widest = out.widest.max(pad * 2.0 + total);
    let spare = (width - 2.0 * pad - total).max(0.0) / (columns.len() + usize::from(one)) as f32;
    let mut x = pad + labels;
    let starts: Vec<f32> = wides
        .iter()
        .map(|wide| {
            let start = x + gap * 1.4 + if one { spare.min(body * 2.0) } else { spare };
            x = start + wide;
            start
        })
        .collect();
    let after_at: Vec<f32> = columns.iter().zip(&starts).map(|(c, x)| x + before(c) + if one { spare.min(body) } else { 0.0 }).collect();

    if narrow && heads.len() == 2 {
        let end = out.text(&v.heads[0], pad, y, small, Tone::Dim, measure);
        let to = MARK * small;
        let beside = end + small * 0.9 + to + measure(&v.heads[1], small) + pad <= width;
        if !beside {
            y += small * 1.15;
        }
        let x = if beside { end + small * 0.5 } else { pad };
        out.mark(TO, x, y, small, Tone::Dim);
        out.text(&v.heads[1], x + to + small * 0.4, y, small, Tone::Dim, measure);
        y += small * 1.2;
    } else if !heads.is_empty() {
        for (i, lines) in heads.iter().enumerate() {
            let x = if one && i > 0 { after_at[0] } else { starts[i] };
            for (n, line) in lines.iter().enumerate() {
                out.text(line, x, y + n as f32 * small * 1.1, small, Tone::Dim, measure);
            }
        }
        y += small * (0.1 + 1.1 * most(&mut heads.iter().map(|lines| lines.len() as f32)));
    }
    let tall = stretch + if over { body * 2.2 } else { body * 1.3 + if what > 0.0 { small * 1.1 } else { 0.0 } };
    for row in &v.rows {
        out.ops.push(Op::Rect { x: 0.0, y: y.round(), w: width, h: line, tone: Tone::Line });
        if row.on {
            out.ops.push(Op::Rect { x: 0.0, y: y.round(), w: (pad * 0.5).round(), h: tall.round(), tone: Tone::Text });
        }
        let under = if !row.what.is_empty() && !over { small * 1.1 } else { 0.0 };
        let top = y + (tall - body * if over { 2.0 } else { 0.85 } - under) / 2.0;
        out.text(&row.label, pad, top, body, Tone::Text, measure);
        out.text(&row.what, pad + behind, top + if over { (body - small) * 0.7 } else { body * 1.1 }, small, Tone::Dim, measure);
        let middle = if over { top + body * 1.15 } else { y + (tall - body * 0.85) / 2.0 };
        for (i, c) in row.cells.iter().enumerate() {
            if !c.now.is_empty() {
                out.text(&c.now, starts[i], middle, body, if c.dir != 0 { Tone::Text } else { Tone::Dim }, measure);
                out.mark(TO, after_at[i] - gap - mark, middle, body, Tone::Dim);
            }
            let tone = if c.dir == 0 && !c.now.is_empty() { Tone::Dim } else { tone_of(c.dir) };
            let end = out.text(&c.after, after_at[i], middle, body, tone, measure);
            if c.dir != 0 && !c.plain {
                let at = if one { (end + gap).max(starts[i] + wides[i] + spare * 0.5).min(width - pad - mark) } else { end + gap * 0.5 };
                out.mark(if c.dir > 0 { UP } else { DOWN }, at, middle, body, tone);
                out.widest = out.widest.max(at + mark);
            }
        }
        y += tall;
    }
    y
}

/// The table with one figure a row, without those that do not change.
fn stacked(v: &Table) -> Table {
    let each = |r: &Row| -> Vec<Row> {
        let shown = r.cells.iter().zip(&v.heads).filter(|(c, _)| c.dir != 0 || c.now.is_empty());
        shown.map(|(c, head)| Row { what: head.clone(), cells: vec![c.clone()], ..r.clone() }).collect()
    };
    let rows: Vec<Row> = v.rows.iter().flat_map(each).collect();
    let capitals = v.heads.iter().all(|h| *h == h.to_uppercase());
    let heads = if rows.iter().any(|r| !r.cells[0].now.is_empty()) { &["Now", "After"][..] } else { &[] };
    let heads = heads.iter().map(|h| if capitals { h.to_uppercase() } else { h.to_string() }).collect();
    Table { many: false, heads, rows, ..v.clone() }
}

/// Tries smaller and smaller layouts and takes the first that fits.
fn layout(v: &Table, [width, height]: [f32; 2], scales: Scales, measure: Measure) -> Vec<Op> {
    let down = |by: f32| {
        let step = |k: f32| scales.small.max(k - by);
        Scales { small: scales.small, body: step(scales.body), head: step(scales.head) }
    };
    let stack = stacked(v);
    let last = if v.many { &stack } else { v };
    let all = if v.many { vec![(v, false), (last, false), (last, true)] } else { vec![(v, false), (v, true)] };
    let steps = (scales.head - scales.small).max(0.0) as usize;
    let every = v.notes.len();
    // First smaller text, then fewer notes, then text below the size of small print.
    let mut tries = Vec::new();
    for way in &all {
        tries.extend((0..=steps).map(|by| (*way, down(by as f32), every)));
    }
    for way in &all {
        tries.extend((0..every).rev().map(|n| (*way, down(steps as f32), n)));
    }
    for k in (1..scales.small as usize).rev().map(|k| k as f32) {
        for notes in [every, 0] {
            tries.extend(all.iter().map(|way| (*way, Scales { small: k, body: k, head: k }, notes)));
        }
    }
    let count = tries.len();
    for (i, ((way, narrow), s, notes)) in tries.into_iter().enumerate() {
        let got = place(way, width, s, notes, narrow, 0.0, measure);
        if i + 1 < count && (got.height > height || got.widest > width + 0.5) {
            continue;
        }
        let stretch = ((height - got.height) / way.rows.len().max(1) as f32).clamp(0.0, s.body * 6.0);
        return place(way, width, s, notes, narrow, stretch, measure).ops;
    }
    Vec::new()
}

/// Better, worse, and worse on the band of the head, as each reads on what is behind it. Worked out once for a table
/// drawn, not for each word.
fn tones(back: Colour, band: Colour, words: Colour) -> [Colour; 3] {
    [readable(GAIN, back, words), readable(LOSS, back, words), readable(LOSS, band, words)]
}

/// Draws the table as large as it fits the pen's box, in the font of that box. `band` is the background of its head;
/// `small` is the share of the text's colour in small print, usually 0.8.
pub fn draw(v: &Table, scales: Scales, pen: &mut Pen, back: Colour, band: Option<Colour>, small: f32) {
    let ops = layout(v, [pen.width, pen.height], scales, &mut |words, px| pen.width_of(words, px));
    let text = pen.colour;
    let mix = |share: f32| -> Colour {
        let part = |i: usize| (f32::from(text[i]) * share + f32::from(back[i]) * (1.0 - share)).round() as u8;
        [part(0), part(1), part(2), 255]
    };
    let band = band.unwrap_or(mix(0.1));
    let [gain, loss, owing] = tones(back, band, text);
    let shade = |tone| match tone {
        Tone::Text => text,
        Tone::Dim => mix(small),
        Tone::Good => gain,
        Tone::Bad => loss,
        Tone::Owing => owing,
        Tone::Line => mix(0.3),
        Tone::Band => band,
    };
    for op in ops {
        match op {
            Op::Rect { x, y, w, h, tone } => pen.fill(x, y, w, h, shade(tone)),
            Op::Text { x, y, px, tone, text } => {
                pen.text(&text, x, y + px * 0.7, px, shade(tone));
            }
            Op::Mark { x, y, px, tone, mark } => {
                let k = px / 10.0;
                for (row, bits) in mark.into_iter().enumerate().filter(|m| m.1 != 0) {
                    let (from, wide) = (bits.leading_zeros() as f32, bits.count_ones() as f32);
                    pen.fill(x + from * k, y + row as f32 * k, wide * k, k, shade(tone));
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mdui::contrast;

    #[test]
    fn better_and_worse_read_on_a_light_ground_and_stay_on_a_dark_one() {
        let (dark, white, black) = ([0x10, 0x10, 0x20, 255], [255, 255, 255, 255], [0, 0, 0, 255]);
        assert_eq!(tones(dark, dark, white), [GAIN, LOSS, LOSS]);
        let (light, band) = ([0xee, 0xee, 0xdd, 255], [0x55, 0x22, 0x22, 255]);
        let [gain, loss, owing] = tones(light, band, black);
        assert!(contrast(gain, light) >= 4.5 && gain[1] > gain[0] && gain[1] > gain[2]);
        assert!(contrast(loss, light) >= 4.5 && loss[0] > loss[1] && loss[0] > loss[2]);
        assert_eq!(owing, LOSS);
    }
}
