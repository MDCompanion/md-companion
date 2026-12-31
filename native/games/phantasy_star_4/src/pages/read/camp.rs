// SPDX-License-Identifier: GPL-3.0-only
//! The thing, technique or skill the cursor points at in the game's own menu, and what it would do for each member.

use super::gear::{compare, mark_best, traits, Compared, CARRIED};
use super::ram::{self, record};
use super::rom::{self, healing, item_at, item_name, skill_at, skill_name, tech_at, tech_name, titled, Ability};
use super::sheets::{item_words, member_name};
use mdpages::{say, Bytes};

/// What becomes of one figure of a member.
#[derive(Clone, Debug, PartialEq)]
pub struct Outcome {
    pub id: i32,
    pub figure: &'static str,
    pub now: i32,
    pub after: i32,
    pub most: Option<i32>,
    /// The result varies by chance.
    pub about: Option<bool>,
    /// Why nothing happens.
    pub none: Option<&'static str>,
    /// What happens, where it is no figure.
    pub says: Option<&'static str>,
    /// The cursor is on them.
    pub aimed: Option<bool>,
}
say::fields!(Outcome { id, figure, now, after, most, about, none, says, aimed });

/// What an ability would do for members, used by someone of this strength; `menu`: from the menu.
pub fn outcomes(ram: &[u8], ids: &[i32], a: Ability, strength: i32, menu: bool) -> Vec<Outcome> {
    ids.iter().filter_map(|&id| outcome(ram, id, a, strength, menu)).collect()
}

fn outcome(ram: &[u8], id: i32, a: Ability, strength: i32, menu: bool) -> Option<Outcome> {
    let base = record(id);
    let word = |at: usize| ram.u16(base + at);
    let status = ram.u8(base + ram::STATUS);
    let now = ram.s16(base + ram::HP).max(0);
    let most = word(ram::HP_MAX);
    let down = now == 0 || status & ram::DOWN != 0;
    let hp = Outcome { id, figure: "HP", now, after: now, most: Some(most), about: None, none: None, says: None, aimed: None };
    let not = |row: Outcome, why| Some(Outcome { none: Some(why), ..row });
    let android = ram::is_android(ram, id);
    if matches!(a.target, 4 | 5) && android {
        return not(hp, "Nothing for an android");
    }
    if matches!(a.target, 6 | 7) && !android {
        return not(hp, "For androids only");
    }
    let cures = |bit: i32, was, well| {
        if down {
            not(hp.clone(), "Down")
        } else if status & bit != 0 {
            Some(Outcome { says: Some(was), ..hp.clone() })
        } else {
            not(hp.clone(), well)
        }
    };
    match a.effect {
        15 | 18 => {
            let tp = a.effect == 15;
            let (figure, now, most) = if tp { ("TP", word(ram::TP), word(ram::TP_MAX)) } else { ("HP", now, most) };
            let have = Outcome { figure, now, after: now, most: Some(most), ..hp };
            if down {
                return not(have, "Down");
            }
            if tp && most == 0 {
                return not(Outcome { after: 0, ..have }, "Has no TP");
            }
            if now >= most {
                return not(have, if tp { "TP full" } else { "HP full" });
            }
            let gives = healing(strength, a.power, menu);
            Some(Outcome { after: most.min(now + gives.middle), about: (now + gives.low < most).then_some(true), ..have })
        }
        19 => cures(ram::POISONED, "Poison cured", "Not poisoned"),
        20 => cures(ram::HELD, "Paralysis cured", "Not paralysed"),
        21 if !down => not(hp, "Not down"),
        21 if menu => Some(Outcome { now: 0, after: most / 4, ..hp }),
        21 => Some(Outcome { says: Some("Back on their feet"), ..hp }),
        22 if down || menu && android && now < most => Some(Outcome { now: if down { 0 } else { now }, after: most, ..hp }),
        22 => not(hp, "Not down"),
        9..=12 => {
            let (figure, at) = [("Attack", ram::ATTACK), ("Defence", ram::DEFENCE), ("Magic def.", ram::MAGIC_DEFENCE), ("Agility", ram::AGILITY)]
                [a.effect as usize - 9];
            let (now, after) = if a.effect == 12 {
                (ram.u8(base + at), (ram.u8(base + at - 1) + strength) & 255)
            } else {
                (word(at), word(at - 2) + strength)
            };
            let row = Outcome { figure, now, after, most: None, ..hp };
            if down {
                not(row, "Down")
            } else if after == now {
                not(row, "No more than now")
            } else {
                Some(row)
            }
        }
        _ => None,
    }
}

