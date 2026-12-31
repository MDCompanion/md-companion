// SPDX-License-Identifier: GPL-3.0-only
//! The party as the game keeps it in work RAM: six records of 218 bytes, in the layout of the PC game's roster.

use shared::View;

const MEMBERS: usize = 0xc85a;
const RECORD: usize = 218;
const SLOTS: usize = 6;
/// The party's own record. Its fields are the PC game's in another order, with words where the 68000 can read them.
const FACING: usize = 0xc7f6;
const X: usize = 0xc7f7;
const Y: usize = 0xc7f8;
const AREA: usize = 0xc7f9;
const DAY: usize = 0xc80d;
const FIGHT: usize = 0xb834;
const YEAR: usize = 0xc80e;
const MINUTES: usize = 0xc81a;
const FOOD: usize = 0xc81c;
const GOLD: usize = 0xc82c;
const GEMS: usize = 0xc830;
// Each resident area starts with 16 rows of 16 words. The active area can occupy any of four slots.
const ACTIVE_SLOT: usize = 0xa7e8;
const SLOT_AREAS: usize = 0xff88;
const AREA_STRIDE: usize = 0x320;
const SQUARES: usize = 0xbb6a;
pub const SIDE: usize = 16;
/// The areas' names in the cartridge, each ended by a zero, the first for area 1. The byte before them is their number.
const NAMES: usize = 0xcea5c;
const AREAS: u8 = 66;

pub const RACES: [&str; 5] = ["Human", "Elf", "Gnome", "Dwarf", "Half-orc"];
pub const ALIGNMENTS: [&str; 3] = ["Good", "Neutral", "Evil"];
pub const CLASSES: [&str; 10] =
    ["Knight", "Paladin", "Archer", "Cleric", "Sorcerer", "Robber", "Ninja", "Barbarian", "Druid", "Ranger"];
pub const ATTRIBUTES: [&str; 7] = ["Might", "Intellect", "Personality", "Endurance", "Speed", "Accuracy", "Luck"];

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Member {
    pub name: String,
    pub female: bool,
    pub race: u8,
    pub alignment: u8,
    pub class: u8,
    pub level: u8,
    /// In the order of `ATTRIBUTES`.
    pub attributes: [u8; 7],
    /// Below zero for a member struck down.
    pub hit_points: i16,
    pub spell_points: u16,
    /// The worst thing wrong with the member, in the cartridge's word; empty when nothing is.
    pub condition: String,
    /// What the member carries, by the plain name of each thing, and whether it is worn or in the hand.
    pub items: Vec<(String, bool)>,
    /// The hit points of the member when unhurt, as the game works them out from class, endurance, race and level.
    pub full_hit_points: i16,
    /// Armour class as the game's chart shows it, without spells.
    pub armour: i16,
    /// The least and the most one blow of the weapon in hand does, before the foe's defences. None with empty hands.
    pub damage: Option<(i16, i16)>,
    /// The belongings that are broken, which do nothing until they are mended.
    pub broken: Vec<String>,
}
say::fields!(Member { name, female, race, alignment, class, level, attributes, hit_points, spell_points, condition, items, full_hit_points, armour, damage, broken });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Party {
    pub members: Vec<Member>,
    pub x: u8,
    pub y: u8,
    /// 0 north, 1 south, 2 east, 3 west.
    pub facing: u8,
    /// The area's number, from 1, and its name as the cartridge has it.
    pub area: u8,
    pub place: String,
    pub gold: u32,
    pub gems: u32,
    pub food: u16,
    /// A year has 100 days, and the day 1440 minutes.
    pub day: u8,
    pub year: u16,
    pub minutes: u16,
    /// A fight is on: the game shows the fight's buttons in place of the usual ones.
    pub fight: bool,
    /// What a shop offers while its list is open, with what each member would have with it.
    pub shop: Vec<Offer>,
    /// Use the resident squares only when the party and slot agree after an area change.
    pub map_ready: bool,
    pub squares: Vec<u16>,
    pub signs: Signs,
}
say::fields!(Party { members, x, y, facing, area, place, gold, gems, food, day, year, minutes, fight, shop, map_ready, squares, signs });

