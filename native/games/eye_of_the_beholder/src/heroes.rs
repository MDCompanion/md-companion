// SPDX-License-Identifier: GPL-3.0-only
//! What the party wears, carries, can cast and can heal, by the game's own rules.
//!
//! A hero is $F0 bytes from $3CDDC. The things are 16 bytes each from $3DA4E: the two names, bits (5 cursed, 6 identified),
//! the type at 4 and the bonus at 13. The types are 16 bytes each from $3FABE: where it may be worn, the armour class at 4,
//! the classes that may use it at 5, the hands it takes at 6, its dice from 7, and its kind in the low bits of 14.
//!
//! What is worn better is worked out as the game does it at $239BC, and only for a hero whose armour class now comes out
//! as the game has it. Of a thing that was not identified only its presence is told.

use crate::text_at;
use mdpages::Bytes;

const HEROES: usize = 0x3cddc;
const THINGS: usize = 0x3da4e;
const THING_COUNT: usize = 0x207;
const TYPES: usize = 0x3fabe;
const NAMES: usize = 0x4859c;
/// The places on a body: what a thing's type must have to be put there ($475A0).
const PLACES: usize = 0x475a0;
/// For each class, the bits that a type's classes are tested with ($484B4).
const CLASS_BITS: usize = 0x484b4;
/// What each score of dexterity does to the armour class ($1F006).
const DEXTERITY: usize = 0x43938;
/// 20 bytes for each spell, its name first; the 25 of mages come before those of clerics ($E9BE).
const SPELLS: usize = 0x4792e;
const MAGE_SPELLS: usize = 25;
const CLERIC_SPELLS: usize = 24;

const RIGHT_HAND: usize = 0;
const LEFT_HAND: usize = 1;

/// Only remember the first thing on a square we actually occupy. The cell
/// and the item must agree. Do not traverse a pile or reveal hidden names.
#[derive(Clone, Debug, PartialEq)]
pub struct Find {
    number: usize,
    pub name: String,
    pub level: usize,
    pub square: usize,
}

impl Find {
    fn matches(&self, ram: &[u8]) -> bool {
        let at = THINGS + self.number * 16;
        ram[at + 12] as usize == self.level && ram.u16(at + 6) as usize == self.square
    }
}

pub fn remember(ram: &[u8], level: usize, square: usize, finds: &mut Vec<Find>) -> bool {
    let number = ram.u16(0x3757e + 10 * square + 6) as usize;
    let before = finds.len();
    let carried = |id: usize| (0..6).any(|slot| {
            let at = HEROES + 0xf0 * slot;
            ram[at + 1] & 1 != 0 &&
                (0..27).any(|i| ram.u16(at + 0x74 + 2 * i) as usize == id)
        });
    finds.retain(|f| f.matches(ram)
        && (f.level != level || f.square != square || f.number == number)
        && !carried(f.number));
    let changed = before != finds.len();
    let Some(item) = Thing::new(ram, number) else { return changed };
    if finds.iter().any(|f| f.number == number) || carried(number) {
        return changed;
    }
    let found = Find { number, level, square, name: item.name() };
    if !found.matches(ram) || found.name.trim().is_empty() {
        return changed;
    }
    if finds.len() >= 24 {
        finds.remove(0);
    }
    finds.push(found);
    true
}

#[test]
fn locating_requires_the_same_item_on_the_same_floor() {
    let item = Find { number: 2, name: "Ring".into(), level: 2, square: 14 };
    let mut walk = crate::watch::Walk::default();
    walk.finds.push(item.clone());
    walk.locate = Some(item);
    assert_eq!(walk.goal(1), Some((1, 14)));
    assert_eq!(walk.goal(0), None);
    walk.finds[0].number = 3;
    assert_eq!(walk.goal(1), None);
}

const ARMOUR: usize = 17;
const BRACERS: usize = 18;
const RINGS: [usize; 2] = [25, 26];

/// The kinds of things ($24F0E, $23238).
const WORN: i32 = 0;
const STRIKES: i32 = 1;
const BOOK: i32 = 5;
const HOLY: i32 = 6;
const POTION: i32 = 14;

fn signed(byte: u8) -> i32 {
    i32::from(byte as i8)
}

#[derive(Clone, Copy)]
struct Thing<'a> {
    ram: &'a [u8],
    at: usize,
    kind_at: usize,
}

