// SPDX-License-Identifier: GPL-3.0-only
//! A battle: the enemies with what is known of them, the party, and what the command under the cursor would do.

use super::camp::{outcomes, reach, Outcome};
use super::hits::{fact, foe_at, strikes_with, ACTOR, ASKED, FIGHTERS, FIGHTER_BYTES, FOES, PARTY};
use super::ram::{self, record};
use super::rom::{self, damage, element, item_at, item_name, skill_at, skill_name, tech_at, tech_name, titled, Ability, Amount};
use super::sheets::{item_words, member_name, some, Combo};
use mdpages::{say, Bytes};

/// Which list is open.
const LIST_OPEN: usize = 0x4108;
/// Four bytes a member: the kind of the command and what is used.
const COMMANDS: usize = 0x410a;
const TECH_LIST: usize = 0x412e;
const SKILL_LIST: usize = 0x4142;
const ITEM_LIST: usize = 0x4152;
const TOP_CURSOR: usize = 0x41a0;
const ROW_CURSOR: usize = 0x41a2;
const FOE_CURSOR: usize = 0x41ac;
const TECH_CURSOR: usize = 0x41ae;
const ALLY_CURSOR: usize = 0x41b8;
const SKILL_CURSOR: usize = 0x41ba;
const ITEM_CURSOR: usize = 0x41c4;
const FIRST_STRIKE: usize = 0xee45;
const VEHICLE: usize = 0xf43c;
/// The order of turns: the fighters' numbers from 1, four bytes each.
const ORDER: usize = 0xefb0;
pub(super) const PLACE_X: usize = 0x0c;
/// How much each element does to an enemy, a word each.
const ELEMENTS: usize = 0x30;
const EXPERIENCE: usize = 0x60;
const MESETA: usize = 0x62;

/// The lists, by `LIST_OPEN`.
const TOP: i32 = 2;
const ROW: i32 = 5;
const TECH: i32 = 8;
const FOE: i32 = 0x0c;
const ALLY: i32 = 0x0d;
const SKILL: i32 = 0x11;
const ITEM: i32 = 0x17;

/// The elements an attack can have.
const ATTACKING: [i32; 8] = [1, 2, 3, 4, 5, 6, 7, 13];
/// The party as it stands on the screen, from the left, by its order.
const ON_SCREEN: [usize; 5] = [3, 1, 0, 2, 4];

#[derive(Clone, Debug, PartialEq)]
pub struct Mark {
    pub element: &'static str,
    /// 0 no effect, 1 resists, 2 as usual, 3 and 4 weak; none until it was tried.
    pub level: Option<i32>,
}
say::fields!(Mark { element, level });

/// The damage an attack would do.
#[derive(Clone, Debug, PartialEq)]
pub struct Hit {
    pub low: i32,
    pub middle: i32,
    pub high: i32,
    pub immune: bool,
}
say::fields!(Hit { low, middle, high, immune });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Foe {
    pub name: String,
    pub hp: i32,
    pub hp_max: i32,
    pub elements: Vec<Mark>,
    pub attack: i32,
    pub conditions: Vec<&'static str>,
    pub turn: Option<usize>,
    pub aimed: Option<bool>,
    pub hit: Option<Hit>,
    /// The attack was never tried on such an enemy, so nothing is foretold.
    pub untried: Option<bool>,
}
say::fields!(Foe { name, hp, hp_max, elements, attack, conditions, turn, aimed, hit, untried });

#[derive(Clone, Debug, PartialEq)]
pub struct Fighter {
    pub id: i32,
    pub name: String,
    pub hp: i32,
    pub hp_max: i32,
    pub tp: i32,
    pub tp_max: i32,
    pub down: bool,
    pub conditions: Vec<&'static str>,
    pub command: String,
    pub asked: bool,
    pub turn: Option<usize>,
    /// Figures raised or lowered in this battle.
    pub changes: Vec<String>,
}
say::fields!(Fighter { id, name, hp, hp_max, tp, tp_max, down, conditions, command, asked, turn, changes });

