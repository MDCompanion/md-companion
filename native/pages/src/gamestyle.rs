// SPDX-License-Identifier: GPL-3.0-only
//! A game's own look, read from the running console: the font of its windows, their frame and their colours.

use crate::console::{colour, tile, Console};
use crate::keep::Kept;
use mdengine::vdp::Vdp;
use mdui::{Colour, Look};
use std::collections::HashMap;

/// Where a game keeps its look.
pub struct StyleFacts {
    /// The tile of code 0, which is not read; the tile of code 1 is the next.
    pub font_tile: usize,
    pub last_code: usize,
    /// For a font two tiles high, how many tiles further the lower half is.
    pub lower_tile: Option<usize>,
    /// The character of a code; none for a code that is not used.
    pub letter: fn(usize) -> Option<char>,
    /// Colour indices in the window's palette line: the text, the background, others that belong to a glyph, and those
    /// of its shadow.
    pub text: u8,
    pub back: u8,
    pub edges: &'static [u8],
    pub shadows: &'static [u8],
    /// The nine nametable entries of the frame, row by row, if they are always the same. Otherwise the frame is that of
    /// any window whose corners are one tile mirrored.
    pub frame: Option<[u16; 9]>,
    /// The palette line, when the frame need not be on the screen.
    pub frame_line: Option<usize>,
    /// The colour index that fills the frame, for pages that stand on another than the window's own (`back`).
    pub fill: Option<u8>,
    /// Other colours: name, palette line and index.
    pub accents: &'static [(&'static str, usize, usize)],
    /// The palette lines that must not change while the look is read; empty for all four.
    pub still_lines: &'static [usize],
    /// The font has capitals only: they stand for the small letters too.
    pub capitals: bool,
    /// Characters the font has no tile for, each with the character whose tile the game uses in its place.
    pub stand_ins: &'static [(char, char)],
    /// The game's own check of a look before it is used.
    pub accept: fn(&Look) -> bool,
}

impl StyleFacts {
    /// Facts with only the font's place, to be completed.
    pub const fn new(font_tile: usize, last_code: usize, letter: fn(usize) -> Option<char>) -> StyleFacts {
        StyleFacts {
            font_tile,
            last_code,
            lower_tile: None,
            letter,
            text: 15,
            back: 14,
            edges: &[],
            shadows: &[],
            frame: None,
            frame_line: None,
            fill: None,
            accents: &[],
            still_lines: &[],
            capitals: false,
            stand_ins: &[],
            accept: |_| true,
        }
    }
}

/// Frames from one look at the console to the next.
const EVERY: u64 = 30;

/// Reads the look every half second and keeps the last one.
#[derive(Default)]
pub struct StyleWatch {
    colours: Vec<u16>,
    look: Option<Look>,
}

impl StyleWatch {
    pub fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    /// A look kept from an earlier run, until the game shows its own.
    pub fn start_with(&mut self, look: Look) {
        self.look.get_or_insert(look);
    }

    pub fn after_frame(&mut self, facts: &StyleFacts, c: &Console) {
        if c.frame % EVERY != 0 {
            return;
        }
        // The colours change while the picture fades in or out.
        let lines = if facts.still_lines.is_empty() { &[0, 1, 2, 3] } else { facts.still_lines };
        let colours: Vec<u16> = lines.iter().flat_map(|&l| &c.vdp.cram[l * 16..][..16]).copied().collect();
        let still = colours == self.colours;
        self.colours = colours;
        if still {
            if let Some(look) = read(facts, c.vdp).filter(|l| readable(l) && (facts.accept)(l)) {
                self.look = Some(look);
            }
        }
    }
}

/// For a cartridge whose frame is only seen in play: puts the frame of the last time, with the colours it was read with,
/// on this cartridge's own letters. Only for a look that the cartridge itself gave, never for another copy.
pub fn recall_frame(look: &mut Look, kept: &Kept) {
    let Some(last) = kept.get("look").and_then(Look::read) else { return };
    if readable(&last) && last.frame.iter().any(|&n| n != 0) {
        (look.text, look.back, look.palette, look.frame) = (last.text, last.back, last.palette, last.frame);
    }
}

