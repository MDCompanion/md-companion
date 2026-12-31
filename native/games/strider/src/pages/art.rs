// SPDX-License-Identifier: GPL-3.0-only
//! The part of the stage as one picture, the pick-ups as the game draws them, and the look of its status bar.

use crate::parts::{art_waits, banks_ready, belongs, figure, place, power_ups, Figure, Gear, Place};
use crate::wideview::{in_play, map_entry, play_layout};
use mdpages::artmap::{brightness, Facts};
use mdpages::console::colour;
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Colour, Look};
use mdpages::unpack::nemesis;
use mdpages::{Bytes, Console, Shelf};
use widescreen::Machine;

#[derive(Default)]
pub struct Land {
    at: Option<Place>,
    /// The banks that held the part's land at best: the game fills them with the next part's before this one ends.
    banks: i32,
    /// A tile with nothing in it, for what is not the part's.
    blank: u16,
}

/// The first tile of 32 empty bytes, or the last one.
fn blank_tile(vram: &[u8]) -> u16 {
    vram.chunks_exact(32).position(|tile| tile.iter().all(|&b| b == 0)).unwrap_or(0x7ff).min(0x7ff) as u16
}

impl Facts for Land {
    fn key(&mut self, c: &Console) -> String {
        let next = place(c.ram);
        let ready = if next.is_some() { banks_ready(c.ram) } else { 0 };
        if self.at != next || ready.count_ones() > self.banks.count_ones() {
            self.banks = ready;
        }
        self.at = next;
        self.at.as_ref().map_or(String::new(), |at| format!("{}/{}", at.key, self.banks))
    }

    fn size(&mut self, _c: &Console) -> Option<[usize; 2]> {
        self.at.as_ref().map(|at| [at.width as usize, at.height as usize])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        play_layout(c.vdp) && self.at.is_some()
    }

    /// On the first roof colours 60 to 62 pulse even while standing still, on the ship of 2-7 two of the third line. The
    /// first two lines follow fades without that flicker.
    fn colours(&self, c: &Console) -> u32 {
        brightness(&c.vdp.cram[..32])
    }

    fn prepare(&mut self, c: &Console) -> bool {
        let shown = in_play(&Machine { rom: c.rom, ram: c.ram, vdp: c.vdp });
        self.blank = blank_tile(&c.vdp.vram[..]);
        shown && !art_waits(c.ram) && banks_ready(c.ram) == self.banks
    }

    /// The front plane alone, one entry for both layers.
    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        let Some(at) = self.at.as_ref().filter(|at| belongs(c.ram, at.left + x * 8, at.top + y * 8, self.banks)) else {
            return self.blank;
        };
        map_entry(c.rom, c.ram, 0, x + (at.left >> 3), y + (at.top >> 3)) as u16
    }
}

/// Frames of play with all art loaded before the pick-ups' pictures are taken.
const CALM: u32 = 60;

/// The pick-ups' pictures, taken once a part.
#[derive(Default)]
pub struct Figures {
    all: Vec<Figure>,
    colours: [u16; 32],
    /// The part they were taken in, and how many times any were.
    part: String,
    serial: u32,
    calm: u32,
}

impl Figures {
    pub fn after_frame(&mut self, c: &Console) {
        let at = place(c.ram).filter(|_| play_layout(c.vdp) && !art_waits(c.ram));
        self.calm = if at.is_some() { self.calm + 1 } else { 0 };
        let Some(at) = at.filter(|at| self.calm > CALM && at.key != self.part) else { return };
        let kinds = power_ups(&Gear::default(), 0).map(|up| up.kind);
        self.all = kinds.into_iter().filter_map(|kind| figure(c.rom, c.ram, &c.vdp.vram[..], kind)).collect();
        self.colours.copy_from_slice(&c.vdp.cram[..32]);
        self.part = at.key;
        self.serial += 1;
    }

    /// Another moment was loaded.
    pub fn reset(&mut self) {
        (self.calm, self.part) = (0, String::new());
    }

    /// A pick-up's picture, once the game has shown its art, and its name on the shelf.
    pub fn get(&self, kind: i32) -> Option<(&Figure, String)> {
        self.all.iter().find(|f| f.kind == kind).map(|f| (f, format!("pick-up {kind} {}", self.serial)))
    }

    pub fn pictures<A: Clone + PartialEq>(&self, shelf: &mut Shelf<A>) {
        for (f, name) in self.all.iter().filter_map(|f| self.get(f.kind)) {
            shelf.add(&name, f.width, f.height, |x, y| match f.dots[y * f.width + x] {
                0 => [0; 4],
                dot => colour(self.colours[dot as usize & 31]),
            });
        }
    }
}

/// The status bar's tiles in play: the digits first.
const BAR_FONT: usize = 0x680;
const BAR_BACK: usize = 0x6ff;
/// What they are. The hero's picture and the health bar are left out.
const BAR: &[u8] = b"0123456789-:TIMEPAUSHRBN     CDF";
/// The same tiles in the cartridge, packed, and the first palette line of play.
const BAR_AT: usize = 0x4e24e;
const LINE_AT: usize = 0x4fd98;
/// Colours of the first palette line: the letters, their drop shadow, and the bar.
const INK: u8 = 12;
const SHADOW: u8 = 10;
const BACK: u8 = 15;

