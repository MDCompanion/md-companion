// SPDX-License-Identifier: GPL-3.0-only
//! What the Map page shows: the player's place on the stage, the key and the monks.

use crate::level::playing;
use shared::{Bytes, View};

/// The address of the player's record: x at +0 counted along the stage, y at +4 down the picture, at the head.
const PLAYER: i32 = 0x1106;
/// From the record's y down to the middle of the figure.
const BODY: i32 = 28;

#[derive(Clone, Default, PartialEq)]
pub struct Place {
    /// The game's own number of the stage, 1 to 12.
    pub stage: i32,
    /// The player, and the left edge of the console's picture, in pixels of the stage.
    pub x: i32,
    pub y: i32,
    pub screen_x: i32,
    /// None in a guardian's room, or when the words cannot be right.
    pub tally: Option<Tally>,
}
say::fields!(Place { stage, x, y, screen_x, tally });

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Tally {
    /// Halves of the key held, 0 to 2: the word at $113A that the status bar draws its ring from ($B53B0).
    pub key: i32,
    /// Monks freed in this stage, and how many the stage has.
    pub freed: i32,
    pub monks: i32,
}
say::fields!(Tally { key, freed, monks });

/// The key and the monks of a long stage.
fn tally(ram: &[u8], stage: i32) -> Option<Tally> {
    let [key, freed, monks] = [0x113a, 0x1128, 0x112a].map(|at| ram.u16(at));
    let possible = (1..=8).contains(&stage) && key <= 2 && (2..=3).contains(&monks) && freed <= monks;
    possible.then_some(Tally { key, freed, monks })
}

fn place(ram: &[u8]) -> Option<Place> {
    let stage = playing(ram)?.number;
    let at = ram.u16(PLAYER + 2);
    Some(Place { stage, x: ram.s16(at), y: ram.s16(at + 4) + BODY, screen_x: ram.u16(0x11d2), tally: tally(ram, stage) })
}

#[derive(Clone, Default)]
pub struct Seen {
    pub at: Option<Place>,
}
say::fields!(Seen { at });

pub struct Reader;

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, _rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        Seen { at: place(ram) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Work RAM with these words for the key, the monks freed and the monks of the stage.
    fn ram(words: [u8; 3]) -> Vec<u8> {
        let mut ram = vec![0; 0x10000];
        for (at, word) in [0x113a, 0x1128, 0x112a].into_iter().zip(words) {
            ram[at + 1] = word;
        }
        ram
    }

    #[test]
    fn the_key_and_the_monks_of_a_long_stage_are_read() {
        assert_eq!(tally(&ram([1, 1, 2]), 1), Some(Tally { key: 1, freed: 1, monks: 2 }));
    }

    #[test]
    fn impossible_words_are_not_offered() {
        assert_eq!(tally(&ram([3, 4, 2]), 1), None);
    }

    #[test]
    fn a_guardians_room_has_neither() {
        assert_eq!(tally(&ram([0, 0, 1]), 9), None);
    }
}
