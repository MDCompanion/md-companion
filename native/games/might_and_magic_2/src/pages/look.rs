// SPDX-License-Identifier: GPL-3.0-only
//! Where the game's font and carved window frame are in video memory, where they stay throughout play:
//! - letters from tile $0B0 on: marks, digits from $0BF, capitals from $0D0, small letters from $0F0, all in colour 1
//!   with a shadow in colour 2 on the window's blue, colour 4;
//! - the window: corners $084 to $087, edges $088 to $08B, and $081 plain blue, in colours 4 to 7 of the first
//!   palette line.

use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Look};
use shared::Bytes;

/// The character of each tile, from the first tile on; a space stands for a tile without a character here.
const LETTERS: &str = "!\"”’'()*+,.-/:;0123456789✓ <=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_ abcdefghijklmnopqrstuvwxyz←→↑↓";

pub const FACTS: StyleFacts = StyleFacts {
    text: 1,
    back: 4,
    shadows: &[2],
    frame: Some([0x084, 0x08a, 0x085, 0x088, 0x081, 0x089, 0x086, 0x08b, 0x087]),
    frame_line: Some(0),
    accents: &[("gold", 0, 8), ("crimson", 0, 9), ("wood", 0, 6), ("tan", 0, 7), ("dark", 0, 5), ("dim", 0, 3), ("black", 0, 2)],
    still_lines: &[0],
    accept: carved,
    ..StyleFacts::new(0x0af, 0x5e, |code| LETTERS.chars().nth(code - 1).filter(|c| *c != ' '))
};

/// Before the first frame, read the same tiles the game loads at $4374. The unpacked picture
/// starts with a tile count, then the game copies the next $2000 bytes to VRAM at $1000.
pub(super) fn from_rom(rom: &[u8]) -> Option<Look> {
    let block = rom.get(0x6e9a2..)?;
    let packed = block.u32(0) as usize;
    let unpacked = block.u32(4) as usize;
    if packed != 0x936 || unpacked != 0x2002 {
        return None;
    }
    let sheet = crate::foes::unpack(block.get(8..8 + packed)?, unpacked)?;
    if sheet.u16(0) != 0x100 {
        return None;
    }
    let mut vram = vec![0; 0x1000];
    vram.extend_from_slice(&sheet[2..]);

    // The menu takes the first palette line from $6F858 ($6FD4).
    let mut cram = [0; 64];
    for (colour, word) in cram.iter_mut().zip(rom.get(0x6f858..0x6f878)?.chunks_exact(2)) {
        *colour = u16::from_be_bytes([word[0], word[1]]);
    }
    let look = read_from(&FACTS, &Source { vram: &vram, cram: &cram, reg: &[0; 24] })?;
    (carved(&look) && contrast(look.text, look.back) >= 4.5).then_some(look)
}

/// True for the wooden frame round dark blue, false for another screen's graphics in the same tiles.
fn carved(look: &Look) -> bool {
    let [r, g, b, _] = look.back;
    let blue = b > r && b > g && (0x40..=0x88).contains(&b);
    let tile = |n: usize| (0..64).map(move |i| look.frame[(n / 3 * 8 + i / 8) * 24 + n % 3 * 8 + i % 8]);
    let wood = |n: usize| tile(n).all(|c| (4..=7).contains(&c)) && tile(n).any(|c| c > 4);
    blue && (0..9).all(|n| if n == 4 { tile(n).all(|c| c == 4) } else { wood(n) })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn letters_stand_at_their_codes() {
        let of = |code: usize| (FACTS.letter)(code);
        assert_eq!([of(0x01), of(0x10), of(0x19), of(0x1a), of(0x1b), of(0x1f)], [Some('!'), Some('0'), Some('9'), Some('✓'), None, Some('?')]);
        assert_eq!([of(0x21), of(0x3a), of(0x3b), of(0x40), of(0x41), of(0x5a), of(0x5e)], [Some('A'), Some('Z'), Some('['), None, Some('a'), Some('z'), Some('↓')]);
    }
}
