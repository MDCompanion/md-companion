// SPDX-License-Identifier: GPL-3.0-only
//! The game's look for the pages: the letters of its talk box, the box's frame and its colours.
//!
//! The game keeps no font in video memory: it draws each line of a conversation into tiles as it goes. The letters come
//! from a font in the cartridge, 30 bytes a letter: 15 rows of one word, the letter in the high eight bits. It is found
//! through the pointer that the letter routine loads (routine and label from the public disassembly,
//! github.com/lordmir/landstalker_disasm, code/text/stringfuncs2.asm).
//!
//! The talk box is in palette line 3, with the same tiles as the status strip, so they are in video memory whenever Nigel
//! is in play. The line then holds a deep violet back (10), white letters (11) and a grey bevel (14). The opening uses
//! other colours and is not read.

use crate::status::{STRIP, STRIP_IN_PLAY};
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Look};
use mdpages::Console;
use shared::Bytes;

/// The routine's `movea.l (MainFontPtr).l,a0; adda.l d7,a0` in the US cartridge and in the French one, and the last
/// letter of their fonts.
const LOADS: [(i32, usize); 2] = [(0x23644, 0x4f), (0x2365a, 0x62)];
const GLYPH_BYTES: usize = 30;
const FRAME_CORNER: u16 = 0x6b5;
const FRAME_TOP: u16 = 0x6b6;
const FRAME_SIDE: u16 = 0x6b7;
/// Where the look is laid out for the shared reader, in tiles of a video memory of its own.
const FONT_TILE: usize = 0x100;
const LOWER: usize = 0x80;
const FILL_TILE: u16 = 0x300;
const LINE: usize = 3;

pub fn char_of(code: usize) -> Option<char> {
    let after = |first: char, from: usize| char::from_u32(first as u32 + (code - from) as u32);
    match code {
        0x01..=0x0a => after('0', 0x01),
        0x0b..=0x24 => after('A', 0x0b),
        0x25..=0x3e => after('a', 0x25),
        0x40..=0x44 => ".,?!/".chars().nth(code - 0x40),
        0x47..=0x49 => ":-'".chars().nth(code - 0x47),
        0x4e..=0x4f => "()".chars().nth(code - 0x4e),
        0x55..=0x62 => "éàèùâêîôûçëïü;".chars().nth(code - 0x55),
        _ => None,
    }
}

const FACTS: StyleFacts = StyleFacts {
    lower_tile: Some(LOWER),
    text: 11,
    back: 10,
    frame: Some([
        FRAME_CORNER,
        FRAME_TOP,
        FRAME_CORNER | 0x800,
        FRAME_SIDE,
        FILL_TILE,
        FRAME_SIDE | 0x800,
        FRAME_CORNER | 0x1000,
        FRAME_TOP | 0x1000,
        FRAME_CORNER | 0x1800,
    ]),
    frame_line: Some(LINE),
    accents: &[("grey", LINE, 14)],
    ..StyleFacts::new(FONT_TILE, 0x4f, char_of)
};

/// Frames from one look at the console to the next.
const EVERY: u64 = 30;

/// Reads the look now and then, and keeps the last one.
#[derive(Default)]
pub struct Watch {
    /// The letters as tiles, and the last letter's code. Some(None) for a cartridge with the font at neither place.
    font: Option<Option<(Vec<u8>, usize)>>,
    colours: Vec<u16>,
    look: Option<Look>,
}

fn font(rom: &[u8]) -> Option<(Vec<u8>, usize)> {
    let &(at, last) = LOADS.iter().find(|&&(at, _)| rom.u16(at) == 0x2079 && rom.u16(at + 6) == 0xd1c7)?;
    let font = usize::try_from(rom.address(rom.address(at + 2))).ok()?;
    let letters = rom.get(font..)?.get(..(last + 1) * GLYPH_BYTES)?;
    let mut vram = vec![0; 0x10000];
    for (code, rows) in letters.chunks(GLYPH_BYTES).enumerate().skip(1) {
        for row in 0..16 {
            let bits = rows.get(row * 2).copied().unwrap_or(0);
            let at = (FONT_TILE + code + (row >> 3) * LOWER) * 32 + (row & 7) * 4;
            for (x, two) in vram[at..at + 4].iter_mut().enumerate() {
                let dot = |n: usize| if bits & 0x80 >> n != 0 { FACTS.text } else { FACTS.back };
                *two = dot(x * 2) << 4 | dot(x * 2 + 1);
            }
        }
    }
    vram[FILL_TILE as usize * 32..][..32].fill(FACTS.back * 0x11);
    Some((vram, last))
}

fn read(vram: &[u8], last_code: usize, cram: &[u16; 64]) -> Option<Look> {
    let facts = StyleFacts { last_code, ..FACTS };
    let mut look = read_from(&facts, &Source { vram, cram, reg: &[0; 24] })?;
    // Leave absent punctuation to the regular font.
    look.letters.retain(|(_, rows)| rows.iter().any(|&bits| bits != 0));
    (look.back[..3] != [0; 3] && contrast(look.text, look.back) >= 4.5).then_some(look)
}

impl Watch {
    /// The letters are available before the first frame. Start with the talk box's usual
    /// white on violet and a plain rule until the status strip supplies its own bevel.
    pub fn prepare(&mut self, rom: &[u8]) {
        let Some((vram, last)) = self.font.get_or_insert_with(|| font(rom)) else { return };
        let mut cram = [0; 64];
        let line = &mut cram[LINE * 16..];
        line[FACTS.back as usize] = 0x824;
        line[FACTS.text as usize] = 0xeee;
        line[14] = 0xccc;
        self.look = read(vram, *last, &cram).map(|mut look| {
            for (n, dot) in look.frame.iter_mut().enumerate() {
                if matches!(n / 24, 0 | 23) || matches!(n % 24, 0 | 23) {
                    *dot = 14;
                }
            }
            look
        });
    }

    pub fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    pub fn after_frame(&mut self, c: &Console) {
        // Tools can construct the pages without a cartridge.
        if self.font.is_none() {
            self.prepare(c.rom);
        }
        if c.frame % EVERY != 0 {
            return;
        }
        let Some(Some((vram, last))) = &mut self.font else { return };
        // Changing colours belong to a picture that is coming or going.
        let colours = &c.vdp.cram[LINE * 16..][..16];
        let still = colours == self.colours;
        self.colours = colours.to_vec();
        if !still || c.ram.u16(STRIP) != STRIP_IN_PLAY {
            return;
        }
        let frame = FRAME_CORNER as usize * 32..(FRAME_SIDE as usize + 1) * 32;
        vram[frame.clone()].copy_from_slice(&c.vdp.vram[frame]);
        if let Some(look) = read(vram, *last, &c.vdp.cram) {
            self.look = Some(look);
        }
    }
}
