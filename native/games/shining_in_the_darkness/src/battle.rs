// SPDX-License-Identifier: GPL-3.0-only
//! The fight on the console's screen in figures: what each foe has left, what it can do, what a blow or a spell of each
//! member takes off it and how many it stands, and whether running works; the foes met on this stretch of a floor; and the
//! party's spells, learnt and still to learn.
//!
//! The rules are the cartridge's own:
//! - a foe's record is 24 packed bytes at $34F1A, unpacked to $FF345C by the routine at $34000;
//! - the foes standing are eight records of 32 bytes at $FF34FC, their groups at $FF1259;
//! - a blow is half the attack less half the defence, then a seventh either way ($28B62, $29A3C);
//! - a spell of the party's does its power ($29672) in the share this foe takes, spread like a blow; a foe's own is spread by
//!   a fifth and then taken in the member's share ($29E0E);
//! - running fails when a roll of 0 to 255 is below 64 times the count at $FF1288, and always from a set fight.

use crate::compare::{bag_of, count, worn_of, HARM_SPELLS, IQ, SPELLS, SPELL_IDS};
use crate::panels::{in_dungeon, name_of, party, HP_ADDR, HP_MAX_ADDR, LEVEL_ADDR, MP_ADDR, PARTY_FLAGS, POS_X_ADDR, POS_Y_ADDR};
use crate::tables::Cart;
use shared::facts::Table;
use shared::Bytes;
use std::rc::Rc;

