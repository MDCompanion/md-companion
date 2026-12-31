// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show, read from work RAM and the game's own table of shots.

use shared::facts::Edit;
use shared::weaponcards::{harm_text, Arms, Card, Seen};
use shared::{Bytes, View};

const PLANETS: [&str; 5] = ["Hydra", "Gorgon", "Seiren", "Haides", "Ellis"];

pub const STAGE: i32 = 0xf2a0;
const SCORE: i32 = 0xf2a4;
const LIVES: i32 = 0xf2b4;
/// The score that gives the next life; 0 before a game.
const NEXT_LIFE: i32 = 0xf2b6;
/// The slot in use.
const USING: i32 = 0xf2ba;
/// A bit for each weapon slot, in a byte of their own.
const WEAPONS: i32 = 0xf2bd;
/// 0 for Normal; Hard and Mania have others.
const DIFFICULTY: i32 = 0xf10e;
/// Pickup 7 sets this to 1 ($40DE), enabling both Claws' shots ($19EC). Death sets it to 2.
pub(crate) const SHIP_STATE: i32 = 0xa802;
/// Hits the shield still takes. Pickup 5 sets it to 3 ($40A8), every hit takes one ($418C), and the ship is lost only
/// when a hit comes at 0.
pub(crate) const SHIELD: i32 = 0xa804;

/// The five weapon slots in the order the C button cycles them. Slots 0 and 1 are always held; their bits mean the
/// upgrade. Slots 2 to 4 are held when their bit is set.
fn weapon_name(slot: i32, bits: i32) -> &'static str {
    match slot {
        0 if bits & 1 != 0 => "Sever",
        0 => "Twin Shot",
        1 if bits & 2 != 0 => "Lancer",
        1 => "Back Fire",
        2 => "Wave",
        3 => "Fire",
        4 => "Hunter",
        _ => "",
    }
}

/// What a weapon does and the kinds of shot it fires, in the game's own firing order (ROM table at $1954).
fn fires(weapon: &str) -> (&'static str, &'static [i32]) {
    match weapon {
        "Twin Shot" => ("Two shots ahead", &[4]),
        "Back Fire" => ("Ahead and behind", &[6, 7]),
        "Sever" => ("Lasers ahead", &[5]),
        "Lancer" => ("Lasers ahead and behind", &[8, 9]),
        "Wave" => ("Waves ahead", &[10, 11]),
        "Fire" => ("Fire ahead, up and down", &[4, 14, 15]),
        _ => ("Seeks targets", &[18]),
    }
}

pub(crate) fn knows_harm(rom: &[u8]) -> bool {
    rom.u16(0x437e) == 0x936a
}

/// A kind's harm is read from the ROM's shot table ($1FFA, 16 bytes a kind from kind 4, fifth word), which a hit takes off
/// the target's strength ($437A).
fn harm(rom: &[u8], ram: &[u8], kinds: &[i32]) -> Option<String> {
    // Only where the code that takes a hit off a target is the one that was read.
    if !knows_harm(rom) {
        return None;
    }
    // The game adds half again in this case when it makes a shot ($1FD6).
    let more = ram.u8(0xf1ed) & 0x80 != 0 && ram.u16(0xf29e) == 0;
    let of = |kind: &i32| {
        let base = rom.u16(0x1ffa + (kind - 4) * 16 + 8);
        if more { base + (base >> 1) } else { base }
    };
    harm_text(kinds.iter().map(of).collect())
}

/// Read the death routine actually installed in the console. A menu change can be pending or refused.
fn keeping(rom: &[u8], hard: bool) -> Option<bool> {
    let routine = if hard { 0x41dc } else { 0x41ce };
    let tweak = crate::game::TWEAKS.iter().find(|t| t.id == "keep-weapons")?;
    let choice = tweak.choices.iter().find(|c| c.value == "on")?;
    let Edit { at, expect, put } = *choice.patch.edits.iter().find(|e| e.at() == routine)? else { return None };
    let code = rom.get(at as usize..)?;
    if code.starts_with(put) {
        Some(true)
    } else if code.starts_with(expect) {
        Some(false)
    } else {
        None
    }
}

/// Whether both death routines are ones that were read, with or without Keep weapons.
pub(crate) fn knows_deaths(rom: &[u8]) -> bool {
    keeping(rom, false).is_some() && keeping(rom, true).is_some()
}

