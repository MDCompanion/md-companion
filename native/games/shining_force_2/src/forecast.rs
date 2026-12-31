// SPDX-License-Identifier: GPL-3.0-only
//! What the battle page works out beyond the screen: the moving unit's range, the land effect of every square, the squares
//! the enemies can strike, and what an attack, a spell or an item would do. The rules are the game's own, as the public
//! disassembly SF2DISASM names them (CalculateDamage, InflictDamage, DetermineDodge, DetermineDoubleAndCounter,
//! CalculateSpellDamage, AdjustSpellPower, GetLandEffectSetting, BuildMovementArrays, GetAttackRange).

use crate::decode::{entity_square, Battle, Square, Unit};
use crate::ram::{self, record, ENEMY_BIT, GRID_SIZE, RECORD_SIZE};
use crate::romdata::{critical, item_info, resistance, spell_info, Critical, SpellInfo, FIRST_PROMOTED};
use shared::facts::Table;
use shared::Bytes;
use std::collections::BTreeMap;

const SIDE: usize = GRID_SIZE as usize;

/// ROM: per move type (13), 16 terrain types: the land effect setting in the upper four bits (0, 1, 2 for 0%, 15%, 30%), the move cost below; $FF blocked.
pub const LAND_TABLE: i32 = 0xd824;
pub const MOVE_TYPES: i32 = 13;
/// Record byte: the current prowess (critical in the low four bits, double attack in bits 4-5, counter in bits 6-7).
pub const PROWESS: i32 = 0x1f;
/// Record word: the current resistances, two bits to an element.
pub const RESIST: i32 = 0x1c;
pub const FLYING: i32 = 5;
pub const HOVERING: i32 = 6;
pub static ARCHERS: &[i32] = &[4, 8, 9, 10];
/// Enemies with rules of their own, by type.
pub const BURST_ROCK: i32 = 32;
pub const KRAKEN_ARM: i32 = 59;
pub const KRAKEN_HEAD: i32 = 87;

/// Burst Rock, Zeon's guards, the Kraken's head, Taros and the Prism Flowers never strike back.
pub static NO_COUNTER_ENEMIES: &[i32] = &[32, 38, 87, 88, 93];
/// A class that shoots with bare hands.
pub const BRASS_GUNNER: i32 = 22;
/// Spells whose power is shared out among their targets.
pub static SHARED_SPELLS: &[i32] = &[29, 30, 31, 32];
/// One chance in this many of a critical hit, by spell (the rest 1 in 32; 0 none).
pub static SPELL_CRITICAL: Table<i32, i32> = Table(&[
    (13, 8),
    (17, 16),
    (19, 0),
    (28, 8),
    (31, 16),
    (32, 8),
    (39, 8),
    (40, 8),
    (41, 16),
    (43, 8),
]);
/// The game's terrain names, by type (SF2DISASM's land effect table).
pub static TERRAIN_NAMES: &[&str] = &[
    "Low sky",
    "Plains",
    "Path",
    "Grass",
    "Forest",
    "Hills",
    "Desert",
    "High sky",
    "Water",
];
/// Spell or item being aimed, as the game keeps it while the cursor is out: the word at $B630.
pub const AIMED: i32 = 0xb630;
pub const CHOSEN_ACTION: i32 = 0xb62e;
pub const TARGET_COUNT: i32 = 0xb63e;

/// Hit points, from the lowest roll to the highest.
pub type Harm = [i32; 2];

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct What {
    pub index: i32,
    pub level: i32,
}
say::fields!(What { index, level });

#[derive(Clone, Debug, PartialEq)]
pub struct Forecast {
    /// "attack" (with a weapon), "spell", or "item" for one that is used.
    pub kind: &'static str,
    pub attacker: i32,
    pub target: i32,
    /// The spell or item used.
    pub what: Option<What>,
    pub hit: Option<Harm>,
    /// Hit points given back.
    pub heal: Option<i32>,
    /// The strike back. None when the target cannot: out of its reach, asleep, or sure to fall.
    pub back: Option<Harm>,
    /// One chance in this many, 0 for never: a second attack, a strike back, a dodge.
    pub double: i32,
    pub counter: i32,
    pub dodge: i32,
    pub critical: Option<Critical>,
}
say::fields!(Forecast { kind, attacker, target, what, hit, heal, back, double, counter, dodge, critical });