/// The command under the cursor.
#[derive(Clone, Debug, PartialEq)]
pub struct Choice {
    pub who: String,
    pub title: String,
    pub text: String,
    pub cost: Option<String>,
    pub enough: bool,
    /// The elements it strikes with.
    pub strikes: Option<Vec<&'static str>>,
}
say::fields!(Choice { who, title, text, cost, enough, strikes });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Reward {
    /// For each member still standing. -1 where a Tweak changes it in a way not known here.
    pub exp: i32,
    pub meseta: i32,
}
say::fields!(Reward { exp, meseta });

#[derive(Clone, Debug, PartialEq)]
pub struct Acting {
    pub name: String,
    pub command: String,
    pub foe: bool,
    pub id: Option<i32>,
    pub turn: Option<usize>,
}
say::fields!(Acting { name, command, foe, id, turn });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Battle {
    pub foes: Vec<Foe>,
    pub party: Vec<Fighter>,
    pub choice: Option<Choice>,
    /// What it would do for the party.
    pub after: Option<Vec<Outcome>>,
    pub combos: Vec<Combo>,
    pub reward: Reward,
    pub acting: Option<Acting>,
    /// Who took the other by surprise.
    pub first: Option<&'static str>,
    /// All commands are given.
    pub fighting: bool,
}
say::fields!(Battle { foes, party, choice, after, combos, reward, acting, first, fighting });

fn conditions(status: i32) -> Vec<&'static str> {
    let all = [(ram::POISONED, "Poison"), (ram::HELD, "Held"), (ram::ASLEEP, "Asleep"), (ram::SEALED, "Sealed")];
    all.into_iter().filter(|c| status & c.0 != 0).map(|c| c.1).collect()
}

/// The figure an ability names, of a member or an enemy.
fn figure(ram: &[u8], base: usize, which: i32) -> i32 {
    match which & 0x7f {
        1 => ram.u8(base + ram::STRENGTH),
        2 => ram.u8(base + ram::MENTAL),
        3 => ram.u8(base + ram::AGILITY),
        4 => ram.u8(base + ram::DEXTERITY),
        5 => ram.u16(base + ram::ATTACK),
        6 => ram.u16(base + ram::DEFENCE),
        7 => ram.u16(base + ram::MAGIC_DEFENCE),
        _ => 0,
    }
}

/// How much an element does to an enemy: 0 nothing, 2 as usual, 4 twice.
fn weakness(ram: &[u8], foe: usize, element: i32) -> i32 {
    ram.u8(foe + ELEMENTS + (element.max(1) as usize - 1) * 2 + 1)
}

#[derive(Clone, Copy, PartialEq)]
enum Does {
    Attack,
    Ability(Ability),
    /// Nothing that can be foretold.
    Else,
}

struct Pick {
    title: String,
    text: String,
    cost: Option<String>,
    enough: bool,
    does: Does,
    strength: i32,
}

struct Reader<'a> {
    rom: &'a [u8],
    ram: &'a [u8],
    guide: bool,
}

