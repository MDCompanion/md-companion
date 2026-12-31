// SPDX-License-Identifier: GPL-3.0-only
//! Might and Magic II: the before-and-after table, shown while the player chooses something that changes the party:
//! gear in the blacksmith's lists, at Equip, Remove, Discard, Use and Trade; spells at a guild or temple; a level at
//! the training ground; a cure at the temple. It reads work RAM and the player's own ROM and never writes.
//!
//! Read in the game's own code (US/Europe revision 01), with the arithmetic checked by running it on the machine:
//! - Equip (ROM $D7B2, $D296, $D4E0): six worn places. The class bit, the alignment (two bits of the item's
//!   flags, by the table at $BFBFA, against record +$6E) and the "never worn" mark $F0 are asked first.
//!   One weapon, none with two hands beside a shield, one missile weapon, one shield, armour and helm.
//!   A weapon sets +$51 (damage) and +$52 (its bonus), a missile weapon +$53 and +$54; shield, armour and
//!   helm add power and bonus to +$24; what else an item raises goes to the statistic at +$15 and to its
//!   base at +$6F for the first six. A cursed thing (flags $FF) is not put on: trying sets the member's cursed bit.
//! - The armour class shown (+$29) is +$24 and the bonus for Speed (+$18), a negative one left out ($CF60).
//!   The party a new game starts with shows one more until the first thing is worn or taken off.
//! - A statistic's bonus ($DECE): -3, plus one for each entry of the table at $BF82A that is below the statistic.
//! - Prices ($17ED8): the table's; with a bonus twice that and 1000 for each point over the first; half for a
//!   buyer with the Merchant skill. The smith pays half, or a quarter without a Merchant.
//! - No variable says which menu is open. The game's menus are nested calls, so the return addresses on the 68000's
//!   stack in work RAM say which one is waiting, and a pointer beside the return address leads to the selected row.

use crate::flags::{MEMBERS, TEMPLE_DONATIONS};
use crate::foes::{place_of, Foe, Item, Odds, Tables};
use crate::panels::{bonus_of, skills_in, MemberView, CLASSES, PARTY, PLACE_IN_PARTY, RECORD_BYTES};
use crate::places::place_name;
use crate::prices::{alignment_price, gold, healing_price, level_gain, training_price, PriceTables, TOWNS};
use crate::spells::{caster_of, learnable, spell_at, spell_name, spell_tag};
use crate::town::with_plus;
use shared::comparetable::{CompareCell, CompareRow, CompareTable};
use shared::Bytes;

pub static STAT_NAMES: &[&'static str] = &[
    "Might",
    "Intellect",
    "Personality",
    "Speed",
    "Accuracy",
    "Luck",
    "Magic resistance",
    "Fire resistance",
    "Electricity resistance",
    "Cold resistance",
    "Energy resistance",
    "Sleep resistance",
    "Poison resistance",
    "Acid resistance",
    "Thievery",
];
pub static ALIGNMENTS: &[&'static str] = &["Good", "Neutral", "Evil"];
/// Item flags' top two bits to an alignment (ROM $BFBFA).
pub const ALIGN_TABLE: i32 = 0xbfbfa;
pub const CURSED: i32 = 0xff;
pub const MERCHANT: i32 = 10;

/// An item worn or carried: its number and its flags.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Thing {
    pub id: i32,
    pub flags: i32,
}

/// The parts of a member's record that the equip code uses.
#[derive(Clone, Debug)]
pub struct Wearer {
    pub name: String,
    pub job: i32,
    pub alignment: i32,
    pub worn: [Thing; 6],
    pub pack: [Thing; 6],
    pub die: i32,
    pub plus: i32,
    pub shot_die: i32,
    pub shot_plus: i32,
    /// Armour class from what is worn, and the one the game shows.
    pub gear: i32,
    pub shown: i32,
    /// The 15 statistics now and the first six at their base.
    pub stats: [i32; 15],
    pub base: [i32; 6],
    pub gold: i64,
    pub merchant: bool,
    pub level: i32,
    pub cursed: bool,
}

pub fn wearers(ram: &[u8], party: &[MemberView]) -> Vec<Wearer> {
    let wearer = |(i, m): (usize, &MemberView)| {
        let byte = |at: i32| ram.u8(PARTY + i as i32 * RECORD_BYTES + at);
        let six = |ids: i32, flags: i32| std::array::from_fn(|k| Thing { id: byte(ids + k as i32), flags: byte(flags + k as i32) });
        Wearer {
            name: m.name.clone(),
            job: byte(0x14),
            alignment: byte(0x6e),
            worn: six(0x2d, 0x39),
            pack: six(0x3f, 0x4b),
            die: byte(0x51),
            plus: byte(0x52),
            shot_die: byte(0x53),
            shot_plus: byte(0x54),
            gear: byte(0x24),
            shown: byte(0x29),
            stats: std::array::from_fn(|k| byte(0x15 + k as i32)),
            base: std::array::from_fn(|k| byte(0x6f + k as i32)),
            gold: m.gold,
            merchant: skills_in(byte(0x55)).contains(&MERCHANT),
            level: byte(0x75),
            cursed: byte(0x2b) & 0x81 == 1,
        }
    };
    party.iter().enumerate().map(wearer).collect()
}

fn byte(n: i32) -> i32 {
    n.clamp(0, 255)
}
fn plus_of(flags: i32) -> i32 {
    if flags == CURSED { 0 } else { flags & 63 }
}
pub const CURSE: &str = "Cursed: it cannot be worn, and whoever tries is cursed and misses most blows.";

