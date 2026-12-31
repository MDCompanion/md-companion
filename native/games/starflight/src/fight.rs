// SPDX-License-Identifier: GPL-3.0-only
//! A fight in space: our ship's shields, armour and systems, the other ships, and what the gun in use does to the one ahead.
//!
//! The names are the game's own on its Repair and Analysis screens. A ship's full hit points come from the cartridge: a
//! table for each race with an entry for each type of ship, whose first word the game copies into a new ship's record.
//!
//! A hit is taken straight from a ship's hit points ($11A76, $11B9C), whether its shields are up or not; the ship goes when
//! they fall below 0. B turns to the next gun aboard ($BBAA, $11EB8). No shot leaves with the weapons off, with no fuel, or
//! while the weapons' failure flag is up ($BB76 to $BB92).

use crate::addresses::Addresses;
use crate::numbers::round;
use crate::port::Weapon;
use shared::Bytes;

/// Of the Engineer's Repair screen, in the order of the ship's efficiencies.
pub const SYSTEMS: [&str; 6] = ["Hull", "Engine", "Sensor", "Comm", "Shield", "Weapons"];
/// The type of any other number is the first.
const TYPES: [&str; 4] = ["Scout ship", "Transport", "Warship", "Unknown"];
const WEAPONS: [&str; 10] =
    ["None", "Pulse cannon", "Tricannon", "Buzzbomb", "Fusion blaster", "Photon torpedo", "Lance", "Twin beam", "Phaser", "Plasma bolt"];

/// For each race a pointer to its ships, which the Science officer's Analysis reads ($00ECAE): the pictures of its types, a
/// word each, then their entries.
const RACES: i32 = 0x075bd2;
const TYPE: i32 = 26;
const SHIPS: i32 = 8;
const SHIP: i32 = 0x22;

/// The game's own list of sprites for the next frame: y, size and link, picture, x, a word each.
const SPRITES: i32 = 0x8334;
/// The other ships' three pictures in video memory: up, up and right, right.
const SHIP_TILE: i32 = 0x550;
/// The picture the game draws for ships not identified yet ($00FE56).
const UNKNOWN: i32 = 14;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct From {
    pub x: f64,
    pub y: f64,
}
say::fields!(From { x, y });

