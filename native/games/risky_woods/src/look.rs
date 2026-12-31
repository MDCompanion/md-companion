// SPDX-License-Identifier: GPL-3.0-only
//! The thin capitals of the title menu and the options, read from the running console. They have no window.

use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Look};

/// The tile before 'A'. The letters, the figures, the colon and the full stop follow in one row.
const FIRST: usize = 0x368;

fn character(code: usize) -> Option<char> {
    match code {
        1..=26 => Some((b'A' + code as u8 - 1) as char),
        27..=36 => Some((b'0' + code as u8 - 27) as char),
        37 => Some(':'),
        38 => Some('.'),
        _ => None,
    }
}

const FACTS: StyleFacts = StyleFacts {
    text: 15,
    back: 0,
    // The thinner parts of a stroke, and the faint corners that are left out.
    edges: &[10, 14],
    shadows: &[3, 6, 12],
    capitals: true,
    frame: Some([0; 9]),
    frame_line: Some(0),
    ..StyleFacts::new(FIRST, 38, character)
};

/// Words of the title menu, or of the options: row and column of plane B. "O" begins both ON and OFF.
const SCREENS: [&[(usize, usize, &str)]; 2] = [
    &[(18, 17, "START"), (19, 17, "OPTIONS")],
    &[(21, 9, "MUSIC:"), (21, 18, "O"), (25, 9, "CONTROL:"), (25, 18, "FIRE")],
];

/// Whether the plane shows these words.
fn shows(v: &Source, &(row, column, words): &(usize, usize, &str)) -> bool {
    let plane = usize::from(v.reg[4] & 7) << 13;
    words.chars().enumerate().all(|(i, letter)| {
        let code = (1..=38).find(|&code| character(code) == Some(letter));
        let at = plane + 2 * (row * 64 + column + i);
        let cell = v.vram.get(at..at + 2).map(|two| usize::from(u16::from_be_bytes([two[0], two[1]])));
        code.is_some_and(|code| cell == Some(FIRST + code))
    })
}

fn menu(v: &Source) -> Option<Look> {
    // The picture on, 320 wide, planes 64 cells wide, and the letters' white at its full strength.
    if v.reg[1] & 0x40 == 0 || v.reg[12] & 0x81 != 0x81 || v.reg[16] & 3 != 1 || v.cram[15] != 0x0eee {
        return None;
    }
    if !SCREENS.iter().any(|words| words.iter().all(|word| shows(v, word))) {
        return None;
    }
    let mut look = read_from(&FACTS, v)?;
    // No window on these screens.
    look.frame.fill(0);
    let whole = look.letters.iter().all(|(_, rows)| rows.iter().any(|&row| row != 0));
    (whole && contrast(look.text, look.back) >= 4.5).then_some(look)
}

pub fn title(v: &mdpages::Console) -> Option<Look> {
    menu(&Source { vram: &v.vdp.vram[..], cram: &v.vdp.cram, reg: &v.vdp.reg[..] })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn made_up_letters_are_read_only_under_the_menu_words() {
        let mut vram = vec![0; 0x10000];
        for code in 1..=38 {
            // One white dot, a grey one and a faint one.
            vram[(FIRST + code) * 32..][..2].copy_from_slice(&[0xfa, 0x30]);
        }
        let mut cram = [0; 64];
        cram[15] = 0x0eee;
        let mut reg = [0; 24];
        (reg[1], reg[12], reg[16]) = (0x40, 0x81, 1);
        assert!(menu(&Source { vram: &vram, cram: &cram, reg: &reg }).is_none());
        for &(row, column, words) in SCREENS[0] {
            for (i, letter) in words.bytes().enumerate() {
                let tile = FIRST as u16 + u16::from(letter - b'A' + 1);
                vram[2 * (row * 64 + column + i)..][..2].copy_from_slice(&tile.to_be_bytes());
            }
        }
        let look = menu(&Source { vram: &vram, cram: &cram, reg: &reg }).unwrap();
        let a = look.letters.iter().find(|(letter, _)| *letter == 'a').unwrap();
        assert_eq!(a.1[0], 0xc0);
        cram[15] = 0x0888;
        assert!(menu(&Source { vram: &vram, cram: &cram, reg: &reg }).is_none());
    }
}