/// What the creatures and gems of the game's stone frame tell.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Signs {
    /// The party floats: the creature at the left of the view beats its wings.
    pub levitate: bool,
    /// A member has the skill and the wall ahead has a square behind it that is not solid rock: the creature at the
    /// right waves. It is no proof of a way through.
    pub passage: bool,
    /// A member has the skill that makes the gem under the view show where the party faces.
    pub compass: bool,
    /// A member has the skill and a creature that the party has seen is within three squares and could step: the bat
    /// over the view moves.
    pub danger: bool,
    /// The party's guards against fire, electricity, cold and poison, which light the four gems in the corners.
    pub guards: [u16; 4],
}
say::fields!(Signs { levitate, passage, compass, danger, guards });

const LEVITATE: usize = 0xc7fe;
const GUARDS: usize = 0xc812;
/// A member's skills are bits from here on, the first skill the highest bit of the first byte.
const SKILLS: usize = 0x3b;
const DIRECTION_SENSE: usize = 6;
const SPOT_DOORS: usize = 16;
const DANGER_SENSE: usize = 17;
/// The game's own note that the wall ahead is plain or has a torch, with a square behind it that is not walled in.
const HOLLOW: usize = 0xb830;

fn signs(ram: &[u8]) -> Signs {
    let skilled = |skill: usize| {
        (0..SLOTS).any(|slot| {
            let r = &ram[MEMBERS + slot * RECORD..][..RECORD];
            r[0] != 0 && r[SKILLS + skill / 8] & 0x80 >> (skill % 8) != 0
        })
    };
    Signs {
        levitate: ram[LEVITATE] != 0,
        passage: ram[HOLLOW] != 0 && skilled(SPOT_DOORS),
        danger: ram[FIGHT] != 0 && skilled(DANGER_SENSE),
        compass: skilled(DIRECTION_SENSE),
        guards: std::array::from_fn(|i| u16::from_be_bytes([ram[GUARDS + i * 2], ram[GUARDS + i * 2 + 1]])),
    }
}

/// The name of area `number`, or nothing for a number the game has none for.
fn place(rom: &[u8], number: u8) -> String {
    if number == 0 || number > AREAS || rom.len() <= NAMES {
        return String::new();
    }
    let name = rom[NAMES..].split(|&c| c == 0).nth(number as usize - 1).unwrap_or_default();
    name.iter().filter(|c| c.is_ascii_graphic() || **c == b' ').map(|&c| c as char).collect()
}

/// What is wrong with a member: a byte for each of 16 conditions in the member's record, the later the worse, and their
/// names in the cartridge, each ended by a zero.
const CONDITIONS: usize = 0xbc;
const CONDITION_NAMES: usize = 0xce8e2;

fn condition(rom: &[u8], r: &[u8]) -> String {
    let Some(worst) = r[CONDITIONS..CONDITIONS + 16].iter().rposition(|&c| c != 0) else { return String::new() };
    let name = rom.get(CONDITION_NAMES..).and_then(|names| names.split(|&c| c == 0).nth(worst)).unwrap_or_default();
    name.iter().filter(|c| c.is_ascii_alphabetic() || **c == b' ').map(|&c| c as char).collect()
}

/// A member carries up to 14 things: where each is worn (0: nowhere), what it is made of (0: nothing named) and what
/// kind it is (0: none), in three lists of the member's record. The names of the kinds and of the materials are in the
/// cartridge, each ended by a zero, the first for number 1.
const WORN: usize = 0x49;
const KINDS: usize = 0x8f;
const MATERIALS: usize = 0x73;
const CARRIED: usize = 14;
const KIND_NAMES: usize = 0xcc943;
const MATERIAL_NAMES: usize = 0xcc6a7;
const ELEMENTS: usize = 0x65;
const ELEMENT_NAMES: usize = 0xcc595;
const BONUS_KINDS: usize = 0x81;
const BONUS_NAMES: usize = 0xcc745;
const POWERS: usize = 0x9d;
const POWER_NAMES: usize = 0xcce11;