impl From {
    pub fn far(self) -> f64 {
        self.x.hypot(self.y)
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Enemy {
    pub kind: &'static str,
    pub weapon: &'static str,
    /// Below 0 the ship is wreckage.
    pub hit_points: i32,
    /// What it started with.
    pub full: Option<i32>,
    pub destroyed: bool,
    /// Where it is from our ship, in pixels.
    pub from: From,
    /// Which way its picture points, in degrees clockwise from up. None when it is outside the game's screen.
    pub facing: Option<i32>,
    /// Its picture on the Science officer's screen.
    pub picture: Option<i32>,
}

impl say::Say for Enemy {
    fn say(&self, at: &str, out: &mut String) {
        let fields: [(&str, &dyn say::Say); 8] = [
            ("type", &self.kind),
            ("weapon", &self.weapon),
            ("hit_points", &self.hit_points),
            ("full", &self.full),
            ("destroyed", &self.destroyed),
            ("from", &self.from),
            ("facing", &self.facing),
            ("picture", &self.picture),
        ];
        say::named(fields.map(|(name, value)| (name.to_string(), value)).to_vec(), at, out)
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Combat {
    /// The set of pictures the game draws the other ships with.
    pub look: i32,
    pub shields: i32,
    pub shields_raised: bool,
    pub armor: i32,
    /// The game's own bar, 0 to 447: 8 for 10 points lost over the six systems.
    pub damage: i32,
    pub systems: Vec<i32>,
    pub enemies: Vec<Enemy>,
    /// The group raises its shields and arms its weapons together.
    pub enemy_shields_raised: bool,
    pub enemy_weapons_armed: bool,
    pub aim: Option<Aim>,
}
say::fields!(Combat {
    look, shields, shields_raised, armor, damage, systems, enemies, enemy_shields_raised, enemy_weapons_armed, aim
});

/// The way the sprite at a ship's place points, by its picture and the two flip bits.
fn facing(ram: &[u8], x: f64, y: f64) -> Option<i32> {
    for at in (0..80).map(|i| SPRITES + i * 8) {
        let attr = ram.u16(at + 4);
        let tile = (attr & 0x7ff) - SHIP_TILE;
        let near = |at: i32, to: f64| (ram.u16(at) as f64 - to).abs() <= 4.0;
        if ram.u8(at + 2) == 0x0f && [0, 16, 32].contains(&tile) && near(at + 6, x) && near(at, y) {
            let right = tile / 16 * 45;
            let across = if attr & 0x800 != 0 { (360 - right) % 360 } else { right };
            return Some(if attr & 0x1000 != 0 { (540 - across) % 360 } else { across });
        }
        if ram.u8(at + 3) == 0 {
            break;
        }
    }
    None
}

/// None when the ship is not in a meeting.
pub fn combat(rom: &[u8], ram: &[u8], a: &Addresses) -> Option<Combat> {
    let f = &a.at;
    if ram.u16(f.in_encounter) == 0 {
        return None;
    }
    let race = ram.u16(f.alien_race);
    let list = Some(rom.address(a.code(RACES) + (race - 1) * 4)).filter(|&at| race > 0 && (1..rom.len() as i32).contains(&at));
    let read = |i: i32| {
        let at = f.alien_ships + i * SHIP;
        let kind = ram.u16(at + 4);
        let hit_points = ram.s16(at + 0x1c);
        let from = |n: i32, own: i32| (ram.u16(at + n) - ram.u16(own)) as i16 as f64 / 64.0;
        let place = |n: i32| ram.s16(at + n) as f64 / 64.0 - 1.0;
        (kind != 0).then(|| Enemy {
            kind: TYPES.get(kind as usize).unwrap_or(&TYPES[0]),
            weapon: WEAPONS.get(ram.u16(at + 0x20) as usize).unwrap_or(&"?"),
            hit_points,
            full: list.map(|list| rom.u16(list + 8 + (kind - 1) * TYPE)),
            destroyed: hit_points < 0,
            from: From { x: from(0, f.own_ship_x), y: from(2, f.own_ship_y) },
            facing: facing(ram, place(0), place(2)),
            picture: list.map(|list| rom.u16(list + (kind.min(4) - 1) * 2)),
        })
    };
    let on = |at: i32| ram.u16(at) != 0;
    Some(Combat {
        look: if ram.u16(f.alien_known) == 1 && (1..UNKNOWN).contains(&race) { race - 1 } else { UNKNOWN },
        shields: ram.u16(f.shield_points),
        shields_raised: on(f.shields_raised),
        armor: ram.u16(f.armor_points),
        damage: ram.u16(f.ship_damage),
        systems: (0..6).map(|k| ram.u8(f.system_efficiency + k)).collect(),
        enemies: (0..SHIPS).filter_map(read).collect(),
        enemy_shields_raised: on(f.alien_shields_raised),
        enemy_weapons_armed: on(f.alien_weapons_armed),
        aim: None,
    })
}

/// The gun in use against the ship ahead of it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Aim {
    pub gun: String,
    /// Which of the ships it is about.
    pub ship: usize,
    /// Hits that ship still stands, the last one included; 0 where there is nothing to count.
    pub more: i32,
    pub unit: String,
    pub says: String,
    /// "", "lead" or "bad".
    pub ink: &'static str,
    pub damage: String,
    pub fuel: String,
    /// A gun aboard that does better here, and how to get to it.
    pub better: String,
    /// Said before all else: the fuel aboard does not reach to win.
    pub warn: String,
    /// Tenths of fuel that all the hits left take, every shot hitting.
    pub takes: i32,
}
say::fields!(Aim { gun, ship, more, unit, says, ink, damage, fuel, better, warn, takes });

/// Up to here, in pixels, the slow shots still arrive as fast as they leave, and the beam that stays put still touches:
/// measured, 38 but not 40.
const CLOSE: f64 = 38.0;
/// A better gun is worth a word from half as much again.
const BETTER: f64 = 1.5;
const SECOND: f64 = 60.0;

/// Our side of the fight.
struct Now {
    /// 1 to 8 in the shop's order, 0 with the weapons off.
    gun: i32,
    on: bool,
    broken: bool,
    /// A bit for each gun aboard.
    owned: i32,
    race: i32,
    fuel: i32,
    /// Our nose, degrees clockwise from up.
    heading: f64,
    /// Revision 00, where what B does is not known.
    first: bool,
}

/// How far off the nose a ship is, 0 to 180 degrees.
fn off_nose(from: From, heading: f64) -> f64 {
    let at = from.x.atan2(-from.y).to_degrees();
    ((at - heading + 540.0) % 360.0 - 180.0).abs()
}

fn seconds(s: f64) -> String {
    match round(s) {
        _ if s < 0.75 => "Under a second of fire".into(),
        ..=1 => "About a second of fire".into(),
        n => format!("About {n} seconds of fire"),
    }
}

impl Weapon {
    /// What a full hit takes from this race.
    fn hit(&self, race: i32) -> i32 {
        self.spared.filter(|s| s.0 == race).map_or(self.high, |s| s.1)
    }

    /// Fuel to a hit: one that charges burns some at every gap until the shot is full.
    fn costs(&self) -> i32 {
        self.fuel * ((self.charge + self.reload - 1) / self.reload).max(1)
    }
}

/// The better gun aboard, and how often B turns to it where that is known.
fn better_line(first: bool, presses: usize, gun: &str) -> String {
    match presses {
        _ if first => format!("Better: the {gun}"),
        1 => format!("Press B for the {gun}"),
        2 => format!("Press B twice for the {gun}"),
        n => format!("Press B {n} times for the {gun}"),
    }
}

fn aim(guns: &[Weapon], now: &Now, ships: &[Enemy]) -> Option<Aim> {
    let live: Vec<(usize, &Enemy)> = ships.iter().enumerate().filter(|(_, s)| !s.destroyed).collect();
    // The one ahead; of two much alike the nearer.
    let ahead = |s: &Enemy| off_nose(s.from, now.heading) + s.from.far() / 20.0;
    let &(ship, target) = live.iter().min_by(|a, b| ahead(a.1).total_cmp(&ahead(b.1)))?;
    // Fuel to end every ship still there, if no shot misses.
    let takes = |g: &Weapon| {
        let hit = g.hit(now.race);
        (hit > 0).then(|| live.iter().map(|(_, s)| s.hit_points / hit + 1).sum::<i32>() * g.costs())
    };
    let wins = |g: &Weapon| takes(g).is_some_and(|fuel| fuel <= now.fuel);
    let owned = |k: usize| now.owned >> k & 1 != 0;
    let gun = usize::try_from(now.gun - 1).ok().filter(|_| now.on).and_then(|n| guns.get(n));
    let Some(x) = gun else {
        let armed = now.owned > 0;
        let lost = armed && !guns.iter().enumerate().any(|(k, g)| owned(k) && wins(g));
        return Some(Aim {
            gun: if armed { "Weapons off" } else { "No weapons aboard" }.into(),
            ship,
            says: if armed { "The Navigator turns them on: Weapons" } else { "" }.into(),
            ink: "lead",
            warn: if lost { "Too little fuel to win with any gun aboard" } else { "" }.into(),
            ..Aim::default()
        });
    };
    let close = target.from.far() <= CLOSE;
    // What a gun does to this ship from here.
    let here = |g: &Weapon| (if close { g.per_second() } else { g.from_afar() }) * g.hit(now.race) as f64 / g.high as f64;
    let strong = x.hit(now.race);
    let more = if strong > 0 { target.hit_points / strong + 1 } else { 0 };
    let (near, far) = (round(x.per_second()), round(x.from_afar()));
    let stuck = now.broken || now.fuel == 0;
    let shots = now.fuel / x.costs();
    let short = !stuck && strong > 0 && !wins(x);
    let charges = x.charge > 0 && strong == x.high;
    let says = if now.broken {
        "Weapons have failed: repair them".into()
    } else if now.fuel == 0 {
        "No fuel left to fire with".into()
    } else if strong == 0 {
        "This gun does nothing to them".into()
    } else if strong < x.high {
        "Only part-charged shots hurt them".into()
    } else if short {
        String::new()
    } else if here(x) == 0.0 {
        "Too far: this gun needs to be close".into()
    } else {
        let frames = if x.charge > 0 { x.charge } else { x.reload };
        seconds((more * frames) as f64 / SECOND / if close { 1.0 } else { x.far })
    };
    // B goes through the guns aboard in order and round again. Only one that can win on the fuel aboard is worth turning to.
    let next: Vec<usize> = (0..guns.len()).map(|k| (now.gun as usize + k) % guns.len()).filter(|&k| owned(k)).collect();
    let worth = next.iter().enumerate().filter(|(_, &k)| k as i32 != now.gun - 1 && here(&guns[k]) > 0.0 && wins(&guns[k]));
    let top = worth.min_by(|a, b| here(&guns[*b.1]).total_cmp(&here(&guns[*a.1])));
    let better = top
        .filter(|(_, &k)| !stuck && (short || here(&guns[k]) > BETTER * here(x)))
        .map(|(presses, &k)| better_line(now.first, presses + 1, &guns[k].name));
    let shot = if charges { "full shot" } else { "shot" };
    Some(Aim {
        gun: x.name.clone(),
        ship,
        more,
        unit: format!("more {}{}", if charges { "full shot" } else { "hit" }, if more == 1 { "" } else { "s" }),
        says,
        ink: if stuck || strong == 0 {
            "bad"
        } else if strong < x.high || here(x) == 0.0 {
            "lead"
        } else {
            ""
        },
        // A figure that this ship never feels would gainsay the words over it.
        damage: if strong < x.high {
            String::new()
        } else if far == near {
            format!("{near} damage a second")
        } else if close {
            format!("{near} damage a second here, {far} from afar")
        } else {
            format!("{far} damage a second here, {near} close up")
        },
        fuel: if strong > 0 { format!("{:.1} fuel a shot", x.fuel as f64 / 10.0) } else { String::new() },
        better: better.unwrap_or_default(),
        warn: match shots {
            _ if !short => String::new(),
            0 => "Too little fuel for one shot".into(),
            _ => format!("Fuel for only {shots} {shot}{}: not enough to win", if shots == 1 { "" } else { "s" }),
        },
        takes: if stuck { 0 } else { takes(x).unwrap_or(0) },
    })
}

// Work RAM in revision 01.
const GUN: i32 = 0xb47e;
const ON: i32 = 0xb484;
const FAILED: i32 = 0xc50d;
const WEAPONS_FAILED: i32 = 1 << 5;

pub fn read_aim(ram: &[u8], a: &Addresses, guns: &[Weapon], ships: &[Enemy]) -> Option<Aim> {
    let now = Now {
        gun: ram.u16(a.work(GUN)),
        on: ram.u16(a.work(ON)) != 0,
        broken: ram.u8(a.work(FAILED)) & WEAPONS_FAILED != 0,
        owned: ram.u8(a.at.weapon_id),
        race: ram.u16(a.at.alien_race),
        fuel: ram.u16(a.at.fuel_tenths),
        heading: ((ram.u16(a.at.heading) & 127) - 8) as f64 * 2.8125,
        first: a.first,
    };
    aim(guns, &now, ships)
}

#[cfg(test)]
mod tests {
    use super::better_line;

    #[test]
    fn revision_00_is_promised_no_button() {
        assert_eq!(better_line(true, 2, "Lance"), "Better: the Lance");
        assert_eq!(better_line(false, 1, "Lance"), "Press B for the Lance");
        assert_eq!(better_line(false, 3, "Lance"), "Press B 3 times for the Lance");
    }
}
