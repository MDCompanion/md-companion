// SPDX-License-Identifier: GPL-3.0-only
//! The game's own look: its font, whose tiles are the letters' codes, and its windows.
//!
//! On the field and in towns a window is a plain rounded box, one corner tile mirrored, white on grey. In a battle it lies on
//! the window plane, pale yellow on dark blue, with sides mirrored left to right only. A counter has a cream edge on teal,
//! worn only while the party stands there.

use super::read::compare::at_counter;
use crate::japanese::{letter, sounded};
use mdpages::gamestyle::{self, StyleFacts, StyleWatch};
use mdpages::ui::Look;
use mdpages::Console;

const FIELD: StyleFacts = StyleFacts {
    text: 1,
    back: 2,
    accept: edges_are_lines,
    ..StyleFacts::new(0, 0x7a, |code| Some(code as u8 as char).filter(|c| c.is_ascii_alphanumeric() || "!\"',-./:;?[]".contains(*c)))
};
const BATTLE: StyleFacts =
    StyleFacts { accept: |_| true, frame: Some([0x96, 0x97, 0x896, 0x98, 0x1f, 0x898, 0x99, 0x9a, 0x899]), ..FIELD };
const COUNTER: StyleFacts =
    StyleFacts { accept: |_| true, frame: Some([0x1099, 0x109a, 0x1899, 0x98, 0x1f, 0x898, 0x99, 0x9a, 0x899]), ..FIELD };

/// The Japanese font has kana under the ASCII codes, and its Latin letters, capitals only, elsewhere.
const JAPAN_FIELD: StyleFacts = StyleFacts { last_code: 0xb9, letter, ..FIELD };
const JAPAN_BATTLE: StyleFacts =
    StyleFacts { accept: |_| true, frame: Some([0x26, 0x27, 0x826, 0x28, 0x1f, 0x828, 0x29, 0x2a, 0x829]), ..JAPAN_FIELD };
const JAPAN_COUNTER: StyleFacts =
    StyleFacts { accept: |_| true, frame: Some([0x1029, 0x102a, 0x1829, 0x28, 0x1f, 0x828, 0x29, 0x2a, 0x829]), ..JAPAN_FIELD };

/// False for a frame with something in its edges that does not repeat along the box: the equip page writes its headings
/// over them.
fn edges_are_lines(look: &Look) -> bool {
    const SIDE: usize = 24;
    let at = |x: usize, y: usize| look.frame.get(y * SIDE + x);
    let outer = || (0..8).chain(16..SIDE);
    (8..16).all(|along| outer().all(|deep| at(along, deep) == at(8, deep) && at(deep, along) == at(deep, 8)))
}

/// The letters with a sound mark, which the game draws on the row above, and the long mark and the dot of names. A letter
/// moves a dot to the left and its mark takes the corner.
fn more_letters(letters: &[(char, [u8; 16])]) -> Vec<(char, [u8; 16])> {
    const MARKS: [[u8; 3]; 2] = [[0b101, 0b101, 0], [0b010, 0b101, 0b010]];
    let mut more = Vec::new();
    for &(letter, rows) in letters {
        match letter {
            '-' => more.push(('ー', rows)),
            '.' => more.push(('・', rows)),
            _ => {}
        }
        for (mark, half) in MARKS.iter().zip([false, true]) {
            let with = sounded(letter, half);
            if with != letter {
                let mut rows = rows.map(|row| row << 1);
                rows.iter_mut().zip(mark).for_each(|(row, dots)| *row = *row & 0xf0 | dots);
                more.push((with, rows));
            }
        }
    }
    more
}

#[derive(Default)]
pub struct Looks {
    usual: StyleWatch,
    counter: StyleWatch,
    /// The one worn now.
    worn: Option<Look>,
}

impl Looks {
    pub fn worn(&self) -> Option<&Look> {
        self.worn.as_ref()
    }

    /// Before the game draws a window, take the field menu directly from the cartridge.
    /// Its tiles are uncompressed. The US corner lies beyond the last letter.
    pub fn start(&mut self, rom: &[u8], japanese: bool) {
        let (font, line, corner, field) = if japanese {
            (0x40000, 0x39a58, 0x2b, JAPAN_FIELD)
        } else {
            (0x66000, 0x39a30, 0x9b, FIELD)
        };
        let menu = StyleFacts {
            last_code: field.last_code.max(usize::from(corner)),
            frame: Some([corner, 0x1f, corner | 0x800, 0x1f, 0x1f, 0x1f, corner | 0x1000, 0x1f, corner | 0x1800]),
            frame_line: Some(0),
            ..field
        };
        if let Some(look) = gamestyle::from_rom(&menu, rom, font, line) {
            self.usual.start_with(look);
            self.wear(false, japanese);
        }
    }

    pub fn after_frame(&mut self, c: &Console, japanese: bool) {
        let window_plane = c.vdp.reg[17] & 0x1f != 0 || c.vdp.reg[18] & 0x1f != 0;
        let counter = at_counter(c.ram);
        let facts = match (window_plane, counter, japanese) {
            (true, _, false) => &BATTLE,
            (true, _, true) => &JAPAN_BATTLE,
            (_, true, false) => &COUNTER,
            (_, true, true) => &JAPAN_COUNTER,
            (_, _, false) => &FIELD,
            (_, _, true) => &JAPAN_FIELD,
        };
        let watch = if counter { &mut self.counter } else { &mut self.usual };
        watch.after_frame(facts, c);
        self.wear(counter, japanese);
    }

    fn wear(&mut self, counter: bool, japanese: bool) {
        let now = self.counter.look().filter(|_| counter).or(self.usual.look());
        let same = self.worn.as_ref().zip(now).is_some_and(|(worn, now)| (worn.text, worn.back, &worn.frame) == (now.text, now.back, &now.frame) && worn.palette == now.palette);
        if same || now.is_none() {
            return;
        }
        self.worn = now.cloned();
        if let Some(look) = self.worn.as_mut().filter(|_| japanese) {
            look.letters.extend(more_letters(&look.letters));
        }
    }
}