impl<'a> Thing<'a> {
    fn new(ram: &'a [u8], number: usize) -> Option<Self> {
        let at = THINGS + 16 * number;
        (1..THING_COUNT).contains(&number).then(|| Self { ram, at, kind_at: TYPES + 16 * ram[at + 4] as usize })
    }

    fn is_identified(self) -> bool {
        self.ram[self.at + 2] & 0x40 != 0
    }

    fn is_cursed(self) -> bool {
        self.ram[self.at + 2] & 0x20 != 0
    }

    fn bonus(self) -> i32 {
        signed(self.ram[self.at + 13])
    }

    fn kind(self) -> i32 {
        self.ram.u16(self.kind_at + 14) & 0x7f
    }

    fn places(self) -> i32 {
        self.ram.u16(self.kind_at)
    }

    fn hands(self) -> u8 {
        self.ram[self.kind_at + 6]
    }

    fn suits(self, class: i32) -> bool {
        class & signed(self.ram[self.kind_at + 5]) != 0
    }

    /// The least and the most it does to a creature of a man's size ($229BA), before the hero's strength.
    fn damage(self) -> [i32; 2] {
        let [dice, sides, more] = [7, 8, 9].map(|n| signed(self.ram[self.kind_at + n]));
        let more = more + self.bonus();
        [dice + more, dice * sides + more]
    }

