// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show, read from work RAM and the game's own table of harm.

use shared::facts::Edit;
use shared::weaponcards::{harm_text, Arms, Card, Seen};
use shared::{Bytes, View};

/// 1 to 5 in play, 0 on the title and in the options.
pub const STAGE: i32 = 0x981a;
/// 0 the top view, 1 the side view.
pub const MODE: i32 = 0x9a38;
const SCORE: i32 = 0x9808;
const LIVES: i32 = 0x981c;
/// The score that gives the next life.
const NEXT_LIFE: i32 = 0x981e;
/// By view: the slot in use, a byte for each of six slots, and the number of Claws.
const USING: [i32; 2] = [0x99e8, 0x99f4];
const WEAPONS: [i32; 2] = [0x99ea, 0x99f6];
const CLAWS: [i32; 2] = [0x9a00, 0x9a04];

/// A weapon's name, what it does (empty where it was not seen clearly), and the kinds of shot it fires ($02 of a shot's
/// record; the forward shot, kind 1, goes with most).
type Weapon = (&'static str, &'static str, &'static [i32]);

/// Each view's weapons: those of slots 0 and 1, their upgrades, and slots 2 to 5. The switch buttons go through the slots
/// in this order.
const ARMS: [[Weapon; 8]; 2] = [
    [
        ("Twin Shot", "Two shots ahead", &[1, 2]),
        ("Back Fire", "Ahead and behind", &[1, 2]),
        ("Laser", "Strong laser ahead", &[1, 3]),
        ("Wide Shot", "Ahead, angled and behind", &[1, 2]),
        ("Five Wave", "Five ways at once", &[1, 4]),
        ("Destroy", "", &[1, 2]),
        ("Clash", "", &[1, 6]),
        ("Hunter", "Seeks targets", &[5]),
    ],
    [
        ("Twin Shot", "Shots ahead", &[1]),
        ("Back Fire", "Ahead and behind", &[1, 2]),
        ("Laser", "", &[6]),
        ("Mega Flash", "Ahead and four angles", &[4]),
        ("Wave Shot", "Ahead, with angled waves", &[1, 9, 10]),
        ("Side Blaster", "", &[1, 11, 12]),
        ("Nova", "Ahead, with shots behind", &[1, 3]),
        ("Hunter", "Seeks targets", &[5]),
    ],
];

/// Slots 0 and 1 are always held, and their flag means the upgrade that replaces them; the others are held when their
/// flag is set.
fn held(ram: &[u8], view: usize, slot: i32) -> Option<&'static Weapon> {
    let flag = (0..6).contains(&slot) && ram.u8(WEAPONS[view] + slot) != 0;
    let place = if slot > 1 || flag { slot + 2 } else { slot };
    ARMS[view].get(place as usize).filter(|_| slot < 2 || flag)
}

/// A kind's harm is the word the game takes off the target ($4BD2), from the table it names itself.
fn harm(rom: &[u8], kinds: &[i32]) -> Option<String> {
    // `movea.l #table,a2` before the hit: the US release, then the Japanese one.
    let at = [0x4c02, 0x4bfc].into_iter().find(|&at| rom.u16(at) == 0x247c)?;
    let table = rom.address(at + 2);
    if !(0..0x10000).contains(&table) {
        return None;
    }
    harm_text(kinds.iter().map(|kind| rom.u16(table + kind * 2)).collect())
}

/// Whether a hit's harm can be read from this copy.
pub fn knows_harm(rom: &[u8]) -> bool {
    ARMS.iter().flatten().any(|weapon| harm(rom, weapon.2).is_some())
}

/// Whether Weapons after a death is in the console's cartridge now. A menu change can be pending or refused. It is applied
/// as a whole, so the first place of each release's patch tells it for both views and the Claws.
fn keeping(rom: &[u8]) -> bool {
    let tweaks = crate::game::TWEAKS.iter().filter(|t| t.id == "keep-weapons");
    tweaks.flat_map(|t| t.choices).any(|choice| {
        matches!(choice.patch.edits.first(), Some(&Edit { at, put, .. })
            if rom.get(at as usize..).is_some_and(|code| code.starts_with(put)))
    })
}

fn arms(rom: &[u8], ram: &[u8], view: usize) -> Arms {
    let using = ram.u16(USING[view]);
    let card = |slot| match held(ram, view, slot) {
        Some(&(name, does, kinds)) => Card { name: Some(name), using: slot == using, does, harm: harm(rom, kinds) },
        None => Card::NOT_FOUND,
    };
    // A death clears this view's weapon flags, its choice and its Claws.
    let found = (0..6).any(|slot| ram.u8(WEAPONS[view] + slot) != 0).then_some("every weapon picked up here");
    let claws = (ram.u16(CLAWS[view]) != 0).then_some("the Claws");
    let lost: Vec<&str> = found.into_iter().chain(claws).collect();
    let lost = match &lost[..] {
        _ if keeping(rom) => "You keep your weapons and Claws after a death.".into(),
        [] =>"A lost ship takes no weapon.".into(),
        lost => format!("Normally lost: {}. The Weapons after a death Tweak keeps them.", lost.join(" and ")),
    };
    Arms { cards: (0..6).map(card).collect(), lost }
}

pub struct Reader;

impl View for Reader {
    type Seen = Option<Seen>;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Option<Seen> {
        let (stage, view) = (ram.u16(STAGE), ram.u16(MODE) as usize);
        let name = |slot| held(ram, view, slot).map(|w| w.0);
        ((1..=5).contains(&stage) && view < 2).then(|| Seen {
            place: format!("Stage {stage}, {} view", if view == 0 { "top" } else { "side" }),
            lives: ram.u16(LIVES),
            score: ram.u32(SCORE).wrapping_mul(10),
            next: ram.u32(NEXT_LIFE).wrapping_mul(10),
            claws: Some(ram.u16(CLAWS[view])),
            weapon: name(ram.u16(USING[view])).unwrap_or(""),
            held: (0..6).filter_map(name).collect(),
            arms: arms(rom, ram, view),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_view_has_weapons_of_its_own() {
        let mut ram = vec![0; 0x10000];
        ram[STAGE as usize + 1] = 1;
        ram[WEAPONS[0] as usize] = 1;
        ram[WEAPONS[1] as usize + 2] = 1;
        let seen = Reader.read(&[], &ram, 0).unwrap();
        assert_eq!((seen.weapon, &seen.held[..]), ("Laser", &["Laser", "Back Fire"][..]));
        ram[MODE as usize + 1] = 1;
        ram[USING[1] as usize + 1] = 2;
        let seen = Reader.read(&[], &ram, 0).unwrap();
        assert_eq!((seen.weapon, &seen.held[..]), ("Wave Shot", &["Twin Shot", "Back Fire", "Wave Shot"][..]));
    }

    #[test]
    fn a_lost_ship_takes_nothing_while_the_tweak_is_in() {
        let mut ram = vec![0; 0x10000];
        ram[WEAPONS[0] as usize] = 1;
        assert!(arms(&[], &ram, 0).lost.starts_with("Normally lost: "));
        // Each release's first place, with what the Tweak puts there.
        for at in [0x1e1a, 0x1e14] {
            let mut rom = vec![0; at];
            rom.extend([0x4e, 0x71].repeat(9));
            assert_eq!(arms(&rom, &ram, 0).lost, "You keep your weapons and Claws after a death.");
        }
    }
}