impl Reader<'_> {
    fn tech(&self, base: usize, id: i32) -> Option<Pick> {
        let a = (1..=rom::TECH_COUNT).contains(&id).then(|| tech_at(self.rom, id))?;
        Some(Pick {
            title: tech_name(self.rom, id),
            text: a.words(false),
            cost: Some(format!("{} TP", a.cost)),
            enough: self.ram.u16(base + ram::TP) >= a.cost,
            does: Does::Ability(a),
            strength: figure(self.ram, base, 2),
        })
    }

    fn skill(&self, base: usize, id: i32, uses: i32) -> Option<Pick> {
        let a = (1..=rom::SKILL_COUNT).contains(&id).then(|| skill_at(self.rom, id))?;
        Some(Pick {
            title: skill_name(self.rom, id),
            text: a.words(false),
            cost: Some(format!("{uses} left")),
            enough: uses > 0,
            does: Does::Ability(a),
            strength: figure(self.ram, base, a.cost),
        })
    }

    fn item(&self, id: i32) -> Option<Pick> {
        let item = (1..=rom::ITEM_COUNT).contains(&id).then(|| item_at(self.rom, id))?;
        let works = item.works.effect != 0;
        let text = match (item.is_gear(), works) {
            (true, false) => "Nothing happens if it is used".into(),
            (true, true) => item.works.words(false),
            _ => item_words(&item, id, false, self.guide),
        };
        let does = if works && id != 145 && id != 147 { Does::Ability(item.works) } else { Does::Else };
        Some(Pick { title: item_name(self.rom, id), text, cost: None, enough: true, does, strength: if works { item.works.cost } else { 0 } })
    }

    /// What the cursor of the member in a place of the party points at.
    fn pick(&self, slot: usize, base: usize) -> Option<Pick> {
        let ram = self.ram;
        let cursor = |at: usize| ram.u16(at + slot * 2) as usize;
        let order = COMMANDS + slot * 4;
        let attack = || Pick {
            title: "Attack".into(),
            text: String::new(),
            cost: None,
            enough: true,
            does: Does::Attack,
            strength: figure(ram, base, 5),
        };
        let list = ram.u16(LIST_OPEN) & 0xff;
        match list {
            ROW => {
                let (title, text) = match cursor(ROW_CURSOR) {
                    0 => return Some(attack()),
                    1 => ("Techniques", "They cost TP."),
                    2 => ("Skills", "Each has a set number of uses. An inn fills them up."),
                    3 => ("Items", "Use something from the bag, or a worn piece that has a power."),
                    4 => ("Defend", "Takes less damage this round."),
                    _ => return None,
                };
                Some(Pick { title: title.into(), text: text.into(), cost: None, enough: true, does: Does::Else, strength: 0 })
            }
            TECH => self.tech(base, ram.u8(TECH_LIST + cursor(TECH_CURSOR)) & 0x7f),
            SKILL => {
                let at = SKILL_LIST + cursor(SKILL_CURSOR) * 2;
                self.skill(base, ram.u8(at), ram.u8(at + 1))
            }
            ITEM => self.item(ram.u8(ITEM_LIST + cursor(ITEM_CURSOR))),
            FOE | ALLY => {
                let id = ram.u8(order + 1);
                match ram.u8(order) {
                    1 => Some(attack()),
                    2 => self.tech(base, id),
                    3 => self.skill(base, id, ram::uses_left(ram, base, id)),
                    4 => self.item(id),
                    _ => None,
                }
            }
            _ => None,
        }
    }

    fn command(&self, slot: usize) -> String {
        let (kind, id) = (self.ram.u8(COMMANDS + slot * 4), self.ram.u8(COMMANDS + slot * 4 + 1));
        match kind {
            1 => "Attack".into(),
            2 if (1..=rom::TECH_COUNT).contains(&id) => tech_name(self.rom, id),
            2 => "Technique".into(),
            3 if (1..=rom::SKILL_COUNT).contains(&id) => skill_name(self.rom, id),
            3 => "Skill".into(),
            4 if (1..=rom::ITEM_COUNT).contains(&id) => item_name(self.rom, id),
            4 => "Item".into(),
            5 => "Defend".into(),
            _ => String::new(),
        }
    }

    fn fighter(&self, slot: usize, id: i32, turn: Option<usize>) -> Fighter {
        let (ram, base) = (self.ram, record(id));
        let status = ram.u8(base + ram::STATUS);
        let figures = [
            ("Strength", ram::STRENGTH, 1),
            ("Mental", ram::MENTAL, 1),
            ("Speed", ram::AGILITY, 1),
            ("Aim", ram::DEXTERITY, 1),
            ("Attack", ram::ATTACK, 2),
            ("Defence", ram::DEFENCE, 2),
            ("Magic def.", ram::MAGIC_DEFENCE, 2),
        ];
        let change = |(name, at, size): (&str, usize, usize)| {
            let read = |at: usize| if size == 1 { ram.u8(at) } else { ram.u16(at) };
            let (now, usual) = (read(base + at), read(base + at - size));
            (usual > 0 && now != usual).then(|| format!("{name} {:+}", now - usual))
        };
        Fighter {
            id,
            name: titled(&member_name(ram, id)),
            hp: ram.s16(base + ram::HP).max(0),
            hp_max: ram.u16(base + ram::HP_MAX),
            tp: ram.u16(base + ram::TP),
            tp_max: ram.u16(base + ram::TP_MAX),
            down: ram.u16(base + ram::HP) == 0 || status & ram::DOWN != 0,
            conditions: conditions(status),
            command: self.command(slot),
            asked: false,
            turn,
            changes: figures.into_iter().filter_map(change).collect(),
        }
    }
}