/// Laid out by ASCII less $20, with the empty tile first.
const FONT: usize = 0x100;

/// The letters the game lacks, in the same strokes: seven rows, the leftmost dot in the highest bit.
const DRAWN: [(u8, [u8; 7]); 10] = [
    (b'G', [0x3c, 0x42, 0x40, 0x4e, 0x42, 0x42, 0x3c]),
    (b'J', [0x04, 0x04, 0x04, 0x04, 0x04, 0x44, 0x38]),
    (b'K', [0x44, 0x48, 0x50, 0x60, 0x50, 0x48, 0x44]),
    (b'L', [0x40, 0x40, 0x40, 0x40, 0x40, 0x40, 0x7e]),
    (b'Q', [0x3c, 0x42, 0x42, 0x42, 0x4a, 0x44, 0x3a]),
    (b'V', [0x82, 0x82, 0x82, 0x44, 0x44, 0x28, 0x10]),
    (b'W', [0x82, 0x82, 0x82, 0x92, 0x92, 0xaa, 0x44]),
    (b'X', [0x82, 0x44, 0x28, 0x10, 0x28, 0x44, 0x82]),
    (b'Y', [0x82, 0x44, 0x28, 0x10, 0x10, 0x10, 0x10]),
    (b'Z', [0x7e, 0x04, 0x08, 0x10, 0x20, 0x40, 0x7e]),
];

const FACTS: StyleFacts = StyleFacts {
    text: INK,
    back: BACK,
    shadows: &[SHADOW],
    // No boxes: the bar's empty tile nine times.
    frame: Some([FONT as u16; 9]),
    frame_line: Some(0),
    accents: &[("shadow", 0, SHADOW as usize)],
    ..StyleFacts::new(FONT, 0x3a, |code| match code as u8 + b' ' {
        c @ (b'0'..=b'9' | b'A'..=b'Z' | b':' | b'-') => Some(c as char),
        _ => None,
    })
};

/// A tile of strokes in the letters' colour, on the bar.
fn drawn(rows: &[u8; 7]) -> [u8; 32] {
    std::array::from_fn(|n| {
        let row = rows.get(n / 4).copied().unwrap_or(0);
        let dot = |x: usize| if row << x & 0x80 != 0 { INK } else { BACK };
        dot(n % 4 * 2) << 4 | dot(n % 4 * 2 + 1)
    })
}

/// The bar as the console shows it. None on another screen, or in a fade.
fn read(c: &Console) -> Option<Look> {
    let own = |tile: usize, count: usize| &c.vdp.vram[tile * 32..][..count * 32];
    laid(own(BAR_FONT, BAR.len()), own(BAR_BACK, 1), &c.vdp.cram)
}

/// The bar from the cartridge. Its empty tile is all of one colour.
fn from_rom(rom: &[u8]) -> Option<Look> {
    let bar = nemesis(rom, BAR_AT, BAR.len()).filter(|bar| bar.len() == BAR.len() * 32)?;
    let line = rom.get(LINE_AT..)?.get(..32)?;
    let cram = std::array::from_fn(|n| if n < 16 { line.u16(n * 2) as u16 } else { 0 });
    laid(&bar, &[BACK << 4 | BACK; 32], &cram).map(both_cases)
}

/// The bar's letters laid out by ASCII with the drawn ones.
fn laid(bar: &[u8], back: &[u8], cram: &[u16; 64]) -> Option<Look> {
    let own = |n: usize| &bar[n * 32..][..32];
    let mut vram = vec![0; 0x10000];
    let mut lay = |letter: u8, dots: &[u8]| vram[(FONT + usize::from(letter - b' ')) * 32..][..32].copy_from_slice(dots);
    lay(b' ', back);
    for (n, &letter) in BAR.iter().enumerate().filter(|(_, letter)| **letter != b' ') {
        lay(letter, own(n));
    }
    // The game writes it so.
    lay(b'O', own(0));
    DRAWN.iter().for_each(|(letter, rows)| lay(*letter, &drawn(rows)));
    let look = read_from(&FACTS, &Source { vram: &vram, cram, reg: &[0; 24] })?;
    (contrast(look.text, look.back) >= 4.5).then_some(look)
}

/// The options screen keeps a whole font in the bar's colours: figures from this tile, then the capitals and marks.
const FULL: usize = 66;
/// How many of its tiles are read, up to the question mark.
const FULL_TILES: usize = 44;
/// Glyphs that the bar and that font draw alike, as places in each. By them the font is known.
const ALIKE: [(usize, usize); 12] =
    [(0, 0), (1, 1), (13, 18), (14, 22), (15, 14), (16, 25), (18, 30), (19, 28), (20, 17), (21, 27), (22, 11), (23, 23)];
/// The marks taken from it, at their places.
const FULL_MARKS: [(usize, char); 4] = [(39, ','), (40, '.'), (41, '!'), (43, '?')];

