// SPDX-License-Identifier: GPL-3.0-only
//! The letters and the box frame as they lie in the cartridge, so that the pages wear the game's look before its first
//! frame. At power on the game itself puts them where `style::FACTS` finds them in play: the letters from one bit a dot,
//! then the first thing it unpacks, the frame's tiles.

use super::style::{FACTS, SPACE};
use mdpages::gamestyle::{read_from, Source};
use mdpages::ui::Look;

/// Eight bytes a letter, a bit a dot, from the space on.
const LETTERS_AT: usize = 0x51102;
const LETTERS: usize = 64;
/// Three words (how many tiles, bytes of map, palette lines), then the tiles, which stand right behind the letters.
const FRAME_AT: usize = 0x647d7;
const FRAME_TILES: usize = 23;
/// The start of the four palette lines: sixteen colours, sixteen, three and three.
const COLOURS_AT: usize = 0x9710;

/// None for a cartridge that holds something else at these places.
pub fn from_rom(rom: &[u8]) -> Option<Look> {
    let packed = unpack(rom, FRAME_AT, 6 + FRAME_TILES * 32)?;
    let frame = packed.strip_prefix(&[0, FRAME_TILES as u8, 0, 0, 0, 0])?;
    let letters = rom.get(LETTERS_AT..)?.get(..LETTERS * 8)?;
    if frame.len() != FRAME_TILES * 32 || letters[..8] != [0; 8] {
        return None;
    }
    let mut vram = vec![0; 0x10000];
    let tiles = &mut vram[usize::from(SPACE) * 32..];
    for (to, &row) in tiles.chunks_exact_mut(4).zip(letters) {
        for (x, two) in to.iter_mut().enumerate() {
            let dot = |x: usize| if row >> (7 - x) & 1 == 1 { FACTS.text } else { FACTS.back };
            *two = dot(x * 2) << 4 | dot(x * 2 + 1);
        }
    }
    tiles[LETTERS * 32..][..frame.len()].copy_from_slice(frame);
    let mut cram = [0; 64];
    for (to, two) in cram.iter_mut().zip(rom.get(COLOURS_AT..)?.get(..(16 + 16 + 3) * 2)?.chunks_exact(2)) {
        *to = u16::from_be_bytes([two[0], two[1]]);
    }
    read_from(&FACTS, &Source { vram: &vram, cram: &cram, reg: &[0; 24] })
}

/// The game's packing (LZW): $101 ends it, and the codes from $102 on stand for a stretch met before and the byte after
/// it. The highest bit of a code comes last, and only where the code could be that high. None for what is not packed so,
/// or longer than `most`; the frame is too short for more than ten bits or for a fresh start ($100).
fn unpack(rom: &[u8], at: usize, most: usize) -> Option<Vec<u8>> {
    let mut at = at * 8;
    let mut bits = |count: usize| {
        let mut all = 0usize;
        for _ in 0..count {
            all = all << 1 | usize::from(*rom.get(at / 8)? >> (7 - at % 8) & 1);
            at += 1;
        }
        Some(all)
    };
    let mut out = Vec::new();
    let mut known: Vec<Vec<u8>> = Vec::new();
    let mut last: Vec<u8> = Vec::new();
    loop {
        let next = 0x102 + known.len();
        let low_bits = if next < 0x1ff { 8 } else { 9 };
        let high = 1usize << low_bits;
        let mut code = bits(low_bits)?;
        if next == 0x1ff || code + high <= next {
            code += bits(1)? * high;
        }
        let stretch = match code {
            0..=0xff => vec![code as u8],
            0x100 => return None,
            0x101 => return Some(out),
            _ => match known.get(code - 0x102) {
                Some(stretch) => stretch.clone(),
                None => [&last[..], &[*last.first()?]].concat(),
            },
        };
        if !last.is_empty() {
            known.push([&last[..], &stretch[..1]].concat());
        }
        out.extend(&stretch);
        last = stretch;
        if out.len() > most || known.len() > 0x2fc {
            return None;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unpacks_bytes_and_stretches() {
        // Two bytes in eight bits each, then the first stretch and the end in nine, the highest bit last.
        let packed = [b'a', b'b', 0b0000_0010, 0b1_000_0000, 0b1100_0000];
        assert_eq!(unpack(&packed, 0, 4).as_deref(), Some(&b"abab"[..]));
        assert_eq!(unpack(&packed, 0, 3), None);
        assert_eq!(unpack(&packed[..3], 0, 4), None);
        assert!(from_rom(&packed).is_none());
    }
}
