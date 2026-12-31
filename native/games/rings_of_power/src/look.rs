// SPDX-License-Identifier: GPL-3.0-only
//! The game's own look for the pages: the lettering of its side menu, from the cartridge, in light letters on
//! the dark brown of the menu's palette line. The menu itself writes black on a dusty rose stone, 5.7 to 1: too little for
//! figures read at a glance on a small screen, so the rose is kept for lines and outlines.
//!
//! The font stays in video memory from the start of play: code c is ASCII c at tile $114 + c, so the space is tile $134
//! (all see-through) and 'A' is tile $155. Each letter is colour 1 on see-through 0; the lower case is drawn as small
//! capitals. Codes $7C and up are pictures. In the cartridge the tiles are packed as the land is (`crate::land`): picture 0 of
//! the table at $96120.
//!
//! The menu's text is drawn on the window plane in palette line 1 (its headings in line 2, the same black), over plane B's
//! stone, whose plain tile is colour 12 of line 1. The menu has no box round it, so buttons have a plain outline. From it
//! come the white of its marked row (line 2, colour 15), the yellow for headings and power, and the red of its upper bar
//! for health. Lines 1 and 2 hold still; line 0 darkens at night.

use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Colour, Look};
use mdpages::Console;
use shared::Bytes;

const FONT_TILE: usize = 0x114;
const LAST_CODE: usize = 0x7a;
const SPACE: u16 = 0x134;
const LINE: usize = 1;

const FACTS: StyleFacts = StyleFacts {
    text: 1,
    back: 12,
    shadows: &[0],
    frame: Some([SPACE; 9]),
    frame_line: Some(LINE),
    accents: &[("bark", LINE, 4), ("stone", LINE, 12), ("yellow", LINE, 15), ("red", 2, 3)],
    ..StyleFacts::new(FONT_TILE, LAST_CODE, |code| if code > 0x20 { char::from_u32(code as u32) } else { None })
};

/// Two marks the pages use that the menu's font lacks.
const MARKS: [(char, [u8; 8]); 2] = [('→', [0, 0x08, 0x0c, 0xfe, 0xfe, 0x0c, 0x08, 0]), ('✓', [0, 0x03, 0x06, 0xcc, 0xd8, 0x70, 0x20, 0])];

fn accent(look: &Look, name: &str) -> Option<Colour> {
    look.accents.iter().find(|a| a.0 == name).map(|a| a.1)
}

/// The packed letters, from the space on, and palette lines 1 and 2 of play.
const PICTURES: i32 = 0x96120;
const PACKED: i32 = 0x9638c;
const TILES: usize = 0x67;
const COLOURS: [i32; 2] = [0xccb38, 0xccd98];

fn from_rom(rom: &[u8]) -> Option<Look> {
    let tiles = crate::land::unpack(rom, PACKED + rom.u32(PICTURES) as i32, TILES * 32)?;
    let mut vram = vec![0; 0x10000];
    vram[usize::from(SPACE) * 32..][..tiles.len()].copy_from_slice(&tiles);
    let mut cram = [0; 64];
    for (line, from) in COLOURS.into_iter().enumerate() {
        for i in 0..16 {
            cram[(line + 1) * 16 + i] = rom.u16(from + 2 * i as i32) as u16;
        }
    }
    look_of(&vram, cram)
}

/// The look with the menu's marked white for its letters, on its brown; none in a fade.
fn look_of(vram: &[u8], mut cram: [u16; 64]) -> Option<Look> {
    cram[LINE * 16 + 1] = cram[2 * 16 + 15];
    let look = read_from(&FACTS, &Source { vram, cram: &cram, reg: &[0; 24] })?;
    let bark = accent(&look, "bark")?;
    let fits = look.back != [0, 0, 0, 255] && contrast(look.text, bark) >= 9.0;
    let mut letters = look.letters;
    letters.extend(MARKS.map(|(mark, rows)| (mark, std::array::from_fn(|i| rows.get(i).copied().unwrap_or(0)))));
    fits.then_some(Look { back: bark, letters, ..look })
}

/// Frames from one look at the console to the next.
const EVERY: u64 = 30;

/// Keeps the last look read while the colours held still.
#[derive(Default)]
pub struct Watch {
    colours: Vec<u16>,
    pub look: Option<Look>,
}

impl Watch {
    pub fn start_with(&mut self, rom: &[u8]) {
        self.look = from_rom(rom);
    }

    pub fn after_frame(&mut self, c: &Console) {
        if c.frame % EVERY != 0 {
            return;
        }
        if self.colours == c.vdp.cram[..] {
            self.look = look_of(&c.vdp.vram[..], c.vdp.cram).or(self.look.take());
        }
        self.colours = c.vdp.cram.to_vec();
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_cartridge_without_the_font_gives_no_look() {
        assert!(super::from_rom(&[]).is_none());
        assert!(super::from_rom(&vec![0; 0x100000]).is_none());
    }
}