/// The letters of the whole font, if it stands in video memory. `bar` is the status bar's tiles from the cartridge.
fn full_font(vram: &[u8], bar: &[u8]) -> Option<Vec<(char, [u8; 16])>> {
    let font = vram.get(FULL * 32..(FULL + FULL_TILES) * 32)?;
    let tile = |n: usize| &font[n * 32..][..32];
    if !ALIKE.iter().all(|&(b, f)| bar.get(b * 32..(b + 1) * 32) == Some(tile(f))) {
        return None;
    }
    let capitals = ('0'..='9').chain('A'..='Z').enumerate();
    let mut letters = Vec::new();
    for (n, letter) in capitals.chain(FULL_MARKS) {
        let mut rows = [0u8; 16];
        for (i, &two) in tile(n).iter().enumerate() {
            for (x, dot) in [(i % 4 * 2, two >> 4), (i % 4 * 2 + 1, two & 15)] {
                match dot {
                    INK => rows[i / 4] |= 0x80 >> x,
                    SHADOW | BACK => {}
                    _ => return None,
                }
            }
        }
        if rows == [0; 16] {
            return None;
        }
        letters.push((letter, rows));
        if letter.is_ascii_uppercase() {
            letters.push((letter.to_ascii_lowercase(), rows));
        }
    }
    Some(letters)
}

/// The whole font's letters in place of the bar's and the drawn ones.
fn dress(look: &mut Look, full: &[(char, [u8; 16])]) {
    look.letters.retain(|l| !full.iter().any(|f| f.0 == l.0));
    look.letters.extend_from_slice(full);
}

/// Frames from one look at the bar to the next.
const EVERY: u64 = 30;

/// The look: the cartridge's, or the bar's once two readings one after another show others of its colours. The letters
/// are the bar's and the drawn ones until the options screen's whole font has been read.
#[derive(Default)]
pub struct LookWatch {
    /// The bar's tiles from the cartridge, to know the whole font by.
    bar: Vec<u8>,
    full: Vec<(char, [u8; 16])>,
    last: Option<Look>,
    look: Option<Look>,
}

impl LookWatch {
    pub fn start_with(&mut self, rom: &[u8]) {
        self.bar = nemesis(rom, BAR_AT, BAR.len()).unwrap_or_default();
        self.look = from_rom(rom);
    }

    pub fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    pub fn after_frame(&mut self, c: &Console) {
        if c.frame % EVERY != 0 {
            return;
        }
        if self.full.is_empty() {
            if let Some(full) = full_font(&c.vdp.vram[..], &self.bar) {
                self.full = full;
                self.look.iter_mut().for_each(|look| dress(look, &self.full));
            }
        }
        if !play_layout(c.vdp) {
            return;
        }
        let look = read(c);
        if look.is_some() && look == self.last && self.look.as_ref().map(shades) != look.as_ref().map(shades) {
            self.look = look.clone().map(both_cases);
            self.look.iter_mut().for_each(|look| dress(look, &self.full));
        }
        self.last = look;
    }
}

fn shades(look: &Look) -> (Colour, Colour, &[(String, Colour)]) {
    (look.text, look.back, &look.accents)
}

/// The game writes everything in capitals: they stand for the small letters too.
fn both_cases(mut look: Look) -> Look {
    let small: Vec<_> = look.letters.iter().filter(|l| l.0.is_ascii_uppercase()).map(|l| (l.0.to_ascii_lowercase(), l.1)).collect();
    look.letters.extend(small);
    look
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_first_empty_tile_is_blank() {
        let mut vram = vec![1; 0x10000];
        assert_eq!(blank_tile(&vram), 0x7ff);
        vram[96..128].fill(0);
        assert_eq!(blank_tile(&vram), 3);
    }

    #[test]
    fn a_cartridge_without_the_bar_gives_no_look() {
        assert!(from_rom(&[]).is_none());
        assert!(from_rom(&vec![0; 0x100000]).is_none());
    }

    #[test]
    fn the_whole_font_is_taken_only_beside_the_bar() {
        let tile = |n: usize| {
            let mut tile = [BACK << 4 | BACK; 32];
            tile[0] = INK << 4 | SHADOW;
            tile[1 + n % 31] = INK << 4 | INK;
            tile
        };
        let bar: Vec<u8> = (0..BAR.len()).flat_map(tile).collect();
        let mut vram = vec![0; 0x10000];
        for n in 0..FULL_TILES {
            let like = ALIKE.iter().find(|a| a.1 == n).map_or(100 + n, |a| a.0);
            vram[(FULL + n) * 32..][..32].copy_from_slice(&tile(like));
        }
        let letters = full_font(&vram, &bar).unwrap();
        assert_eq!(letters.len(), 10 + 2 * 26 + 4);
        assert_eq!(letters.iter().find(|l| l.0 == 'g').unwrap().1[0], 0x80);
        assert!(full_font(&vram, &[]).is_none());
        vram[(FULL + 18) * 32] = 0;
        assert!(full_font(&vram, &bar).is_none());
    }
}
