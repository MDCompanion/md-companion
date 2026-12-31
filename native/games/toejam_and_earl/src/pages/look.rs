// SPDX-License-Identifier: GPL-3.0-only
//! The status bar's look, from the cartridge: its round letters, yellow on dark navy, and its purple band with orange
//! streaks. Tile $5B4 is a blank, $5B5 to $5CE the letters in one case, then question marks, . , ' - ! and the digits. The
//! band's nine tiles differ on each side, so they are named here. In a version that keeps the tiles elsewhere the look is
//! read while a level is in play.

use mdengine::vdp::Vdp;
use mdpages::gamestyle::{self, read, StyleFacts};
use mdpages::ui::{contrast, Look};
use mdpages::Kept;
use shared::lookwatch::LookWatch;

/// The first tile of the band, and how many further the blank is.
const BAND: usize = 0x580;
const BLANK: usize = 0x34;
/// The same tiles in the cartridge, not packed, and the palette line of play.
const BAND_AT: usize = 0xa839e;
const LINE_AT: usize = 0x980c8;
/// The character of each tile from the blank on; 0 where it is not one the pages use.
const CODES: &[u8] = b" ABCDEFGHIJKLMNOPQRSTUVWXYZ\0?\0\0.,'-!0123456789";

fn letter(code: usize) -> Option<char> {
    CODES.get(code.checked_sub(BLANK)?).filter(|&&c| code > BLANK && c != 0).map(|&c| c.into())
}

const FACTS: StyleFacts = StyleFacts {
    text: 9,
    back: 15,
    shadows: &[4, 6, 7, 10],
    frame: Some([0x596, 0x5b3, 0x597, 0x58f, 0x580, 0x58d, 0x59d, 0x59b, 0x59c]),
    frame_line: Some(0),
    accents: &[("purple", 0, 13), ("orange", 0, 5)],
    still_lines: &[0],
    capitals: true,
    // The menus put black behind the letters.
    accept: |look| contrast(look.text, look.back) >= 7.0,
    ..StyleFacts::new(BAND, BLANK + CODES.len() - 1, letter)
};

pub fn from_rom(rom: &[u8]) -> Option<Look> {
    gamestyle::from_rom(&FACTS, rom, BAND_AT, LINE_AT)
}

/// The status bar's window stands at the bottom of the picture only in play.
fn status_bar(vdp: &Vdp) -> Option<Look> {
    if vdp.reg[18] == 0x97 { read(&FACTS, vdp) } else { None }
}

pub fn watch(kept: &Kept) -> LookWatch {
    LookWatch::new(kept, status_bar, u32::MAX, &[])
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_cartridge_without_the_font_gives_no_look() {
        assert!(super::from_rom(&[]).is_none());
        assert!(super::from_rom(&vec![0; 0x100000]).is_none());
    }
}