fn items(rom: &[u8], r: &[u8]) -> Vec<(String, bool)> {
    let named = |names: usize, number: u8| -> String {
        let name = rom.get(names..).and_then(|names| names.split(|&c| c == 0).nth(number as usize - 1)).unwrap_or_default();
        name.iter().map(|&c| if c.is_ascii_graphic() || c == b' ' { c as char } else { '\'' }).collect()
    };
    let item = |i: usize| {
        // The game puts the word of its element, material or bonus before a thing's name, and what it can do after it.
        let before = [(ELEMENT_NAMES, ELEMENTS), (MATERIAL_NAMES, MATERIALS), (BONUS_NAMES, BONUS_KINDS)];
        let mut name = String::new();
        for (names, list) in before {
            if r[list + i] != 0 {
                name.push_str(&named(names, r[list + i]));
                name.push(' ');
            }
        }
        name.push_str(&named(KIND_NAMES, r[KINDS + i]));
        if r[POWERS + i] != 0 {
            name.push_str(" of ");
            name.push_str(&named(POWER_NAMES, r[POWERS + i]));
        }
        (name, r[WORN + i] != 0)
    };
    (0..CARRIED).filter(|&i| r[KINDS + i] != 0).map(item).collect()
}

/// The cartridge's tables of figures. Per kind of thing, a byte each: armour class, the number of dice of a weapon and
/// their sides. Per material: what it adds to a weapon's damage and to armour. For an attribute: the limits (words, the
/// last $FFFF) and what a value below each adds. Per class and per race: hit points for each level.
const KIND_ARMOUR: usize = 0x1ec6d7;
const KIND_DICE: usize = 0x1ec720;
const KIND_SIDES: usize = 0x1ec769;
const MATERIAL_DAMAGE: usize = 0x1ed09c;
const MATERIAL_ARMOUR: usize = 0x1ed0ca;
const BONUS_LIMITS: usize = 0x1edc56;
const BONUSES: usize = 0x1ed334;
const CLASS_HIT_POINTS: usize = 0x1ec819;
const RACE_HIT_POINTS: usize = 0x1ed356;
/// The list of a carried thing's flags in the member's record: $80 broken, $40 cursed.
const FLAGS: usize = 0x57;
/// Worn in a hand as a weapon: one hand, a bow or the like, two hands.
const HANDS: [u8; 3] = [1, 4, 13];
const ENDURANCE: usize = 3;
const MIGHT: usize = 0;
const SPEED: usize = 4;

/// What a value of an attribute adds.
fn bonus(rom: &[u8], value: u8) -> i16 {
    let limit = |i: usize| u16::from_be_bytes([rom[BONUS_LIMITS + i * 2], rom[BONUS_LIMITS + i * 2 + 1]]);
    let step = (0..23).find(|&i| (value as u16) < limit(i)).unwrap_or(23);
    rom[BONUSES + step] as i8 as i16
}

/// Full hit points, armour class and the damage of the weapon in hand. Spells, age, conditions and what worn things add
/// to an attribute are left out.
fn figures(rom: &[u8], r: &[u8], m: &Member) -> (i16, i16, Option<(i16, i16)>) {
    if rom.len() <= BONUS_LIMITS + 48 {
        return (0, 0, None);
    }
    let at = |table: usize, i: u8| rom[table + i as usize] as i8 as i16;
    let each = at(CLASS_HIT_POINTS, m.class.min(9)) + bonus(rom, m.attributes[ENDURANCE]) + at(RACE_HIT_POINTS, m.race.min(4));
    let full = each.max(1) * m.level as i16;
    let whole = |i: &usize| r[KINDS + i] != 0 && r[KINDS + i] <= 72 && r[WORN + i] != 0 && r[FLAGS + i] & 0xc0 == 0;
    let worn = || (0..CARRIED).filter(whole);
    let armour: i16 = worn()
        .map(|i| at(KIND_ARMOUR, r[KINDS + i]) + if HANDS.contains(&r[WORN + i]) { 0 } else { at(MATERIAL_ARMOUR, r[MATERIALS + i].min(22)) })
        .sum();
    let damage = worn().find(|&i| matches!(r[WORN + i], 1 | 13)).map(|i| {
        let (dice, sides) = (at(KIND_DICE, r[KINDS + i]), at(KIND_SIDES, r[KINDS + i]));
        let more = at(MATERIAL_DAMAGE, r[MATERIALS + i].min(22));
        let blow = |roll: i16| (roll + more).max(0) + bonus(rom, m.attributes[MIGHT]);
        (blow(dice).max(0), blow(dice * sides).max(0))
    });
    ((full).max(0), (armour + bonus(rom, m.attributes[SPEED])).max(0), damage)
}

