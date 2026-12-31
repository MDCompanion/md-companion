// SPDX-License-Identifier: GPL-3.0-only
//! What work RAM and the cartridge say about the squad, the clubs, the transfer market and the match, read from the US
//! cartridge's own code. Addresses are offsets in work RAM unless the name says the cartridge.

use shared::Bytes;

/// The eight figures in the order the game keeps and shows them.
pub const FIGURES: [&str; 8] =
    ["Aggression", "Attack", "Defence", "Speed", "Throwing", "Power", "Stamina", "Intelligence"];
pub const ATT: usize = 1;
pub const DEF: usize = 2;
pub const POW: usize = 5;
pub const STA: usize = 6;

/// The squad's twelve places, in the squad table's order.
pub const PLACES: [&str; 12] = [
    "Goalkeeper",
    "Left defence",
    "Right defence",
    "Left midfield",
    "Right midfield",
    "Centre midfield",
    "Left wing",
    "Right wing",
    "Centre forward",
    "Substitute 1",
    "Substitute 2",
    "Substitute 3",
];
pub const GROUPS: [&str; 4] = ["Defence", "Midfield", "Attack", "Substitutes"];

/// In the cartridge: the lists of the squad, the other side's and the market's men.
pub const SQUAD_ROM: i32 = 0x2c8e8;
pub const RIVAL_SQUAD_ROM: i32 = 0x2c918;
const MARKET_ROM: i32 = 0x2c948;
const MARKET_MEN: i32 = 18;
/// Sixteen clubs' records, the player's (Brutal Deluxe) first.
const CLUBS: i32 = 0xe3c2;
const CLUB_SIZE: i32 = 0x40;
const CLUB_COUNT: i32 = 16;
/// In the cartridge, the gym's eight buttons: x, y, tile, figure ($48 the first), price of ten points a man.
pub const BUTTONS_ROM: i32 = 0x2ad5c;
const FIRST_FIGURE: i32 = 0x48;
/// A man bought on the market has a face above this one.
const STAR_FACE: i32 = 0x45;

pub const MODE: i32 = 0x96;
pub const SWITCHES: i32 = 0x9a;
const TIME: i32 = 0x9f;
const HALF: i32 = 0xa1;
pub const CAMERA_X: i32 = 0xa8;
pub const CAMERA_Y: i32 = 0xaa;
const LEFT_WALL: i32 = 0xb6;
const STEERED: i32 = 0xbe;
const CARRIER: i32 = 0xd2;
const HOME: i32 = 0xda;
const AWAY: i32 = 0xde;
pub const GYM_SQUAD: i32 = 0xea;
const PURSE: i32 = 0xfa;
const PICKED: i32 = 0xfe;
const POOL: i32 = 0x106;
pub const FOR_SALE: i32 = 0xd5c;
pub const BUTTON: i32 = 0xd94;
pub const KEY: i32 = 0xda2;
pub const WHO: i32 = 0xdae;
pub const ROW: i32 = 0xdb0;
pub const COLUMN: i32 = 0xdb2;
/// The slot committed on leaving the squad picker ($59BA). The cursor can move independently.
pub const TRADE_SLOT: i32 = 0xdb4;
pub const WHO_KIND: i32 = 0xdbc;
const POWER: i32 = 0xdc1;
const TAKER: i32 = 0xdc2;
const SCORE: i32 = 0xdda;
const SCORE_AWAY: i32 = 0xddc;
const MULTIPLIER: i32 = 0xdee;
const MULTIPLIER_AWAY: i32 = 0xdef;
const STARS: i32 = 0x10c;
const STARS_AWAY: i32 = 0x10d;
const COIN: i32 = 0xe36;
const BALL: i32 = 0xd588;
const DOMES: i32 = 0xd880;
const COINS: i32 = 0xd600;
const POWER_UPS: i32 = 0xd6a0;
const ARMOUR: i32 = 0xd6f0;

/// The kinds of game (at `MODE`).
pub const KNOCKOUT: i32 = 0;
pub const LEAGUE: i32 = 1;
pub const CUP: i32 = 2;
pub const PRACTICE: i32 = 6;

/// A cartridge whose tables stand where the checked one's do: anything else gets no figures.
pub fn known_cartridge(rom: &[u8]) -> bool {
    rom.len() >= 0x74000
        && rom.u32(SQUAD_ROM) == 0x00ff_d108
        && rom.u32(MARKET_ROM) == 0x00ff_d32c
        && (0..8).all(|i| {
            let at = rom.address(BUTTONS_ROM + i * 4);
            at > 0x2ab00 && at < 0x2ad00 && rom.u16(at + 6) == FIRST_FIGURE + i
        })
}

