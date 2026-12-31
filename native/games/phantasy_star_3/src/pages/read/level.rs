// SPDX-License-Identifier: GPL-3.0-only
//! The figures before and after a level gained, which the game does not show.

use super::cart::Cart;
use super::compare::{is_menu, level_table, Compare};
use super::gear::{capital, cell, list, percent, row};
use super::techniques::strength;
use super::party::called;
use crate::ram::*;
use shared::Bytes;

const LABELS: [&str; 7] = ["HP", "TP", "Damage", "Defence", "Speed", "Skill", "Luck"];
const DAMAGE: usize = 2;
const GUARD: usize = 3;
/// Frames the table stays after the battle, for a player who stands still.
const STAYS: u64 = 480;

#[derive(Clone)]
struct Standing {
    who: i32,
    name: String,
    level: i32,
    /// By `LABELS`.
    figures: [i32; 7],
    hp: i32,
    weapon: i32,
    techniques: Vec<i32>,
}

fn standing(ram: &[u8], index: i32, cart: &Cart) -> Standing {
    let at = LEADER + index * RECORD_BYTES;
    let who = ram.u8(at + WHO);
    let tp = if who & CASTERS != 0 { ram.u16(at + TP_MOST) } else { 0 };
    let [speed, skill, luck] = [SPEED, SKILL, LUCK].map(|of| ram.u8(at + of));
    Standing {
        who,
        name: called(ram, at, cart.japanese, cart.look.as_ref(), index + 1),
        level: ram.u16(at + LEVEL),
        figures: [ram.u16(at + HP_MOST), tp, ram.u16(at + ATTACK), ram.u16(at + DEFENCE), speed, skill, luck],
        hp: ram.u16(at + HP),
        weapon: ram.u16(at + WEAPON),
        techniques: (0..16).map(|i| strength(ram, index, i)).collect(),
    }
}

/// Watches the party through a battle.
#[derive(Default)]
pub struct Levels {
    last: Vec<Standing>,
    /// By member, as they were and as they are.
    gained: Vec<(usize, Standing, Standing)>,
    battle: bool,
    until: u64,
    /// Where the leader stood when the player could walk again.
    stood: Option<u32>,
}

impl Levels {
    /// The player has seen the table.
    pub fn dismiss(&mut self) {
        self.gained.clear();
    }

    /// Another moment was loaded: what was seen before says nothing of now.
    pub fn reset(&mut self) {
        *self = Levels::default();
    }

    pub fn look(&mut self, frame: u64, rom: &[u8], ram: &[u8], cart: &Cart) -> Option<Compare> {
        let battle = in_battle(ram);
        if battle && !std::mem::replace(&mut self.battle, battle) {
            self.gained.clear();
        }
        self.battle = battle;
        let now: Vec<Standing> = (0..party_size(ram)).map(|i| standing(ram, i, cart)).collect();
        if battle {
            for (i, (after, before)) in now.iter().zip(&self.last).enumerate() {
                if before.who == after.who && after.level > before.level && before.level > 0 {
                    match self.gained.iter_mut().find(|g| g.0 == i) {
                        Some(known) => known.2 = after.clone(),
                        None => self.gained.push((i, before.clone(), after.clone())),
                    }
                }
            }
            (self.until, self.stood) = (frame + STAYS, None);
        } else if !self.gained.is_empty() {
            // The player has moved on: a menu or a shop opened, or a step taken.
            let here = ram.u32(LEADER + X);
            let stepped = free(ram) && *self.stood.get_or_insert(here) != here;
            if is_menu(ram.u16(SCENE)) || stepped {
                self.gained.clear();
            }
        }
        self.last = now;
        (!self.gained.is_empty() && frame <= self.until).then(|| self.table(rom, cart))
    }