/// An attack spell on a unit, and its harm.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Cast {
    pub index: i32,
    pub level: i32,
    pub hit: Harm,
}
say::fields!(Cast { index, level, hit });

/// An enemy that can strike a member where they stand, on its next turn.
#[derive(Clone, Debug, PartialEq)]
pub struct Threat {
    pub combatant: i32,
    /// Its blow. None when only its magic reaches.
    pub hit: Option<Harm>,
    /// The strongest spell that reaches.
    pub spell: Option<Cast>,
}
say::fields!(Threat { combatant, hit, spell });

/// An enemy that a member can strike.
#[derive(Clone, Debug, PartialEq)]
pub struct Strike {
    pub combatant: i32,
    /// Already in reach from where the member stands.
    pub here: bool,
    /// The weapon reaches; else only magic does.
    pub blow: bool,
    /// The spells that reach, the strongest first.
    pub casts: Vec<Cast>,
}
say::fields!(Strike { combatant, here, blow, casts });

/// Work RAM and the cartridge, which every rule reads.
#[derive(Clone, Copy)]
pub struct Rules<'a> {
    pub ram: &'a [u8],
    pub rom: &'a [u8],
}

fn record_at(combatant: i32) -> i32 {
    (if combatant & ENEMY_BIT != 0 { ram::ENEMIES } else { ram::ALLIES }) + (combatant & 0x1f) * RECORD_SIZE
}

/// Two random takes of 0 to damage / 8, never below 1.
fn rolls(harm: i32) -> Harm {
    [(harm - 2 * (harm >> 3)).max(1), harm.max(1)]
}

fn chance(setting: i32) -> i32 {
    [32, 16, 8, 4][setting as usize & 3]
}

fn apart(a: (i32, i32), b: (i32, i32)) -> i32 {
    (a.0 - b.0).abs() + (a.1 - b.1).abs()
}

fn in_reach(distance: i32, reach: [i32; 2]) -> bool {
    (reach[0]..=reach[1]).contains(&distance)
}

fn can_act(u: &Unit) -> bool {
    u.hp > 0 && u.condition.asleep == 0 && !u.condition.stunned
}

/// The nearest and farthest square a combatant's attack reaches.
pub fn attack_reach(rom: &[u8], u: &Unit) -> [i32; 2] {
    let worn = u.items.iter().filter(|i| i.equipped).filter_map(|i| item_info(rom, i.index)).find(|i| i.kind == "weapon");
    worn.map_or([1, bare_reach(u)], |i| i.reach)
}

fn bare_reach(u: &Unit) -> i32 {
    match (u.is_enemy(), u.kind) {
        (false, BRASS_GUNNER) | (true, KRAKEN_ARM) => 2,
        (true, KRAKEN_HEAD) => 3,
        _ => 1,
    }
}

/// The strongest attack spells a unit has the magic for now, one level of each.
fn attack_spells(rom: &[u8], u: &Unit) -> Vec<(What, SpellInfo)> {
    let fits = |info: &SpellInfo| info.kind == "attack" && !info.friends && info.power > 0 && info.cost <= u.mp;
    let known = u.spells.iter().filter(|_| u.condition.silenced == 0);
    known
        .filter_map(|s| {
            let level = |level| Some((What { index: s.index, level }, spell_info(rom, s.index, level).filter(fits)?));
            (1..=s.level).rev().find_map(level)
        })
        .collect()
}