/// The member after putting an item on (`way` 1) or taking it off (-1).
fn change(w: &Wearer, item: &Item, flags: i32, way: i32) -> Wearer {
    let plus = plus_of(flags);
    let mut out = w.clone();
    let hit = if way > 0 { (item.power, plus) } else { (0, 0) };
    match place_of(item.kind) {
        "hand" => (out.die, out.plus) = hit,
        "missile" => (out.shot_die, out.shot_plus) = hit,
        "" => {}
        _ => out.gear = byte(out.gear + way * (item.power + plus)),
    }
    if item.amount != 0 {
        let by = way * (item.amount + plus);
        let figure = out.stats.get_mut(item.stat as usize).unwrap_or(&mut out.gear);
        *figure = byte(*figure + by);
        if let Some(base) = out.base.get_mut(item.stat as usize) {
            *base = byte(*base + by);
        }
    }
    let (from, to) = if way > 0 { (0, Thing { id: item.index, flags }) } else { (item.index, Thing::default()) };
    if let Some(slot) = out.worn.iter_mut().find(|x| x.id == from) {
        *slot = to;
    }
    out
}

pub struct Fit {
    /// Why not, or "" when the member can wear it.
    pub no: String,
    /// What has to come off first.
    pub off: Vec<String>,
    pub after: Wearer,
}

/// The class name with "a" or "an".
fn a_class(job: i32) -> String {
    let name = CLASSES.get(job as usize).copied().unwrap_or("this class");
    format!("{} {name}", if name.starts_with(['A', 'E', 'I', 'O', 'U']) { "an" } else { "a" })
}

/// What wearing an item does to a member: what bars it, what must come off, and the member after.
pub fn fit(tables: &Tables, alignments: &[i32], w: &Wearer, index: i32, flags: i32) -> Fit {
    let no = |why: String| Fit { no: why, off: vec![], after: w.clone() };
    let Some(item) = tables.item(index).filter(|_| index != 0) else { return no("nothing".into()) };
    if item.barred & 0x80 >> w.job.min(31) != 0 {
        return no(format!("not for {}", a_class(w.job)));
    }
    if !item.wearable {
        return no("not worn, only carried".into());
    }
    if flags == CURSED {
        return no("cursed".into());
    }
    let side = alignments[(flags >> 6) as usize];
    if flags >> 6 != 0 && side != w.alignment {
        return no(format!("only for {}", ALIGNMENTS.get(side as usize).unwrap_or(&"another alignment")));
    }
    let place = place_of(item.kind);
    let clash: Vec<_> = w.worn.iter().filter_map(|x| Some((tables.item(x.id).filter(|_| x.id != 0)?, x.flags))).filter(|(other, _)| {
        !place.is_empty() && place_of(other.kind) == place
            || item.kind == "two-handed weapon" && other.kind == "shield"
            || item.kind == "shield" && other.kind == "two-handed weapon"
    }).collect();
    let bare = clash.iter().fold(w.clone(), |w, (other, flags)| change(&w, other, *flags, -1));
    if bare.worn.iter().all(|x| x.id != 0) {
        return no("wears six things already".into());
    }
    Fit { no: String::new(), off: clash.iter().map(|(other, _)| other.name.clone()).collect(), after: change(&bare, item, flags, 1) }
}

/// By class (ROM $BFC0A, $BFC02): how many levels bring one blow more, and one point more of skill.
pub static BLOWS: &[i32] = &[4, 4, 5, 7, 10, 5, 5, 4];
pub static SKILL: &[i32] = &[1, 1, 1, 3, 4, 2, 2, 1];
pub const ARCHER: i32 = 2;
fn by_class(table: &[i32], w: &Wearer) -> i32 {
    w.level / table.get(w.job as usize).unwrap_or(&1)
}
pub fn blows_of(w: &Wearer) -> i32 {
    by_class(BLOWS, w) + 1
}

fn weapon_plus(w: &Wearer, shot: bool) -> i32 {
    if shot { w.shot_plus } else { w.plus }
}

/// What one blow or shot does, least to most ($1E934): the weapon's die, its bonus and the one for Might. An Archer's
/// shot uses the hand weapon's die instead of the bow's, plus a roll of 1 to the Archer's level.
pub fn blow(w: &Wearer, shot: bool) -> (i32, i32) {
    let archer = shot && w.job == ARCHER;
    let die = if shot && !archer { w.shot_die } else { w.die };
    let add = weapon_plus(w, shot) + bonus_of(w.base[0]);
    let extra = if archer { w.level.min(100) } else { 0 };
    // The game keeps the sum in a byte, and a negative sum becomes 1.
    let sums = ((die != 0) as i32 + (extra != 0) as i32..=die + extra).map(|n| if n + add < 0 { 1 } else { n + add });
    sums.fold((255, 0), |(least, most), sum| (least.min(sum), most.max(sum)))
}

/// How many in a hundred blows hit an armour class. `bless`: what the spell adds in this fight.
pub fn chance(w: &Wearer, armour: i32, shot: bool, bless: i32) -> i32 {
    let roll = if w.cursed { 3 } else { (by_class(SKILL, w) + 25).min(250) };
    // The game adds in a byte: a negative bonus wraps round to nearly 255, and a sum past 255 counts as a hit.
    let add = (weapon_plus(w, shot) + bonus_of(w.base[4]) + bless) & 255;
    let hits = (1..=roll).map(|n| add + n).filter(|&sum| sum > 255 || sum > 10 && sum < 128 && sum >= armour).count();
    // 5 rolls in a hundred always hit and 3 always miss.
    (5.0 + (92 * hits) as f64 / roll as f64).round() as i32
}
/// The armour class the shop's odds are worked out against.
pub const PLAIN_ARMOUR: i32 = 10;
pub fn armour_of(w: &Wearer) -> i32 {
    byte(w.gear + bonus_of(w.stats[3]).max(0))
}