/// The place in work RAM of a long word that points there.
fn in_ram(address: u32) -> Option<i32> {
    (address >> 16 == 0xff).then_some((address & 0xffff) as i32)
}

/// Text to its closing 0: capitals, with the digits kept after "Z".
fn text_at(bytes: &[u8], at: i32) -> String {
    let mut out = String::new();
    let mut i = at;
    while (i as usize) < bytes.len() && bytes.u8(i) != 0 && out.len() < 24 {
        match bytes.u8(i) as u8 {
            c @ 0x5b..=0x64 => out.push((b'0' + c - 0x5b) as char),
            c @ (b' ' | b'A'..=b'Z') => out.push(c as char),
            _ => {}
        }
        i += 1;
    }
    let mut start = true;
    out.trim()
        .chars()
        .map(|c| {
            let c = if start { c } else { c.to_ascii_lowercase() };
            start = c == ' ';
            c
        })
        .collect()
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Man {
    pub name: String,
    /// His eight figures, 100 to 250.
    pub figures: Vec<i32>,
    /// Bought on the market: he trains only back to these.
    pub own: Option<Vec<i32>>,
}

fn figures_at(ram: &[u8], at: i32) -> Vec<i32> {
    (0..8).map(|i| ram.u8(at + 3 + i)).collect()
}

/// One man from his record (the squad's and the market's begin alike), or None when it is empty.
fn read_man(ram: &[u8], rom: &[u8], record: i32, market_own: impl Fn(i32) -> Option<Vec<i32>>) -> Option<Man> {
    let at = in_ram(ram.u32(record))?;
    let name = ram.address(record + 4);
    if name <= 0 || name as usize >= rom.len() {
        return None;
    }
    let face = ram.u16(record + 8);
    let own = if face > STAR_FACE { market_own(face) } else { None };
    Some(Man { name: text_at(rom, name), figures: figures_at(ram, at), own })
}

#[derive(Clone, Debug, PartialEq)]
pub struct Star {
    pub man: Man,
    /// 0 defence, 1 midfield, 2 attack: he stands there or on the bench, nowhere else.
    pub group: i32,
    /// On the market now.
    pub here: bool,
}

pub fn read_market(ram: &[u8], rom: &[u8]) -> Vec<Star> {
    let mut out = Vec::new();
    for i in 0..MARKET_MEN {
        let Some(record) = in_ram(rom.u32(MARKET_ROM + i * 4)) else { return Vec::new() };
        let Some(mut man) = read_man(ram, rom, record, |_| None) else { return Vec::new() };
        let at = in_ram(ram.u32(record)).unwrap_or(0);
        man.own = Some(man.figures.clone());
        out.push(Star { man, group: ram.u8(at + 2) - 1, here: ram.u16(record + 0x10) != 0 });
    }
    out
}

pub fn read_squad(ram: &[u8], rom: &[u8], table: i32) -> Option<Vec<Man>> {
    let own = |face: i32| {
        (0..MARKET_MEN).filter_map(|i| in_ram(rom.u32(MARKET_ROM + i * 4))).find(|&record| ram.u16(record + 8) == face).map(
            |record| figures_at(ram, in_ram(ram.u32(record)).unwrap_or(0)),
        )
    };
    let men: Option<Vec<Man>> =
        (0..12).map(|i| read_man(ram, rom, in_ram(rom.u32(table + i * 4))?, own)).collect();
    // Before a game is begun the records are empty.
    men.filter(|men| men.iter().all(|m| m.figures.iter().all(|&f| f >= 100)))
}

#[derive(Clone, Debug, PartialEq)]
pub struct Club {
    pub name: String,
    pub played: i32,
    pub won: i32,
    pub drawn: i32,
    pub lost: i32,
    pub scored: i32,
    pub against: i32,
    pub points: i32,
    /// 1 or 2, and the place in it from 1.
    pub division: i32,
    pub place: i32,
    /// Defence, midfield, attack and substitutes: eight figures each.
    pub groups: Vec<Vec<i32>>,
    pub mine: bool,
}
say::fields!(Club { name, played, won, drawn, lost, scored, against, points, division, place, groups, mine });

fn read_club(ram: &[u8], at: i32) -> Option<Club> {
    let name = in_ram(ram.u32(at))?;
    let place = ram.u8(at + 0x16);
    let word = |o: i32| ram.u16(at + o);
    Some(Club {
        name: text_at(ram, name + 2),
        played: word(0x08),
        won: word(0x0a),
        drawn: word(0x0c),
        lost: word(0x0e),
        scored: word(0x10),
        against: word(0x12),
        points: word(0x14),
        division: if place > 8 { 2 } else { 1 },
        place: ((place - 1) & 7) + 1,
        groups: (0..4).map(|g| (0..8).map(|i| ram.u8(at + 0x18 + g * 8 + i)).collect()).collect(),
        mine: at == CLUBS,
    })
}

/// The player's division, first to last, or None when no season is on.
pub fn read_division(ram: &[u8]) -> Option<Vec<Club>> {
    if ram.u8(MODE) != LEAGUE {
        return None;
    }
    let clubs: Vec<Club> = (0..CLUB_COUNT).map(|i| read_club(ram, CLUBS + i * CLUB_SIZE)).collect::<Option<_>>()?;
    let division = clubs[0].division;
    let mut table: Vec<Club> = clubs.into_iter().filter(|c| c.division == division).collect();
    table.sort_by_key(|c| c.place);
    (table.len() == 8 && (1..).zip(&table).all(|(i, c)| c.place == i)).then_some(table)
}

/// The club the player meets in the fixture at hand, or None when it is not the player's.
pub fn read_rival(ram: &[u8]) -> Option<Club> {
    let (home, away) = (in_ram(ram.u32(HOME)), in_ram(ram.u32(AWAY)));
    let at = if home == Some(CLUBS) {
        away?
    } else if away == Some(CLUBS) {
        home?
    } else {
        return None;
    };
    (at > CLUBS && at < CLUBS + CLUB_COUNT * CLUB_SIZE).then(|| read_club(ram, at)).flatten()
}

/// The money: in the bank, what a match can still pay, and what a coin is worth.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Money {
    pub bank: i32,
    /// Coins stop coming once this much is picked up in a match; what is left waits for the next one.
    pub pool: i32,
    pub picked: i32,
    pub coin: i32,
}
say::fields!(Money { bank, pool, picked, coin });