impl Rules<'_> {
    fn move_type(&self, combatant: i32) -> i32 {
        self.ram.u8(record_at(combatant) + record::MOVE_TYPE) >> 4
    }

    fn prowess(&self, combatant: i32) -> i32 {
        self.ram.u8(record_at(combatant) + PROWESS)
    }

    /// The terrain type of a square, or None where there is no ground.
    fn terrain(&self, x: i32, y: i32) -> Option<i32> {
        let inside = (0..GRID_SIZE).contains(&x) && (0..GRID_SIZE).contains(&y);
        inside.then(|| self.ram.u8(ram::TERRAIN + y * GRID_SIZE + x)).filter(|&t| t != 0xff).map(|t| t & 15)
    }

    fn land(&self, move_type: i32, terrain: Option<i32>) -> i32 {
        terrain.filter(|_| move_type < MOVE_TYPES).map_or(0xff, |t| self.rom.u8(LAND_TABLE + move_type * 16 + t))
    }

    fn grid<T>(&self, (width, height): (i32, i32), of: impl Fn(i32, i32) -> T) -> Vec<T> {
        (0..height).flat_map(|y| (0..width).map(move |x| (x, y))).map(|(x, y)| of(x, y)).collect()
    }

    /// The terrain type of every square, row by row, -2 where there is no ground.
    pub fn terrain_grid(&self, size: (i32, i32)) -> Vec<i32> {
        self.grid(size, |x, y| self.terrain(x, y).unwrap_or(-2))
    }

    /// The land effect of every square in percent for a combatant's way of moving, -1 where it cannot stand.
    fn land_grid(&self, combatant: i32, size: (i32, i32)) -> Vec<i32> {
        let way = self.move_type(combatant);
        self.grid(size, |x, y| match self.land(way, self.terrain(x, y)) {
            0xff => -1,
            land => [0, 15, 30][(land as usize >> 4).min(2)],
        })
    }

    /// 1 where the unit being moved can go: the grid the game paints its range from.
    fn reach_grid(&self, size: (i32, i32)) -> Vec<i32> {
        self.grid(size, |x, y| (self.ram.u8(ram::MOVE_COST + y * GRID_SIZE + x) != 0xff) as i32)
    }

    /// The squares a unit can stop on this turn. The other side blocks its way; its own does not, but it cannot stop there.
    fn stops<'a>(&self, u: &Unit, units: impl Iterator<Item = &'a Unit> + Clone) -> Vec<(i32, i32)> {
        let at = |x: i32, y: i32| (y * GRID_SIZE + x) as usize;
        let mut cost = vec![i32::MAX; SIDE * SIDE];
        let mut blocked = vec![false; SIDE * SIDE];
        let on_grid = |o: &&Unit| o.hp > 0 && o.x < GRID_SIZE && o.y < GRID_SIZE;
        for o in units.clone().filter(on_grid).filter(|o| o.side != u.side) {
            blocked[at(o.x, o.y)] = true;
        }
        if u.x >= GRID_SIZE || u.y >= GRID_SIZE {
            return Vec::new();
        }
        // Half steps. A list of squares for each cost, the cheapest first.
        let budget = u.r#move * 2;
        let way = self.move_type(u.combatant);
        let mut squares = vec![Vec::new(); budget as usize + 1];
        cost[at(u.x, u.y)] = 0;
        squares[0].push((u.x, u.y));
        for spent in 0..=budget {
            let mut next = 0;
            while let Some(&(x, y)) = squares[spent as usize].get(next) {
                next += 1;
                if cost[at(x, y)] != spent {
                    continue;
                }
                for (x, y) in [(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)] {
                    let land = self.land(way, self.terrain(x, y));
                    let total = spent + (land & 15);
                    if land != 0xff && total <= budget && !blocked[at(x, y)] && total < cost[at(x, y)] {
                        cost[at(x, y)] = total;
                        squares[total as usize].push((x, y));
                    }
                }
            }
        }
        for o in units.filter(on_grid).filter(|o| o.combatant != u.combatant) {
            cost[at(o.x, o.y)] = i32::MAX;
        }
        let open = (0..SIDE * SIDE).filter(|&s| cost[s] != i32::MAX);
        open.map(|s| ((s % SIDE) as i32, (s / SIDE) as i32)).collect()
    }

    /// 1 where some enemy could walk up and strike or cast this turn. `me`, about to stand there, is in nobody's way.
    fn danger_grid(&self, b: &Battle, me: i32) -> Vec<i32> {
        let (width, height) = (b.area.width, b.area.height);
        let mut danger = vec![0; (width * height) as usize];
        let units = b.units.iter().filter(|u| u.combatant != me);
        for u in units.clone().filter(|u| u.is_enemy() && can_act(u)) {
            let from = self.stops(u, units.clone());
            let spells = attack_spells(self.rom, u).into_iter().map(|(_, info)| info.reach);
            for [near, far] in std::iter::once(attack_reach(self.rom, u)).chain(spells) {
                for &(x, y) in &from {
                    for dy in -far..=far {
                        for dx in dy.abs() - far..=far - dy.abs() {
                            let (x, y) = (x + dx, y + dy);
                            if dx.abs() + dy.abs() >= near && (0..width).contains(&x) && (0..height).contains(&y) {
                                danger[(y * width + x) as usize] = 1;
                            }
                        }
                    }
                }
            }
        }
        danger
    }

    /// The enemies that could walk up and strike `me` where it stands now. A spell counts too when it takes `me` in from a
    /// neighbour.
    fn threats_to(&self, b: &Battle, me: &Unit) -> Vec<Threat> {
        let units = b.units.iter().map(|u| if u.combatant == me.combatant { me } else { u });
        let threat = |u: &Unit| {
            let from = self.stops(u, units.clone());
            let reached = |to: &Unit, reach| from.iter().any(|&s| in_reach(apart(s, (to.x, to.y)), reach));
            let hit = reached(me, attack_reach(self.rom, u)).then(|| self.damage(u.combatant, me.combatant, false, Some((me.x, me.y))));
            let mut spell: Option<Cast> = None;
            for (what, info) in attack_spells(self.rom, u) {
                let near = |f: &&Unit| f.side == me.side && f.hp > 0 && apart((f.x, f.y), (me.x, me.y)) <= info.radius;
                if !reached(me, info.reach) && !units.clone().filter(near).any(|f| reached(f, info.reach)) {
                    continue;
                }
                let harm = self.cast(u, me, "spell", what, 1).and_then(|f| f.hit);
                if let Some(hit) = harm.filter(|h| spell.is_none_or(|s| h[1] > s.hit[1])) {
                    spell = Some(Cast { index: what.index, level: what.level, hit });
                }
            }
            (hit.is_some() || spell.is_some()).then_some(Threat { combatant: u.combatant, hit, spell })
        };
        units.clone().filter(|u| u.side != me.side && can_act(u)).filter_map(threat).collect()
    }

    /// The enemies `me` can strike or cast at this turn: from where it stands, or, while it is being moved, from a square it
    /// can walk to.
    fn strikes_of(&self, b: &Battle, me: &Unit, moving: bool) -> Vec<Strike> {
        let taken = |x: i32, y: i32| b.units.iter().any(|o| o.combatant != me.combatant && o.hp > 0 && (o.x, o.y) == (x, y));
        let squares = (0..b.area.height).flat_map(|y| (0..b.area.width).map(move |x| (x, y)));
        let free = |&(x, y): &(i32, i32)| self.ram.u8(ram::MOVE_COST + y * GRID_SIZE + x) != 0xff && !taken(x, y);
        let open: Vec<(i32, i32)> = if moving { squares.filter(free).collect() } else { Vec::new() };
        let weapon = attack_reach(self.rom, me);
        let spells = attack_spells(self.rom, me);
        let strike = |u: &Unit| {
            let here = |reach| in_reach(apart((me.x, me.y), (u.x, u.y)), reach);
            let reaches = |reach| here(reach) || open.iter().any(|&s| in_reach(apart(s, (u.x, u.y)), reach));
            let blow = reaches(weapon);
            let mut casts: Vec<Cast> = spells
                .iter()
                .filter(|(_, info)| reaches(info.reach))
                .filter_map(|&(what, _)| {
                    let hit = self.cast(me, u, "spell", what, 1)?.hit?;
                    Some(Cast { index: what.index, level: what.level, hit })
                })
                .collect();
            casts.sort_by_key(|c| -c.hit[1]);
            let any_here = here(weapon) || spells.iter().any(|(_, info)| here(info.reach));
            (blow || !casts.is_empty()).then_some(Strike { combatant: u.combatant, here: any_here, blow, casts })
        };
        b.units.iter().filter(|u| u.side != me.side && u.hp > 0).filter_map(strike).collect()
    }

    /// A plain attack's damage; `counter` for a strike back, which does half. `at`: where the target stands when that is not
    /// in its record yet, because it is being moved.
    fn damage(&self, from: i32, to: i32, counter: bool, at: Option<(i32, i32)>) -> Harm {
        let (a, b) = (record_at(from), record_at(to));
        let mut harm = (self.ram.u8(a + record::ATTACK) - self.ram.u8(b + record::DEFENCE)).max(1);
        let way = self.move_type(to);
        let (x, y) = at.unwrap_or_else(|| (self.ram.u8(b + record::X), self.ram.u8(b + record::Y)));
        // The target's own land effect: 0% keeps 256/256, 15% 230/256, 30% 205/256.
        harm = harm * [256, 230, 205][(self.land(way, self.terrain(x, y)) as usize >> 4).min(2)] >> 8;
        if (way == FLYING || way == HOVERING) && ARCHERS.contains(&self.move_type(from)) {
            harm += harm >> 2;
        }
        rolls(if counter { harm >> 1 } else { harm })
    }

    /// What `from` attacking `to` would do. While they are not yet in reach, the strike back is that from the nearest and the
    /// farthest square the attack reaches.
    fn attack(&self, from: &Unit, to: &Unit) -> Forecast {
        let (way, by) = (self.move_type(to.combatant), self.move_type(from.combatant));
        let airborne = (way == FLYING || way == HOVERING) && !ARCHERS.contains(&by);
        let mut hit = self.damage(from.combatant, to.combatant, false, None);
        // A Burst Rock takes no chance off the damage.
        if to.is_enemy() && to.kind == BURST_ROCK {
            hit[0] = hit[1];
        }
        let (mine, theirs) = (attack_reach(self.rom, from), attack_reach(self.rom, to));
        let distance = apart((from.x, from.y), (to.x, to.y));
        let at = if in_reach(distance, mine) { [distance; 2] } else { mine };
        let strikes = hit[0] < to.hp
            && can_act(to)
            && at.iter().any(|&n| in_reach(n, theirs))
            && !(to.is_enemy() && NO_COUNTER_ENEMIES.contains(&to.kind));
        let prowess = self.prowess(from.combatant);
        Forecast {
            kind: "attack",
            attacker: from.combatant,
            target: to.combatant,
            what: None,
            hit: Some(hit),
            heal: None,
            back: strikes.then(|| self.damage(to.combatant, from.combatant, true, Some((from.x, from.y)))),
            double: chance(prowess >> 4),
            counter: if strikes { chance(self.prowess(to.combatant) >> 6) } else { 0 },
            dodge: if from.condition.confused { 2 } else if airborne { 8 } else { 32 },
            critical: critical(self.rom, prowess),
        }
    }

    /// What a spell cast, or an item used, by `from` would do to `to`.
    fn cast(&self, from: &Unit, to: &Unit, kind: &'static str, what: What, targets: i32) -> Option<Forecast> {
        let (spell, level) = if kind == "item" {
            let used = item_info(self.rom, what.index)?.r#use?;
            (used.spell, used.level)
        } else {
            (what.index, what.level)
        };
        let info = spell_info(self.rom, spell, level)?;
        let mut power = info.power;
        if kind == "spell" && !from.is_enemy() && from.kind >= FIRST_PROMOTED {
            power = power * 5 >> 2;
        }
        if SHARED_SPELLS.contains(&spell) && targets > 1 {
            power /= targets;
        }
        let (mut hit, mut critical) = (None, None);
        if info.kind == "attack" {
            let quarter = power >> 2;
            hit = Some(rolls(match resistance(self.rom, self.ram.u16(record_at(to.combatant) + RESIST), spell) {
                1 => power - quarter,
                2 => power >> 1,
                3 => power + quarter,
                _ => power,
            }));
            let one = SPELL_CRITICAL.get(spell).copied().unwrap_or(32);
            critical = (one != 0).then_some(Critical { one, more: 25 });
        }
        let lost = to.hp_max - to.hp;
        let heals = info.kind == "heal" && info.power > 0;
        Some(Forecast {
            kind,
            attacker: from.combatant,
            target: to.combatant,
            what: Some(what),
            hit,
            heal: heals.then(|| if info.power == 255 { lost } else { lost.min(power) }),
            back: None,
            double: 0,
            counter: 0,
            dodge: 0,
            critical,
        })
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Spot {
    pub x: i32,
    pub y: i32,
}
say::fields!(Spot { x, y });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Extras {
    pub reach: Option<Vec<i32>>,
    pub land: Option<Vec<i32>>,
    pub danger: Option<Vec<i32>>,
    /// What the action does that is being aimed or, in an attack's scene, is under way.
    pub forecast: Option<Forecast>,
    // While a member is to act:
    /// A plain attack by it on each enemy.
    pub attacks: Option<BTreeMap<i32, Forecast>>,
    /// The enemies it can strike this turn, and those that can strike it where it stands.
    pub strikes: Option<Vec<Strike>>,
    pub threats: Option<Vec<Threat>>,
    /// Where the unit whose turn it is stands now, while it is being moved too.
    pub stand: Option<Spot>,
}

/// `acting` is the scene's detail ("moving", "target spell" ...), or "scene" while an attack's own scene shows. `now` is the
/// memory of this moment, when that of `rules` is from just before the scene.
pub fn extras(rules: Rules, b: &Battle, acting: &str, now: &[u8]) -> Extras {
    let size = (b.area.width, b.area.height);
    let Some(recorded) = b.turn.and_then(|(_, c)| b.unit(c)) else { return Extras::default() };
    // A unit being moved is where it is drawn; its record follows once the move is settled.
    let mut me = recorded.clone();
    if let Some(Square { x, y }) = recorded.entity.filter(|_| acting != "scene").and_then(|e| entity_square(rules.ram, e)) {
        (me.x, me.y) = ((x + 0.5).floor() as i32, (y + 0.5).floor() as i32);
    }
    let aimed = |ram: &[u8]| {
        let word = ram.u16(AIMED);
        What { index: word & 63, level: (word >> 6 & 3) + 1 }
    };
    let used = |ram: &[u8]| What { index: ram.u16(AIMED) & 127, level: 1 };
    let forecast = if acting == "scene" {
        // The action: 0 an attack, with its target in the next word; 1 a spell, 2 an item, the target two words on.
        let action = now.u16(CHOSEN_ACTION);
        let target = now.u16(if action == 0 { AIMED } else { AIMED + 2 }) & 0xff;
        b.unit(target).and_then(|to| match action {
            0 => Some(rules.attack(&me, to)),
            1 => rules.cast(&me, to, "spell", aimed(now), now.u16(TARGET_COUNT)),
            2 => rules.cast(&me, to, "item", used(now), 1),
            _ => None,
        })
    } else {
        // The cursor stands on a whole square only while it is still.
        let on = |c: Square| b.units.iter().find(|u| (f64::from(u.x), f64::from(u.y)) == (c.x, c.y) && u.hp > 0);
        b.cursor.and_then(on).and_then(|to| match acting {
            "target spell" => rules.cast(&me, to, "spell", aimed(now), 1),
            "target item" => rules.cast(&me, to, "item", used(rules.ram), 1),
            "target" if to.side != me.side => Some(rules.attack(&me, to)),
            _ => None,
        })
    };
    let member = !me.is_enemy() && acting != "scene";
    // Without the tables the foes' weapons and spells are unknown: nothing would be taken for out of their reach.
    let blind = crate::unread::blind(member, crate::romdata::tables_fit(rules.rom));
    let threats = (member && !blind).then(|| rules.threats_to(b, &me));
    let mut danger = (member && !blind).then(|| rules.danger_grid(b, me.combatant));
    // The square stood on is worked out with everybody where they are, so that the two never say different things of it.
    if let (Some(danger), Some(threats)) = (&mut danger, &threats) {
        if me.x < size.0 && me.y < size.1 {
            danger[(me.y * size.0 + me.x) as usize] = !threats.is_empty() as i32;
        }
    }
    let enemies = b.units.iter().filter(|u| u.is_enemy() && u.hp > 0);
    Extras {
        reach: (acting == "moving" && !blind).then(|| rules.reach_grid(size)),
        land: Some(rules.land_grid(me.combatant, size)),
        danger,
        forecast,
        attacks: member.then(|| enemies.map(|u| (u.combatant, rules.attack(&me, u))).collect()),
        strikes: (member && !blind).then(|| rules.strikes_of(b, &me, acting == "moving")),
        threats,
        stand: Some(Spot { x: me.x, y: me.y }),
    }
}