fn foe_name(ram: &[u8], foe: usize) -> String {
    titled(&rom::name(&ram[foe..], &[0xff, 0xfe], 12))
}

/// `known` tells whether an element was tried on a kind of enemy, by `hits::fact`. `scale` is what a Tweak makes of the
/// rewards, none when that is not known.
pub fn battle(rom: &[u8], ram: &[u8], known: &dyn Fn(u32) -> bool, scale: Option<f64>, guide: bool, combos: Vec<Combo>) -> Battle {
    let read = Reader { rom, ram, guide };
    let ids = ram::party(ram);
    let asked = ram.u16(ASKED) as usize;
    let list = ram.u16(LIST_OPEN) & 0xff;
    let fighting = asked >= PARTY && list != TOP;
    let choosing = !fighting && list != TOP && asked < ids.len();
    let order: Vec<usize> =
        (0..9).map(|i| ram.u16(ORDER + i * 4) as usize).take_while(|&n| fighting && n > 0).map(|n| n - 1).collect();
    let turn = |fighter: usize| order.iter().position(|&f| f == fighter).map(|at| at + 1);

    let me = if choosing { record(ids[asked]) } else { 0 };
    let pick = if choosing { read.pick(asked, me) } else { None };
    let does = pick.as_ref().map(|p| p.does);
    // What it strikes with, for an attack on enemies.
    let attack = match does {
        Some(Does::Attack) => Some(None),
        Some(Does::Ability(a)) if a.is_damage() && a.on_foes() => Some(Some(a)),
        _ => None,
    };
    let strikes = attack.map(|a| strikes_with(rom, ram, me, a));

    let (mut foes, mut exp, mut meseta) = (Vec::new(), 0, 0);
    for n in 0..FOES {
        let fighter = FIGHTERS + (PARTY + n) * FIGHTER_BYTES;
        let Some(foe) = foe_at(ram, n) else { continue };
        exp += ram.u16(foe + EXPERIENCE);
        meseta += ram.u16(foe + MESETA);
        if ram.u16(fighter) == 0 {
            continue;
        }
        let level = |e: i32| weakness(ram, foe, e);
        let knows = |e: i32| known(fact(ram, foe, e));
        let hit = match (&strikes, does) {
            (Some(with), _) if with.iter().all(|&e| knows(e)) => {
                let a = attack.flatten();
                let weak = with.iter().map(|&e| level(e)).max().unwrap_or(0);
                let strength = pick.as_ref().map_or(0, |p| p.strength);
                let against = figure(ram, foe, a.map_or(6, |a| a.against));
                let Amount { low, middle, high } = damage(strength, a.map_or(0, |a| a.power), weak, against);
                Some(Hit { low, middle, high, immune: weak == 0 })
            }
            (None, Some(Does::Ability(a))) if a.on_foes() && knows(a.element) && level(a.element) == 0 => {
                Some(Hit { low: 0, middle: 0, high: 0, immune: true })
            }
            _ => None,
        };
        let name = foe_name(ram, foe);
        let at = foes.len() + 1;
        let foe = Foe {
            name: if name.is_empty() { format!("Enemy {at}") } else { name },
            hp: ram.s16(foe + ram::HP).max(0),
            hp_max: ram.u16(foe + ram::HP_MAX),
            elements: ATTACKING.iter().map(|&e| Mark { element: element(e), level: knows(e).then(|| level(e)) }).collect(),
            attack: ram.u16(foe + ram::ATTACK),
            conditions: conditions(ram.u8(foe + ram::STATUS)),
            turn: turn(PARTY + n),
            aimed: (choosing && list == FOE && ram.u16(FOE_CURSOR) as usize == n).then_some(true),
            untried: (strikes.is_some() && hit.is_none()).then_some(true),
            hit,
        };
        foes.push((ram.s16(fighter + PLACE_X), foe));
    }
    foes.sort_by_key(|f| f.0);

    let stand: Vec<usize> = ON_SCREEN.into_iter().filter(|&slot| slot < ids.len()).collect();
    let party: Vec<Fighter> = stand
        .iter()
        .map(|&slot| {
            let mut f = read.fighter(slot, ids[slot], turn(slot));
            if f.down || !(fighting || asked < PARTY && slot < asked) {
                f.command.clear();
            }
            Fighter { asked: choosing && slot == asked, ..f }
        })
        .collect();
    let standing = party.iter().filter(|m| !m.down).count().max(1) as i32;

    let choice = match &pick {
        Some(pick) => {
            let text = match pick.does {
                Does::Attack => {
                    let weapon = ram.u8(me + ram::WORN);
                    let all = weapon > 0 && item_at(rom, weapon).hits_all();
                    format!("Weapon damage, {}", if all { "all enemies" } else { "one enemy" })
                }
                Does::Ability(a) if pick.cost.is_some() && a.is_healing() => a.words_for(pick.strength, false),
                _ => pick.text.clone(),
            };
            Some(Choice {
                who: titled(&member_name(ram, ids[asked])),
                title: pick.title.clone(),
                text,
                cost: pick.cost.clone(),
                enough: pick.enough,
                strikes: strikes.as_ref().map(|all| all.iter().map(|&e| element(e)).collect()),
            })
        }
        None if !fighting && list == TOP && ram.u16(TOP_CURSOR) == 2 => Some(Choice {
            who: String::new(),
            title: "Run".into(),
            text: "Try to get away. It can fail, and the enemies then act first.".into(),
            cost: None,
            enough: true,
            strikes: None,
        }),
        None => None,
    };

    let after = match (&pick, does) {
        (Some(pick), Some(Does::Ability(a))) if !a.on_foes() => {
            let mut all = outcomes(ram, &reach(a, ids[asked], &ids), a, pick.strength, false);
            let aimed = stand.get(ram.u16(ALLY_CURSOR) as usize).map(|&slot| ids[slot]);
            for o in all.iter_mut().filter(|o| list == ALLY && Some(o.id) == aimed) {
                o.aimed = Some(true);
            }
            some(all)
        }
        _ => None,
    };

    let actor = if fighting { ram.u16(ACTOR) as usize } else { 0 };
    let acting = match actor {
        1..=PARTY if actor <= ids.len() => {
            let id = ids[actor - 1];
            Some(Acting {
                name: titled(&member_name(ram, id)),
                command: read.command(actor - 1),
                foe: false,
                id: Some(id),
                turn: turn(actor - 1),
            })
        }
        _ if (PARTY + 1..=PARTY + FOES).contains(&actor) => {
            let name = foe_at(ram, actor - 1 - PARTY).map(|foe| foe_name(ram, foe)).filter(|n| !n.is_empty());
            name.map(|name| Acting { name, command: String::new(), foe: true, id: None, turn: turn(actor - 1) })
        }
        _ => None,
    };
    let exp = if ram.u16(VEHICLE) != 0 { exp / 2 } else { exp };
    let times = |n: i32| scale.map(|s| (f64::from(n) * s) as i32);
    Battle {
        foes: foes.into_iter().map(|f| f.1).collect(),
        party,
        choice,
        after,
        combos,
        reward: Reward { exp: times(exp).map_or(-1, |n| n / standing), meseta: times(meseta).unwrap_or(-1) },
        acting,
        first: match ram.u8(FIRST_STRIKE) {
            0 => None,
            1 => Some("party"),
            _ => Some("foes"),
        },
        fighting,
    }
}
