// SPDX-License-Identifier: GPL-3.0-only
//! The party and the enemies of a battle.

use crate::japanese::{name, shown};
use crate::pages::tables::HEROES;
use crate::ram::*;
use mdpages::ui::Look;
use shared::starpages::{Enemy, Member};
use shared::Bytes;

/// The name in the record at `at`. The first record is the generation's hero; who the others are is not said.
pub fn called(ram: &[u8], at: i32, japanese: bool, look: Option<&Look>, empty: i32) -> String {
    let record = (at - LEADER) / RECORD_BYTES;
    let hero = HEROES.get(ram.u16(GENERATION) as usize).filter(|_| record == 0);
    let ours = || hero.map_or_else(|| format!("Member {}", record + 1), |hero| hero.to_string());
    shown(name(ram, at + NAME, 8, japanese), look, ours, || empty.to_string())
}

/// The party in the game's order; empty when the records do not look like one. The game keeps no other condition of a
/// member than the hit points.
pub fn party(ram: &[u8], japanese: bool, look: Option<&Look>) -> Vec<Member> {
    let member = |i: i32| {
        let record = ram.u16(PARTY + i * 2);
        let at = LEADER - RECORD_BYTES + record;
        let (hp, hp_max, level) = (ram.u16(at + HP), ram.u16(at + HP_MOST), ram.u16(at + LEVEL));
        let found = record % RECORD_BYTES == 0 && (1..=MOST_MEMBERS).contains(&(record / RECORD_BYTES));
        if !found || !(1..=9999).contains(&hp_max) || !(1..=999).contains(&level) {
            return None;
        }
        let casts = ram.u8(at + WHO) & CASTERS != 0;
        let points = |at: i32| if casts { ram.u16(at) } else { 0 };
        Some(Member {
            name: called(ram, at, japanese, look, i + 1),
            level,
            hp,
            hp_max,
            tp: points(at + TP),
            tp_max: points(at + TP_MOST),
            down: hp == 0,
            ..Member::default()
        })
    };
    (0..party_size(ram)).map(member).collect::<Option<_>>().unwrap_or_default()
}

/// The enemies' objects in use, with their hit points now.
pub fn foes(ram: &[u8]) -> impl Iterator<Item = (i32, i32)> + '_ {
    let all = (0..MOST_ENEMIES).map(|n| ENEMIES + n * ENEMY_BYTES);
    all.filter(|&at| ram.u8(at) & 0x80 != 0).map(|at| (at, ram.s16(at + HP).max(0)))
}

/// To be asked only in a battle. Attacks have objects in the same table; an enemy's two addresses lie in the cartridge,
/// behind its header.
pub fn enemies(rom: &[u8], ram: &[u8], japanese: bool, look: Option<&Look>) -> Vec<Enemy> {
    let mut out: Vec<Enemy> = Vec::new();
    for (at, hp) in foes(ram) {
        let [named, data] = [ENEMY_NAME, ENEMY_DATA].map(|of| ram.address(at + of));
        let inside = |at: i32| (0x200..rom.len() as i32 - 0x0c).contains(&at);
        if inside(named) && inside(data) {
            let ours = || format!("Enemy {}", out.len() + 1);
            let name = shown(name(rom, named, 12, japanese), look, ours, ours);
            out.push(Enemy { name, hp, hp_max: rom.u16(data + 0x0a) });
        }
    }
    out
}