const UNPACK: u32 = 0x34000;
const UNPACKED: i32 = 0x345c;
pub const FOE_NAMES: i32 = 0x6ff1;
pub const FOE_COUNT: i32 = 126;
const POWERS: i32 = 0x29672;
const COSTS: i32 = 0x27480;
const FOES: i32 = 0x34fc;
const FOE_SIZE: i32 = 32;
const GROUPS: i32 = 0x1259;
const GROUP_COUNT: i32 = 0x334a;
const GROUP_SIZE: i32 = 10;
/// Set while a fight stands.
const FIGHTING: i32 = 4;
/// Bit 0: the foes act first; bit 1: the party caught them, and may leave at will.
const SURPRISE: i32 = 0x1284;
const NO_RUNNING: i32 = 0x1286;
const RUN: i32 = 0x1288;
const SPIRIT: i32 = 0x1609;
/// The party's figures for this fight, with what Quick and Boost add, and what ails each member.
const NOW_ATTACK: i32 = 0x1554;
const NOW_DEFENSE: i32 = 0x155a;
const AILS: i32 = 0x1560;
const SILENCED: i32 = 3;
const REACH: [&str; 3] = ["one", "group", "all"];
/// What else a foe does, in a few words; an action not named here is a plain blow or does nothing.
static DOES: Table<i32, &'static str> = Table(&[
    (18, "Quick"),
    (19, "Quick"),
    (20, "Slow"),
    (21, "Slow"),
    (22, "Muddle"),
    (23, "Muddle"),
    (24, "Sleep"),
    (25, "Sleep"),
    (26, "Screen"),
    (27, "Desoul, may fell at once"),
    (28, "heals 28"),
    (29, "heals 80"),
    (30, "heals in full"),
    (31, "revives its kind"),
    (32, "poison blow"),
    (33, "poison blow"),
    (34, "poison breath"),
    (35, "poison blow"),
    (36, "stunning blow"),
    (37, "stunning blow"),
    (38, "may stun all"),
    (39, "may stun all"),
    (40, "sleep blow"),
    (41, "may put all to sleep"),
    (42, "may put all to sleep"),
    (44, "double blow"),
    (45, "harder blow"),
    (57, "guards"),
    (58, "guards"),
    (59, "guards"),
    (63, "may run away"),
    (64, "may run away"),
    (65, "joint attack"),
    (66, "joint attack"),
    (67, "joint attack"),
    (68, "drains MP"),
    (69, "drains MP"),
    (70, "calls for help"),
    (71, "calls for help"),
    (72, "calls for help"),
    (73, "calls for help"),
    (74, "calls for help"),
    (76, "calls for help"),
    (77, "may hold all"),
    (79, "harder blow"),
    (80, "heals 28"),
    (81, "heals 80"),
    (82, "heals in full"),
    (88, "may stun all"),
    (90, "Desoul, may fell at once"),
    (91, "Desoul, may fell at once"),
    (92, "blow that may fell at once"),
]);
/// Dark Sol's two ices, which do double until the spirit of the Fairy Fountain is awake ($29C22).
static DOUBLED: &[i32] = &[0x5e, 0x5f];
static MEMBER_STATES: &[(i32, &'static str)] = &[(6, "cannot act"), (5, "muddled"), (3, "no spells")];
static FOE_STATES: &[(i32, &'static str)] = &[
    (0x16, "cannot act"),
    (0x15, "muddled"),
    (0x14, "half its blows miss"),
    (0x13, "no spells"),
    (0x18, "on guard, harm halved"),
];
const SETS: i32 = 0x34290;
const SET_SIZE: i32 = 75;
const RATES: i32 = 0x5d44;
/// The floor as the cartridge has it, and where its fights are told.
const PLAIN_MAP: i32 = 0x0c00;
const FLOOR_FIGHTS: i32 = 0x3a5c;
const LEARN: i32 = 0x2e04;
/// IQ gained a level, on the average, from the growth table at $2DD6: Milo's 40 and Pyra's 50, a ninth of it each time.
const IQ_A_LEVEL: [f64; 3] = [0.0, 4.4, 5.5];
static TO: Table<&'static str, &'static str> = Table(&[
    ("one", "one foe"),
    ("group", "a group"),
    ("all", "all foes"),
]);
/// What the spells without harm do, a line a level, from the code of each.
static HELPS: Table<i32, &'static [&'static str]> = Table(&[
    (0x00, &["24-30 HP to one", "72-88 HP to one", "all HP of one", "all HP of all"]),
    (0x01, &["cures poison", "poison, stun, sleep"]),
    (0x03, &["defense, speed +1/2", "all: both +1/3"]),
    (0x05, &["no spells: a group", "no spells: all foes"]),
    (0x06, &["back with 1/3 HP", "back with all HP"]),
    (0x07, &["may fell one", "may fell a group"]),
    (0x08, &["maps what is near"]),
    (0x09, &["out to the open"]),
    (0x0a, &["fewer fights a while"]),
    (0x0b, &["defense, speed 1/2", "a group: both 2/3"]),
    (0x0d, &["may sleep a group", "may sleep all foes"]),
    (0x10, &["half its blows miss", "muddles a group"]),
    (0x11, &["one: attack x 2", "all: attack +1/2"]),
    (0x12, &["an item's figures"]),
]);

/// Harm a foe does without a blow.
struct Harm {
    name: String,
    /// The spell whose share it is taken in, by its place in `HARM_SPELLS`.
    spell: usize,
    power: i32,
    /// It reaches everyone.
    all: bool,
}

static HARMS: Table<i32, (&str, usize, i32, bool)> = Table(&[
    (0x33, ("Fire breath", 0, 25, true)),
    (0x34, ("Fire breath", 0, 60, true)),
    (0x35, ("Fire breath", 0, 110, true)),
    (0x36, ("Ice breath", 1, 35, true)),
    (0x37, ("Ice breath", 1, 70, true)),
    (0x38, ("Ice breath", 1, 135, true)),
    (0x55, ("Wind", 3, 35, true)),
    (0x56, ("Wind", 3, 55, true)),
    (0x4b, ("A blast", 4, 90, true)),
    (0x59, ("Fire", 0, 62, false)),
    (0x5e, ("Ice", 1, 100, true)),
    (0x5f, ("Ice", 1, 50, true)),
    (0x61, ("Lightning", 2, 40, true)),
    (0x64, ("Lightning", 2, 40, true)),
    (0x63, ("Fire", 0, 22, true)),
]);
/// The powers of the spells that foes share with the party, a level each; their actions are numbered from 1 on.
static LEVELS: &[(&str, &[i32])] = &[
    ("Blaze", &[9, 11, 38, 57]),
    ("Freeze", &[11, 14, 41, 73]),
    ("Bolt", &[14, 24, 56]),
    ("Blast", &[8, 16, 40]),
    ("Burst", &[10, 18, 40]),
];

fn harm_of(action: i32) -> Option<Harm> {
    let mut level = action as usize;
    for (spell, (name, powers)) in LEVELS.iter().enumerate() {
        if (1..=powers.len()).contains(&level) {
            // The first level reaches one member; Burst always reaches all.
            return Some(Harm { name: format!("{name} {level}"), spell, power: powers[level - 1], all: level > 1 || spell == 4 });
        }
        level = level.checked_sub(powers.len())?;
    }
    HARMS.get(action).map(|&(name, spell, power, all)| Harm { name: name.into(), spell, power, all })
}

/// What a blow or a spell takes, from the least to the most.
pub type Range = [i32; 2];
/// How many of them it takes, at the best and at the worst; infinite when one may take nothing.
pub type Many = [f64; 2];

pub struct Foe {
    pub name: String,
    pub hp: i32,
    pub attack: i32,
    pub defense: i32,
    pub exp: i32,
    pub gold: i32,
    /// Hit points it gets back each round.
    pub regen: i32,
    /// Seven of eight blows miss it and no spell harms it.
    pub slips: bool,
    /// The share of each harming spell it takes, in percent, in the order of `HARM_SPELLS`.
    pub shares: [i32; 5],
    /// Acts a round: always, and at most.
    pub acts: Range,
    pub actions: Vec<i32>,
}

/// A foe's record, unpacked by the cartridge's own routine.
fn foe_of(cart: &Cart, id: i32) -> Option<Rc<Foe>> {
    if id >= FOE_COUNT {
        return None;
    }
    let make = || {
        let ram = shared::scratch::run(&cart.rom, Vec::new(), UNPACK, id as u32, 20_000)?;
        let [byte, word] = [|ram: &[u8], n| ram.u8(UNPACKED + n), |ram: &[u8], n| ram.u16(UNPACKED + n)];
        let (byte, word) = (|n| byte(&ram, n), |n| word(&ram, n));
        Some(Rc::new(Foe {
            name: cart.foe_names[id as usize].trim().into(),
            hp: word(12),
            attack: word(18),
            defense: word(20),
            exp: word(4),
            gold: word(6),
            regen: byte(10),
            slips: byte(11) == 2,
            shares: std::array::from_fn(|i| byte(22 + i as i32)),
            acts: [1 + byte(32), 1 + byte(32) + i32::from(byte(33) != 0)],
            actions: (37..43).map(|n| byte(n) & 0x7f).collect(),
        }))
    };
    cart.foes.borrow_mut().entry(id).or_insert_with(make).clone()
}

/// A blow, or a spell of the party's, before what is left over is taken from someone; `part` in 256 either way.
fn spread(harm: i32, part: i32) -> Range {
    if harm <= 0 {
        return [0, 1];
    }
    let by = (harm * part + 128) >> 8;
    [(harm - by - 1).max(0), harm + by + 1]
}

/// The spread of the party's blows and spells, and of its foes' blows.
const PART: i32 = 38;
/// That of a foe's spell or breath.
const FOE_PART: i32 = 51;

fn blow_of(attack: i32, defense: i32) -> Range {
    spread((attack >> 1) - (defense >> 1), PART)
}

fn percent(n: i32, share: i32) -> i32 {
    (n * share + 50) / 100
}

/// How many it takes to fell one with these hit points.
fn to_fell(hp: i32, [lo, hi]: Range) -> Many {
    let times = |harm: i32| (f64::from(hp) / f64::from(harm)).ceil();
    [times(hi).max(1.0), if lo > 0 { times(lo) } else { f64::INFINITY }]
}

pub fn range_text([lo, hi]: Range) -> String {
    if lo == hi { lo.to_string() } else { format!("{lo}-{hi}") }
}

/// What it does besides plain blows, each once; the harm as this party takes it. `awake`: the spirit of the Fairy Fountain.
fn does_of(foe: &Foe, shares: &[[i32; 12]], awake: bool) -> Vec<String> {
    let mut out = Vec::new();
    match foe.acts {
        [_, 0 | 1] => {}
        [least, most] if least == most => out.push(format!("acts {most} times a round")),
        [_, most] => out.push(format!("may act {most} times a round")),
    }
    for &action in &foe.actions {
        let Some(harm) = harm_of(action) else {
            out.extend(DOES.get(action).map(|words| words.to_string()));
            continue;
        };
        let power = harm.power * if DOUBLED.contains(&action) && !awake { 2 } else { 1 };
        let each = shares.iter().map(|s| spread(power, FOE_PART).map(|n| percent(n, s[harm.spell])));
        let (lo, hi) = each.fold((i32::MAX, 0), |(lo, hi), [l, h]| (lo.min(l), hi.max(h)));
        out.push(format!("{} {}{}", harm.name, range_text([lo.min(hi), hi]), if harm.all { " to all" } else { "" }));
    }
    if foe.regen != 0 {
        out.push(format!("gets back {} a round", foe.regen));
    }
    let mut seen = Vec::new();
    out.retain(|words| !seen.contains(words) && { seen.push(words.clone()); true });
    out
}

#[derive(Clone, Debug, PartialEq)]
pub struct Blow {
    pub harm: Range,
    /// Blows to fell the toughest one standing.
    pub fells: Many,
}
say::fields!(Blow { harm, fells });

#[derive(Clone, Debug, PartialEq)]
pub struct Cast {
    pub who: String,
    pub spell: String,
    pub harm: Range,
    /// "one", "group" or "all".
    pub reach: &'static str,
    pub mp: i32,
    pub fells: Many,
}
say::fields!(Cast { who, spell, harm, reach, mp, fells });

#[derive(Clone, Debug, PartialEq)]
pub struct FoeGroup {
    pub name: String,
    /// Hit points of each one standing.
    pub hp: Vec<i32>,
    pub full: i32,
    pub exp: i32,
    pub gold: i32,
    pub states: Vec<String>,
    pub slips: bool,
    /// One a member, in the party's order; none for one who has fallen.
    pub yours: Vec<Option<Blow>>,
    /// What its plain blow takes from each member.
    pub its: Vec<Option<Range>>,
    pub does: Vec<String>,
    pub casts: Vec<Cast>,
    /// The spells it takes less from, with their share in tenths.
    pub less: Vec<String>,
}
say::fields!(FoeGroup { name, hp, full, exp, gold, states, slips, yours, its, does, casts, less });

#[derive(Clone, Debug, PartialEq)]
pub struct FightMember {
    pub name: String,
    pub hp: i32,
    pub mp: i32,
    /// Blows a turn.
    pub blows: i32,
    pub group: bool,
    pub states: Vec<&'static str>,
}
say::fields!(FightMember { name, hp, mp, blows, group, states });

#[derive(Clone, Debug, PartialEq)]
pub struct FightView {
    pub members: Vec<FightMember>,
    pub groups: Vec<FoeGroup>,
    /// The chance that running works now, in percent; 0 when it never does here.
    pub run: i32,
    /// Who acts first, "foes" or "you", when that is not a matter of speed.
    pub first: Option<&'static str>,
}
say::fields!(FightView { members, groups, run, first });

fn health(ram: &[u8], slot: i32) -> i32 {
    ram.u16(HP_ADDR + slot * 2)
}

/// The spells a member may learn, as places in the game's list: Milo's nine, then Pyra's eleven.
fn places_of(slot: i32) -> std::ops::Range<i32> {
    match slot {
        1 => 0..9,
        2 => 9..20,
        _ => 0..0,
    }
}

fn power_of(cart: &Cart, spell: i32, level: i32) -> (&'static str, i32) {
    let at = POWERS + spell * 8 + (level - 1) * 2;
    (REACH.get(cart.rom.u8(at) as usize).unwrap_or(&"one"), cart.rom.u8(at + 1))
}

fn cost_of(cart: &Cart, spell: i32, level: i32) -> i32 {
    cart.rom.u8(COSTS + spell * 4 + level - 1)
}

/// The spell of a member's that fells this group in the fewest casts, for the fewest magic points.
fn best_cast(ram: &[u8], cart: &Cart, slot: i32, foe: &Foe, hp: i32) -> Option<Cast> {
    let mp = ram.u16(MP_ADDR + slot * 2);
    if health(ram, slot) == 0 || ram.u8(AILS + slot * 16 + SILENCED) != 0 || foe.slips {
        return None;
    }
    let mut best: Option<([i32; 2], Cast)> = None;
    for place in places_of(slot) {
        let spell = cart.rom.u8(SPELL_IDS + place);
        let Some(element) = HARM_SPELLS.iter().position(|&s| s == spell) else { continue };
        for level in 1..=ram.u8(SPELLS + place).min(4) {
            let cost = cost_of(cart, spell, level);
            let (reach, power) = power_of(cart, spell, level);
            let mean = percent(power, foe.shares[element]);
            if cost > mp || mean <= 0 {
                continue;
            }
            let casts = (hp + mean - 1) / mean;
            let score = [casts, casts * cost];
            if best.as_ref().is_some_and(|(least, _)| score >= *least) {
                continue;
            }
            let harm = spread(mean, PART);
            let spell = format!("{} {level}", cart.spell(spell));
            best = Some((score, Cast { who: name_of(ram, slot), spell, harm, reach, mp: cost, fells: to_fell(hp, harm) }));
        }
    }
    best.map(|(_, cast)| cast)
}

/// The fight now, or none when none stands.
pub fn fight_view(ram: &[u8], cart: &Cart) -> Option<FightView> {
    if ram.u8(PARTY_FLAGS) & FIGHTING == 0 || !in_dungeon(ram) {
        return None;
    }
    let slots = party(ram);
    let figures: Vec<_> = slots.iter().map(|&slot| count(ram, cart, slot, &bag_of(ram, slot))).collect();
    let mut groups = Vec::new();
    for g in 0..=ram.u16(GROUP_COUNT).min(2) {
        let id = ram.u8(GROUPS + g * GROUP_SIZE);
        let standing = |at: &i32| ram.u8(at + 0x0b) == g && ram.u8(at + 0x1e) == id && ram.u16(*at) > 0;
        let standing: Vec<i32> = (0..8).map(|i| FOES + i * FOE_SIZE).filter(standing).collect();
        let Some(foe) = foe_of(cart, id).filter(|_| !standing.is_empty()) else { continue };
        let most = |n: i32| standing.iter().map(|at| ram.u16(at + n)).max().unwrap_or(0);
        // Quick, Slow and the like change each one's own figures: the hardest hit and the best armour are told.
        let (toughest, hits, armour) = (most(0), most(6), most(8));
        let state = |&(at, words): &(i32, &str)| {
            let many = standing.iter().filter(|r| ram.u8(*r + at) != 0).count();
            (many > 0).then(|| if standing.len() > 1 { format!("{many} {words}") } else { words.into() })
        };
        let alive = |slot: i32| (health(ram, slot) > 0).then_some(slot);
        let yours = |&slot: &i32| {
            alive(slot).map(|slot| {
                let harm = if foe.slips { spread(260, PART) } else { blow_of(ram.u16(NOW_ATTACK + slot * 2), armour) };
                Blow { harm, fells: to_fell(toughest, harm) }
            })
        };
        let share = |s: i32| if s != 0 { format!("{}/10", f64::from(s) / 10.0) } else { "nothing".into() };
        let less = if foe.slips {
            vec!["No spell harms it".into()]
        } else if foe.shares.iter().all(|s| *s == foe.shares[0]) {
            let words = format!("Spells do {} of their harm to it", share(foe.shares[0]));
            if foe.shares[0] < 100 { vec![words] } else { vec![] }
        } else {
            let less = foe.shares.iter().zip(HARM_SPELLS).filter(|(s, _)| **s < 100);
            less.map(|(s, id)| format!("{} {}", cart.spell(id), share(*s))).collect()
        };
        let shares: Vec<[i32; 12]> = slots.iter().zip(&figures).filter(|(slot, _)| health(ram, **slot) > 0).map(|(_, f)| f.harm).collect();
        let mut casts: Vec<Cast> = slots.iter().filter_map(|&slot| best_cast(ram, cart, slot, &foe, toughest)).collect();
        casts.sort_by(|a, b| a.fells[1].total_cmp(&b.fells[1]));
        groups.push(FoeGroup {
            name: foe.name.clone(),
            hp: standing.iter().map(|at| ram.u16(*at)).collect(),
            full: foe.hp,
            exp: foe.exp,
            gold: foe.gold,
            states: FOE_STATES.iter().filter_map(state).collect(),
            slips: foe.slips,
            yours: slots.iter().map(yours).collect(),
            its: slots.iter().map(|&slot| alive(slot).map(|slot| blow_of(hits, ram.u16(NOW_DEFENSE + slot * 2)))).collect(),
            does: does_of(&foe, &shares, ram.u8(SPIRIT) & 1 != 0),
            casts,
            less,
        });
    }
    if groups.is_empty() {
        return None;
    }
    let caught = ram.u8(SURPRISE) & 2 != 0;
    let member = |(&slot, figures): (&i32, &crate::compare::Figures)| {
        let ails = MEMBER_STATES.iter().filter(|(at, _)| ram.u8(AILS + slot * 16 + at) != 0).map(|(_, words)| *words);
        FightMember {
            name: name_of(ram, slot),
            hp: health(ram, slot),
            mp: ram.u16(MP_ADDR + slot * 2),
            blows: figures.blows,
            group: worn_of(cart, &bag_of(ram, slot), crate::tables::WEAPON).is_some_and(|item| item.group),
            states: if health(ram, slot) > 0 { ails.collect() } else { vec!["fallen"] },
        }
    };
    Some(FightView {
        members: slots.iter().zip(&figures).map(member).collect(),
        groups,
        run: match (ram.u8(NO_RUNNING), caught) {
            (0, true) => 100,
            (0, false) => (100 - 25 * ram.u8(RUN)).max(0),
            _ => 0,
        },
        first: if caught { Some("you") } else { (ram.u8(SURPRISE) & 1 != 0).then_some("foes") },
    })
}

/// Which of the floor's sixteen kinds of fight comes at the party's square ($5C74): every open square counts, in runs.
fn zone_at(ram: &[u8], cart: &Cart) -> Option<i32> {
    let rom = &cart.rom;
    let at = ram.address(FLOOR_FIGHTS);
    if at < 0x200 || at as usize + 0x400 > rom.len() {
        return None;
    }
    let (x, y) = (ram.u8(POS_X_ADDR), ram.u8(POS_Y_ADDR));
    // Some floors are counted column by column.
    let down = rom.u8(at + 16) != 0;
    let before = if down { x * 32 + y } else { y * 32 + x };
    let square = |n: i32| PLAIN_MAP + if down { n % 32 * 32 + n / 32 } else { n };
    let open = (0..before).filter(|&n| ram.u8(square(n)) & 0x40 == 0).count() as i32;
    let mut seen = 0;
    for p in at + 17..at + 0x400 {
        let run = rom.u8(p);
        if run & 0x80 != 0 {
            seen += run & 0x7f;
        } else if seen >= open {
            return Some(run);
        } else {
            seen += 1;
        }
    }
    None
}

#[derive(Clone, Debug, PartialEq)]
pub struct Around {
    pub name: String,
    pub hp: i32,
    /// Blows to fell one from full, for each member.
    pub fells: Vec<Option<Many>>,
    /// The most its blow takes from anyone.
    pub takes: i32,
    pub exp: i32,
    pub gold: i32,
}
say::fields!(Around { name, hp, fells, takes, exp, gold });

#[derive(Clone, Debug, PartialEq)]
pub struct AroundView {
    pub members: Vec<String>,
    pub foes: Vec<Around>,
}
say::fields!(AroundView { members, foes });

/// The foes that may come where the party stands; none out of the labyrinth.
pub fn around_view(ram: &[u8], cart: &Cart) -> Option<AroundView> {
    if !in_dungeon(ram) {
        return None;
    }
    let rom = &cart.rom;
    let slots = party(ram);
    let mut view = AroundView { members: slots.iter().map(|&slot| name_of(ram, slot)).collect(), foes: Vec::new() };
    let Some(zone) = zone_at(ram, cart).filter(|zone| rom.u8(RATES + (zone >> 4)) != 0) else { return Some(view) };
    let set = SETS + rom.u8(ram.address(FLOOR_FIGHTS) + (zone & 15)) * SET_SIZE;
    let mut ids: Vec<i32> = Vec::new();
    // Each entry stands for the rolls above the one before, up to its own.
    let mut before = -1;
    for entry in (0..8).map(|i| set + 3 + i * 9) {
        if before >= 0xff {
            break;
        }
        let (up_to, id) = (rom.u8(entry), rom.u8(entry + 1));
        if up_to > before && !ids.contains(&id) {
            ids.push(id);
        }
        before = before.max(up_to);
    }
    let mine: Vec<_> = slots.iter().map(|&slot| (health(ram, slot) > 0).then(|| count(ram, cart, slot, &bag_of(ram, slot)))).collect();
    for foe in ids.into_iter().filter_map(|id| foe_of(cart, id)) {
        view.foes.push(Around {
            name: foe.name.clone(),
            hp: foe.hp,
            fells: mine.iter().map(|m| m.map(|m| to_fell(foe.hp, blow_of(m.attack, foe.defense)))).collect(),
            takes: mine.iter().flatten().map(|m| blow_of(foe.attack, m.defense)[1]).max().unwrap_or(0),
            exp: foe.exp,
            gold: foe.gold,
        });
    }
    Some(view)
}

#[derive(Clone, Debug, PartialEq)]
pub struct SpellRow {
    pub name: String,
    pub level: i32,
    /// What it does, in figures where it has any.
    pub what: String,
    pub harms: bool,
    pub mp: i32,
    pub learnt: bool,
    /// Casts left of what is learnt; none before.
    pub casts: Option<i32>,
    /// When it is learnt, for one still to come: sure for level 1, about right above it.
    pub when: String,
}
say::fields!(SpellRow { name, level, what, harms, mp, learnt, casts, when });

#[derive(Clone, Debug, PartialEq)]
pub struct CasterView {
    pub name: String,
    pub joined: bool,
    pub level: i32,
    pub mp: i32,
    pub iq: i32,
    pub spells: Vec<SpellRow>,
}
say::fields!(CasterView { name, joined, level, mp, iq, spells });

/// Milo's and Pyra's spells, every level of each, whether they have joined or not.
pub fn spells_view(ram: &[u8], cart: &Cart) -> Option<Vec<CasterView>> {
    if ram.u16(HP_MAX_ADDR) == 0 {
        return None;
    }
    let rom = &cart.rom;
    let joined = party(ram);
    // Three lists, the hero's empty: when, which place, which level.
    let mut learning: [Vec<(i32, i32, i32)>; 3] = Default::default();
    let (mut p, mut who) = (LEARN, 0);
    while who < 3 && p < LEARN + 0x100 {
        let when = rom.u16(p);
        if when == 0xffff {
            who += 1;
            p += 2;
        } else {
            learning[who].push((when, rom.u8(p + 2), rom.u8(p + 3)));
            p += 4;
        }
    }
    let caster = |slot: i32| {
        let of = |base: i32| ram.u16(base + slot * 2);
        let (mp, level, iq) = (of(MP_ADDR), of(LEVEL_ADDR), of(IQ));
        let mut spells = Vec::new();
        for place in places_of(slot) {
            let spell = rom.u8(SPELL_IDS + place);
            let harms = HARM_SPELLS.contains(&spell);
            let have = ram.u8(SPELLS + place);
            for l in 1..=4 {
                let cost = cost_of(cart, spell, l);
                let words = HELPS.get(spell).and_then(|all| all.get(l as usize - 1));
                let learnt = l <= have;
                let when = learning[slot as usize].iter().find(|e| (e.1, e.2) == (place, l)).map(|e| e.0);
                // Listed nowhere: a level no one learns.
                if cost == 0 || (!harms && words.is_none()) || (when.is_none() && !learnt) {
                    break;
                }
                let what = match words {
                    Some(words) if !harms => words.to_string(),
                    _ => {
                        let (reach, power) = power_of(cart, spell, l);
                        format!("{} {}", range_text(spread(power, PART)), TO.get(reach).unwrap_or(&""))
                    }
                };
                let about = |when: i32| level + ((f64::from(when - iq) / IQ_A_LEVEL[slot as usize]).ceil() as i32).max(1);
                spells.push(SpellRow {
                    name: cart.spell(spell).into(),
                    level: l,
                    what,
                    harms,
                    mp: cost,
                    learnt,
                    casts: learnt.then_some(mp / cost),
                    when: match when {
                        Some(at) if !learnt && l == 1 => format!("Level {at}"),
                        Some(at) if !learnt => format!("Est Lv{}", about(at)),
                        _ => String::new(),
                    },
                });
            }
        }
        CasterView { name: name_of(ram, slot), joined: joined.contains(&slot), level, mp, iq, spells }
    };
    Some([1, 2].map(caster).into())
}