fn member(rom: &[u8], r: &[u8]) -> Option<Member> {
    let name: String = r[..10].iter().take_while(|&&c| c != 0).map(|&c| c as char).collect();
    // An empty slot has no name; anything but letters means that no game is in memory.
    if name.is_empty() || !name.bytes().all(|c| c == b' ' || c.is_ascii_alphanumeric() || c == b'\'' || c == b'.') {
        return None;
    }
    let word = |at: usize| u16::from_be_bytes([r[at], r[at + 1]]);
    let mut member = Member {
        name,
        female: r[0x0a] != 0,
        race: r[0x0b],
        alignment: r[0x0c],
        class: r[0x0d],
        level: r[0x1d],
        attributes: std::array::from_fn(|i| r[0x0e + i * 2]),
        hit_points: word(0xce) as i16,
        spell_points: word(0xd0),
        condition: condition(rom, r),
        items: items(rom, r),
        ..Member::default()
    };
    let held = (0..CARRIED).filter(|&i| r[KINDS + i] != 0);
    member.broken = held.zip(&member.items).filter(|(i, _)| r[FLAGS + i] & 0x80 != 0).map(|(_, item)| item.0.clone()).collect();
    (member.full_hit_points, member.armour, member.damage) = figures(rom, r, &member);
    Some(member)
}

/// A thing a shop offers.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Offer {
    pub name: String,
    /// For each member: the damage of one blow or the armour class with it, and whether that is less (-1), the same (0)
    /// or more (1) than now; empty for a member whose class cannot use it, "Full" for one with no free place. Last,
    /// what comes off besides the thing in its place ("loses shield", "loses weapon"), or nothing.
    pub with: Vec<(String, i8, &'static str)>,
    /// 0 a weapon for the hand, 1 a second weapon that takes no other's place, 2 armour.
    pub sort: u8,
}
say::fields!(Offer { name, with, sort });

/// A shop keeps what it offers in the ninth record, as a member keeps belongings. The byte says that a window of the
/// game is open; outside a shop the record holds at most one thing left over.
const SHOP: usize = MEMBERS + 8 * RECORD;
const WINDOW: usize = 0xa10a;
/// Per kind of thing, a bit for each class from the third on that cannot use it.
const KIND_CLASSES: usize = 0x1ec7b2;

/// Where a kind of thing is worn, as the game numbers the places.
fn place_of(kind: u8) -> u8 {
    match kind {
        1..=17 => 1,
        18..=29 => 13,
        30..=33 => 4,
        34..=41 => 3,
        42 => 2,
        43..=45 => 5,
        46 => 6,
        47 => 8,
        48 => 9,
        49..=51 => 10,
        52 => 12,
        53..=57 => 7,
        58..=60 => 11,
        _ => 0,
    }
}