fn range((least, most): (i32, i32)) -> String {
    if least == most { least.to_string() } else { format!("{least}-{most}") }
}

/// A figure of a member that an item can change.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Figure {
    Damage,
    Shot,
    Armour,
    /// The chance that a blow, or a shot, hits plain armour.
    Aim { shot: bool },
    Stat(usize),
}

impl Figure {
    fn head(self) -> &'static str {
        match self {
            Figure::Damage => "Damage",
            Figure::Shot => "Shooting",
            Figure::Armour => "Armour class",
            Figure::Aim { .. } => "Hits AC 10",
            Figure::Stat(n) => STAT_NAMES[n],
        }
    }

    fn text(self, w: &Wearer) -> String {
        match self {
            Figure::Damage => range(blow(w, false)),
            Figure::Shot if w.shot_die == 0 => "none".into(),
            Figure::Shot => range(blow(w, true)),
            Figure::Aim { .. } => format!("{}%", self.worth(w)),
            _ => self.worth(w).to_string(),
        }
    }

    fn worth(self, w: &Wearer) -> i32 {
        let both = |(least, most)| least + most;
        match self {
            Figure::Damage => both(blow(w, false)),
            Figure::Shot if w.shot_die == 0 => -1,
            Figure::Shot => both(blow(w, true)),
            Figure::Armour => armour_of(w),
            Figure::Aim { shot } => chance(w, PLAIN_ARMOUR, shot, 0),
            Figure::Stat(n) => w.stats[n],
        }
    }
}

/// What an item is, in a few words: "One hand, damage 1-8, Luck +15".
pub fn item_words(item: &Item, plus: i32) -> String {
    let what = match item.kind {
        "weapon" => "One hand",
        "two-handed weapon" => "Two hands",
        "missile weapon" => "Shoots",
        "shield" => "Shield",
        "armour" => "Body",
        "helm" => "Helm",
        _ if item.wearable => "Worn",
        _ => "Carried",
    };
    let mut parts = vec![what.to_string()];
    match place_of(item.kind) {
        "hand" | "missile" => parts.push(format!("damage {}-{}", 1 + plus, item.power + plus)),
        "" => {}
        _ => parts.push(format!("armour class {}", item.power + plus)),
    }
    if item.amount != 0 {
        parts.push(format!("{} +{}", STAT_NAMES.get(item.stat as usize).unwrap_or(&"Armour class"), item.amount + plus));
    }
    parts.join(", ")
}

