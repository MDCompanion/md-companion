// SPDX-License-Identifier: GPL-3.0-only
//! The foes of this place against what Adol wears now, and what each ring does in the figures of now.

use crate::areas::has;
use crate::cart::*;
use shared::Bytes;

const FOES: i32 = 0xe300;
const FOE_BYTES: i32 = 94;
const FOE_SLOTS: i32 = 16;
/// Foes that set their attack once, as they appear, to half of Adol's defence and a figure of their own.
const MEETS_DEFENCE: [i32; 4] = [29, 68, 99, 101];
/// What some foes throw, kept in memory as foes themselves: counted with the foe that throws them.
const SHOTS: [i32; 5] = [94, 96, 98, 100, 140];
/// The one shot stronger than the foe behind it (type 139, $16002): its attack.
const SHOOTER: i32 = 139;
const SHOT_ATTACK: i32 = 165;
/// The foe whose shot takes half the defence and 2 for its attack ($13C08): it costs 2 HP whatever is worn.
const EVEN_SHOOTER: i32 = 97;
const EVEN_SHOT: i32 = 2;
/// No blow takes strength from a foe with this defence, and nobody lives through this attack.
const NEVER: i32 = 255;

/// What a hit loses to defence.
pub fn off(defence: i32) -> i32 {
    defence >> 1
}

/// The harm of an ordinary blow to a foe of defence `foe`.
fn blow(strength: i32, foe: i32, twice: bool) -> i32 {
    (strength - foe).max(1) * if twice { 2 } else { 1 }
}

/// What a foe's hit costs.
fn hit(attack: i32, defence: i32, half: bool) -> i32 {
    let through = (attack - off(defence)).max(0);
    (if half { through >> 1 } else { through }).max(1)
}

fn up(a: i32, b: i32) -> i32 {
    (a + b - 1) / b
}

/// The records of the foes that are about, with their kinds.
fn about(ram: &[u8]) -> impl Iterator<Item = (i32, i32)> + '_ {
    let records = (0..FOE_SLOTS).map(|i| FOES + i * FOE_BYTES);
    records.map(|a| (a, ram.u16(a + 4))).filter(|&(a, _)| ram.u8(a) & 0xc0 == 0x80)
}

/// A guardian is here whose blows follow the defence it was met with.
pub fn guardian_here(ram: &[u8]) -> bool {
    about(ram).any(|(_, kind)| MEETS_DEFENCE.contains(&kind))
}

pub struct Foe {
    hp: i32,
    attack: i32,
    defence: i32,
    /// Its shot costs this much at any defence.
    even_shot: i32,
}

/// The foes of this room that give experience, the ones already beaten left out, each with what it throws.
pub fn foes_here(ram: &[u8]) -> Vec<Foe> {
    let mut out = Vec::new();
    for i in 0..FOE_SLOTS {
        let a = FOES + i * FOE_BYTES;
        let kind = ram.u16(a + 4);
        if ram.u8(a) & 0xc4 != 0x80 || SHOTS.contains(&kind) {
            continue;
        }
        let [hp, experience, attack, defence] = [0x1e, 0x22, 0x24, 0x26].map(|o| ram.u16(a + o));
        if hp != 0 && experience != 0 && attack != 0 && attack < NEVER && defence < NEVER {
            let attack = if kind == SHOOTER { attack.max(SHOT_ATTACK) } else { attack };
            let even_shot = if kind == EVEN_SHOOTER { EVEN_SHOT } else { 0 };
            out.push(Foe { hp, attack, defence, even_shot });
        }
    }
    out
}

/// Blows to beat the toughest.
pub fn most_blows(foes: &[Foe], strength: i32, twice: bool) -> i32 {
    foes.iter().map(|f| up(f.hp, blow(strength, f.defence, twice))).max().unwrap_or(0)
}

pub fn worst_hit(foes: &[Foe], defence: i32, half: bool) -> i32 {
    let costs = |f: &Foe| hit(f.attack, defence, half).max(if half { f.even_shot >> 1 } else { f.even_shot });
    foes.iter().map(costs).max().unwrap_or(0)
}

/// A kind of foe here.
#[derive(Clone, Debug, PartialEq)]
pub struct Line {
    pub kind: i32,
    pub count: i32,
    /// Strength left of the one with the most, ordinary blows to beat it, HP a hit of it costs.
    pub hp: i32,
    pub blows: Option<i32>,
    /// None: it ends Adol at a touch.
    pub harm: Option<i32>,
    pub experience: i32,
    pub gold: i32,
    /// How many of it are missing to the next level; none at the highest, or when it gives none.
    pub need: Option<i32>,
}