fn offers(rom: &[u8], ram: &[u8]) -> Vec<Offer> {
    let shop = &ram[SHOP..][..RECORD];
    let stock: Vec<usize> = (0..CARRIED).filter(|&i| (1..=60).contains(&shop[KINDS + i])).collect();
    if ram[WINDOW] != 1 || ram[FIGHT] == 1 || stock.len() < 2 || rom.len() <= BONUS_LIMITS + 48 {
        return Vec::new();
    }
    let offer = |&i: &usize| {
        let (kind, material) = (shop[KINDS + i], shop[MATERIALS + i]);
        let place = place_of(kind);
        let with = (0..SLOTS).filter_map(|slot| {
            let r = &ram[MEMBERS + slot * RECORD..][..RECORD];
            let now = member(rom, r)?;
            let barred = now.class >= 2 && rom[KIND_CLASSES + kind as usize] & 1 << (now.class - 2).min(7) != 0;
            if barred {
                return Some((String::new(), 0, ""));
            }
            let Some(free) = (0..CARRIED).find(|&i| r[KINDS + i] == 0) else { return Some(("Full".to_string(), 0, "")) };
            // Wearing it takes off what is in its place; two hands take off the shield too, and a shield the weapon of two.
            let off: &[u8] = match place { 1 => &[1, 13], 13 => &[1, 2, 13], 2 => &[2, 13], 7 | 8 => &[], _ => std::slice::from_ref(&place) };
            let wears = |at: u8| (0..CARRIED).any(|i| r[WORN + i] == at);
            let lost = match place {
                13 if wears(2) => "loses shield",
                2 if wears(13) => "loses weapon",
                _ => "",
            };
            let mut r = r.to_vec();
            (0..CARRIED).filter(|&i| off.contains(&r[WORN + i])).collect::<Vec<_>>().into_iter().for_each(|i| r[WORN + i] = 0);
            (r[KINDS + free], r[MATERIALS + free], r[WORN + free], r[FLAGS + free]) = (kind, material, place, 0);
            let (_, armour, damage) = figures(rom, &r, &now);
            let sum = |d: Option<(i16, i16)>| d.map_or(0, |(least, most)| least + most);
            let (text, change) = match place {
                1 | 13 => (damage.map_or(String::new(), |(least, most)| format!("{least}-{most}")), (sum(damage) - sum(now.damage)).signum() as i8),
                // A bow or the like: its own dice, as nothing is known of the one in use.
                4 => {
                    let (dice, sides) = (rom[KIND_DICE + kind as usize] as i16, rom[KIND_SIDES + kind as usize] as i16);
                    (format!("{dice}-{}", dice * sides), 0)
                }
                _ => (armour.to_string(), (armour - now.armour).signum() as i8),
            };
            Some((text, change, lost))
        });
        let mut one = vec![0u8; RECORD];
        (one[KINDS], one[MATERIALS]) = (kind, material);
        Offer { name: items(rom, &one).pop().map(|item| item.0).unwrap_or_default(), with: with.collect(), sort: match place { 1 | 13 => 0, 4 => 1, _ => 2 } }
    };
    stock.iter().map(offer).collect()
}

#[derive(Default)]
pub struct Reader;

/// The game clears the resident IDs while replacing blocks. Check the selected one
/// even between full party reads, without copying the squares again.
pub fn map_key(ram: &[u8]) -> Option<(u8, u8)> {
    let slot = ram[ACTIVE_SLOT];
    let area = ram[AREA];
    (slot < 4 && (1..=AREAS).contains(&area) && ram[SLOT_AREAS + slot as usize] == area
        && (ram[X] as usize) < SIDE && (ram[Y] as usize) < SIDE && ram[FACING] < 4)
        .then_some((area, slot))
}