/// What using an item does, or "".
pub fn use_words(item: &Item, names: Option<&[String]>) -> String {
    if item.r#use == 0 {
        return String::new();
    }
    if item.r#use & 0x80 != 0 {
        let name = names.and_then(|n| n.get((item.r#use as usize & 0x7f).wrapping_sub(1)));
        return format!("Use it: casts {}.", name.map_or("a spell", |n| n));
    }
    let what = ["hit points", "Might", "Speed", "Accuracy", "alignment", "level", "spell level", "spell points"];
    format!("Use it: changes {} by {}.", what[item.r#use as usize >> 4 & 7], item.r#use & 15)
}

pub const SHOP: i32 = 0xbf9a6;
pub const SPECIALS_PLUS: i32 = 0xd2;
pub const SPECIALS_DAY30: i32 = 0x12c;
pub static GUILD: &[i32] = &[0xbf723, 0xbf737];
pub static TEMPLE: &[i32] = &[0xbf6ee, 0xbf702];

/// What the shops, guilds and temples sell.
pub struct Counters {
    rom: Vec<u8>,
    /// Item flags' top two bits to an alignment.
    pub alignments: [i32; 4],
}

/// The first ROM address kept, so that the whole cartridge is not copied.
const COUNTERS: i32 = 0xbf600;

impl Counters {
    pub fn read(rom: &[u8]) -> Self {
        let rom = rom.get(COUNTERS as usize..).unwrap_or(&[]).to_vec();
        let alignments = std::array::from_fn(|i| rom.u8(ALIGN_TABLE - COUNTERS + i as i32));
        Self { rom, alignments }
    }

    fn byte(&self, at: i32) -> i32 {
        self.rom.u8(at - COUNTERS)
    }

    /// What the blacksmith of a town sells in a list (1 weapons, 2 specials, 3 armour, 4 other things) on a day: each
    /// item's number and its bonus.
    pub fn stock(&self, town: i32, list: i32, day: i32) -> Vec<(i32, i32)> {
        let from = match list {
            1 => 0,
            2 => 0x5a,
            3 => 0x1e,
            4 => 0x3c,
            _ => return vec![],
        };
        if !(0..TOWNS).contains(&town) {
            return vec![];
        }
        let at = SHOP + town * 6;
        let plus = |i: i32| match (list, day % 30) {
            (1, _) => self.byte(at + 0xf0 + i),
            (3, _) => self.byte(at + 0x10e + i),
            (2, 29) => self.byte(SHOP + SPECIALS_DAY30 + day / 30),
            (2, rest) => self.byte(SHOP + SPECIALS_PLUS + rest),
            _ if (town, i) == (1, 2) => 5,
            _ if (town, i) == (1, 4) => 2,
            _ => 0,
        };
        (0..6).map(|i| (self.byte(at + from + i), plus(i))).collect()
    }

    /// The spells for sale in a town, by their number in the ROM's list of 96, with their prices.
    pub fn spells(&self, town: i32, temple: bool) -> Vec<(i32, i64)> {
        if !(0..TOWNS).contains(&town) {
            return vec![];
        }
        let from = if temple { TEMPLE } else { GUILD };
        // A price byte: the low five bits are the number, the top three multiply it by 10, 100 and 1000.
        let more = |b: i32, bit: i32, times: i64| if b & bit != 0 { times } else { 1 };
        let gold = |b: i32| (b & 31) as i64 * more(b, 32, 10) * more(b, 64, 100) * more(b, 128, 1000);
        let spell = |i: i32| (self.byte(from[0] + town * 4 + i), gold(self.byte(from[1] + town * 4 + i)));
        (0..if temple { 3 } else { 4 }).map(spell).filter(|s| s.0 < 0x80).collect()
    }
}

/// What the smith asks for an item.
pub fn smith_price(value: i64, plus: i32, merchant: bool) -> i64 {
    let price = if plus != 0 { value * 2 + 1000 * (plus as i64 - 1) } else { value };
    if merchant { price / 2 } else { price }
}

/// What the smith pays for it.
pub fn smith_pays(value: i64, plus: i32, merchant: bool) -> i64 {
    smith_price(value, plus, false) / if merchant { 2 } else { 4 }
}


/// What the game waits for the player to choose, and for whom.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Focus {
    pub member: i32,
    pub at: At,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum At {
    /// `mode` 1 to 4 the lists to buy from, 5 to sell, 6 to have a thing looked at.
    Smith { mode: i32, row: i32 },
    Training { row: i32 },
    Temple { row: i32 },
    Guild { row: i32 },
    /// `to`: whom a thing is traded to, or -1.
    Sheet { slot: i32, worn: bool, to: i32, doing: &'static str },
}

/// The row and column of a waiting menu's cursor. `x` is where the return address of its call lies on the stack; the
/// long after it points to the row, and the next one is the column.
fn cursor(ram: &[u8], x: i32) -> (i32, u32) {
    (ram.u16(ram.address(x + 4) & 0xfffe), ram.u32(x + 8))
}

/// What the game waits for the player to choose, or None. `known` is the previous answer, used while a message or
/// another menu covers the list.
pub fn focus_of(ram: &[u8], members: i32, known: Option<Focus>) -> Option<Focus> {
    let before = known.map(|k| k.at);
    if ram.u32(0xcb0e) == 0x71ae && ram.u32(0xcaca) == 0x23d54 {
        let member = ram.u8(0xcd38);
        if member >= members {
            return None;
        }
        // The row of the list beside the menu; None while another menu waits.
        let row = |x: i32, wait: u32| {
            (ram.u32(x) == wait).then(|| cursor(ram, x)).map(|(row, column)| if column == 15 { row - 20 } else { -1 })
        };
        let at = match (ram.u32(0xcac2), before) {
            (0x17460, _) => {
                let mode = ram.u16(0xcd2a);
                match before {
                    // On the smith's own menu the item looked at last stays up.
                    Some(at @ At::Smith { .. }) if !(1..=6).contains(&mode) => at,
                    _ if !(1..=6).contains(&mode) => return None,
                    _ => {
                        // The menu beside the list can keep a known choice from this list.
                        let row = match (row(0xca86, 0x18a50), before) {
                            (Some(r @ 0..=5), _) => r,
                            (None | Some(-1), Some(At::Smith { mode: was, row })) if was == mode => row,
                            _ => return None,
                        };
                        At::Smith { mode, row }
                    }
                }
            }
            (0x17448, Some(At::Training { row: was })) => At::Training { row: row(0xca86, 0x1978e).unwrap_or(was) },
            (0x17448, _) => At::Training { row: row(0xca86, 0x1978e).unwrap_or(-1) },
            (0x17454, Some(At::Temple { row: was })) => At::Temple { row: row(0xca82, 0x1bab2).unwrap_or(was) },
            (0x17454, _) => At::Temple { row: row(0xca82, 0x1bab2).unwrap_or(-1) },
            (0x1745a, Some(At::Guild { row: was })) => At::Guild { row: row(0xca7a, 0x19f12).unwrap_or(was) },
            (0x1745a, _) => At::Guild { row: row(0xca7a, 0x19f12).unwrap_or(-1) },
            _ => return None,
        };
        return Some(Focus { member, at });
    }
    if ram.u32(0xcb0e) != 0x721e || ram.u32(0xc8a2) != 0x6616 {
        return None;
    }
    let sheet = |member: i32, x: i32, worn: bool, doing: &'static str| {
        let slot = cursor(ram, x).0 - 17;
        let there = (0..members).contains(&member) && (0..6).contains(&slot);
        there.then_some(Focus { member, at: At::Sheet { slot, worn, to: -1, doing } })
    };
    if ram.u32(0xc040) == 0x623e {
        // Trade: which item, then to whom.
        if ram.u32(0xbe4e) == 0xbdd2 {
            return sheet(ram.address(0xbe28), 0xbe4e, false, "Trade");
        }
        return match known {
            Some(Focus { member, at: At::Sheet { slot, worn, doing, .. } })
                if doing == "Trade" && ram.u32(0xbe5e) == 0xbe12 && ram.u32(0xbe18) == 0xc64e =>
            {
                let to = cursor(ram, 0xbe18).0 - (15 - (members + 1) / 2);
                let to = if (0..members).contains(&to) { to } else { -1 };
                Some(Focus { member, at: At::Sheet { slot, worn, to, doing } })
            }
            _ => None,
        };
    }
    match ram.u32(0xc028) {
        0x5fe2 => sheet(ram.address(0xc006), 0xc028, false, "Discard"),
        0x60cc => sheet(ram.address(0xc006), 0xc028, false, "Equip"),
        0x61b6 => sheet(ram.address(0xc006), 0xc028, true, "Remove"),
        _ => None,
    }
}


/// What the tables are built from.
pub struct GearSource<'a> {
    pub tables: &'a Tables,
    pub counters: &'a Counters,
    pub prices: Option<&'a PriceTables>,
    pub spell_names: Option<&'a [String]>,
    pub party: &'a [MemberView],
    pub ram: &'a [u8],
    pub town: i32,
    pub day: i32,
    /// Item compare shows the party's worn gear and backpacks.
    pub inventory_visible: bool,
    /// Show the bonuses and curses that the game does not reveal; the player switches this by tapping the table.
    pub told: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct MmCompare {
    pub table: CompareTable,
    /// The tab's name while the table is shown.
    pub tab: &'static str,
    /// True when a tap shows, or hides, what the game does not reveal about the item.
    pub secret: bool,
}

impl say::Say for MmCompare {
    fn say(&self, at: &str, out: &mut String) {
        let mut fields = self.table.fields();
        fields.push(("tab".into(), &self.tab));
        fields.push(("secret".into(), &self.secret));
        say::named(fields, at, out);
    }
}

/// A cell with one figure instead of a before and an after.
fn plain(after: impl ToString, dir: i32) -> CompareCell {
    CompareCell { now: String::new(), after: after.to_string(), dir, plain: Some(true) }
}

fn some(notes: impl IntoIterator<Item = String>) -> Vec<String> {
    notes.into_iter().filter(|n| !n.is_empty()).collect()
}

/// The rows for an item, each member's figures now and with it, and the notes under the table.
pub struct ItemRows {
    pub heads: Vec<String>,
    pub rows: Vec<CompareRow>,
    pub fits: Vec<Fit>,
    pub notes: Vec<String>,
}

/// `marked`: the member who would wear it, or, with `removing`, takes it off.
pub fn item_rows(tables: &Tables, alignments: &[i32], who: &[Wearer], thing: Thing, marked: i32, removing: bool) -> ItemRows {
    let item = &tables.items[thing.id as usize];
    let fit_of = |(i, w): (usize, &Wearer)| {
        if removing && i as i32 == marked {
            Fit { no: String::new(), off: vec![], after: change(w, item, thing.flags, -1) }
        } else {
            fit(tables, alignments, w, thing.id, thing.flags)
        }
    };
    let fits: Vec<_> = who.iter().enumerate().map(fit_of).collect();
    let first = match place_of(item.kind) {
        "hand" => Some(Figure::Damage),
        "missile" => Some(Figure::Shot),
        "" => None,
        _ => Some(Figure::Armour),
    };
    let aim = Figure::Aim { shot: item.kind == "missile weapon" };
    let others = [Figure::Damage, aim, Figure::Armour].into_iter().chain((0..STAT_NAMES.len()).map(Figure::Stat)).chain([Figure::Shot]);
    let moves = |f: &Figure| who.iter().zip(&fits).any(|(w, x)| x.no.is_empty() && f.text(w) != f.text(&x.after));
    let changing: Vec<_> = others.filter(|f| Some(*f) != first).filter(moves).collect();
    // Two columns of figures fit beside the names in large letters; the other changes become notes under the table.
    let shown: Vec<_> = first.into_iter().chain(changing.iter().copied()).take(2).collect();
    let row = |(i, (w, x)): (usize, (&Wearer, &Fit))| {
        let cell = |&f: &Figure| {
            if !x.no.is_empty() {
                return CompareCell { after: "no".into(), ..Default::default() };
            }
            // The left figure is the one the game shows, which at the start of a game is one more than its own rule
            // gives.
            let now = if f == Figure::Armour { w.shown.to_string() } else { f.text(w) };
            CompareCell { now, after: f.text(&x.after), dir: (f.worth(&x.after) - f.worth(w)).signum(), plain: None }
        };
        CompareRow { label: w.name.clone(), what: None, cells: shown.iter().map(cell).collect(), on: Some(i as i32 == marked) }
    };
    let rows = who.iter().zip(&fits).enumerate().map(row).collect();
    // Members with the same note share a line.
    let mut said: Vec<(String, Vec<&str>)> = vec![];
    for (w, x) in who.iter().zip(&fits) {
        let mut say = |words: String| match said.iter_mut().find(|s| s.0 == words) {
            Some(s) => s.1.push(&w.name),
            None => said.push((words, vec![&w.name])),
        };
        if !x.no.is_empty() {
            if item.wearable {
                say(if x.no.starts_with("not for") { "cannot use it".into() } else { x.no.clone() });
            }
            continue;
        }
        if !x.off.is_empty() {
            say(format!("takes off {}", x.off.join(", ")));
        }
        for f in changing.iter().filter(|f| !shown.contains(f) && !matches!(f, Figure::Stat(_))) {
            say(format!("{} {} to {}", f.head().to_lowercase(), f.text(w), f.text(&x.after)));
        }
    }
    let notes = said.iter().map(|(words, names)| format!("{}: {words}.", names.join(", "))).collect();
    ItemRows { heads: shown.iter().map(|f| f.head().to_string()).collect(), rows, fits, notes }
}

/// Rank only the primary figure. An item can change other statistics too.
fn best_line(who: &[Wearer], fits: &[Fit], item: &Item, hidden: bool) -> (String, i32) {
    if !item.wearable {
        return ("This item can't be equipped.".into(), 0);
    }
    if hidden {
        return ("Hidden effects may change these figures.".into(), 0);
    }
    let place = place_of(item.kind);
    let (figure, stat) = match place {
        "hand" => (Figure::Damage, "melee damage"),
        "missile" => (Figure::Shot, "shot damage"),
        _ => (Figure::Armour, "armour class"),
    };
    let can: Vec<_> = who.iter().zip(fits).filter(|(_, x)| x.no.is_empty()).map(|(w, x)| (&w.name[..], figure.worth(&x.after) - figure.worth(w))).collect();
    let names = |all: Vec<&str>| all.join(", ");
    let Some(best) = can.iter().map(|c| c.1).max() else {
        return ("Nobody in the party can wear it.".into(), 0);
    };
    if place.is_empty() {
        (format!("Can wear it: {}.", names(can.iter().map(|c| c.0).collect())), 0)
    } else if best <= 0 {
        (format!("No increase in {stat}."), 0)
    } else if can.len() > 1 && can.iter().all(|c| c.1 == best) {
        (format!("Higher {stat} for everyone who can equip it."), 1)
    } else {
        let best_names = names(can.iter().filter(|c| c.1 == best).map(|c| c.0).collect());
        (format!("Biggest gain in {stat} for {best_names}."), 1)
    }
}

fn smith_table(s: &GearSource, member: i32, mode: i32, row: i32, who: &[Wearer]) -> Option<MmCompare> {
    let buyer = &who[member as usize];
    let selling = mode >= 5;
    let own = buyer.pack[row as usize];
    let thing = if selling {
        Thing { id: own.id, flags: if s.told { own.flags } else { 0 } }
    } else {
        let (id, flags) = *s.counters.stock(s.town, mode, s.day).get(row as usize)?;
        Thing { id, flags }
    };
    let item = s.tables.item(thing.id).filter(|_| thing.id != 0)?;
    let plus = plus_of(thing.flags);
    let ItemRows { heads, rows, fits, notes: mut said } = item_rows(s.tables, &s.counters.alignments, who, thing, member, false);
    said.push(use_words(item, s.spell_names));
    if item.kind == "missile weapon" && who.iter().any(|w| w.job == ARCHER) {
        said.push("An Archer's shot takes its damage from the weapon in hand and the level, not from the bow.".into());
    }
    let (verdict, tone) = best_line(who, &fits, item, selling && !s.told);
    let table = CompareTable {
        title: with_plus(&item.name, plus),
        sub: item_words(item, plus),
        layout: "many",
        heads,
        rows,
        verdict,
        tone,
        ..Default::default()
    };
    if selling {
        // The price the game shows already includes the bonus, so this reveals nothing new.
        let real = plus_of(own.flags);
        let (price, words, after) = if mode == 5 {
            let price = smith_pays(item.value, real, buyer.merchant);
            (price, "sells for", buyer.gold + price)
        } else {
            let price = if real != 0 { 100 * real as i64 } else { 10 };
            (price, "costs", buyer.gold - price)
        };
        said.push(secret_line(s, own.flags));
        let table = CompareTable {
            price: format!("{words} {}", gold(price)),
            purse: format!("{}: {} to {after}", buyer.name, buyer.gold),
            short: mode == 6 && price > buyer.gold,
            notes: some(said),
            ..table
        };
        return Some(MmCompare { table, tab: "Shop", secret: true });
    }
    let price = smith_price(item.value, plus, buyer.merchant);
    let left = buyer.gold - price;
    let all: i64 = who.iter().map(|w| w.gold).sum();
    let mut notes = vec![];
    if left < 0 && all >= price {
        notes.push(format!("{} short. The party has {all} together: Gather Gold.", gold(-left)));
    } else if left < 0 {
        notes.push(format!("{} short, and the whole party has only {all}.", gold(-left)));
    }
    if let Some(merchant) = who.iter().find(|w| w.merchant && !buyer.merchant) {
        notes.push(format!("{} is a Merchant and pays half.", merchant.name));
    }
    notes.extend(said);
    let mut table = CompareTable {
        price: gold(price),
        purse: if left >= 0 { format!("{}: {}, then {left}", buyer.name, buyer.gold) } else { format!("{} has {}", buyer.name, buyer.gold) },
        short: left < 0,
        notes: some(notes),
        ..table
    };
    if buyer.pack.iter().all(|p| p.id != 0) {
        (table.verdict, table.tone) = (format!("{}'s backpack is full.", buyer.name), -1);
    }
    Some(MmCompare { table, tab: "Shop", secret: false })
}

/// The bonus or curse that the game does not reveal of a carried item, or how to have it shown.
fn secret_line(s: &GearSource, flags: i32) -> String {
    if !s.told {
        return "A bonus or a curse is not counted: the game keeps them secret. Tap here to have them told.".into();
    }
    let bonus = match plus_of(flags) {
        _ if flags == CURSED => CURSE.into(),
        0 => "No bonus, no curse.".into(),
        plus => format!("Its bonus is +{plus}."),
    };
    let side = if flags == CURSED { 0 } else { (flags >> 6) as usize };
    let only = ALIGNMENTS.get(s.counters.alignments[side] as usize).filter(|_| side != 0);
    let only = only.map_or(String::new(), |name| format!(" Only for {name}."));
    format!("{bonus}{only} Tap here to keep it secret.")
}

// A partial party can shift the recipient row and hide a second copy.
fn inventory_known(s: &GearSource) -> bool {
    s.inventory_visible
        && s.ram.u8(MEMBERS) == s.party.len() as i32
        && s.party.iter().enumerate().all(|(i, m)| {
            !m.name.is_empty() && s.ram.u8(PARTY + i as i32 * RECORD_BYTES + PLACE_IN_PARTY) == i as i32
        })
}

/// Count the base item, never a hidden bonus or curse.
fn only_copy(s: &GearSource, item: &Item) -> bool {
    if !inventory_known(s) {
        return false;
    }
    let mut copies = 0;
    for m in s.party {
        for &id in m.pack.iter().chain(&m.worn) {
            let Some(other) = s.tables.item(id) else { return false };
            if id == item.index {
                copies += 1;
            } else if other.name.is_empty() || other.name.eq_ignore_ascii_case(&item.name) {
                return false;
            }
        }
    }
    copies == 1
}

fn sheet_table(s: &GearSource, member: i32, at: (i32, bool, i32, &str), who: &[Wearer]) -> Option<MmCompare> {
    let (slot, worn, to, doing) = at;
    let owner = &who[member as usize];
    let slots = if worn { &owner.worn } else { &owner.pack };
    let &thing = slots.get(slot as usize)?;
    let item = s.tables.item(thing.id).filter(|_| thing.id != 0)?;
    let discard = doing == "Discard";
    if discard && (owner.name.is_empty() || item.name.is_empty()) {
        return None;
    }
    // The bonus of a worn item already shows in the member's figures.
    let flags = if worn || s.told { thing.flags } else { 0 };
    let marked = if to >= 0 { to } else { member };
    let ItemRows { heads, rows, fits, mut notes } =
        item_rows(s.tables, &s.counters.alignments, who, Thing { flags, ..thing }, marked, worn);
    let plus = plus_of(flags);
    let whose = who.get(marked as usize)?;
    let no = &fits[marked as usize].no;
    let (verdict, tone) = if worn {
        (format!("{} takes it off.", owner.name), 0)
    } else if item.wearable && !no.is_empty() {
        (format!("{}: {no}.", whose.name), -1)
    } else {
        best_line(who, &fits, item, !s.told)
    };
    notes.push(use_words(item, s.spell_names));
    if !worn {
        notes.push(secret_line(s, thing.flags));
    }
    let mut sub = item_words(item, plus);
    let purse = if discard {
        if only_copy(s, item) {
            sub.insert_str(0, "Only copy in the party. ");
        }
        format!("{}. {}, pack slot {}", member + 1, owner.name, slot + 1)
    } else {
        format!("{} {} it", owner.name, if worn { "wears" } else { "carries" })
    };
    let price = if to < 0 {
        doing.into()
    } else if doing == "Trade" && !worn && to != member && !item.name.trim().is_empty() && inventory_known(s) {
        let used = whose.pack.iter().filter(|p| p.id != 0).count();
        format!("to {}. {}, pack {used}/{}", to + 1, whose.name, whose.pack.len())
    } else {
        format!("to {}", whose.name)
    };
    let table = CompareTable {
        title: with_plus(&item.name, plus),
        sub,
        price,
        purse,
        layout: "many",
        heads,
        rows,
        verdict,
        tone,
        notes: some(notes),
        ..Default::default()
    };
    Some(MmCompare { table, tab: "Gear", secret: !worn })
}

fn tag_and_name(s: &GearSource, id: i32) -> String {
    let name = s.spell_names.and_then(|n| n.get(id as usize)).map_or("", |n| n);
    format!("{} {name}", spell_tag(id)).trim().into()
}

/// Spells for sale: the game names them only by numbers, so the name, the price, who can learn each, and what each does.
fn spell_table(s: &GearSource, member: i32, temple: bool, row: i32) -> MmCompare {
    let buyer = &s.party[member as usize];
    let spells = s.counters.spells(s.town, temple);
    let line = |(i, &(id, price)): (usize, &(i32, i64))| {
        let can: Vec<_> = s.party.iter().filter(|m| learnable(m, id).is_empty()).collect();
        let who = match can[..] {
            [] => "nobody".into(),
            [m] => m.name.clone(),
            _ => format!("{} members", can.len()),
        };
        CompareRow {
            label: tag_and_name(s, id),
            what: None,
            cells: vec![plain(price, -((price > buyer.gold) as i32)), CompareCell { after: who, ..Default::default() }],
            on: Some(i as i32 == row),
        }
    };
    let words = |id: i32| format!("{}: {}.", spell_name(s.spell_names, id), spell_at(id).2);
    let picked = spells.get(row as usize);
    let note = |&(id, price): &(i32, i64)| match learnable(buyer, id) {
        why if !why.is_empty() => format!("{why}."),
        _ if price > buyer.gold => format!("{} short.", gold(price - buyer.gold)),
        _ => format!("{} can learn it.", buyer.name),
    };
    let table = CompareTable {
        title: if temple { "Spells at the temple" } else { "Spells at the guild" }.into(),
        sub: if temple { "For clerics and paladins" } else { "For sorcerers and archers" }.into(),
        purse: format!("{} has {}", buyer.name, buyer.gold),
        layout: "many",
        heads: ["Gold", "Can learn it"].map(String::from).into(),
        rows: spells.iter().enumerate().map(line).collect(),
        verdict: picked.map_or("What they do:".into(), |p| words(p.0)),
        notes: picked.map_or_else(|| spells.iter().map(|x| words(x.0)).collect(), |p| vec![note(p)]),
        ..Default::default()
    };
    MmCompare { table, tab: if temple { "Temple" } else { "Guild" }, secret: false }
}

fn temple_table(s: &GearSource, t: &PriceTables, member: i32, row: i32) -> MmCompare {
    if row >= 3 {
        return spell_table(s, member, true, row - 3);
    }
    let buyer = &s.party[member as usize];
    let given = s.ram.u8(TEMPLE_DONATIONS) & (1 << TOWNS) - 1;
    let here = given >> s.town & 1 != 0;
    let line = |(i, m): (usize, &MemberView)| {
        let (cure, align) = (healing_price(t, s.town, m), alignment_price(t, s.town, m));
        let ails = if m.condition == "Good" { String::new() } else { format!("{}, ", m.condition) };
        let cell = |price: i64, none: &str| {
            plain(if price != 0 { price.to_string() } else { none.into() }, -((price > buyer.gold) as i32))
        };
        CompareRow {
            label: m.name.clone(),
            what: (cure != 0).then(|| format!("{ails}{} of {} hit points", m.hp, m.hp_max)),
            cells: vec![cell(cure, "well"), cell(align, "as born")],
            on: Some(i as i32 == member),
        }
    };
    let spells: Vec<_> = s.counters.spells(s.town, true).iter().map(|&(id, price)| format!("{}, {price}", tag_and_name(s, id))).collect();
    let table = CompareTable {
        title: "Temple".into(),
        sub: "What it costs in gold".into(),
        purse: format!("{} has {}", buyer.name, buyer.gold),
        layout: "many",
        heads: ["Healing", "Realignment"].map(String::from).into(),
        rows: s.party.iter().enumerate().map(line).collect(),
        verdict: format!(
            "Donation: {}. {} of 5 towns have had one{}.",
            gold(t.donation[s.town as usize]),
            given.count_ones(),
            if here { ", this one too" } else { "" }
        ),
        notes: vec![
            "One in ten brings a blessing; one in all five towns, a reward.".into(),
            format!("Spells here: {}.", spells.join("; ")),
        ],
        ..Default::default()
    };
    MmCompare { table, tab: "Temple", secret: false }
}

fn training_table(s: &GearSource, t: &PriceTables, member: i32) -> MmCompare {
    let mut notes = vec![];
    for m in s.party {
        let g = level_gain(t, s.town, m);
        if g.spell_level > m.spell_level {
            let offset = caster_of(m.job_number).map_or(0, |c| c.offset());
            let learns: Vec<_> = g.learns.iter().map(|id| spell_name(s.spell_names, id + offset)).collect();
            let learns = if learns.is_empty() { String::new() } else { format!(", and learns {}", learns.join(", ")) };
            notes.push(format!("{} comes to spell level {}, SP {} to {}{learns}.", m.name, g.spell_level, m.sp_max, g.sp_max));
        }
    }
    let line = |(i, m): (usize, &MemberView)| {
        let (g, cost) = (level_gain(t, s.town, m), training_price(t, s.town, m));
        let ready = if g.short != 0 { plain(format!("{} more", g.short), 0) } else { plain("ready", 1) };
        let hits = CompareCell { now: m.hp_max.to_string(), after: (m.hp_max + g.hp).to_string(), dir: 1, plain: None };
        CompareRow {
            label: m.name.clone(),
            what: (m.condition_byte != 0).then(|| format!("{}: to be cured first", m.condition)),
            cells: vec![ready, hits, plain(cost, -((cost > m.gold) as i32))],
            on: Some(i as i32 == member),
        }
    };
    let m = &s.party[member as usize];
    let (g, cost) = (level_gain(t, s.town, m), training_price(t, s.town, m));
    let (verdict, tone) = if g.short != 0 {
        (format!("{} needs {} more experience.", m.name, g.short), 0)
    } else if cost > m.gold {
        (format!("{} is {} short.", m.name, gold(cost - m.gold)), -1)
    } else {
        (format!("{} can train: {}, then {}.", m.name, gold(m.gold), m.gold - cost), 1)
    };
    let elsewhere = (0..TOWNS).filter(|&i| i != s.town);
    let elsewhere: Vec<_> =
        elsewhere.map(|i| format!("{} +{} ({})", place_name(i), level_gain(t, i, m).hp, gold(training_price(t, i, m)))).collect();
    notes.push(format!("Hit points elsewhere: {}.", elsewhere.join(", ")));
    let table = CompareTable {
        title: "Training".into(),
        sub: format!("{}: level {} to {}", m.name, m.level, m.level + 1),
        purse: format!("has {}", gold(m.gold)),
        layout: "many",
        heads: ["Experience", "Hit points", "Gold"].map(String::from).into(),
        rows: s.party.iter().enumerate().map(line).collect(),
        verdict,
        tone,
        notes,
        ..Default::default()
    };
    MmCompare { table, tab: "Training", secret: false }
}

/// The table for what the game waits for, or None when nothing is being chosen.
pub fn compare_view(s: &GearSource, focus: Option<Focus>) -> Option<MmCompare> {
    let Focus { member, at } = focus.filter(|f| (0..s.party.len() as i32).contains(&f.member))?;
    let prices = s.prices.filter(|_| (0..TOWNS).contains(&s.town));
    match at {
        At::Guild { row } => Some(spell_table(s, member, false, row - 2)),
        At::Temple { row } => Some(temple_table(s, prices?, member, row)),
        At::Training { .. } => Some(training_table(s, prices?, member)),
        At::Smith { mode, row } => smith_table(s, member, mode, row, &wearers(s.ram, s.party)),
        At::Sheet { slot, worn, to, doing } => sheet_table(s, member, (slot, worn, to, doing), &wearers(s.ram, s.party)),
    }
}

/// What each member's blow, and shot, would do to a foe now.
pub fn blow_odds(ram: &[u8], party: &[MemberView], foe: &Foe) -> Vec<Odds> {
    let bless = ram.u8(0xfe36);
    let line = |w: &Wearer, shot: bool| {
        let n = blows_of(w);
        let useless = !shot && w.die == 0 && foe.bare_safe;
        let (many, each) = if n > 1 { ("s", " each") } else { ("", "") };
        Odds {
            name: w.name.clone(),
            what: format!("{n} {}{many}, {}{each}", if shot { "shot" } else { "blow" }, range(blow(w, shot))),
            chance: if useless { "bare hands do nothing".into() } else { format!("{}%", chance(w, foe.ac, shot, bless)) },
            tone: -(useless as i32),
        }
    };
    // A member asleep, paralysed, unconscious or dead strikes no blow.
    let able = wearers(ram, party).into_iter().zip(party).filter(|(_, m)| m.condition_byte & 0xf0 == 0);
    able.flat_map(|(w, _)| [Some(line(&w, false)), (w.shot_die != 0).then(|| line(&w, true))]).flatten().collect()
}
