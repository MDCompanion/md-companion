// SPDX-License-Identifier: GPL-3.0-only
//! The letters of the game's own text, read from the player's console while a known word is on a plane. $A1BC writes a
//! string a character a cell: $A2C8 turns the character into a place in set 0 by the table at $1B540, and the set's first
//! tile is added. The dots come from video memory and the colours from the console's palette; a copy of the game that is
//! not known, or a screen without one of the words, gives nothing.
//!
//! The border is one item box of the status bar (the window plane's first four rows), its nine cells taken as they are
//! from video memory while a stage is on.

use crate::wideview::{SCENE, STAGES};
use mdengine::vdp::Vdp;
use mdpages::console::colour;
use mdpages::ui::{contrast, Colour, Look};
use shared::Bytes;

/// The code that reads the table of sets ($A28C).
const CODE_AT: usize = 0xa28c;
const CODE: [u8; 14] = [0xd0, 0x40, 0xd0, 0x40, 0x41, 0xf9, 0x00, 0x01, 0xb5, 0x40, 0xd0, 0xc0, 0x20, 0x50];
const SETS: usize = 0x1b540;
/// Work RAM by set number: a word that is not zero once the set is loaded (four bytes each), and its first tile.
const LOADED: usize = 0x11a8;
const FIRST: usize = 0x12e8;
/// Words the game shows in these letters.
const WORDS: [&[u8]; 4] = [b"CONTINUE", b"CREDITS", b"AWESOME", b"PFOOEY"];
/// Signs beyond the capitals and figures that are taken when the set has them.
const SIGNS: &[u8] = b"?!.-";

/// Set 0 as the game has it: its number, and the place in it of each character.
struct Set {
    number: usize,
    ranges: Vec<[u8; 3]>,
}

impl Set {
    fn read(rom: &[u8]) -> Option<Set> {
        if rom.get(CODE_AT..CODE_AT + CODE.len())? != CODE {
            return None;
        }
        let at = u32::from_be_bytes(rom.get(SETS..SETS + 4)?.try_into().ok()?) as usize;
        let (&number, table) = rom.get(at..)?.split_first()?;
        let ranges = table.chunks_exact(3).take_while(|r| r[0] < 0x80).take(32).map(|r| [r[0], r[1], r[2]]).collect();
        Some(Set { number: number.into(), ranges })
    }

    fn holds(&self, c: u8) -> Option<usize> {
        self.ranges.iter().find(|r| (r[0]..=r[1]).contains(&c)).map(|r| usize::from(c - r[0]) + usize::from(r[2]))
    }

    /// A table without any capital leaves them at their own codes.
    fn place(&self, c: u8) -> Option<usize> {
        self.holds(c).or_else(|| (b'A'..=b'Z').all(|c| self.holds(c).is_none()).then_some(c.into()))
    }
}

/// The palette line of the first of the words that stands on plane A or B.
fn shown(set: &Set, first: usize, vram: &[u8], reg: &[u8]) -> Option<usize> {
    const SIDES: [usize; 4] = [32, 64, 32, 128];
    let (wide, high) = (SIDES[usize::from(reg[16] & 3)], SIDES[usize::from(reg[16] >> 4 & 3)]);
    let planes = [usize::from(reg[2] & 0x38) << 10, usize::from(reg[4] & 7) << 13];
    let entry = |at: usize| vram.u16((at & 0xfffe) as i32);
    for word in WORDS {
        let Some(tiles) = word.iter().map(|&c| Some((first + set.place(c)?) & 0x7ff)).collect::<Option<Vec<_>>>() else {
            continue;
        };
        for plane in planes {
            for y in 0..high {
                for x in 0..=wide - tiles.len() {
                    let at = plane + 2 * (y * wide + x);
                    if tiles.iter().enumerate().all(|(i, &t)| (entry(at + 2 * i) & 0x7ff) as usize == t) {
                        return Some((entry(at) >> 13 & 3) as usize);
                    }
                }
            }
        }
    }
    None
}