pub fn read_money(ram: &[u8]) -> Money {
    Money { bank: ram.s16(PURSE), pool: ram.u16(POOL), picked: ram.u16(PICKED), coin: ram.u16(COIN) }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Player {
    pub x: i32,
    pub y: i32,
    /// 0 to 128: at 0 the next knock carries him off.
    pub energy: i32,
    /// What his squad place would lose for good if he were carried off now, all eight figures together.
    pub loses: i32,
    pub steered: bool,
    pub down: bool,
}
say::fields!(Player { x, y, energy, loses, steered, down });

#[derive(Clone, Debug, PartialEq)]
pub struct Lying {
    pub x: i32,
    pub y: i32,
    /// "money", "power" or "armour".
    pub kind: &'static str,
    /// What it does for the side that takes it.
    pub name: String,
}
say::fields!(Lying { x, y, kind, name });

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Point {
    pub x: i32,
    pub y: i32,
}
say::fields!(Point { x, y });

#[derive(Clone, Debug, PartialEq)]
pub struct Match {
    pub home: Vec<Player>,
    pub away: Vec<Player>,
    pub ball: Point,
    /// 0 the player's side has it, 1 the other, None nobody.
    pub holder: Option<i32>,
    pub score: Vec<i32>,
    /// 0 to 2: points count as they are, half as many again, twice.
    pub multiplier: Vec<i32>,
    /// Five lights each, from the top of the wall down.
    pub stars: Vec<Vec<bool>>,
    /// The player's stars are on the left wall.
    pub left_is_mine: bool,
    pub time: i32,
    pub half: i32,
    pub lying: Vec<Lying>,
    /// The two domes: a throw that hits one scores.
    pub domes: Vec<Point>,
    pub camera: Point,
    /// The power-up working now, or "".
    pub working: &'static str,
    pub working_mine: bool,
    pub practice: bool,
}
say::fields!(Match {
    home, away, ball, holder, score, multiplier, stars, left_is_mine, time, half, lying, domes, camera, working,
    working_mine, practice
});

const HOME_MEN: i32 = 0xd928;
const AWAY_MEN: i32 = 0xdd2a;
const MAN_SIZE: i32 = 0x72;
const SIDE: i32 = 9;
pub const PITCH_WIDTH: i32 = 640;
pub const PITCH_HEIGHT: i32 = 1152;

/// The power-ups by their sprite, $37 the first, as the code behind each one acts.
const POWERS: [&str; 12] = [
    "Other side stands still",
    "Other side's controls reversed",
    "Their figures all 100",
    "Your figures all 250",
    "Everybody's figures 250",
    "Their speed 100",
    "Ball to you",
    "Ball to your forward",
    "Your goal is shut",
    "Nobody can tackle you",
    "Full energy, one man",
    "They all fall down",
];
fn power_name(sprite: i32) -> Option<&'static str> {
    POWERS.get((sprite - 0x37) as usize).copied()
}