/// VRAM, CRAM and VDP registers, or a stand-in that a game's own reader made because the font is not in VRAM as `read`
/// wants it: a font in the cartridge, or one in two places.
pub struct Source<'a> {
    pub vram: &'a [u8],
    pub cram: &'a [u16; 64],
    pub reg: &'a [u8],
}

/// The look from an uncompressed font in the cartridge, with the tile of code 0 at `font` and the palette line at `line`;
/// `facts.frame_line` says which of the four lines that is.
pub fn from_rom(facts: &StyleFacts, rom: &[u8], font: usize, line: usize) -> Option<Look> {
    let tiles = rom.get(font..)?.get(..(facts.last_code + 1) * 32)?;
    let mut vram = vec![0; 0x10000];
    vram.get_mut(facts.font_tile * 32..)?.get_mut(..tiles.len())?.copy_from_slice(tiles);
    let mut cram = [0; 64];
    let own = &mut cram[facts.frame_line? % 4 * 16..][..16];
    for (to, two) in own.iter_mut().zip(rom.get(line..)?.get(..32)?.chunks(2)) {
        *to = u16::from_be_bytes([two[0], two[1]]);
    }
    let look = read_from(facts, &Source { vram: &vram, cram: &cram, reg: &[0; 24] })?;
    (readable(&look) && (facts.accept)(&look)).then_some(look)
}

/// Text must have the contrast with its background that the WCAG ask for.
fn readable(look: &Look) -> bool {
    mdui::contrast(look.text, look.back) >= 4.5
}

/// The look as the console has it now; none when a part of it is missing.
pub fn read(facts: &StyleFacts, vdp: &Vdp) -> Option<Look> {
    read_from(facts, &Source { vram: &vdp.vram[..], cram: &vdp.cram, reg: &vdp.reg[..] })
}

pub fn read_from(facts: &StyleFacts, vdp: &Source) -> Option<Look> {
    let (nine, line) = match (facts.frame, facts.frame_line) {
        (Some(nine), Some(line)) => (nine, line & 3),
        (Some(nine), None) => named_frame(vdp, &nine)?,
        _ => any_frame(vdp)?,
    };
    let lit = |c: u8| c == facts.text || facts.edges.contains(&c);
    let known = |c: u8| lit(c) || c == facts.back || facts.shadows.contains(&c);
    let mut letters = Vec::new();
    for code in 1..=facts.last_code {
        let Some(letter) = (facts.letter)(code) else { continue };
        let mut rows = [0u8; 16];
        let halves = [Some(0), facts.lower_tile].into_iter().flatten();
        for (half, further) in halves.enumerate() {
            let pixels = tile(vdp.vram, ((facts.font_tile + code + further) & 0x7ff) as u16);
            if letter.is_ascii_alphanumeric() && !pixels.iter().all(|&c| known(c)) {
                return None;
            }
            for (i, _) in pixels.iter().enumerate().filter(|d| lit(*d.1)) {
                rows[half * 8 + i / 8] |= 0x80 >> (i % 8);
            }
        }
        if letter.is_ascii_alphanumeric() && rows == [0; 16] {
            return None;
        }
        letters.push((letter, rows));
        if facts.capitals && letter.is_ascii_uppercase() {
            letters.push((letter.to_ascii_lowercase(), rows));
        }
        letters.extend(facts.stand_ins.iter().filter(|stand_in| stand_in.1 == letter).map(|stand_in| (stand_in.0, rows)));
    }
    let line = &vdp.cram[line * 16..][..16];
    let clear = |i: usize| i == 0 || facts.fill.is_some_and(|fill| usize::from(fill) == i);
    let palette = std::array::from_fn(|i| if clear(i) { [0; 4] } else { colour(line[i]) });
    let tiles = nine.map(|entry| tile(vdp.vram, entry));
    let frame = (0..24 * 24).map(|i| tiles[i / 24 / 8 * 3 + i % 24 / 8][i / 24 % 8 * 8 + i % 8]).collect();
    let accents = facts.accents.iter().map(|&(name, line, n)| (name.to_string(), colour(vdp.cram[line * 16 + n]))).collect();
    Some(Look {
        text: colour(line[usize::from(facts.text)]),
        back: colour(line[usize::from(facts.back)]),
        palette,
        frame,
        accents,
        letters,
        wide: Vec::new(),
        tall: facts.lower_tile.is_some(),
        slant: [0; 8],
    })
}

