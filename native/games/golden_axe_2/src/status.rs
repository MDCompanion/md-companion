// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show of a fight, from work RAM.

use shared::axepages::{AxeFoe, AxeHero, AxeView};
use shared::{Bytes, View};

pub struct Heroes {
    /// None: which hero the number stands for is not confirmed.
    pub name: Option<&'static str>,
    pub most: i32,
    pub harm: &'static [i32],
}

/// By the hero's number in the player's record: name, most magic books, and the damage of a cast by the books used.
pub static HEROES: &[Heroes] = &[
    Heroes { name: None, most: 8, harm: &[0, 4, 6, 8, 12, 20, 28, 36, 48] },
    Heroes { name: Some("Ax Battler"), most: 5, harm: &[0, 4, 6, 8, 16, 24] },
    Heroes { name: Some("Gilius"), most: 4, harm: &[0, 4, 8, 12, 20] },
];
pub static PLAYERS: &[[i32; 2]] = &[[1, 0x7f4], [2, 0x898]];
/// The five fighters that are not players, $A4 bytes each like the players.
pub const FOES: i32 = 0x93c;

/// Where a fighter is on the screen, and how deep into the ground.
fn spot(ram: &[u8], at: i32) -> (i32, i32) {
    (ram.u16(at + 0x2e) - 0x80, ram.u16(at + 0x30))
}

/// The strength left to the fighter at `at`: the full bars still to come, 8 or 16 points each, and the points left in the
/// current one. 0 without any bar.
fn strength(ram: &[u8], at: i32) -> i32 {
    let bars = ram.u8(at + 0x4a);
    if bars == 0 {
        return 0;
    }
    (bars - 1) * if ram.u8(at + 3) & 128 != 0 { 16 } else { 8 } + ram.u8(at + 0x4b)
}

/// The foe in slot `n` if it is one to show, without its full strength.
fn foe(ram: &[u8], n: i32) -> Option<AxeFoe> {
    let at = FOES + n * 0xa4;
    let (kind, bars) = (ram.u8(at), ram.u8(at + 0x4a));
    let (x, z) = spot(ram, at);
    (kind != 0 && kind < 0x50 && bars != 0).then(|| AxeFoe { x, z, left: strength(ram, at), full: None, id: None })
}

/// None while no fight is on.
pub fn view(ram: &[u8]) -> Option<AxeView> {
    if ram.u16(0x1fec) < 4 {
        return None;
    }
    let hero = |&[number, at]: &[i32; 2]| {
        let hero = HEROES.get(ram.u8(at + 0x83) as usize);
        let (x, z) = spot(ram, at);
        // The game counts the life in play too, but its own counter shows those left after it.
        let lives = ram.u8(at + 0x8c) - 1;
        (lives >= 0).then(|| AxeHero {
            number,
            name: hero.and_then(|h| h.name).map_or(format!("Player {number}"), String::from),
            x,
            z,
            lives,
            health: ram.u8(at + 0x4a),
            magic: ram.u8(at + 0x8e),
            most: hero.map(|h| h.most),
            harm: hero.map(|h| h.harm),
            spends: None,
        })
    };
    let players: Vec<_> = PLAYERS.iter().filter_map(hero).collect();
    if players.is_empty() {
        return None;
    }
    Some(AxeView {
        players,
        foes: (0..5).filter_map(|n| foe(ram, n)).collect(),
        stage: ram.u8(0x76b) + 1,
        stages: 7,
        stage_name: None,
        continues: Some(ram.u8(0x7e8)),
        health_word: Some("life bars"),
    })
}

/// What is known of one of the five slots for foes.
#[derive(Default)]
enum Slot {
    #[default]
    Unknown,
    Empty,
    /// `kind` is the foe's type at +$15, which it keeps from the moment it appears.
    Foe { kind: i32, left: i32, full: Option<i32> },
}

impl Slot {
    fn update(&mut self, ram: &[u8], at: i32) {
        let (kind, left) = (ram.u8(at + 0x15), strength(ram, at));
        *self = if ram.u8(at) == 0 {
            Slot::Empty
        } else {
            match *self {
                Slot::Unknown => Slot::Foe { kind, left, full: None },
                // A new foe is unhurt. One that has no strength yet is waited for.
                Slot::Empty if left > 0 => Slot::Foe { kind, left, full: Some(left) },
                Slot::Empty => Slot::Empty,
                Slot::Foe { kind: was, left: had, full } if was == kind => {
                    Slot::Foe { kind, left, full: if left > had { full.map(|f| f.max(left)) } else { full } }
                }
                // Another foe in a slot that was never seen empty.
                Slot::Foe { .. } => Slot::Foe { kind, left, full: None },
            }
        };
    }

    fn full(&self) -> Option<i32> {
        match *self {
            Slot::Foe { full, .. } => full,
            _ => None,
        }
    }
}

/// The view with each foe's full strength. The game does not keep it, and it cannot be worked out later, so every slot is
/// followed at every read, also while its foe is not shown.
#[derive(Default)]
pub struct Reader {
    slots: [Slot; 5],
    /// The frame of the last read.
    last: u64,
}

impl View for Reader {
    type Seen = Option<AxeView>;

    fn read(&mut self, _rom: &[u8], ram: &[u8], frame: u64) -> Option<AxeView> {
        // A saved state was loaded, or a rewind ended.
        if !matches!(frame.checked_sub(self.last), Some(1..=8)) {
            self.slots = Default::default();
        }
        self.last = frame;
        let Some(mut seen) = view(ram) else {
            self.slots = Default::default();
            return None;
        };
        for (n, slot) in (0..).zip(&mut self.slots) {
            slot.update(ram, FOES + n * 0xa4);
        }
        let shown = (0..5).zip(&self.slots).filter_map(|(n, slot)| foe(ram, n).map(|f| AxeFoe { full: slot.full(), ..f }));
        seen.foes = shown.collect();
        Some(seen)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn full_strength_is_remembered() {
        let mut ram = vec![0; 0x10000];
        // A fight with player 1, and no foe yet.
        ram[0x1fed] = 14;
        ram[0x7f4 + 0x8c] = 1;
        let at = FOES as usize;
        let mut reader = Reader::default();
        let mut shown = |ram: &[u8], frame: u64| reader.read(&[], ram, frame).unwrap().foes.first().map(|f| (f.left, f.full));
        assert_eq!(shown(&ram, 4), None);
        // A foe of 2 bars and 1 point appears, is hurt while hidden, and comes back.
        ram[at] = 1;
        ram[at + 0x15] = 7;
        ram[at + 0x4a] = 2;
        ram[at + 0x4b] = 1;
        assert_eq!(shown(&ram, 8), Some((9, Some(9))));
        ram[at] = 0x50;
        ram[at + 0x4a] = 1;
        ram[at + 0x4b] = 4;
        assert_eq!(shown(&ram, 12), None);
        ram[at] = 1;
        assert_eq!(shown(&ram, 16), Some((4, Some(9))));
        // The slot empties, and the next foe in it is a new one.
        ram[at] = 0;
        assert_eq!(shown(&ram, 20), None);
        ram[at] = 1;
        ram[at + 0x4b] = 6;
        assert_eq!(shown(&ram, 24), Some((6, Some(6))));
        // A jump of frames forgets it.
        assert_eq!(shown(&ram, 1000), Some((6, None)));
    }
}