impl say::Say for Line {
    fn say(&self, at: &str, out: &mut String) {
        let Line { kind, count, hp, blows, harm, experience, gold, need } = self;
        let all: [(&str, &dyn say::Say); 8] = [
            ("type", kind), ("count", count), ("hp", hp), ("blows", blows), ("harm", harm), ("experience", experience),
            ("gold", gold), ("need", need),
        ];
        say::named(all.into_iter().map(|(name, field)| (name.into(), field)).collect(), at, out);
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum AtZeroPower {
    BlowsHalved,
    Hit(i32),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Guardian {
    pub kind: i32,
    pub hp: i32,
    pub max: i32,
    /// HP a blow takes, standing and thrust down from a jump, and what its hit costs.
    pub blow: i32,
    pub thrust: i32,
    pub harm: Option<i32>,
    pub at_zero: Option<AtZeroPower>,
}

impl say::Say for Guardian {
    fn say(&self, at: &str, out: &mut String) {
        let Guardian { kind, hp, max, blow, thrust, harm, .. } = self;
        let all: [(&str, &dyn say::Say); 6] =
            [("type", kind), ("hp", hp), ("max", max), ("blow", blow), ("thrust", thrust), ("harm", harm)];
        say::named(all.into_iter().map(|(name, field)| (name.into(), field)).collect(), at, out);
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Foes {
    pub level: i32,
    pub to_next: Option<i32>,
    pub hp: i32,
    /// The ring at work, by name.
    pub ring: Option<String>,
    pub foes: Vec<Line>,
    pub guardian: Option<Guardian>,
}
say::fields!(Foes { level, to_next, hp, ring, foes, guardian });

pub fn foes(ram: &[u8], cart: &Cartridge) -> Foes {
    let strength = ram.u16(STRENGTH);
    let ring = ring_on(ram);
    let twice = ring == POWER_RING;
    let times = if twice { 2 } else { 1 };
    let to_next = cart.to_next(ram);
    let harm_of = |attack: i32, even: i32| match () {
        _ if attack >= NEVER => None,
        _ if ring == PROTECT_RING => Some(0),
        _ => {
            let half = ring == SHIELD_RING;
            Some(hit(attack, ram.u16(DEFENCE), half).max(if half { even >> 1 } else { even }))
        }
    };
    let mut lines: Vec<Line> = Vec::new();
    let mut guardian: Option<Guardian> = None;
    for (a, kind) in about(ram) {
        let [max, hp, experience, attack, defence] = [0x1e, 0x20, 0x22, 0x24, 0x26].map(|o| ram.u16(a + o));
        if SHOTS.contains(&kind) || max == 0 || hp == 0 || attack == 0 {
            continue;
        }
        let standing = (strength - defence).max(1);
        if ram.u8(a) & 4 != 0 {
            // Three times the harm from above, half of it off again for a guardian; some take no more than from the
            // ground.
            let above = if ram.u8(a + 3) & 8 != 0 { standing } else { (3 * standing) >> 1 };
            if guardian.as_ref().is_none_or(|g| hp > g.hp) {
                let harm = harm_of(attack, 0);
                let at_zero = match (ring, harm) {
                    (POWER_RING, _) => Some(AtZeroPower::BlowsHalved),
                    (SHIELD_RING | PROTECT_RING, Some(now)) => {
                        // Halving rounds down, and even a shielded hit costs at least 1 HP.
                        let plain = hit(attack, ram.u16(DEFENCE), false);
                        (plain != now).then_some(AtZeroPower::Hit(plain))
                    }
                    _ => None,
                };
                guardian = Some(Guardian { kind, hp, max, blow: standing * times, thrust: above * times, harm, at_zero });
            }
            continue;
        }
        let safe = defence >= NEVER;
        if if safe { attack >= NEVER } else { experience == 0 } {
            continue;
        }
        let blows = (!safe).then(|| up(hp, blow(strength, defence, twice)));
        if let Some(known) = lines.iter_mut().find(|l| l.kind == kind) {
            known.count += 1;
            if hp > known.hp {
                (known.hp, known.blows) = (hp, blows);
            }
            continue;
        }
        let attack = if kind == SHOOTER { attack.max(SHOT_ATTACK) } else { attack };
        lines.push(Line {
            kind,
            count: 1,
            hp,
            blows,
            harm: harm_of(attack, if kind == EVEN_SHOOTER { EVEN_SHOT } else { 0 }),
            experience: if safe { 0 } else { experience },
            gold: if safe { 0 } else { 2 * ram.u16(a + 0x32) },
            need: to_next.filter(|_| !safe).map(|missing| up(missing, experience)),
        });
    }
    let name = (ring >= 0).then(|| cart.names[(15 + ring) as usize].clone());
    Foes { level: ram.u16(LEVEL) + 1, to_next, hp: ram.u16(HP), ring: name, foes: lines, guardian }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Ring {
    pub name: String,
    pub owned: bool,
    pub on: bool,
    /// What it does, in the figures of now.
    pub does: String,
    /// How long the ring power held now lasts, and a full measure.
    pub now: String,
    pub full: String,
}
say::fields!(Ring { name, owned, on, does, now, full });

#[derive(Clone, Debug, PartialEq)]
pub struct Rings {
    pub power: i32,
    pub rings: Vec<Ring>,
}
say::fields!(Rings { power, rings });

pub fn rings(ram: &[u8], cart: &Cartridge) -> Rings {
    let power = ram.u16(POWER);
    let strength = ram.u16(STRENGTH);
    let missing = ram.u16(HP_MAX) - ram.u16(HP);
    let heal = if missing > 0 {
        format!("Gives 1 HP for 1 power: {} HP now.", missing.min(power))
    } else {
        "Gives 1 HP for 1 power. Your HP are full.".into()
    };
    let does = [
        format!("Every blow counts twice: up to {} HP, not {strength}.", 2 * strength),
        "A hit costs half the HP.".into(),
        "Foes move one step in four.".into(),
        heal,
        "Hits cost no HP, but some things still kill at a touch.".into(),
    ];
    let line = |(i, does): (usize, String)| {
        let ring = i as i32;
        let lasts = |power| if ring == HEAL_RING { String::new() } else { clock(lasting(ring, power)) };
        Ring {
            name: cart.names[15 + i].clone(),
            owned: has(ram, 15 + ring),
            on: ring_on(ram) == ring,
            does,
            now: lasts(power),
            full: lasts(FULL_POWER),
        }
    };
    Rings { power, rings: does.into_iter().enumerate().map(line).collect() }
}