/// A nametable: its address in VRAM, and its size in cells.
struct Plane<'a> {
    vram: &'a [u8],
    at: usize,
    wide: usize,
    high: usize,
}

impl Plane<'_> {
    fn entry(&self, x: usize, y: usize) -> u16 {
        let at = self.at + 2 * (y * self.wide + x);
        u16::from_be_bytes([self.vram[at & 0xffff], self.vram[(at + 1) & 0xffff]])
    }
}

/// Plane A, plane B when asked for, and the window where there is one.
fn planes<'a>(vdp: &Source<'a>, back: bool) -> Vec<Plane<'a>> {
    let r = |n: usize| usize::from(vdp.reg[n]);
    let side = |bits: usize| [32, 64, 32, 128][bits & 3];
    let (wide, high) = (side(r(16)), side(r(16) >> 4));
    let plane = |at, wide, high| Plane { vram: vdp.vram, at, wide, high };
    let mut all = vec![plane((r(2) & 0x38) << 10, wide, high)];
    if back {
        all.push(plane((r(4) & 7) << 13, wide, high));
    }
    if r(17) & 0x1f != 0 || r(18) & 0x1f != 0 {
        all.push(plane((r(3) & 0x3e) << 10, if r(12) & 0x81 != 0 { 64 } else { 32 }, 32));
    }
    all
}

/// The entry that makes up more than half of an edge.
fn usual(edge: impl Iterator<Item = u16>) -> Option<u16> {
    let all: Vec<u16> = edge.collect();
    all.iter().copied().find(|e| all.iter().filter(|x| *x == e).count() * 2 > all.len())
}

/// The first window whose four corners are one tile mirrored, with a plain middle.
fn any_frame(vdp: &Source) -> Option<([u16; 9], usize)> {
    for plane in planes(vdp, false) {
        for (x, y) in (0..plane.high - 2).flat_map(|y| (0..plane.wide - 2).map(move |x| (x, y))) {
            let corner = plane.entry(x, y);
            if corner & 0x7ff == 0 || corner & 0x1800 != 0 {
                continue;
            }
            let same = |x: usize, y: usize, flips: u16| plane.entry(x, y) & 0x1fff == corner & 0x7ff | flips;
            let Some(right) = (x + 2..plane.wide).find(|&x| same(x, y, 0x800)) else { continue };
            let Some(low) = (y + 2..plane.high).find(|&y| same(x, y, 0x1000)) else { continue };
            if !same(right, low, 0x1800) {
                continue;
            }
            // The most frequent plain tile; of equals the one met first.
            let mut counts: HashMap<u16, (usize, usize)> = HashMap::new();
            for (n, (x, y)) in (y + 1..low).flat_map(|y| (x + 1..right).map(move |x| (x, y))).enumerate() {
                counts.entry(plane.entry(x, y)).or_insert((0, usize::MAX - n)).0 += 1;
            }
            let plain = |e: &u16| tile(vdp.vram, *e).windows(2).all(|two| two[0] == two[1]);
            let Some((&middle, _)) = counts.iter().filter(|(e, _)| plain(e)).max_by_key(|(_, n)| **n) else { continue };
            // A window that lies over this one, or its title, may cover a part of an edge.
            let across = |y: usize| usual((x + 1..right).map(|x| plane.entry(x, y)));
            let down = |x: usize| usual((y + 1..low).map(|y| plane.entry(x, y)));
            let (Some(top), Some(bottom), Some(first), Some(last)) = (across(y), across(low), down(x), down(right)) else { continue };
            let at = |x: usize, y: usize| plane.entry(x, y);
            let nine = [corner, top, at(right, y), first, middle, last, at(x, low), bottom, at(right, low)];
            return Some((nine, usize::from(corner >> 13 & 3)));
        }
    }
    None
}