    /// As the game writes it ($24272), for what is worn or wielded.
    fn name(self) -> String {
        let named = |n: usize| text_at(self.ram, self.ram.address(NAMES + 4 * self.ram[self.at + n] as usize));
        let plain = named(0);
        if !self.is_identified() {
            return plain;
        }
        let own = named(1);
        match self.bonus() {
            _ if !own.is_empty() => own,
            0 => plain,
            bonus if bonus > 0 => format!("{plain} +{bonus}"),
            bonus => format!("Cursed {plain} {bonus}"),
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Swap {
    pub thing: String,
    /// The one who carries it; none for the hero's own pack.
    pub from: Option<String>,
    pub change: Change,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Change {
    Armour { now: i32, then: i32 },
    Damage { now: [i32; 2], then: [i32; 2], both_hands: bool },
}

#[derive(Clone, Debug, PartialEq)]
pub struct Spells {
    pub pending: Vec<String>,
    pub level: usize,
    /// Each with how many times it is ready.
    pub ready: Vec<(String, usize)>,
    pub learning: usize,
}

/// The spells of mages, or those of clerics.
#[derive(Clone, Debug, PartialEq)]
pub struct Magic {
    pub of: &'static str,
    pub levels: Vec<Spells>,
    /// What the hero must carry to cast them and does not.
    pub lacks: Option<&'static str>,
}

impl Magic {
    pub fn ready(&self) -> usize {
        self.levels.iter().flat_map(|s| &s.ready).map(|r| r.1).sum()
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Heal {
    pub what: String,
    pub least: i32,
    pub most: i32,
    /// Only the one who drinks it is healed.
    pub drunk: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Hero {
    /// The place in the party, from 0. Two heroes may have one name.
    pub slot: usize,
    /// With the number in the party where another hero has the same name.
    pub name: String,
    pub hp: i32,
    pub most_hp: i32,
    pub armour: i32,
    /// What is worn, and the weapon with its damage unless it was not identified.
    pub wears: Vec<String>,
    pub weapon: Option<(String, Option<[i32; 2]>)>,
    pub swaps: Vec<Swap>,
    /// How many carried things to wear or wield were left out, not being identified.
    pub unknown: usize,
    pub magic: Vec<Magic>,
    /// Why none of it can be cast now.
    pub silent: Option<&'static str>,
    pub heals: Vec<Heal>,
}

struct Reading<'a> {
    ram: &'a [u8],
    at: usize,
    slot: usize,
}

impl<'a> Reading<'a> {
    fn new(ram: &'a [u8], slot: usize) -> Option<Self> {
        let at = HEROES + 0xf0 * slot;
        (ram[at + 1] & 1 != 0).then_some(Self { ram, at, slot })
    }

    fn name(&self) -> String {
        let bytes = self.ram[self.at + 2..self.at + 9].split(|&b| b == 0).next().unwrap_or_default();
        let name: String = bytes.iter().map(|&b| char::from(b)).filter(|c| c.is_ascii_graphic() || *c == ' ').collect();
        if name.trim().is_empty() { format!("Hero {}", self.slot + 1) } else { name.trim().into() }
    }

    fn thing(&self, place: usize) -> Option<Thing<'a>> {
        Thing::new(self.ram, self.ram.u16(self.at + 0x74 + 2 * place) as usize)
    }

    fn class(&self) -> i32 {
        signed(self.ram[CLASS_BITS + (self.ram[self.at + 0x20] & 15) as usize])
    }

    /// The armour class with other things in some places. None: the game's table does not reach that far.
    fn armour_with(&self, changed: &[(usize, Thing)]) -> Option<i32> {
        let thing = |place| changed.iter().find(|c| c.0 == place).map(|c| c.1).or_else(|| self.thing(place));
        let dexterity = usize::from(self.ram[self.at + 0x15]);
        if !(1..=24).contains(&dexterity) {
            return None;
        }
        let from_dexterity = self.ram.s16(DEXTERITY + 4 * (dexterity - 1) + 2);
        let mut armour = 10 + from_dexterity;
        for t in [ARMOUR, RIGHT_HAND, LEFT_HAND, BRACERS].into_iter().filter_map(thing) {
            if t.kind() == WORN && t.suits(self.class()) {
                armour += signed(self.ram[t.kind_at + 4]) - t.bonus();
            }
        }
        // Rings do nothing over armour that has a bonus of its own.
        if thing(ARMOUR).is_none_or(|t| t.bonus() == 0) {
            let ring = |place| thing(place).filter(|t| t.kind() == WORN).map_or(0, Thing::bonus);
            armour -= RINGS.map(ring).into_iter().max().unwrap_or(0);
        }
        // Two spells, each a least armour class.
        if self.ram[self.at + 0xdc] as i8 > 0 {
            armour = armour.min(from_dexterity + 6);
        }
        if self.ram[self.at + 0xe3] & 2 != 0 {
            armour = armour.min(4);
        }
        Some(armour)
    }

    /// Whether a thing goes to that place of the body and nowhere else but the pack.
    fn goes_to(&self, thing: Thing, place: usize) -> bool {
        let wanted = self.ram.u16(PLACES + 2 * place);
        match place {
            LEFT_HAND => thing.places() & wanted != 0 && thing.places() & 0x177 == 0,
            _ => thing.places() & wanted != 0,
        }
    }

    /// Nothing cursed is there: the game does not let go of it ($24768).
    fn is_free(&self, place: usize) -> bool {
        self.thing(place).is_none_or(|t| !t.is_cursed())
    }
}

/// The places that nobody wears anything in.
fn pack() -> impl Iterator<Item = usize> {
    (2..16).chain(22..25)
}

/// A thing in a pack, whose pack it is, and that hero as the pages name them.
type Carried<'a> = (Thing<'a>, usize, String);

fn armour_swap(hero: &Reading, armour: i32, places: &[usize], carried: &[Carried]) -> Option<Swap> {
    let usable = |t: Thing| t.is_identified() && !t.is_cursed() && t.kind() == WORN && t.suits(hero.class());
    let mut best: Option<(i32, &Carried)> = None;
    for &place in places.iter().filter(|&&place| hero.is_free(place)) {
        // A shield takes the place of a shield, not of a weapon or a book.
        if place == LEFT_HAND && hero.thing(place).is_some_and(|t| t.kind() != WORN || !hero.goes_to(t, place)) {
            continue;
        }
        if place == LEFT_HAND && hero.thing(RIGHT_HAND).is_some_and(|t| t.hands() == 2) {
            continue;
        }
        for c in carried.iter().filter(|c| usable(c.0) && hero.goes_to(c.0, place)) {
            let then = hero.armour_with(&[(place, c.0)])?;
            if then < best.map_or(armour, |b| b.0) {
                best = Some((then, c));
            }
        }
    }
    let (then, (thing, slot, name)) = best?;
    let from = (*slot != hero.slot).then(|| name.clone());
    Some(Swap { thing: thing.name(), from, change: Change::Armour { now: armour, then } })
}

fn weapon_swap(hero: &Reading, carried: &[Carried]) -> Option<Swap> {
    let held = hero.thing(RIGHT_HAND).filter(|t| t.kind() == STRIKES && t.is_identified() && !t.is_cursed())?;
    let sum = |[least, most]: [i32; 2]| least + most;
    let now = held.damage();
    let fits = |t: Thing| {
        let free = t.hands() != 2 || hero.thing(LEFT_HAND).is_none();
        t.is_identified() && !t.is_cursed() && t.kind() == STRIKES && t.suits(hero.class()) && free && t.bonus() >= held.bonus()
    };
    let better = carried.iter().filter(|c| fits(c.0) && sum(c.0.damage()) > sum(now));
    let (thing, slot, name) = better.max_by_key(|c| sum(c.0.damage()))?;
    let change = Change::Damage { now, then: thing.damage(), both_hands: thing.hands() == 2 };
    Some(Swap { thing: thing.name(), from: (*slot != hero.slot).then(|| name.clone()), change })
}

fn spell_name(ram: &[u8], spell: usize) -> String {
    let name = text_at(ram, ram.address(SPELLS + 20 * spell));
    let mut letters = name.chars();
    letters.next().map_or(String::new(), |first| first.to_uppercase().chain(letters).collect())
}

/// Five levels of six spells: more than 0 is a spell that is ready ($21E5A), less than 0 one that rest will bring ($DBCE).
fn spells(ram: &[u8], at: usize, before: usize, count: usize) -> Vec<Spells> {
    let level = |level: usize| {
        let all = &ram[at + 6 * level..at + 6 * level + 6];
        let mut ready: Vec<(String, usize)> = Vec::new();
        for &spell in all.iter().filter(|&&s| s as i8 > 0 && usize::from(s) <= count) {
            let name = spell_name(ram, before + usize::from(spell));
            match ready.iter_mut().find(|r| r.0 == name) {
                Some(known) => known.1 += 1,
                None => ready.push((name, 1)),
            }
        }
        // A slot being prepared holds the negative of the one-based spell
        // number ($DBCC–$DBD0). Keep duplicate preparations visible.
        let pending: Vec<_> = all.iter().map(|&s| s as i8)
            .filter(|&s| s < 0 && usize::from(s.unsigned_abs()) <= count)
            .map(|s| spell_name(ram, before + usize::from(s.unsigned_abs())))
            .collect();
        let learning = pending.len();
        (!ready.is_empty() || learning > 0).then_some(Spells { level: level + 1, ready, learning, pending })
    };
    (0..5).filter_map(level).collect()
}

/// The cleric's spells that heal, with their dice: $21554, $219E4, $21AE6 and $21D98 (twice the level of who casts it).
fn spell_heals(ram: &[u8], hero: usize) -> Vec<Heal> {
    let all = &ram[hero + 0x52..hero + 0x52 + 30];
    let twice = 2 * i32::from(ram[hero + 0x25]);
    [(2, 1, 8), (15, 3, 17), (20, 6, 27), (24, twice, twice)]
        .into_iter()
        .filter(|&(spell, least, _)| least > 0 && all.contains(&spell))
        .map(|(spell, least, most)| {
            let what = spell_name(ram, MAGE_SPELLS + usize::from(spell));
            Heal { what, least, most, drunk: false }
        })
        .collect()
}

/// Healing potions, 2 and 3 by their number ($24B0C, $24B40).
fn potion_heals(hero: &Reading) -> Vec<Heal> {
    let known = [(2, "Healing potion", 4, 10), (3, "Extra healing potion", 6, 27)];
    let carried: Vec<i32> = [RIGHT_HAND, LEFT_HAND]
        .into_iter()
        .chain(pack())
        .filter_map(|place| hero.thing(place))
        .filter(|t| t.kind() == POTION && t.is_identified())
        .map(Thing::bonus)
        .collect();
    let found = known.into_iter().filter(|k| carried.contains(&k.0));
    found.map(|(_, what, least, most)| Heal { what: what.into(), least, most, drunk: true }).collect()
}

pub fn read(ram: &[u8]) -> Vec<Hero> {
    let party: Vec<Reading> = (0..6).filter_map(|slot| Reading::new(ram, slot)).collect();
    let names: Vec<String> = party.iter().map(Reading::name).collect();
    let told = |hero: &Reading| {
        let name = hero.name();
        if names.iter().filter(|n| **n == name).count() > 1 { format!("{} {name}", hero.slot + 1) } else { name }
    };
    let carried: Vec<Carried> = party
        .iter()
        .flat_map(|hero| {
            let name = told(hero);
            pack().filter_map(move |place| Some((hero.thing(place)?, hero.slot, name.clone())))
        })
        .collect();
    party.iter().map(|hero| hero_of(hero, told(hero), &carried)).collect()
}

/// What can heal the hero in that place of the party: every spell that is ready, and the potions in their own pack.
pub fn heals_for(party: &[Hero], slot: usize) -> impl Iterator<Item = (&Hero, &Heal)> + Clone {
    party.iter().flat_map(move |by| by.heals.iter().filter(move |h| !h.drunk || by.slot == slot).map(move |h| (by, h)))
}

fn hero_of(hero: &Reading, name: String, carried: &[Carried]) -> Hero {
    let (ram, at) = (hero.ram, hero.at);
    let armour = signed(ram[at + 0x1d]);
    let mut swaps = Vec::new();
    if hero.armour_with(&[]) == Some(armour) {
        let kinds: [&[usize]; 4] = [&[ARMOUR], &[LEFT_HAND], &[BRACERS], &RINGS];
        swaps.extend(kinds.iter().filter_map(|places| armour_swap(hero, armour, places, carried)));
    }
    swaps.extend(weapon_swap(hero, carried));
    let worn = [ARMOUR, BRACERS, 19, 20, 21].into_iter().chain(RINGS).filter_map(|place| hero.thing(place));
    let shield = hero.thing(LEFT_HAND).filter(|t| t.kind() == WORN);
    let weapon = hero.thing(RIGHT_HAND).filter(|t| t.kind() == STRIKES);
    let unknown = carried.iter().map(|c| c.0).filter(|t| {
        !t.is_identified() && t.suits(hero.class()) && (t.kind() == STRIKES || t.kind() == WORN && t.places() & 0x106 != 0)
    });
    let mages = spells(ram, at + 0x34, 0, MAGE_SPELLS);
    let clerics = spells(ram, at + 0x52, MAGE_SPELLS, CLERIC_SPELLS);
    let has = |kind| [RIGHT_HAND, LEFT_HAND].into_iter().chain(pack()).filter_map(|p| hero.thing(p)).any(|t| t.kind() == kind);
    let hp = signed(ram[at + 0x1b]);
    // Who can act ($24E0A, $1E5F0).
    let kinds = [("Mage", mages, BOOK, "spell book"), ("Cleric", clerics, HOLY, "holy symbol")];
    let magic: Vec<Magic> = kinds
        .into_iter()
        .filter(|(_, levels, ..)| !levels.is_empty())
        .map(|(of, levels, kind, what)| Magic { of, levels, lacks: (!has(kind)).then_some(what) })
        .collect();
    let lacking: Vec<&str> = magic.iter().filter_map(|m| m.lacks).collect();
    let silent = if hp <= 0 {
        Some("Unconscious")
    } else if ram[at + 1] & 4 != 0 {
        Some("Paralysed")
    } else if magic.iter().any(|m| m.lacks.is_none() && m.ready() > 0) {
        None
    } else {
        match lacking[..] {
            [] => None,
            ["spell book"] => Some("Carries no spell book"),
            ["holy symbol"] => Some("Carries no holy symbol"),
            _ => Some("Carries no spell book or holy symbol"),
        }
    };
    let mut heals = Vec::new();
    if hp > 0 && ram[at + 1] & 4 == 0 {
        if has(HOLY) {
            heals.extend(spell_heals(ram, at));
        }
        heals.extend(potion_heals(hero));
    }
    Hero {
        slot: hero.slot,
        name,
        hp,
        most_hp: signed(ram[at + 0x1c]),
        armour,
        wears: worn.chain(shield).map(Thing::name).collect(),
        weapon: weapon.map(|t| (t.name(), t.is_identified().then(|| t.damage()))),
        swaps,
        unknown: unknown.count(),
        magic,
        silent,
        heals,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_identified_things_that_the_class_may_wear_are_better() {
        let mut ram = vec![0; 0x80000];
        let mut put = |at: usize, bytes: &[u8]| ram[at..at + bytes.len()].copy_from_slice(bytes);
        put(HEROES, &[0, 1, b'A', b'd', b'a']);
        // Dexterity 12, 5 of 20 points, armour class 8.
        put(HEROES + 0x15, &[12]);
        put(HEROES + 0x1b, &[5, 20, 8]);
        put(CLASS_BITS, &[1]);
        put(PLACES + 2 * ARMOUR, &[0, 2]);
        put(NAMES + 4, &0x48000u32.to_be_bytes());
        put(0x48000, b"Coat\0");
        // Type 1 is armour of 2, type 2 armour of 6 and type 3 the same for another class.
        for (kind, class, defence) in [(1, 1, 0xfe), (2, 1, 0xfa), (3, 2, 0xf9)] {
            put(TYPES + 16 * kind + 1, &[0x0a, 0, 2, defence, class]);
        }
        // Worn; not identified; cursed; for another class; the one to take.
        let things = [(17, 0x40, 1), (2, 0, 2), (3, 0x60, 2), (4, 0x40, 3), (5, 0x40, 2)];
        for (n, &(place, bits, kind)) in things.iter().enumerate() {
            put(THINGS + 16 * (n + 1), &[1, 0, bits, 0, kind]);
            put(HEROES + 0x74 + 2 * place + 1, &[n as u8 + 1]);
        }
        let heroes = read(&ram);
        let swap = Swap { thing: "Coat".into(), from: None, change: Change::Armour { now: 8, then: 4 } };
        assert_eq!((heroes.len(), &heroes[0].swaps, heroes[0].unknown), (1, &vec![swap], 1));
        // The game has another figure than the rule gives: no advice.
        ram[HEROES + 0x1d] = 7;
        assert!(read(&ram)[0].swaps.is_empty());
    }

    #[test]
    fn a_spell_that_heals_is_ready_only_for_one_who_can_cast_it() {
        let mut ram = vec![0; 0x80000];
        ram[HEROES + 1] = 1;
        ram[HEROES + 0x1b..HEROES + 0x1d].copy_from_slice(&[9, 20]);
        // One ready, one that rest will bring.
        ram[HEROES + 0x52..HEROES + 0x54].copy_from_slice(&[2, 0xf1]);
        assert!(read(&ram)[0].heals.is_empty(), "no holy symbol");
        ram[THINGS + 16 + 4] = 1;
        ram[TYPES + 16 + 15] = HOLY as u8;
        ram[HEROES + 0x75] = 1;
        let heal = |ram: &[u8]| read(ram)[0].heals.iter().map(|h| (h.least, h.most)).collect::<Vec<_>>();
        assert_eq!(heal(&ram), [(1, 8)]);
        // A spell of a mage too, and no book: the cleric's stay, and what is missing is told of the other.
        ram[HEROES + 0x34] = 4;
        let hero = &read(&ram)[0];
        let kinds: Vec<_> = hero.magic.iter().map(|m| (m.of, m.ready(), m.lacks)).collect();
        assert_eq!(kinds, [("Mage", 1, Some("spell book")), ("Cleric", 1, None)]);
        assert_eq!((hero.silent, heal(&ram)), (None, vec![(1, 8)]));
        ram[HEROES + 0x75] = 0;
        assert_eq!(read(&ram)[0].silent, Some("Carries no spell book or holy symbol"));
        assert!(heal(&ram).is_empty());
        ram[HEROES + 0x75] = 1;
        ram[HEROES + 0x1b] = 0;
        assert!(heal(&ram).is_empty());
    }

    #[test]
    fn a_potion_is_for_its_own_hero_even_where_two_have_one_name() {
        let mut ram = vec![0; 0x80000];
        for slot in 0..2 {
            let at = HEROES + 0xf0 * slot;
            ram[at + 1..at + 5].copy_from_slice(b"\x01Ada");
            ram[at + 0x1b..at + 0x1d].copy_from_slice(&[9, 20]);
        }
        // An identified healing potion in the second pack.
        ram[THINGS + 16..THINGS + 16 + 14].copy_from_slice(&[0, 0, 0x40, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 2]);
        ram[TYPES + 16 + 15] = POTION as u8;
        ram[HEROES + 0xf0 + 0x74 + 2 * 2 + 1] = 1;
        let party = read(&ram);
        assert_eq!([&*party[0].name, &*party[1].name], ["1 Ada", "2 Ada"]);
        assert_eq!(heals_for(&party, 0).count(), 0);
        assert_eq!(heals_for(&party, 1).map(|(by, h)| (by.slot, h.least, h.most)).collect::<Vec<_>>(), [(1, 4, 10)]);
    }
}