impl View for Reader {
    type Seen = Party;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Party {
        let members: Vec<Member> = (0..SLOTS).filter_map(|i| member(rom, &ram[MEMBERS + i * RECORD..][..RECORD])).collect();
        if members.is_empty() {
            return Party::default();
        }
        let word = |at: usize| u16::from_be_bytes([ram[at], ram[at + 1]]);
        let long = |at: usize| u32::from_be_bytes([ram[at], ram[at + 1], ram[at + 2], ram[at + 3]]);
        let slot = ram[ACTIVE_SLOT] as usize;
        let map_ready = map_key(ram).is_some();
        let squares = if slot < 4 {
            let start = SQUARES + slot * AREA_STRIDE;
            (0..SIDE * SIDE).map(|i| word(start + i * 2)).collect()
        } else {
            Vec::new()
        };
        Party {
            members,
            x: ram[X],
            y: ram[Y],
            facing: ram[FACING],
            area: ram[AREA],
            place: place(rom, ram[AREA]),
            gold: long(GOLD),
            gems: long(GEMS),
            food: word(FOOD),
            day: ram[DAY],
            year: word(YEAR),
            minutes: word(MINUTES),
            fight: ram[FIGHT] == 1,
            shop: offers(rom, ram),
            signs: signs(ram),
            map_ready,
            squares,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_member_and_skips_an_empty_slot() {
        let mut ram = vec![0u8; 0x10000];
        let r = &mut ram[MEMBERS..][..RECORD];
        r[..4].copy_from_slice(b"Anna");
        r[0x0a..0x0e].copy_from_slice(&[1, 3, 1, 7]);
        r[0x0e] = 18;
        r[0x1a] = 14;
        r[0x1d] = 2;
        r[0xcf] = 20;
        r[0xd1] = 5;
        r[CONDITIONS + 3] = 1;
        r[CONDITIONS + 13] = 1;
        ram[X] = 2;
        ram[Y] = 5;
        ram[FACING] = 2;
        ram[AREA] = 2;
        ram[GOLD + 2..GOLD + 4].copy_from_slice(&[0x0b, 0xb8]);
        ram[MINUTES..MINUTES + 2].copy_from_slice(&[0x01, 0xe0]);
        ram[SQUARES + (5 * SIDE + 2) * 2..][..2].copy_from_slice(&[0x90, 0x92]);
        let mut rom = vec![0u8; NAMES];
        rom.extend_from_slice(b"First Town\0Second Town\0");
        let names: Vec<u8> = (0..16).flat_map(|n| [b'a' + n, 0]).collect();
        rom[CONDITION_NAMES..CONDITION_NAMES + 32].copy_from_slice(&names);
        let party = Reader.read(&rom, &ram, 0);
        assert_eq!(party.members[0].condition, "n", "the worst of two conditions");
        assert_eq!((party.place.as_str(), party.gold, party.minutes), ("Second Town", 3000, 480));
        assert_eq!(party.squares[5 * SIDE + 2], 0x9092);
        assert_eq!(party.members.len(), 1);
        let m = &party.members[0];
        assert_eq!((m.name.as_str(), m.female, m.race, m.class, m.level), ("Anna", true, 3, 7, 2));
        assert_eq!((m.attributes[0], m.attributes[6], m.hit_points, m.spell_points), (18, 14, 20, 5));
        assert_eq!((party.x, party.y, party.facing), (2, 5, 2));
    }

    /// A shop with a two-handed weapon (kind 18) and a shield (kind 42), and three members.
    fn shop() -> Vec<Offer> {
        let mut rom = vec![0u8; BONUS_LIMITS + 64];
        (rom[KIND_DICE + 18], rom[KIND_SIDES + 18], rom[KIND_ARMOUR + 42]) = (2, 6, 4);
        let mut ram = vec![0u8; 0x10000];
        ram[WINDOW] = 1;
        ram[SHOP + KINDS..][..2].copy_from_slice(&[18, 42]);
        for (slot, name) in [b"Anna", b"Bert", b"Cora"].into_iter().enumerate() {
            ram[MEMBERS + slot * RECORD..][..4].copy_from_slice(name);
        }
        (ram[MEMBERS + KINDS], ram[MEMBERS + WORN]) = (42, 2);
        (ram[MEMBERS + RECORD + KINDS], ram[MEMBERS + RECORD + WORN]) = (18, 13);
        ram[MEMBERS + 2 * RECORD + KINDS..][..CARRIED].fill(1);
        offers(&rom, &ram)
    }

    #[test]
    fn says_what_comes_off() {
        let shop = shop();
        assert_eq!(shop[0].with[0], ("2-12".to_string(), 1, "loses shield"));
        assert_eq!(shop[1].with[1], ("4".to_string(), 1, "loses weapon"));
        assert_eq!((shop[0].with[1].2, shop[1].with[0].2), ("", ""), "like for like takes nothing else off");
    }

    #[test]
    fn a_full_backpack_says_full() {
        assert_eq!(shop()[0].with[2], ("Full".to_string(), 0, ""));
    }
}
