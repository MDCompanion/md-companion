// SPDX-License-Identifier: GPL-3.0-only
//! What the pages are told: the shop's figures, where the player is on the part of the level, and the rune bombs' use.

use crate::map::{place, Place};
use crate::memory::{in_play, known_layout, level, BOMBS, SWORD};
use crate::shop::{shop_of, Shop, LION};
use shared::{Bytes, View};

#[derive(Clone)]
pub struct Seen {
    pub shop: Option<Shop>,
    pub at: Option<Place>,
    /// What the rune bombs are good for now.
    pub runes: Option<String>,
    /// The player has asked where things are.
    pub show: bool,
}
// The TypeScript app has no line for the runes, so they are not written out to be compared with it.
say::fields!(Seen { shop, at, show });

#[derive(Default)]
pub struct Reader {
    at: Option<Place>,
    runes: Option<String>,
}

/// Only the Lion Blade makes lightning ($2916), and each lightning takes one rune bomb ($2E4C). Whether it is charged
/// is not said.
fn rune_line(ram: &[u8]) -> Option<String> {
    let bombs = ram.u16(BOMBS);
    match ram.u32(SWORD) as i32 {
        LION => Some(match bombs {
            0 => "Lightning: no rune bomb".into(),
            1 => "Lightning: 1 rune bomb".into(),
            _ => format!("Lightning: {bombs} rune bombs"),
        }),
        0..=5 if bombs > 0 => Some(format!("Rune bombs: {bombs}. Only the Lion Blade uses them.")),
        _ => None,
    }
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let mut shop = None;
        if known_layout(rom) {
            shop = shop_of(rom, ram);
            if in_play(ram) {
                self.at = place(ram);
                self.runes = rune_line(ram);
            } else if level(ram) == 0 {
                self.at = None;
                self.runes = None;
            }
        }
        Seen { shop, at: self.at.clone(), runes: self.runes.clone(), show: false }
    }
}
