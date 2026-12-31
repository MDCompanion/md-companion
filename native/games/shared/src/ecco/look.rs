// SPDX-License-Identifier: GPL-3.0-only
//! The look of Ecco the Dolphin and The Tides of Time: the white capitals of the level cards on the dark blue of the sea. Both
//! cartridges have the same font.

use mdpages::gamestyle::{self, Source, StyleFacts};
use mdpages::ui::Look;

const FONT: usize = 0x5c0;
const LAST: usize = 58;
const LINE: usize = 0;

/// Codes are those of ASCII less $20.
const FACTS: StyleFacts = StyleFacts {
    text: 4,
    back: 15,
    shadows: &[0],
    // The games draw no window: nine clear tiles.
    frame: Some([0x100; 9]),
    frame_line: Some(LINE),
    accents: &[("air", LINE, 8), ("health", LINE, 6), ("border", LINE, 9), ("deep", LINE, 14)],
    accept: |look| look.text == [238, 238, 238, 255] && look.back == [0, 0, 68, 255],
    ..StyleFacts::new(FONT, LAST, |code| match code {
        1 | 2 | 7 | 10..=14 | 16..=26 | 31 | 33..=58 => char::from_u32(0x20 + code as u32),
        _ => None,
    })
};

/// The look from the cartridge: the font at `font`, 16 bytes a tile, a bit for each dot, eight rows of the letters' faces
/// and then eight of all that is not clear; the palette line at `line`.
pub fn look(rom: &[u8], font: usize, line: usize) -> Option<Look> {
    let mut own = Vec::new();
    for tile in rom.get(font..)?.get(..(LAST + 1) * 16)?.chunks_exact(16) {
        for (face, all) in tile[..8].iter().zip(&tile[8..]) {
            let dot = |bit: u8| match (all >> bit & 1, face >> bit & 1) {
                (0, _) => 0,
                (_, 1) => FACTS.text,
                _ => FACTS.back,
            };
            own.extend([7, 5, 3, 1].map(|bit| dot(bit) << 4 | dot(bit - 1)));
        }
    }
    let at = own.len();
    own.extend(rom.get(line..)?.get(..32)?);
    gamestyle::from_rom(&FACTS, &own, 0, at)
}

/// The look from the video memory of the running game, which holds the same font from tile `font` on (that of its first
/// code): $5C0 for Ecco the Dolphin, $540 for the Mega-CD disc of The Tides of Time. None unless every letter is there
/// and the palette line has the game's white and blue. The line is 0, the cartridges' line for this writing.
pub fn live(vdp: &Source, font: usize) -> Option<Look> {
    for code in (1..=LAST).filter(|&code| (FACTS.letter)(code).is_some()) {
        // The shared reader checks letters and digits only; the marks must be whole too.
        let tile = vdp.vram.get((font + code) * 32..)?.get(..32)?;
        let dots = || tile.iter().flat_map(|&two| [two >> 4, two & 15]);
        if !dots().all(|d| [0, FACTS.text, FACTS.back].contains(&d)) || !dots().any(|d| d == FACTS.text) {
            return None;
        }
    }
    let mut look = gamestyle::read_from(&StyleFacts { font_tile: font, ..FACTS }, vdp).filter(|l| (FACTS.accept)(l))?;
    // The frame's tile is clear on the cartridge; here it may hold anything.
    look.frame.fill(0);
    look.accents.push(("close-figures".into(), look.text));
    Some(look)
}

/// The writing and the sea of the first cartridge's palette line 0, as console words: by colour index, the face, the
/// accents `health`, `air`, `border` and `deep`, and the outline.
const OWN: [(usize, u16); 6] = [(4, 0x0eee), (6, 0x0eac), (8, 0x0e68), (9, 0x0e44), (14, 0x0600), (15, 0x0400)];

/// As `live`, but only the letters' shapes come from the video memory, as strictly; the colours are the cartridges' own
/// (`OWN`), whatever the palette holds. For the disc of The Tides of Time, which colours its letters by the scene.
pub fn shapes(vdp: &Source, font: usize) -> Option<Look> {
    let mut cram = [0; 64];
    for (index, colour) in OWN {
        cram[index] = colour;
    }
    live(&Source { vram: vdp.vram, cram: &cram, reg: vdp.reg }, font)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_look_comes_from_the_cartridge() {
        // Every letter a dot with an outline round it, white on dark blue.
        let mut rom = [[0, 0x20, 0, 0, 0, 0, 0, 0, 0x70, 0x70, 0x70, 0, 0, 0, 0, 0]; LAST + 1].concat();
        let line = rom.len();
        rom.extend([0; 32]);
        rom[line + 8..line + 10].copy_from_slice(&[0x0e, 0xee]);
        assert!(look(&rom, 0, line).is_none());
        rom[line + 30] = 4;
        let look = look(&rom, 0, line).unwrap();
        assert_eq!(look.letters.iter().find(|l| l.0 == 'A').unwrap().1[..3], [0, 0x20, 0]);
    }

    #[test]
    fn the_look_comes_from_the_running_game_only_when_whole() {
        let mut vram = vec![0; 0x10000];
        for code in (1..=LAST).filter(|&code| (FACTS.letter)(code).is_some()) {
            vram[(FONT + code) * 32] = 0x4f;
        }
        let mut cram = [0; 64];
        (cram[4], cram[15]) = (0x0eee, 0x0400);
        let at = |vram: &[u8], cram: &[u16; 64]| live(&Source { vram, cram, reg: &[0; 24] }, FONT);
        let whole = at(&vram, &cram).unwrap();
        // A letter or a mark missing, then the wrong palette.
        for code in [b'A', b'!'] {
            let mut cut = vram.clone();
            cut[(FONT + usize::from(code - b' ')) * 32] = 0;
            assert!(at(&cut, &cram).is_none());
        }
        let mut faded = cram;
        faded[4] = 0x0888;
        assert!(at(&vram, &faded).is_none());
        assert_eq!(at(&vram, &cram), Some(whole.clone()));
        // The same letters $80 tiles lower, as the Mega-CD disc of the second game holds them.
        let mut lower = vec![0; 0x10000];
        lower[0x540 * 32..][..(LAST + 1) * 32].copy_from_slice(&vram[FONT * 32..][..(LAST + 1) * 32]);
        let source = Source { vram: &lower, cram: &cram, reg: &[0; 24] };
        assert_eq!(live(&source, 0x540), Some(whole));
        assert!(live(&source, FONT).is_none());
    }

    #[test]
    fn the_shapes_alone_wear_the_cartridges_colours() {
        let mut vram = vec![0; 0x10000];
        for code in (1..=LAST).filter(|&code| (FACTS.letter)(code).is_some()) {
            vram[(0x540 + code) * 32] = 0x4f;
        }
        // A scene's palette, which `live` does not take.
        let cram = [0x0222; 64];
        let source = Source { vram: &vram, cram: &cram, reg: &[0; 24] };
        assert!(live(&source, 0x540).is_none());
        let look = shapes(&source, 0x540).unwrap();
        assert_eq!((look.text, look.back), ([238, 238, 238, 255], [0, 0, 68, 255]));
        // A letter missing: still no look.
        vram[(0x540 + usize::from(b'A' - b' ')) * 32] = 0;
        assert!(shapes(&Source { vram: &vram, cram: &cram, reg: &[0; 24] }, 0x540).is_none());
    }
}