    fn table(&self, rom: &[u8], cart: &Cart) -> Compare {
        let hurt = self.gained.iter().any(|(_, _, after)| after.hp < after.figures[0]);
        let mut notes: Vec<String> = hurt.then(|| "A level does not refill HP.".into()).into_iter().collect();
        let [(_, before, after)] = &self.gained[..] else {
            let shown = [0, DAMAGE, GUARD];
            let line = |(_, before, after): &(usize, Standing, Standing)| {
                row(&format!("{} {}", after.name, after.level), shown.map(|i| cell(before.figures[i], after.figures[i])).into())
            };
            let rows = self.gained.iter().map(line).collect();
            let names: Vec<String> = self.gained.iter().map(|g| g.2.name.clone()).collect();
            let heads = shown.map(|i| LABELS[i].to_string()).into();
            return level_table("Levels gained".into(), format!("{} members", names.len()), heads, rows, format!("{} grew stronger", list(&names)), notes);
        };
        // The weapon stays: only the strength in the blow grows.
        let own = |s: &Standing| s.figures[DAMAGE] - s.weapon + 30;
        let guard = |s: &Standing| s.figures[GUARD] + 30;
        let hits = f64::from(own(after)) / f64::from(own(before));
        let hurt = f64::from(guard(before)) / f64::from(guard(after));
        let (mut words, mut sums) = (Vec::new(), Vec::new());
        if hits > 1.0 {
            words.push(format!("Hits {} harder", percent(hits)));
            sums.push(format!("A blow goes by the member's own damage plus 30: {} to {}.", own(before), own(after)));
        }
        if hurt < 1.0 {
            words.push(format!("hurt {} less by blows", percent(hurt)));
            sums.push(format!("A blow taken goes by defence plus 30: {} to {}.", guard(before), guard(after)));
        }
        if !sums.is_empty() {
            notes.push(sums.join(" "));
        }
        let grown = (0..16).filter(|&i| after.techniques[i] > before.techniques[i]).map(|i| cart.technique(rom, i as i32));
        let grown: Vec<String> = grown.collect();
        if !grown.is_empty() {
            notes.push(format!("Stronger: {}.", grown.join(", ")));
        }
        let shown = (0..7).filter(|&i| before.figures[i] != 0 || after.figures[i] != 0);
        let rows = shown.map(|i| row(LABELS[i], vec![cell(before.figures[i], after.figures[i])])).collect();
        let verdict = if words.is_empty() { "A little stronger".into() } else { capital(&words.join(", ")) };
        let heads = ["Before", "Now"].map(String::from).into();
        level_table(after.name.clone(), format!("Level {} to {}", before.level, after.level), heads, rows, verdict, notes)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_level_is_shown_until_the_player_goes_on() {
        let mut rom = vec![0; 0xc0000];
        let mut long = |at: usize, code: u16, to: u32| {
            rom[at..at + 2].copy_from_slice(&code.to_be_bytes());
            rom[at + 2..at + 6].copy_from_slice(&to.to_be_bytes());
        };
        for (at, code) in [(0x9810, 0x45f9), (0xa9d6, 0x41f9), (0xc90e, 0x41f9), (0x18098, 0x31fc), (0xbde0, 0x297c)] {
            long(at, code, 0x30000);
        }
        let cart = Cart::find(&rom).unwrap();
        let mut ram = vec![0u8; 0x10000];
        let put = |ram: &mut Vec<u8>, at: i32, word: u16| ram[at as usize..at as usize + 2].copy_from_slice(&word.to_be_bytes());
        for (at, word) in [(HP_MOST, 40), (HP, 20), (ATTACK, 30), (DEFENCE, 10), (LEVEL, 3)] {
            put(&mut ram, LEADER + at, word);
        }
        ram[(LEADER + NAME) as usize..][..5].copy_from_slice(b"Rhys\xfc");
        let mut levels = Levels::default();
        put(&mut ram, SCENE, 562);
        assert!(levels.look(4, &rom, &ram, &cart).is_none());
        put(&mut ram, LEADER + LEVEL, 4);
        put(&mut ram, LEADER + ATTACK, 60);
        let shown = levels.look(8, &rom, &ram, &cart).unwrap();
        assert_eq!((&shown.table.sub[..], &shown.table.verdict[..]), ("Level 3 to 4", "Hits 50% harder"));
        put(&mut ram, SCENE, 0);
        assert!(levels.look(12, &rom, &ram, &cart).is_some());
        put(&mut ram, SCENE, 0x202);
        assert!(levels.look(16, &rom, &ram, &cart).is_none());
    }
}