fn decode(rom: &[u8], ram: &[u8], vram: &[u8], cram: &[u16; 64], reg: &[u8]) -> Option<Look> {
    let set = Set::read(rom)?;
    if reg[1] & 0x40 == 0 || ram.u16((LOADED + 4 * set.number) as i32) == 0 {
        return None;
    }
    let first = ram.u16((FIRST + 2 * set.number) as i32) as usize;
    let line = &cram[shown(&set, first, vram, reg)? * 16..][..16];
    let back = colour(cram[usize::from(reg[7] & 63)]);
    // Colour numbers that can be read on the backdrop; a darker edge or shadow is not drawn.
    let lit: [bool; 16] = std::array::from_fn(|n| n != 0 && contrast(colour(line[n]), back) >= 4.5);
    let mut used = [0u32; 16];
    let mut letters = Vec::new();
    for c in (b'A'..=b'Z').chain(b'0'..=b'9').chain(SIGNS.iter().copied()) {
        let mut rows = [0u8; 16];
        if let Some(place) = set.place(c) {
            let at = ((first + place) & 0x7ff) * 32;
            for i in 0..64 {
                let n = usize::from(vram.get(at + i / 2)? >> (4 - 4 * (i % 2)) & 15);
                if lit[n] {
                    rows[i / 8] |= 0x80 >> (i % 8);
                    used[n] += 1;
                }
            }
        }
        if rows == [0; 16] {
            if SIGNS.contains(&c) {
                continue;
            }
            return None;
        }
        letters.push((c as char, rows));
        if c.is_ascii_uppercase() {
            letters.push((c.to_ascii_lowercase() as char, rows));
        }
    }
    let face = (1..16).max_by_key(|&n| used[n])?;
    Some(Look {
        text: colour(line[face]),
        back,
        palette: [[0; 4]; 16],
        frame: vec![0; 24 * 24],
        accents: Vec::new(),
        letters,
        wide: Vec::new(),
        tall: false,
        slant: [0; 8],
    })
}

pub fn read(rom: &[u8], ram: &[u8], vdp: &Vdp) -> Option<Look> {
    decode(rom, ram, &vdp.vram, &vdp.cram, &vdp.reg)
}

/// The border from the status bar: the ground inside an item box, the colours of its palette line and the nine tiles.
#[derive(Clone, PartialEq)]
pub struct Bar {
    back: Colour,
    palette: [Colour; 16],
    frame: Vec<u8>,
}

impl Bar {
    /// The border of a look seen before, if it had one.
    pub fn of(last: &Look) -> Option<Bar> {
        last.frame.iter().any(|&n| n != 0).then(|| Bar { back: last.back, palette: last.palette, frame: last.frame.clone() })
    }

    /// The letters in this border, on the box's ground; without it when they would not be read there.
    pub fn round(&self, letters: &Look) -> Look {
        if contrast(letters.text, self.back) < 4.5 {
            return letters.clone();
        }
        Look { back: self.back, palette: self.palette, frame: self.frame.clone(), ..letters.clone() }
    }
}

/// The first item box of the bar that is empty: rows 0, 1 and 3 of its two rims and its middle.
fn boxed(ram: &[u8], vram: &[u8], cram: &[u16; 64], reg: &[u8]) -> Option<Bar> {
    // A stage is on and it is not the attract sequence.
    if !STAGES.contains(&ram.u16(SCENE)) || ram.u16(0x361c) != 0 || reg[1] & 0x40 == 0 {
        return None;
    }
    let window = usize::from(reg[3] & 0x3c) << 10;
    let cell = |row: usize, col: usize| vram.u16((window + 2 * (64 * row + col)) as i32);
    'boxes: for col in [19, 22, 25, 28] {
        // Both rims are one tile and so are both middle columns.
        if [0, 1, 3].iter().any(|&row| cell(row, col) != cell(row, col + 3) || cell(row, col + 1) != cell(row, col + 2)) {
            continue;
        }
        let line = cell(0, col) >> 13 & 3;
        let mut frame = vec![0; 24 * 24];
        for (r, row) in [0, 1, 3].into_iter().enumerate() {
            for (c, at) in [col, col + 1, col + 3].into_iter().enumerate() {
                let entry = cell(row, at);
                // One palette line, nothing flipped.
                if entry >> 13 & 3 != line || entry & 0x1800 != 0 {
                    continue 'boxes;
                }
                let tile = (entry & 0x7ff) as usize * 32;
                for i in 0..64 {
                    let n = vram.get(tile + i / 2)? >> (4 - 4 * (i % 2)) & 15;
                    // The bar is solid: a clear dot is a tile that is not loaded.
                    if n == 0 {
                        continue 'boxes;
                    }
                    frame[(r * 8 + i / 8) * 24 + c * 8 + i % 8] = n;
                }
            }
        }
        // The middle is the box's ground, one colour; anything else is an item in the box.
        let ground = frame[12 * 24 + 12];
        if (8..16).any(|y| frame[y * 24 + 8..y * 24 + 16].iter().any(|&n| n != ground)) {
            continue;
        }
        let colours = &cram[line as usize * 16..][..16];
        let palette = std::array::from_fn(|n| if n == 0 { [0; 4] } else { colour(colours[n]) });
        return Some(Bar { back: colour(colours[usize::from(ground)]), palette, frame });
    }
    None
}