/// Normal takes the selected upgrade or weapon. Hard and Mania clear all weapon bits.
/// Death clears the Claws at $4196 before either weapon routine, even with Keep weapons.
pub(crate) fn weapon_loss(rom: &[u8], ram: &[u8]) -> (Option<bool>, Option<String>) {
    let (bits, using) = (ram.u8(WEAPONS) & 31, ram.u16(USING));
    let hard = ram.u16(DIFFICULTY) != 0;
    let keep = keeping(rom, hard);
    let mut gone = if keep == Some(true) || bits == 0 {
        None
    } else if hard {
        Some("Every weapon you found".to_string())
    } else if using >= 5 || bits & (1 << using) == 0 {
        None
    } else if using < 2 {
        Some(format!("{} (back to {})", weapon_name(using, bits), weapon_name(using, 0)))
    } else {
        Some(weapon_name(using, bits).to_string())
    };
    if ram.u16(SHIP_STATE) == 1 {
        match &mut gone {
            Some(loss) => loss.push_str(" and the Claws"),
            None => gone = Some("Claws".into()),
        }
    }
    (keep, gone)
}

fn arms(rom: &[u8], ram: &[u8]) -> Arms {
    let (bits, using) = (ram.u8(WEAPONS), ram.u16(USING));
    let card = |slot: i32| {
        if slot > 1 && bits & 1 << slot == 0 {
            return Card::NOT_FOUND;
        }
        let name = weapon_name(slot, bits);
        let (does, kinds) = fires(name);
        Card { name: Some(name), using: slot == using, does, harm: harm(rom, ram, kinds) }
    };
    let (keep, gone) = weapon_loss(rom, ram);
    let lost = match (keep, gone) {
        (Some(true), None) => "You keep your weapons and your selection after a death.".into(),
        (Some(true), Some(_)) => "You lose the Claws but keep your weapons and selection.".into(),
        (_, None) => "A lost ship takes no weapon.".into(),
        (None, Some(_)) if ram.u16(SHIP_STATE) == 1 => "You lose the Claws. Other weapon loss is unknown.".into(),
        (None, Some(loss)) => format!("A lost ship takes: {loss}. With the Keep weapons Tweak, weapons stay."),
        (_, Some(loss)) => format!("A lost ship takes: {loss}."),
    };
    Arms { cards: (0..5).map(card).collect(), lost }
}

pub struct Reader;

impl View for Reader {
    type Seen = Option<Seen>;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Option<Seen> {
        let next = ram.u32(NEXT_LIFE);
        let (stage, bits) = (ram.u16(STAGE), ram.u8(WEAPONS));
        let held = |slot: &i32| *slot < 2 || bits & 1 << slot != 0;
        (next != 0).then(|| Seen {
            place: PLANETS.get(stage as usize).map_or_else(|| format!("Stage {}", stage + 1), |name| name.to_string()),
            lives: ram.u16(LIVES),
            score: ram.u32(SCORE).wrapping_mul(10),
            next: next.wrapping_mul(10),
            claws: None,
            weapon: weapon_name(ram.u16(USING), bits),
            held: (0..5).filter(held).map(|slot| weapon_name(slot, bits)).collect(),
            arms: arms(rom, ram),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_lost_ship_takes_the_upgrade_in_use() {
        let mut ram = vec![0; 0x10000];
        ram[NEXT_LIFE as usize + 3] = 100;
        ram[WEAPONS as usize] = 0b01001;
        let seen = Reader.read(&[], &ram, 0).unwrap();
        assert_eq!((seen.weapon, &seen.held[..]), ("Sever", &["Sever", "Back Fire", "Fire"][..]));
        assert_eq!(seen.arms.lost, "A lost ship takes: Sever (back to Twin Shot). With the Keep weapons Tweak, weapons stay.");
        ram[USING as usize + 1] = 1;
        assert_eq!(Reader.read(&[], &ram, 0).unwrap().arms.lost, "A lost ship takes no weapon.");
    }

    #[test]
    fn keep_weapons_does_not_keep_the_claws() {
        let mut ram = vec![0; 0x10000];
        ram[WEAPONS as usize] = 1;
        ram[0xa805] = 3; // Shield charges alone do not give the ship Claws.
        let mut rom = vec![0; 0x41ce];
        rom.extend([0x4e, 0x71].repeat(4)); // The active Keep weapons patch on Normal.
        assert_eq!(weapon_loss(&rom, &ram), (Some(true), None));
        ram[SHIP_STATE as usize + 1] = 1;
        assert_eq!(weapon_loss(&[], &ram).1.as_deref(), Some("Sever (back to Twin Shot) and the Claws"));
        assert_eq!(arms(&[], &ram).lost, "You lose the Claws. Other weapon loss is unknown.");
        assert_eq!(weapon_loss(&rom, &ram), (Some(true), Some("Claws".into())));
        ram[SHIP_STATE as usize + 1] = 2;
        assert_eq!(weapon_loss(&rom, &ram), (Some(true), None));
    }
}
