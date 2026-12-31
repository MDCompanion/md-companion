// SPDX-License-Identifier: GPL-3.0-only
//! Where the game keeps things, in work RAM (the cartridge reaches them from $FF8000), and its lists of cars and parts.

use crate::figures::{Car, Season};
use shared::Bytes;

/// Which picture the interrupt draws; 0 in the low byte while one is being put up.
pub const SCREEN: i32 = 0xc256;
pub const PARTS_SHOP: i32 = 4;
pub const CAR_SHOP: i32 = 6;
pub const GARAGE: i32 = 10;
pub const RACE_SCREENS: [i32; 4] = [0x1a, 0x1c, 0x1e, 0x20];
/// The number of the track in the race.
pub const TRACK: i32 = 0xd326;
/// A race the game plays by itself behind its title.
pub const DEMO: i32 = 0xb908;
/// 1 or 2 players.
pub const PLAYERS: i32 = 0xcece;
pub const PLANET: i32 = 0xb95e;
pub const DIVISION: i32 = 0xb95f;
pub const RACES_RUN: i32 = 0xb960;
pub const LEAGUE: i32 = 0xb90f;
/// Vs. mode: every part is free there.
pub const VERSUS: i32 = 0xb9d1;

/// The player whose turn it is in a shop.
pub const BUYER: i32 = 0xb937;
/// A byte for each player.
pub const SCORE: i32 = 0xb962;
pub const HERO: i32 = 0xb8fa;
pub const CAR: i32 = 0xb8fe;
pub const COLOUR: i32 = 0xb900;
const ENGINE: i32 = 0xd0ca;
const TYRES: i32 = 0xd0ce;
const ARMOUR_LEVEL: i32 = 0xd0d2;
const SHOCKS: i32 = 0xd0d6;
/// Four bytes of money for each player, the figures as they are read.
const MONEY: i32 = 0xd0da;
/// Charges bought: four bytes (a player each) for every kind of weapon.
const CHARGES: i32 = 0xd132;
/// Charges left on this lap, the same way.
const LEFT: i32 = 0xd152;

/// The place of the pointer in either shop.
const POINTED: i32 = 0xd31f;
/// The buyer's money in either shop.
const PURSE: i32 = 0xd322;
/// The three cars on show and which of them is pointed at (doubled).
const ON_SHOW: i32 = 0xd0c6;
const SHOWN: i32 = 0xb980;
/// The colour chosen for it.
pub const PAINT: i32 = 0xd0f2;

pub const NO_CAR: i32 = 8;
pub const CARS: [&str; 5] = ["Battle Trak", "Havac", "Dirt Devil", "Marauder", "Air Blade"];
pub const PLANETS: [&str; 6] = ["Chem VI", "Drakonis", "Bogmire", "New Mojave", "NHO", "Inferno"];
/// The rival of each planet, then the two who drive everywhere.
pub const RIVAL_NAMES: [&str; 8] = ["Viper", "Grinder", "Ragewortt", "Roadkill", "Butcher", "J.B. Slash", "Shred", "Rip"];
pub const HERO_NAMES: [&str; 7] = ["Snake", "Cyberhawk", "Ivanzypher", "Katarina", "Jake", "Tarquinn", "Olaf"];

pub struct Weapon {
    pub name: &'static str,
    pub short: &'static str,
    /// Its place in the lists of charges.
    pub kind: i32,
    /// What one hit takes off the armour; 0 for what does not hit.
    pub damage: i32,
    /// What one charge gives.
    pub each: i32,
    pub verb: &'static str,
}

const fn weapon(name: &'static str, short: &'static str, kind: i32, damage: i32, each: i32, verb: &'static str) -> Weapon {
    Weapon { name, short, kind, damage, each, verb }
}

/// In the shop's order ($1C80 says where each keeps its charges).
pub static WEAPONS: [Weapon; 8] = [
    weapon("K.O. Scatterpack", "Scatter", 5, 1, 1, "Scatterpacks"),
    weapon("Sundog Beam", "Sundog", 4, 1, 1, "Beams"),
    weapon("Rogue Missile", "Missile", 3, 3, 1, "Missiles"),
    weapon("VK Plasma Rifle", "Plasma", 1, 2, 1, "Shots"),
    weapon("BF\u{2019}s Slipsauce", "Slipsauce", 2, 0, 2, "Slicks"),
    weapon("Bear Claw Mine", "Mines", 0, 2, 1, "Mines"),
    weapon("Locust Jump Jets", "Jump jets", 7, 0, 1, "Jumps"),
    weapon("Lightning Nitro", "Nitro", 6, 0, 1, "Boosts"),
];
/// The most charges of one weapon.
pub const MOST_CHARGES: i32 = 7;

/// The weapons each car carries: front, rear, boost ($54A0).
const FITTED: i32 = 0x54a0;
pub fn weapons_of(rom: &[u8], car: i32) -> Vec<&'static Weapon> {
    if !(0..CARS.len() as i32).contains(&car) {
        return Vec::new();
    }
    [rom.u8(FITTED + car), rom.u8(FITTED + 5 + car), 6 + rom.u8(FITTED + 10 + car)]
        .iter()
        .filter_map(|&i| WEAPONS.get(i as usize))
        .collect()
}

/// Figures written so that they read as numbers (binary-coded decimal).
pub fn decimal(value: u32) -> i64 {
    (0..8).rev().fold(0, |out, nibble| out * 10 + i64::from(value >> (nibble * 4) & 15))
}