pub fn bar(ram: &[u8], vdp: &Vdp) -> Option<Bar> {
    boxed(ram, &vdp.vram, &vdp.cram, &vdp.reg)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_word_on_a_plane_gives_the_letters_by_the_table() {
        let mut rom = vec![0; 0x20000];
        rom[CODE_AT..CODE_AT + CODE.len()].copy_from_slice(&CODE);
        rom[SETS..SETS + 4].copy_from_slice(&0x100u32.to_be_bytes());
        // Set 2: capitals from place 1, figures from place 27.
        rom[0x100..0x108].copy_from_slice(&[2, b'A', b'Z', 1, b'0', b'9', 27, 0xff]);
        let mut ram = vec![0; 0x10000];
        ram[LOADED + 9] = 1;
        ram[FIRST + 5] = 100;
        let mut vram = vec![0; 0x10000];
        for place in 1..37 {
            vram[(100 + place) * 32] = 0x10;
        }
        // Plane A at $C000, 64 cells wide, palette line 1.
        for (i, c) in b"CONTINUE".iter().enumerate() {
            let entry = 0x2000 | (100 + u16::from(c - b'A') + 1);
            vram[0xc000 + 2 * i..][..2].copy_from_slice(&entry.to_be_bytes());
        }
        let mut reg = [0; 24];
        (reg[1], reg[2], reg[4], reg[16]) = (0x40, 0x30, 0x07, 1);
        let mut cram = [0; 64];
        cram[17] = 0x0eee;
        let look = decode(&rom, &ram, &vram, &cram, &reg).unwrap();
        assert_eq!(look.text, colour(0x0eee));
        assert_eq!(look.letters.len(), 26 * 2 + 10);
        assert_eq!(look.letters[0].1[0], 0x80);
        vram[0xc000..0xc002].fill(0);
        assert!(decode(&rom, &ram, &vram, &cram, &reg).is_none());
        assert!(decode(&[], &ram, &vram, &cram, &reg).is_none());
    }

    #[test]
    fn an_empty_item_box_of_the_status_bar_is_the_border() {
        let mut ram = vec![0; 0x10000];
        ram[SCENE as usize + 1] = STAGES[0] as u8;
        let mut vram = vec![0; 0x10000];
        // Tiles 1 to 9, each of one colour, as the nine cells of the box at column 19; window at $1000, palette line 3.
        for tile in 1..10 {
            vram[tile * 32..][..32].fill(tile as u8 * 0x11);
        }
        for (r, row) in [0, 1, 3].into_iter().enumerate() {
            for (col, part) in [(19, 0), (20, 1), (21, 1), (22, 0)] {
                let entry = 0xe000 | (3 * r + part + 1) as u16;
                vram[0x1000 + 2 * (64 * row + col)..][..2].copy_from_slice(&entry.to_be_bytes());
            }
        }
        let mut reg = [0; 24];
        (reg[1], reg[3]) = (0x40, 0x04);
        let mut cram = [0; 64];
        cram[48 + 4] = 0x000e;
        let bar = boxed(&ram, &vram, &cram, &reg).unwrap();
        // The right side of the border is the box's rim again.
        assert_eq!((bar.frame[0], bar.frame[8], bar.frame[16], bar.frame[12 * 24 + 12]), (1, 2, 1, 5));
        assert_eq!(bar.palette[4], colour(0x000e));
        let letters = Look {
            text: colour(0x0eee),
            back: [0; 4],
            palette: [[0; 4]; 16],
            frame: Vec::new(),
            accents: Vec::new(),
            letters: Vec::new(),
            wide: Vec::new(),
            tall: false,
            slant: [0; 8],
        };
        let kept = bar.round(&letters);
        assert_eq!(kept.frame, bar.frame);
        // After a restart the kept look gives the border to the letters of the first text screen.
        assert!(Bar::of(&kept).unwrap().round(&letters) == kept);
        assert!(Bar::of(&letters).is_none());
        ram[SCENE as usize + 1] = 0;
        assert!(boxed(&ram, &vram, &cram, &reg).is_none());
    }
}
