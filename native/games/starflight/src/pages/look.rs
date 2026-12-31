// SPDX-License-Identifier: GPL-3.0-only
//! The game's font and boxes in video memory. The font's first tile is $201 in flight and $556 in the starport; the game
//! keeps it in work RAM. From there on: a blank, the digits, the capitals, marks, and the corner, the top edge and one side
//! of a box, which are mirrored for the others. Letters are colour 2 on colour 1 of the last palette line, white on blue in
//! flight.
//!
//! The pages stand on the colour round the boxes, black, because a whole screen of their blue is hard on the eyes. The blue
//! is kept for the one main button.
//!
//! The cartridge holds the font packed, and the grey edges of flight's boxes, which take the place of the font's own three,
//! as plain tiles.

use crate::addresses::{addresses_of, header_revision};
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Colour, Look};
use shared::{scratch, Bytes};
use std::rc::Rc;

const CORNER: u16 = 0x25;
const EDGE: u16 = 0x26;
const SIDE: u16 = 0x27;
const ACROSS: u16 = 0x800;
const DOWN: u16 = 0x1000;
const LINE: usize = 3;
const BACK: usize = 1;

/// In revision 01: the packed font behind its length, the three edges, and the last palette line as flight begins.
const PACKED: i32 = 0x7ace0;
const EDGES: i32 = 0xb9f30;
const COLOURS: i32 = 0x757f4;
/// Unpacks D2 bytes from A3 to A1, in both revisions, and how it begins. Its window is at $53CC of work RAM.
const UNPACK: i32 = 0xb86;
const BEGINS: u32 = 0x48e7_fffe;
const PLACE: usize = 0x180a;
const GLYPHS: usize = 0x3c;
const STACK: u32 = 0xf000;
/// It takes some 30,000 instructions.
const STEPS: usize = 200_000;
/// The font's first tile in flight.
const FLIGHT: usize = 0x201;

fn letter(code: usize) -> Option<char> {
    Some(match code {
        1..=10 => (b'0' + code as u8 - 1) as char,
        11..=36 => (b'A' + code as u8 - 11) as char,
        0x28 => '!',
        0x29 => '+',
        0x2a => '=',
        0x2b => '-',
        0x2c => ':',
        0x2d => '?',
        0x2e => '%',
        0x2f => '#',
        0x32 => '.',
        0x33 => ',',
        0x38 => '(',
        0x39 => ')',
        0x3a => '\'',
        0x3b => ';',
        _ => return None,
    })
}

/// For a font whose blank is this tile.
pub fn facts(font: i32) -> StyleFacts {
    let f = font as u16;
    let left = [f + CORNER, f + EDGE, f + CORNER + ACROSS];
    StyleFacts {
        text: 2,
        back: BACK as u8,
        frame: Some([left[0], left[1], left[2], f + SIDE + ACROSS, f, f + SIDE, left[0] + DOWN, left[1] + DOWN, left[2] + DOWN]),
        accents: &[("screen", 0, 0), ("box", LINE, BACK)],
        accept: |look| accent(look, "screen") == Some([0, 0, 0, 255]),
        ..StyleFacts::new(font as usize, 0x3b, letter)
    }
}

/// Flight's look, from the cartridge.
pub fn from_rom(rom: &[u8]) -> Option<Look> {
    header_revision(rom)?;
    if rom.u32(UNPACK) != BEGINS {
        return None;
    }
    let [packed, edges, colours] = [PACKED, EDGES, COLOURS].map(|at| addresses_of(rom).code(at));
    let mut registers = [0; 16];
    registers[2] = GLYPHS as u32 * 32;
    registers[9] = 0xffff_0000 | PLACE as u32;
    registers[11] = packed as u32 + 4;
    let ram = scratch::call(&Rc::from(rom), vec![0; 0x10000], UNPACK as u32, STACK, &mut registers, STEPS)?;
    let mut vram = vec![0; 0x10000];
    vram[FLIGHT * 32..][..GLYPHS * 32].copy_from_slice(&ram[PLACE..][..GLYPHS * 32]);
    vram[(FLIGHT + usize::from(CORNER)) * 32..][..96].copy_from_slice(rom.get(edges as usize..)?.get(..96)?);
    let cram = std::array::from_fn(|i| if i / 16 == LINE { rom.u16(colours + 2 * (i % 16) as i32) as u16 } else { 0 });
    let facts = StyleFacts { frame_line: Some(LINE), ..facts(FLIGHT as i32) };
    read_from(&facts, &Source { vram: &vram, cram: &cram, reg: &[0; 24] }).filter(|look| contrast(look.text, look.back) >= 4.5)
}

fn accent(look: &Look, name: &str) -> Option<Colour> {
    look.accents.iter().find(|a| a.0 == name).map(|a| a.1)
}

/// The look as the pages wear it: on the screen's black, and with the capitals standing for the small letters, which the font
/// does not have.
pub fn worn(look: &Look) -> Look {
    let mut out = look.clone();
    let Some(screen) = accent(look, "screen") else { return out };
    for colour in out.palette.iter_mut().filter(|c| **c == look.back) {
        *colour = screen;
    }
    out.back = screen;
    let small = look.letters.iter().filter(|l| l.0.is_ascii_uppercase()).map(|l| (l.0.to_ascii_lowercase(), l.1));
    out.letters.extend(small);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_cartridge_without_the_font_gives_no_look() {
        assert!(from_rom(&[]).is_none());
        let mut rom = vec![0; 0x100000];
        rom[0x180..0x18e].copy_from_slice(b"GM T-50216 -01");
        assert!(from_rom(&rom).is_none());
        rom[0xb86..0xb8a].copy_from_slice(&BEGINS.to_be_bytes());
        assert!(from_rom(&rom).is_none());
    }

    #[test]
    fn letters_stand_at_their_codes() {
        assert_eq!([letter(1), letter(10), letter(11), letter(36), letter(0x25)], [Some('0'), Some('9'), Some('A'), Some('Z'), None]);
    }
}