pub fn players(ram: &[u8]) -> i32 {
    if ram.u8(PLAYERS) == 2 {
        2
    } else {
        1
    }
}
pub fn money(ram: &[u8], player: i32) -> i64 {
    decimal(ram.u32(MONEY + player * 4))
}
/// Only quote purchases against an ordinary shop balance with eight decimal digits.
pub fn purse(ram: &[u8]) -> Option<i64> {
    let value = ram.u32(PURSE);
    (ram.u8(VERSUS) == 0 && (0..8).all(|n| (value >> (n * 4) & 15) <= 9)).then(|| decimal(value))
}
pub fn bought(ram: &[u8], weapon: &Weapon, player: i32) -> i32 {
    ram.u8(CHARGES + weapon.kind * 4 + player)
}
pub fn left(ram: &[u8], weapon: &Weapon, player: i32) -> i32 {
    ram.u8(LEFT + weapon.kind * 4 + player)
}

/// Raw levels in parts shop order, before limiting them for the race tables.
pub fn part_levels(ram: &[u8], player: i32) -> [i32; 4] {
    [ENGINE, ARMOUR_LEVEL, TYRES, SHOCKS].map(|at| ram.u8(at + player))
}

pub fn car_of(ram: &[u8], player: i32) -> Car {
    let [engine, armour, tyres, shocks] = part_levels(ram, player).map(|level| level & 3);
    Car { kind: ram.u8(CAR + player), engine, armour, tyres, shocks }
}

pub fn season_of(ram: &[u8]) -> Season {
    Season {
        planet: ram.u8(PLANET).min(5),
        division: ram.u8(DIVISION) & 1,
        league: ram.u8(LEAGUE).min(2),
        players: players(ram),
    }
}

/// Where each car's list of parts begins, and the lists: every place of the pointer, no part at the way out ($8194).
const PART_LISTS: i32 = 0x82be;
const PART_LIST: i32 = 0x83a8;
/// The part pointed at: the four kinds, then front, rear and boost; none at the way out.
pub fn part_pointed(rom: &[u8], ram: &[u8], car: i32) -> Option<i32> {
    Some(rom.u8(PART_LIST + rom.u8(PART_LISTS + car) + ram.u8(POINTED))).filter(|&part| part < 7)
}

/// Prices of the next level of each part, in the shop's order: four kinds of three levels, then a charge of each weapon.
const PART_PRICES: i32 = 0x83e2;
const WEAPON_PRICES: i32 = 0x8412;
const CAR_PRICES: i32 = 0x5520;
pub fn part_price(rom: &[u8], part: i32, level: i32) -> i64 {
    decimal(rom.u32(PART_PRICES + (part * 3 + level) * 4))
}
pub fn weapon_price(rom: &[u8], weapon: &Weapon) -> i64 {
    let number = WEAPONS.iter().position(|w| w.kind == weapon.kind).unwrap_or(0) as i32;
    decimal(rom.u32(WEAPON_PRICES + number * 4))
}
/// The three cars on show: which one is pointed at, what it is and what it costs.
pub fn car_on_show(rom: &[u8], ram: &[u8]) -> Option<(i32, i64)> {
    let place = ram.u8(SHOWN) >> 1;
    let kind = ram.u8(ON_SHOW + place);
    let price = || decimal(rom.u32(CAR_PRICES + place * 24 + ram.u8(PLANET).min(5) * 4));
    (place <= 2 && kind < CARS.len() as i32).then(|| (kind, price()))
}

/// Points that open the next division ($1C6C, in hundreds; for two players six bytes on).
pub fn need(rom: &[u8], season: Season) -> i32 {
    rom.u8(0x1c6c + if season.players == 2 { 6 } else { 0 } + season.planet) * 100
}
/// Races in a season ($17F8).
pub fn races(rom: &[u8], season: Season) -> i32 {
    rom.u8(0x17f8 + season.planet)
}
/// What the first three bring: money by planet ($9CCC), and the points the game adds beside it ($9612, $962C, $9650).
pub const PLACE_POINTS: [i32; 3] = [400, 200, 100];
pub fn prize(rom: &[u8], planet: i32, place: i32) -> i64 {
    decimal(rom.u32(0x9ccc + place * 28 + planet * 4))
}

/// The parts of the cartridge the tables above were read from, as they stand in the US and the European one.
const SAMPLES: [(usize, &[u8]); 5] = [
    (0x7eac, &[0x52, 0x2c, 0x39, 0x9b, 0x43, 0xec, 0x50, 0xca]),
    (0x54a0, &[2, 1, 3, 3, 2, 0, 0, 4, 4, 5, 1, 1, 0, 0, 1]),
    (0x83e2, &[0, 4, 0, 0, 0, 7, 0, 0, 0, 0x11, 0, 0]),
    (0x1c6c, &[14, 20, 29, 32, 32, 32, 10, 16, 25, 28, 28, 28]),
    (0x9612, &[0x43, 0xec, 0x39, 0x62, 0x58, 0x31]),
];
pub fn known_layout(rom: &[u8]) -> bool {
    SAMPLES.iter().all(|&(at, bytes)| rom.get(at..at + bytes.len()) == Some(bytes))
}

pub fn screen(ram: &[u8]) -> i32 {
    ram.u16(SCREEN)
}