/// A window with a frame of these tiles.
fn named_frame(vdp: &Source, nine: &[u16; 9]) -> Option<([u16; 9], usize)> {
    let want = nine.map(|e| e & 0x7ff);
    for plane in planes(vdp, true) {
        let tile = |x: usize, y: usize| plane.entry(x, y) & 0x7ff;
        for (x, y) in (0..plane.high - 2).flat_map(|y| (0..plane.wide - 2).map(move |x| (x, y))) {
            if tile(x, y) != want[0] || tile(x + 1, y) != want[1] || tile(x, y + 1) != want[3] {
                continue;
            }
            let Some(right) = (x + 1..plane.wide).find(|&x| tile(x, y) != want[1]) else { continue };
            let Some(low) = (y + 1..plane.high).find(|&y| tile(x, y) != want[3]) else { continue };
            if tile(right, y) == want[2] && tile(x, low) == want[6] && tile(right, low) == want[8] {
                return Some((*nine, usize::from(plane.entry(x, y) >> 13 & 3)));
            }
        }
    }
    None
}

/// The look as text, in the form that `Look::read` reads.
pub fn write(look: &Look) -> String {
    let shade = |c: Colour| if c[3] == 0 { "-".into() } else { format!("#{:02x}{:02x}{:02x}", c[0], c[1], c[2]) };
    let hex = |bytes: &[u8]| bytes.iter().map(|b| format!("{b:02x}")).collect::<String>();
    let palette: Vec<String> = look.palette.iter().map(|&c| shade(c)).collect();
    let mut out = format!("text {}\nback {}\npalette {}\nframe {}\n", shade(look.text), shade(look.back), palette.join(" "), hex(&look.frame));
    for (name, c) in &look.accents {
        out += &format!("accent {name} {}\n", shade(*c));
    }
    if look.slant != [0; 8] {
        out += &format!("slant {}\n", hex(&look.slant));
    }
    for (letter, rows) in &look.letters {
        out += &format!("letter {} {}\n", *letter as u32, hex(&rows[..if look.tall { 16 } else { 8 }]));
    }
    for (letter, rows, advance) in &look.wide {
        let bits: String = rows.iter().map(|row| format!("{row:04x}")).collect();
        out += &format!("wide {} {advance} {bits}\n", *letter as u32);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_kept_frame_comes_back_on_the_cartridges_letters() {
        let cartridge = Look {
            text: [255; 4], back: [0, 0, 0, 255], palette: [[0; 4]; 16], frame: vec![0; 24 * 24], accents: Vec::new(),
            letters: vec![('A', [0x18; 16])], wide: Vec::new(), tall: false, slant: [0; 8],
        };
        let (mut kept, mut look) = (Kept::default(), cartridge.clone());
        // A kept look without a frame changes nothing.
        let mut last = cartridge.clone();
        (last.text, last.letters) = ([238, 238, 0, 255], Vec::new());
        kept.set("look", &write(&last));
        recall_frame(&mut look, &kept);
        assert_eq!(look, cartridge);
        (last.frame[0], last.palette[1]) = (1, [0, 238, 0, 255]);
        kept.set("look", &write(&last));
        recall_frame(&mut look, &kept);
        assert_eq!((look.text, look.palette, &look.frame), (last.text, last.palette, &last.frame));
        assert_eq!(look.letters, cartridge.letters);
    }
}
