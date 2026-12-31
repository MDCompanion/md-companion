// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show of a fight, from work RAM.

use shared::axepages::{AxeFoe, AxeHero, AxeView};
use shared::Bytes;

/// By the game's stage number: the stage on the route, with the branch's letter.
pub static STAGES: &[&str] = &["1", "2A", "2B", "3A", "3B", "4A", "4B", "5A", "5B", "6B", "6A", "7", "8"];
/// Whoever casts: by the pots held, what each foe loses and how many pots are used up.
pub static HARM: &[i32] = &[0, 6, 6, 16, 16, 16, 32];
pub static SPENDS: &[i32] = &[0, 1, 1, 3, 3, 3, 6];
/// Number and record.
pub static PLAYERS: &[[i32; 2]] = &[[1, 0xc7a4], [2, 0xc904]];
/// The four fighters that are not players, $160 bytes each like the players.
pub const FOES: i32 = 0xca64;
/// The table at $EEFAC: the strength a foe has when it appears, by its kind and then its grade.
pub static FULL: &[&[i32]] = &[
    &[64, 80, 96],
    &[72, 96],
    &[64, 80, 96],
    &[64, 80, 96],
    &[64, 80, 96],
    &[16, 16, 20, 20, 24, 24, 32],
    &[12, 12, 16, 16, 20, 20, 28],
    &[64, 72, 80],
    &[64, 72, 80],
    &[24, 24, 24, 32, 32],
    &[24, 48, 24, 48, 64, 48],
    &[16, 32],
    &[100, 127],
    &[100, 127],
    &[16, 32],
];

/// The full strength of the foe whose record is at `at`. None for a kind or grade outside the table.
fn full(ram: &[u8], at: i32) -> Option<i32> {
    // With bit 5 of $C72B set the game gives every foe 2 instead.
    if ram.u8(0xc72b) & 32 != 0 {
        return Some(2);
    }
    FULL.get(ram.u8(at + 0x131) as usize)?.get(ram.u8(at + 0x82) as usize).copied()
}

/// None while no fight is on.
pub fn view(ram: &[u8]) -> Option<AxeView> {
    let stage = *STAGES.get(ram.u16(0xc776) as usize)?;
    if ram.u16(0xdcac) < 4 {
        return None;
    }
    // Across from the camera's left edge; the record at $DC9A keeps that edge plus 256.
    let spot = |at: i32| (ram.u16(at + 0x2e) - ram.u16(0xdca4), ram.u16(at + 0x26));
    // The Magic page supplies the player prefix itself when both players are present.
    let both = PLAYERS.iter().all(|&[_, at]| ram.u8(at) != 0);
    let player = |&[number, at]: &[i32; 2]| {
        let extra = ram.u8(at + 0x13c);
        let (x, z) = spot(at);
        (ram.u8(at) != 0).then(|| AxeHero {
            number,
            name: {
                // Selection table $160FA stores the fighter number plus one.
                let hero = match ram.u8(at + 0x131) {
                    0 => "Proud",
                    2 => "Kain",
                    3 => "Chronos",
                    4 => "Sarah",
                    _ => "Player",
                };
                if both { hero.to_owned() } else { format!("P{number} {hero}") }
            },
            x,
            z,
            lives: if extra == 255 { 0 } else { extra },
            health: ram.u8(at + 0x142),
            magic: ram.u8(at + 0x140),
            most: Some(6),
            harm: Some(HARM),
            spends: Some(SPENDS),
        })
    };
    let players: Vec<_> = PLAYERS.iter().filter_map(player).collect();
    if players.is_empty() {
        return None;
    }
    let foe = |n: i32| {
        let at = FOES + n * 0x160;
        let (kind, left) = (ram.u8(at), ram.u8(at + 0x142));
        let (x, z) = spot(at);
        // A foe with more left than its full strength is not one the table describes.
        (kind != 0 && left != 0).then(|| AxeFoe { x, z, left, full: full(ram, at).filter(|&full| left <= full), id: None })
    };
    Some(AxeView {
        players,
        foes: (0..4).filter_map(foe).collect(),
        // The first figure of the name.
        stage: i32::from(stage.as_bytes()[0] - b'0'),
        stages: 8,
        stage_name: Some(stage),
        continues: Some(ram.u8(0xc77c)),
        health_word: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn full_strength_comes_from_the_table() {
        let mut ram = vec![0; 0x10000];
        // Stage 1 in a fight, player 1, and one foe of kind 5 and grade 4 with 20 left.
        ram[0xdcad] = 4;
        ram[0xc7a4] = 1;
        let at = FOES as usize;
        ram[at] = 1;
        ram[at + 0x131] = 5;
        ram[at + 0x82] = 4;
        ram[at + 0x142] = 20;
        let full = |ram: &[u8]| view(ram).unwrap().foes[0].full;
        assert_eq!(full(&ram), Some(24));
        ram[at + 0x82] = 7;
        assert_eq!(full(&ram), None);
        ram[0xc72b] = 32;
        ram[at + 0x142] = 2;
        assert_eq!(full(&ram), Some(2));
    }
}