/// The figure each of the eight pieces of armour raises, by its sprite, $50 the first.
const RAISES: [usize; 8] = [1, 2, 3, 4, 5, 6, 7, 0];

fn read_player(ram: &[u8], at: i32, steered: i32) -> Player {
    let record = in_ram(ram.u32(at + 0x5c));
    let loses = record.map_or(0, |record| {
        (0..8)
            .map(|i| {
                // While a power-up works his own figure stands aside, eight bytes on.
                let now = match ram.u8(at + 0x50 + i) {
                    0 => ram.u8(at + 0x48 + i),
                    own => own,
                };
                (ram.u8(record + 3 + i) - now / 10 * 10).max(0)
            })
            .sum()
    });
    Player {
        x: ram.u16(at + 0x14),
        y: ram.u16(at + 0x16),
        energy: ram.u8(at + 0x45).min(128),
        loses,
        steered: at == steered,
        down: ram.u8(at + 0x22) & 0x10 != 0,
    }
}

pub fn read_match(ram: &[u8]) -> Match {
    let steered = ram.u16(STEERED + 2);
    let side = |from: i32| (0..SIDE).map(|i| read_player(ram, from + i * MAN_SIZE, steered)).collect();
    let carrier = (ram.u32(CARRIER) & 0xffff) as i32;
    let man_at = |at: i32, from: i32| at >= from && at < from + SIDE * MAN_SIZE;
    let lights = |at: i32| (0..5).map(|i| (ram.u8(at) >> i) & 1 == 1).collect();
    let coins = (0..4).map(|i| (COINS + i * 0x28, "money"));
    let powers = (0..2).map(|i| (POWER_UPS + i * 0x28, "power"));
    let lying = coins
        .chain(powers)
        .chain([(ARMOUR, "armour")])
        .filter(|&(at, _)| ram.u8(at + 0x22) & 0x80 == 0)
        .filter_map(|(at, kind)| {
            let sprite = ram.u16(at + 0x20);
            let name = match kind {
                "power" => power_name(sprite)?.to_string(),
                "armour" => {
                    let figure = *RAISES.get((sprite - 0x50) as usize)?;
                    format!("{} 250, one man", FIGURES[figure])
                }
                _ => "Money".to_string(),
            };
            Some(Lying { x: ram.u16(at + 0x14), y: ram.u16(at + 0x16), kind, name })
        })
        .collect();
    let point = |at: i32| Point { x: ram.u16(at + 0x14), y: ram.u16(at + 0x16) };
    Match {
        home: side(HOME_MEN),
        away: side(AWAY_MEN),
        ball: point(BALL),
        holder: if man_at(carrier, HOME_MEN) { Some(0) } else { man_at(carrier, AWAY_MEN).then_some(1) },
        score: vec![ram.s16(SCORE), ram.s16(SCORE_AWAY)],
        multiplier: vec![ram.u8(MULTIPLIER).min(2), ram.u8(MULTIPLIER_AWAY).min(2)],
        stars: vec![lights(STARS), lights(STARS_AWAY)],
        left_is_mine: ram.u16(LEFT_WALL + 2) == 0x393,
        time: ram.u8(TIME),
        half: ram.u8(HALF),
        lying,
        domes: [0, 0x2a].map(|n| point(DOMES + n)).to_vec(),
        camera: Point { x: ram.u16(CAMERA_X), y: ram.u16(CAMERA_Y) },
        working: power_name(ram.u8(POWER)).unwrap_or(""),
        working_mine: man_at((ram.u32(TAKER) & 0xffff) as i32, HOME_MEN),
        practice: ram.u8(MODE) == PRACTICE,
    }
}
