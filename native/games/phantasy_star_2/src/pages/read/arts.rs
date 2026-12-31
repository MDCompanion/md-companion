// SPDX-License-Identifier: GPL-3.0-only
//! The technique under the cursor of the game's list: what it costs, what it does and whom it would help or harm
//! (`Win_MapTechList`, `Win_MapTechList2`, `Win_BattleTechList` and `CommandAction_Technique` of jon13doe/SEGA_ps2_disasm).

use mdpages::say;
use super::battle::{aimed, Aimed, TECHNIQUES};
use super::party::Names;
use crate::pages::tables::ART_EFFECTS;
use crate::ram::*;
use shared::starpages::Member;
use shared::Bytes;

/// The menus: what window is on top, its kind, whether it is still opening, the cursor's row and the last one.
pub const WINDOW: i32 = 0xde54;
pub const WINDOW_KIND: i32 = 0xde56;
pub const WINDOW_OPENS: i32 = 0xde10;
pub const CURSOR: i32 = 0xde50;
/// Numbers of techniques.
const HEALS: core::ops::RangeInclusive<i32> = 39..=44;
const SACRIFICE: core::ops::RangeInclusive<i32> = 45..=46;
const ANTI: i32 = 47;
const REVER: i32 = 48;
const MEGID: i32 = 52;

#[derive(Clone, Debug, PartialEq)]
pub struct Target {
    pub name: String,
    pub hp: i32,
    pub max: i32,
    pub result: String,
}
say::fields!(Target { name, hp, max, result });

#[derive(Clone, Debug, PartialEq)]
pub struct Art {
    pub caster: String,
    pub name: String,
    pub cost: i32,
    pub tp: i32,
    /// How often it can be paid for.
    pub casts: i32,
    pub effect: &'static str,
    /// It costs the caster's life or the party's health.
    pub danger: bool,
    pub targets: Vec<Target>,
    /// In a battle, for one that harms: what it would take from each group.
    pub reach: Vec<Aimed>,
}
say::fields!(Art { caster, name, cost, tp, casts, effect, danger, targets, reach });

pub fn name(rom: &[u8], art: i32) -> String {
    let letters = (0..5).map(|i| rom.u8(TECHNIQUES + art * 8 + i)).take_while(|c| (11..=36).contains(c));
    letters.map(|c| (54 + c as u8) as char).collect()
}

/// The routine that loads the table of techniques names the one read here.
pub fn reads(rom: &[u8]) -> bool {
    // $FF1C loads the table that this file reads.
    rom.len() > 0xff28 && rom.u16(0xff22) == 0x47f9 && rom.address(0xff24) == TECHNIQUES
}

pub fn art(rom: &[u8], ram: &[u8], party: &[Member], names: &Names) -> Option<Art> {
    let window = ram.u16(WINDOW);
    let battle = window == 0x66;
    let listed = battle || matches!(window, 0x12 | 0x13);
    let mode = if battle { MODE_BATTLE } else { MODE_MAP };
    if !listed || ram.u16(WINDOW_KIND) != 2 || ram.u16(WINDOW_OPENS) != 0 || ram.u8(MODE) != mode {
        return None;
    }
    let caster = ram.u16(0xde60);
    let member = (0..party.len()).find(|&i| caster < 8 && ram.u16(PARTY + i as i32 * 2) == caster).map(|i| &party[i])?;
    // The byte for the technique itself changes only when it is chosen, so this follows the list's pages and cursor.
    let (row, last) = (ram.u8(CURSOR), ram.u8(CURSOR + 1));
    let offset = if battle { ram.u16(0xdeec) } else if window == 0x13 { 8 } else { 0 };
    let paged = offset != 0 || last == if battle { 4 } else { 8 };
    if row > last || paged && row == 0 {
        return None;
    }
    let index = offset + row - i32::from(paged);
    let count = ram.u8(RECORDS + caster * RECORD_BYTES + if battle { BATTLE_ARTS } else { MAP_ARTS }) & 31;
    if !(0..count.min(16)).contains(&index) {
        return None;
    }
    let id = ram.u8(ARTS + 32 * caster + if battle { 16 } else { 0 } + index) & 63;
    let effect = *ART_EFFECTS.get(id as usize).filter(|e| !e.is_empty())?;
    if !reads(rom) {
        return None;
    }
    let row = TECHNIQUES + id * 8;
    let (name, cost, power) = (name(rom, id), rom.u8(row + 5), rom.u8(row + 7));
    if name.is_empty() || cost == 0 {
        return None;
    }
    let result = |m: &Member| {
        let missing = m.hp_max - m.hp;
        match id {
            REVER => if m.down { "Revive" } else { "Alive" }.into(),
            _ if m.down => "Fallen".into(),
            ANTI => if m.poisoned { "Cure poison" } else { "No poison" }.into(),
            _ if missing == 0 => "Full".into(),
            _ => format!("+{} HP", if power == 255 { missing } else { missing.min(power) }),
        }
    };
    let helps = HEALS.contains(&id) || matches!(id, ANTI | REVER);
    let targets = party.iter().filter(|_| helps).map(|m| Target { name: m.name.clone(), hp: m.hp, max: m.hp_max, result: result(m) }).collect();
    let casts = member.tp / cost;
    Some(Art {
        caster: member.name.clone(),
        name,
        cost,
        tp: member.tp,
        casts: if SACRIFICE.contains(&id) { casts.min(1) } else { casts },
        effect,
        danger: SACRIFICE.contains(&id) || id == MEGID,
        targets,
        reach: if battle { aimed(rom, ram, id, caster, names) } else { Vec::new() },
    })
}