pub fn reach(a: Ability, user: i32, party: &[i32]) -> Vec<i32> {
    if a.target == 3 { vec![user] } else { party.to_vec() }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Item,
    Equip,
    Remove,
    Technique,
    Skill,
}

impl say::Say for Kind {
    fn say(&self, at: &str, out: &mut String) {
        ["item", "equip", "remove", "technique", "skill"][*self as usize].say(at, out);
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Camp {
    pub kind: Kind,
    pub title: String,
    pub text: String,
    /// How many there are, or what it costs.
    pub has: String,
    /// What is left after it, or what is missing.
    pub pays: Option<String>,
    pub enough: bool,
    /// For gear: what each member would gain.
    pub members: Vec<Compared>,
    /// The member whose gear is being changed.
    pub chosen: Option<String>,
    pub results: Vec<Outcome>,
}
say::fields!(Camp { kind, title, text, has, pays, enough, members, chosen, results });

/// The menu's list of windows in the cartridge, and the work RAM where the menu keeps its pages and lists.
const GROUP: u32 = 0x689c0;
const PAGE: usize = 0xe206;
const LISTED: usize = 0xe210;
const WEARABLE: usize = 0xe380;
const ABOUT_TO_WEAR: usize = 0xe300;
const EQUIP_PAGE: usize = 0xe3e4;
const EQUIP_COUNT: usize = 0xe3a8;
const EQUIP_MEMBER: usize = 0xe3f2;
const EQUIP_FLAGS: usize = 0xe3fd;

pub fn camp(rom: &[u8], ram: &[u8], guide: bool) -> Option<Camp> {
    if ram::mode(ram) != ram::MODE_MAP || ram::routine(ram) != ram::MENU || ram.u32(0xec94) != GROUP || ram.u8(0xec9b) & 1 == 0 {
        return None;
    }
    let window = ram.u16(0xec90);
    let [first, second, third] = [0xec9f, 0xeca0, 0xeca1].map(|at| ram.u8(at) as usize);
    let party = ram::party(ram);
    let androids = party.iter().any(|&id| ram::is_android(ram, id));
    // While the member is chosen, the row of the one under the cursor is marked.
    let aim = |choosing: bool, results: Vec<Outcome>| -> Vec<Outcome> {
        let on = |r: &Outcome| choosing && party.get(third) == Some(&r.id);
        results.into_iter().map(|r| Outcome { aimed: on(&r).then_some(true), ..r }).collect()
    };
    let all = |id: i32| {
        let mut members: Vec<Compared> = party.iter().map(|&m| compare(rom, ram, m, id, None)).collect();
        mark_best(&mut members);
        members
    };
    let is_item = |id: &i32| (1..=rom::ITEM_COUNT).contains(id);
    let in_bag = |id: i32| format!("{} in the bag", ram::bag(ram).iter().filter(|&&b| i32::from(b) == id).count());
    let blank =
        |kind, title| Camp { kind, title, text: String::new(), has: String::new(), pays: None, enough: true, members: vec![], chosen: None, results: vec![] };

    match window {
        0x07..=0x33 => {
            let id = Some(ram.u8(ram::BAG + 8 * ram.u16(PAGE) as usize + first)).filter(is_item)?;
            let item = item_at(rom, id);
            let used = item.kind == 8 && id != 145 && id != 147;
            let results = if used { outcomes(ram, &party, item.works, item.works.cost, true) } else { Vec::new() };
            Some(Camp {
                text: if item.is_gear() { traits(&item) } else { item_words(&item, id, androids, guide) },
                has: in_bag(id),
                members: if item.is_gear() && id != CARRIED { all(id) } else { Vec::new() },
                results: aim(window >= 0x30, results),
                ..blank(Kind::Item, item_name(rom, id))
            })
        }
        0x51..=0x64 | 0x80..=0x8b => {
            let tech = window <= 0x64;
            let user = *party.get(first)?;
            let id = ram.u8(LISTED + 8 * ram.u16(PAGE) as usize + second);
            if !(1..=if tech { rom::TECH_COUNT } else { rom::SKILL_COUNT }).contains(&id) {
                return None;
            }
            let base = record(user);
            let a = if tech { tech_at(rom, id) } else { skill_at(rom, id) };
            let own = match a.cost & 0x7f {
                1 if !tech => ram::STRENGTH,
                3 if !tech => ram::AGILITY,
                4 if !tech => ram::DEXTERITY,
                _ => ram::MENTAL,
            };
            let strength = ram.u8(base + own - 1);
            let (have, cost) = if tech { (ram.u16(base + ram::TP), a.cost) } else { (ram::uses_left(ram, base, id), 1) };
            let usable = a.place & 2 != 0;
            let name = titled(&member_name(ram, user));
            let pays = match (have >= cost, tech) {
                (false, true) => format!("{name} has only {have} TP"),
                (false, false) => format!("{name} has no use left"),
                (true, true) => format!("{name}: TP {have}, then {}", have - cost),
                (true, false) => format!("{name}: {} left after it", have - cost),
            };
            let results = if usable { outcomes(ram, &reach(a, user, &party), a, strength, true) } else { Vec::new() };
            let (kind, title) = if tech { (Kind::Technique, tech_name(rom, id)) } else { (Kind::Skill, skill_name(rom, id)) };
            Some(Camp {
                text: a.words_for(strength, androids) + if usable { "" } else { ". Only in battle" },
                has: if tech { format!("{cost} TP") } else { format!("{have} left") },
                enough: have >= cost,
                pays: usable.then_some(pays),
                results: aim(matches!(window, 0x61..=0x64 | 0x88..=0x8b), results),
                ..blank(kind, title)
            })
        }
        0x98..=0xc0 => {
            let member = ram.u16(EQUIP_MEMBER);
            let at = party.iter().position(|&m| m == member)?;
            let four = |from: usize| -> [u8; 4] { std::array::from_fn(|i| ram.u8(from + i) as u8) };
            let worn = four(record(member) + ram::WORN);
            let chosen = Some(member_name(ram, member));
            if window == 0xc0 {
                let flags = ram.u8(EQUIP_FLAGS);
                let open = ram.u8(ram::WINDOWS) >= if ram.u16(0xe3f0) == 1 { 6 } else { 7 };
                let slot = *[2, 0, 1, 3].get(third)?;
                if flags & 2 != 0 || flags & 1 == 0 && !open || worn[slot] == 0 {
                    return None;
                }
                let mut left = worn;
                left[slot] = 0;
                return Some(Camp {
                    text: "Taken off, it goes into the bag".into(),
                    chosen,
                    members: vec![compare(rom, ram, member, 0, Some(left))],
                    ..blank(Kind::Remove, item_name(rom, worn[slot].into()))
                });
            }
            let n = 8 * ram.u16(EQUIP_PAGE) as usize + second;
            let id = Some(ram.u8(WEARABLE + n)).filter(|id| n < ram.u16(EQUIP_COUNT) as usize && is_item(id))?;
            // What the game is about to set. A weapon of one hand shows both hands whichever is asked, as in the shop.
            let setting = four(ABOUT_TO_WEAR);
            let is_it = |b: u8| i32::from(b) == id;
            let asked = setting.iter().any(|&b| is_it(b)) && setting.iter().zip(worn).all(|(&b, w)| is_it(b) || b == w || b == 0);
            let mut members = all(id);
            if asked && !item_at(rom, id).one_hand() {
                members[at] = Compared { best: members[at].best, ..compare(rom, ram, member, id, Some(setting)) };
            }
            members[..=at].rotate_right(1);
            Some(Camp { text: traits(&item_at(rom, id)), has: in_bag(id), chosen, members, ..blank(Kind::Equip, item_name(rom, id)) })
        }
        _ => None,
    }
}
