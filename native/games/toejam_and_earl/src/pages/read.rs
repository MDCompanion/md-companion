// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show, read from work RAM. US revision 00.

use super::records::{KeptLevel, Records};
use super::tables::{present_odds, present_seconds, rank_next_points, Luck, FOLK, FOODS, PRESENTS, RANK_NAMES};
use crate::far::PRESENT_TABLE;
use crate::level::{CAMERA_X, CAMERA_Y, MAP_COLS, MAP_ROWS, P1_MAP, P1_MAP_LEVEL, SPLIT_SCREEN};
use shared::Bytes;
use std::collections::{HashMap, HashSet};

pub const CELLS: usize = (MAP_COLS * MAP_ROWS) as usize;
const P2_MAP: i32 = 0x8586;
const P2_MAP_LEVEL: i32 = 0x912e;
/// A signed byte per player: the lives, below 0 for one who does not play.
const LIVES: i32 = 0xa248;
const BUCKS: i32 = 0xa24a;
const POINTS: i32 = 0xa24c;
const RANK: i32 = 0xa250;
const HEALTH: i32 = 0xa252;
/// X and Y of each player, and the level at +$4C.
const PLACE: [i32; 2] = [0xa25a, 0xa2da];
/// 16 slots for each player.
const PRESENTS_HELD: i32 = 0xdac2;
/// The kind worn or in use per player (-1 none), and what is left of it, one off every fourth frame.
const ACTIVE: i32 = 0xde50;
const ACTIVE_LEFT: i32 = 0xde52;
/// The game's other button setting: A and C change places (ROM $00043C).
const SWAPPED: i32 = 0x8030;
/// A byte per player: the list of presents is open (3: at the wise man's).
const LIST_OPEN: i32 = 0x9364;
/// Ten ship pieces: the level of each, 0 once found.
const SHIP: i32 = 0xe212;
/// Visited and revealed cover of each level for the game's own map, 8 by 7 blocks.
const VISITED: i32 = 0x91ec;
const REVEALED: i32 = 0x92a2;
const SEEDS: i32 = 0x9136;
/// Two levels' Earthlings: twice 20 records of 18 bytes (+0 kind, $FF none; +1 the record it moves as, 0 while far
/// away; +2 level; +6 X; +8 Y), their levels at $FFE1AC.
const FOLK_TABLE: i32 = 0xde72;
const FOLK_LEVELS: i32 = 0xe1ac;
/// Two mailbox records of 6 bytes: +0 bites (else it sells), +1 level.
const MAILBOXES: i32 = 0xe226;
/// Each kind's harm (+$1C) and hits (+$24), 38 bytes each (ROM $025F82); who lives on each level, 20 each ($0263CE).
const KIND_TABLE: i32 = 0x02_5f82;
const LEVEL_TABLE: i32 = 0x02_63ce;
/// Health of each food (ROM $0ABE28).
const FOOD_TABLE: i32 = 0x0a_be28;
const FIRST_FOOD: i32 = 0x40;
/// Presents, items and props in three tables of 32: the first two as the level laid them, the third dropped.
const ITEM_BANKS: [i32; 2] = [0xdae2, 0xdbe2];
const DROPPED: i32 = 0xdce6;
/// What the game has noted as taken, four bytes a level, the first thing the highest bit.
const TAKEN: i32 = 0xdde8;
const LIFTS: i32 = 0xda4a;

const SHIP_PIECE: i32 = 0;
const MAILBOX: i32 = 9;
const CUPID: i32 = 7;
pub const SANTA: i32 = 20;
/// On level 1 the first four presents lie on the way, the others on islands across the water.
const FAR_PRESENTS: i32 = 4;
/// The hole to level 0, in the island in the bottom left corner of level 1.
const HOLE: (i32, i32) = (384, 1592);
/// The kinds of present: 0 to 25 can be known, 26 is the mystery box, 27 the sneakers a game starts with.
pub const KINDS_KNOWN: i32 = 26;
const MYSTERY: i32 = 26;
const STARTER: i32 = 27;

/// What a player asked to be told, each at a press.
#[derive(Clone, Copy, Default, PartialEq)]
pub struct Guide {
    /// What is in the unknown presents.
    pub inside: bool,
    /// The ship piece, hidden paths and secret places on the map.
    pub secrets: bool,
    /// Who lives on the next level up.
    pub above: bool,
    /// The way to level 0.
    pub zero: bool,
}

#[derive(Clone, Copy, PartialEq)]
pub enum Mark {
    Tree,
    Cactus,
    BadFood,
    Food,
    Buck,
    Present,
    Lift,
    Hole,
    Friend,
    Foe,
    Piece,
}

/// The level the map shows.
#[derive(PartialEq)]
pub struct Land {
    pub level: i32,
    /// Every level visited in this game, lowest first.
    pub levels: Vec<i32>,
    /// The map word of each square seen.
    pub words: Vec<Option<u16>>,
    /// Places in the game's pixels.
    pub marks: Vec<(Mark, i32, i32)>,
    /// Squares of hidden paths, when asked for.
    pub hidden: Vec<usize>,
}

/// A player: the place in the game's pixels and the level.
#[derive(Clone, Copy, PartialEq)]
pub struct Player {
    pub x: i32,
    pub y: i32,
    pub level: i32,
}

#[derive(PartialEq)]
pub struct Present {
    /// The kind, once known.
    pub id: Option<i32>,
    pub mystery: bool,
    /// Which wrapping it is in, 0 to 27.
    pub look: Option<i32>,
    /// What is in an unknown one, once asked for.
    pub inside: Option<i32>,
    /// How long a known one lasts, 0 where it does not.
    pub seconds: i32,
    pub count: i32,
}

#[derive(PartialEq)]
pub struct Bag {
    pub player: usize,
    pub used: i32,
    pub items: Vec<Present>,
}

/// What an unknown present can still be.
#[derive(PartialEq)]
pub struct Unknown {
    /// In a hundred, by how often each kind turns up.
    pub good: i32,
    pub bad: i32,
    pub names: Vec<(Luck, Vec<&'static str>)>,
}

#[derive(PartialEq)]
pub struct Stats {
    pub player: usize,
    pub level: i32,
    pub lives: i32,
    pub health: i32,
    pub max: i32,
    /// 1 to 9.
    pub rank: i32,
    pub points: i32,
    pub next: Option<i32>,
    pub bucks: i32,
    /// The present in use and the seconds left of it.
    pub active: Option<(&'static str, i32)>,
}

#[derive(PartialEq)]
pub struct Kind {
    pub kind: i32,
    pub count: i32,
    pub what: &'static str,
    pub friend: bool,
    /// Health one touch costs.
    pub harm: i32,
    /// Tomatoes that drive one off, 0 when none do.
    pub hits: i32,
}

#[derive(PartialEq)]
pub struct Near {
    /// Its place in the game's list.
    pub slot: i32,
    pub kind: i32,
    pub friend: bool,
    pub harm: i32,
    /// Touches from now that cost a life, 0 without harm.
    pub touches: i32,
    pub side: String,
    /// Outside the console's picture, and nearer than a moment ago.
    pub coming: bool,
    outside: bool,
    far: i32,
}

#[derive(PartialEq)]
pub struct Level {
    pub level: i32,
    pub kinds: Vec<Kind>,
}

#[derive(PartialEq)]
pub struct Folk {
    pub near: Vec<(usize, i32, Vec<Near>)>,
    /// Who is on each level a player stands on.
    pub levels: Vec<Level>,
    pub above: Option<Level>,
    /// The next level above where each helper lives.
    pub helpers: Vec<(i32, i32)>,
}

#[derive(PartialEq)]
pub struct Seen {
    pub level: i32,
    pub players: [Option<Player>; 2],
    pub bags: Vec<Bag>,
    pub known: i32,
    pub unknown: Unknown,
    pub found: i32,
    /// The level of each missing piece, lowest first.
    pub pieces: Vec<i32>,
    pub stats: Vec<Stats>,
    pub look: Land,
    pub folk: Folk,
    /// What each player has seen of the food lying on the level (food numbers 0 to 15).
    pub food: Vec<Vec<usize>>,
    /// The console button that runs and throws.
    pub action: char,
}

fn s8(value: i32) -> i32 {
    value as u8 as i8 as i32
}

fn is_known(ram: &[u8], id: i32) -> bool {
    (0..=STARTER).contains(&id) && id != MYSTERY && ram.u8(PRESENT_TABLE + id * 2 + 1) != 0
}

/// The present that joins two players is another one for a single player.
pub fn present_name(id: i32, together: bool) -> &'static str {
    if id == 12 && !together { "Un-fall" } else { PRESENTS.get(id as usize).map_or("", |p| p.name) }
}

/// Health, and a life at every third rank from the third on (ROM $016540).
pub fn rank_gives_life(rank: i32) -> bool {
    (rank - 2) % 3 == 0
}

fn bag(rom: &[u8], ram: &[u8], player: usize, inside: bool) -> Bag {
    let mut items: Vec<Present> = Vec::new();
    let mut keys = Vec::new();
    let mut used = 0;
    for slot in 0..16 {
        let id = ram.u8(PRESENTS_HELD + player as i32 * 16 + slot);
        if id > STARTER {
            continue;
        }
        used += 1;
        let mystery = id == MYSTERY;
        let known = !mystery && is_known(ram, id);
        let wrap = ram.u8(PRESENT_TABLE + id * 2);
        // Copies are told as one.
        let key = if known { id } else if mystery { -1 } else { 0x100 + wrap };
        if let Some(n) = keys.iter().position(|&k| k == key) {
            items[n].count += 1;
            continue;
        }
        keys.push(key);
        let look = (wrap < 28).then_some(wrap);
        let inside = (inside && !known && !mystery).then_some(id);
        items.push(Present { id: known.then_some(id), mystery, look, inside, seconds: if known { present_seconds(rom, id) } else { 0 }, count: 1 });
    }
    Bag { player, used, items }
}

fn unknown(rom: &[u8], ram: &[u8], together: bool) -> Unknown {
    let mut names = vec![(Luck::Bad, Vec::new()), (Luck::Mixed, Vec::new()), (Luck::Good, Vec::new())];
    let mut odds = [0; 3];
    for id in 0..KINDS_KNOWN {
        if !is_known(ram, id) {
            let n = names.iter().position(|(luck, _)| *luck == PRESENTS[id as usize].luck).unwrap_or(0);
            names[n].1.push(present_name(id, together));
            odds[n] += present_odds(rom, id);
        }
    }
    let all = odds.iter().sum::<i32>().max(1);
    let percent = |n: i32| (n * 200 + all) / (all * 2);
    Unknown { good: percent(odds[2]), bad: percent(odds[0]), names }
}

fn stats(ram: &[u8], player: usize, together: bool) -> Stats {
    let p = player as i32;
    let rank = ram.u8(RANK + p).clamp(0, 8);
    // The bar of each player at each rank (ROM $00AECC).
    let max = if player == 0 { 23 } else { 31 } + rank * 4;
    let active = s8(ram.u8(ACTIVE + p));
    let left = (ram.u16(ACTIVE_LEFT + p * 2) + 14) / 15;
    Stats {
        player,
        level: s8(ram.u8(PLACE[player] + 0x4c)),
        lives: s8(ram.u8(LIVES + p)),
        // A new life starts at 100, and the game brings it down to the bar's length a little later.
        health: s8(ram.u8(HEALTH + p)).clamp(0, max),
        max,
        rank: rank + 1,
        points: ram.u16(POINTS + p * 2),
        next: rank_next_points(rank),
        bucks: ram.u8(BUCKS + p),
        active: (0..=STARTER).contains(&active).then(|| (present_name(active, together), left)),
    }
}

struct Found {
    slot: i32,
    kind: i32,
    /// It moves about now.
    awake: bool,
    x: i32,
    y: i32,
}

fn folk_of(ram: &[u8], level: i32) -> Vec<Found> {
    let mut out = Vec::new();
    for bank in 0..2 {
        if s8(ram.u8(FOLK_LEVELS + bank)) != level {
            continue;
        }
        for i in 0..20 {
            let slot = bank * 20 + i;
            let a = FOLK_TABLE + slot * 18;
            let kind = ram.u8(a);
            if kind >= FOLK.len() as i32 || s8(ram.u8(a + 2)) != level {
                continue;
            }
            let entity = ram.u8(a + 1);
            let awake = entity > 1 && entity < 40;
            let (x, y) = if awake { (PLACE[0] + entity * 0x80, PLACE[0] + entity * 0x80 + 2) } else { (a + 6, a + 8) };
            out.push(Found { slot, kind, awake, x: ram.u16(x), y: ram.u16(y) });
        }
        if !out.is_empty() {
            break;
        }
    }
    out
}

/// Whether the mailbox of a level bites; None when none is known there.
fn bites(ram: &[u8], level: i32) -> Option<bool> {
    (0..2).map(|i| MAILBOXES + i * 6).find(|&a| ram.u8(a + 1) == level && level > 1).map(|a| ram.u8(a) == 1)
}

fn kind_facts(rom: &[u8], kind: i32, count: i32, bites: Option<bool>) -> Kind {
    let at = KIND_TABLE + kind * 38;
    let selling = kind == MAILBOX && bites != Some(true);
    let facts = &FOLK[kind as usize];
    let what = match (kind == MAILBOX, bites) {
        (false, _) => facts.what,
        (true, None) => "Sells or bites",
        (true, Some(true)) => "Bites when you come close",
        (true, Some(false)) => "Sells: three presents, 3 to 5 bucks each",
    };
    Kind {
        kind,
        count,
        what,
        friend: facts.friend || selling,
        // Cupid's touch takes nothing, whatever the table has for him (ROM $01B5EA).
        harm: if selling || kind == CUPID { 0 } else { s8(rom.u8(at + 0x1c)) },
        // Santa, a mailbox that sells and what stands on level 0 cannot be hit (ROM $018E3C).
        hits: if selling || kind == SANTA || kind > 22 { 0 } else { rom.u8(at + 0x24) },
    }
}

/// The kinds among `kinds` with their numbers, the harmful first.
fn grouped(rom: &[u8], kinds: &[i32], bites: Option<bool>) -> Vec<Kind> {
    let mut counts: Vec<(i32, i32)> = Vec::new();
    for &k in kinds.iter().filter(|&&k| k != SHIP_PIECE) {
        match counts.iter_mut().find(|c| c.0 == k) {
            Some(c) => c.1 += 1,
            None => counts.push((k, 1)),
        }
    }
    let mut all: Vec<Kind> = counts.iter().map(|&(k, n)| kind_facts(rom, k, n, bites)).collect();
    all.sort_by_key(|k| (k.friend, -k.harm));
    all
}

/// Who lives on a level, by the cartridge's table.
fn homes(rom: &[u8], level: i32) -> Vec<i32> {
    if !(0..=25).contains(&level) {
        return Vec::new();
    }
    (0..20).map(|i| rom.u8(LEVEL_TABLE + level * 20 + i)).filter(|&k| k < FOLK.len() as i32).collect()
}

/// Whoever moves about near a player, nearest first. `before` holds how far each was a moment ago.
fn near(rom: &[u8], ram: &[u8], player: usize, level: i32, before: &HashMap<(usize, i32), i32>) -> Vec<Near> {
    let (px, py) = (ram.u16(PLACE[player]), ram.u16(PLACE[player] + 2));
    let health = s8(ram.u8(HEALTH + player as i32)).max(0);
    let bites = bites(ram, level);
    let mut all: Vec<Near> = folk_of(ram, level)
        .iter()
        .filter(|f| f.awake && f.kind != SHIP_PIECE)
        .map(|f| {
            let (dx, dy) = (f.x - px, f.y - py);
            let far = (dx as f64).hypot(dy as f64).round() as i32;
            let facts = kind_facts(rom, f.kind, 1, bites);
            // Beyond the 320 by 184 dots above the status bar.
            let outside = dx.abs() > 160 || dy * 5 < -184 * 3 || dy * 20 > 184 * 9;
            let up = if dy < -24 { "up" } else if dy > 24 { "down" } else { "" };
            let across = if dx < -24 { "left" } else if dx > 24 { "right" } else { "" };
            let side = match [up, across].join(" ").trim() {
                "" => "here".into(),
                side => side.to_string(),
            };
            let was = before.get(&(player, f.slot));
            Near {
                slot: f.slot,
                kind: f.kind,
                friend: facts.friend,
                harm: facts.harm,
                touches: if facts.harm > 0 { ((health + facts.harm - 1) / facts.harm).max(1) } else { 0 },
                side,
                coming: outside && !facts.friend && was.is_some_and(|&was| far < was - 3),
                outside,
                far,
            }
        })
        .collect();
    all.sort_by_key(|n| n.far);
    all
}

fn cell_at(x: i32, y: i32) -> Option<usize> {
    let (column, row) = (x.div_euclid(128) - 1, y.div_euclid(64) - 1);
    ((0..MAP_COLS).contains(&column) && (0..MAP_ROWS).contains(&row)).then(|| (row * MAP_COLS + column) as usize)
}

/// Whether the centre of a square lies in a block of the game's own map that is visited or revealed.
fn covered(ram: &[u8], level: i32, i: usize) -> bool {
    let (dx, dy) = ((i as i32 % MAP_COLS + 1) * 128 + 64 - 0x48, (i as i32 / MAP_COLS + 1) * 64 + 32 - 8);
    if !(0..=25).contains(&level) || !(0..8 * 0x140).contains(&dx) || !(0..7 * 0x100).contains(&dy) {
        return false;
    }
    let at = level * 7 + (dy >> 8);
    (ram.u8(VISITED + at) | ram.u8(REVEALED + at)) & (0x80 >> (dx / 0x140)) != 0
}

fn cover_bits(ram: &[u8], level: i32) -> u32 {
    if !(0..=25).contains(&level) {
        return 0;
    }
    (0..7).map(|i| (ram.u8(VISITED + level * 7 + i) | ram.u8(REVEALED + level * 7 + i)).count_ones()).sum()
}

fn taken(ram: &[u8], level: i32, slot: i32) -> bool {
    slot < 28 && ram.u8(TAKEN + level * 4 + (slot >> 3)) & (0x80 >> (slot & 7)) != 0
}

/// Levels known again by their seed: a new game starts with an empty map, an older position finds its levels as they
/// were.
fn seed(ram: &[u8], level: i32) -> i32 {
    if level < 26 { ram.u16(SEEDS + level * 2) } else { 0 }
}

/// What the pages remember between two looks.
#[derive(Default)]
pub struct Reader {
    pub records: Records,
    pub guide: Guide,
    /// Another level looked at.
    pub look: Option<i32>,
    played_on: Option<i32>,
    /// The list of presents was open last (true), or has just been closed (false with the frame).
    open: bool,
    closed: Option<u64>,
    /// The game calls for the presents page or the map.
    pub calls: Option<&'static str>,
    /// How far each Earthling was from each player at the last measure, and when that was taken.
    before: HashMap<(usize, i32), i32>,
    coming: HashSet<(usize, i32)>,
    measured: u64,
}

impl Reader {
    /// Notes the ground, what lies on it and what is in the picture, for the level in `map` with the player in view.
    fn note(&mut self, ram: &[u8], level: i32, map: i32, camera: (i32, i32), high: i32) {
        if !(0..=26).contains(&level) {
            return;
        }
        let before = self.records.get(level).cloned();
        let k = self.records.level(level, seed(ram, level));
        let mut changed = before.as_ref().is_none_or(|old| old.seed != k.seed);
        for (i, word) in k.words.iter_mut().enumerate() {
            let now = ram.u16(map + i as i32 * 2) as u16;
            changed |= *word != now;
            *word = now;
        }
        let cells = |from: i32, to: i32, size: i32, all: i32| (from / size - 1).max(0)..=(to / size - 1).min(all - 1);
        for row in cells(camera.1, camera.1 + high - 1, 64, MAP_ROWS) {
            for column in cells(camera.0, camera.0 + 319, 128, MAP_COLS) {
                changed |= !std::mem::replace(&mut k.seen[(row * MAP_COLS + column) as usize], true);
            }
        }
        for bank in ITEM_BANKS {
            for slot in 0..32 {
                let a = bank + slot * 8;
                let kind = ram.u8(a);
                if kind == 0xff || ram.u8(a + 1) != level {
                    continue;
                }
                let item = (slot, kind, ram.u16(a + 4), ram.u16(a + 6));
                match k.items.iter_mut().find(|i| i.0 == slot) {
                    Some(was) => changed |= std::mem::replace(was, item) != item,
                    None => {
                        k.items.push(item);
                        changed = true;
                    }
                }
            }
        }
        for a in (0..4).map(|i| LIFTS + i * 8) {
            let at = (ram.u16(a), ram.u16(a + 2));
            if ram.u8(a + 4) == level && ![0x0b, 0x0d].contains(&ram.u8(a + 5)) && !k.lifts.contains(&at) {
                k.lifts.push(at);
                changed = true;
            }
        }
        if let Some(piece) = folk_of(ram, level).iter().find(|f| f.kind == SHIP_PIECE).filter(|_| k.piece.is_none()) {
            k.piece = Some((piece.x, piece.y));
            changed = true;
        }
        if changed {
            self.records.changed(level, before);
        }
    }

    fn land(&self, rom: &[u8], ram: &[u8], level: i32, levels: Vec<i32>) -> Land {
        let mut land = Land { level, levels, words: vec![None; CELLS], marks: Vec::new(), hidden: Vec::new() };
        let Some(k) = self.records.get(level) else { return land };
        for (i, word) in land.words.iter_mut().enumerate() {
            *word = seen(ram, k, level, i).then_some(k.words[i] & 0x1fff);
        }
        let shown = |x: i32, y: i32| cell_at(x, y).is_some_and(|c| land.words[c].is_some());
        let mut marks = Vec::new();
        let mut put = |mark: Mark, x: i32, y: i32| {
            if shown(x, y) {
                marks.push((mark, x, y));
            }
        };
        for &(slot, kind, x, y) in &k.items {
            let mark = match kind {
                0..=27 => Mark::Present,
                0x50 => Mark::Buck,
                0x51 | 0x52 => Mark::Tree,
                0x53 => Mark::Cactus,
                FIRST_FOOD..=0x4f if rom.u8(FOOD_TABLE + kind - FIRST_FOOD) < 0x80 => Mark::Food,
                FIRST_FOOD..=0x4f => Mark::BadFood,
                _ => continue,
            };
            if !taken(ram, level, slot) {
                put(mark, x, y);
            }
        }
        for a in (0..32).map(|i| DROPPED + i * 8) {
            if ram.u8(a) < 28 && ram.u8(a + 1) == level {
                put(Mark::Present, ram.u16(a + 4), ram.u16(a + 6));
            }
        }
        for &(x, y) in &k.lifts {
            put(Mark::Lift, x, y);
        }
        for f in folk_of(ram, level).iter().filter(|f| f.awake && f.kind != SHIP_PIECE) {
            put(if FOLK[f.kind as usize].friend || f.kind == MAILBOX { Mark::Friend } else { Mark::Foe }, f.x, f.y);
        }
        if self.guide.secrets {
            if let Some((x, y)) = k.piece.filter(|_| level > 0 && (0..10).any(|i| ram.u8(SHIP + i) == level)) {
                marks.push((Mark::Piece, x, y));
            }
            if level == 1 {
                marks.push((Mark::Hole, HOLE.0, HOLE.1));
                // The presents on the islands across the water, which nothing in the game points to.
                for &(slot, kind, x, y) in &k.items {
                    if slot >= FAR_PRESENTS && kind < 28 && !taken(ram, 1, slot) && !shown(x, y) {
                        marks.push((Mark::Present, x, y));
                    }
                }
            }
            land.hidden = (0..CELLS).filter(|&i| k.words[i] & 0x4000 != 0).collect();
        }
        land.marks = marks;
        land
    }

    fn folk(&mut self, rom: &[u8], ram: &[u8], players: &[(usize, i32)], frame: u64) -> Folk {
        if frame < self.measured || frame - self.measured > 120 {
            self.before.clear();
            self.coming.clear();
        }
        let measure = self.before.is_empty() || frame - self.measured >= 30;
        let mut next = HashMap::new();
        let mut all = Vec::new();
        for &(player, level) in players {
            let mut list = near(rom, ram, player, level, &self.before);
            for n in &mut list {
                let key = (player, n.slot);
                next.insert(key, n.far);
                if !measure {
                    n.coming = n.outside && self.coming.contains(&key);
                } else if n.coming {
                    self.coming.insert(key);
                } else {
                    self.coming.remove(&key);
                }
            }
            all.push((player, level, list));
        }
        if measure {
            self.before = next;
            self.measured = frame;
        }
        let mut levels: Vec<Level> = Vec::new();
        for &(_, level) in players {
            if !levels.iter().any(|l| l.level == level) {
                let kinds: Vec<i32> = folk_of(ram, level).iter().map(|f| f.kind).collect();
                levels.push(Level { level, kinds: grouped(rom, &kinds, bites(ram, level)) });
            }
        }
        let top = levels.iter().map(|l| l.level).max().unwrap_or(0);
        let above = (self.guide.above && top < 25).then(|| {
            let level = top + 1;
            let mut kinds = homes(rom, level);
            if level > 1 && level < 26 {
                kinds.push(MAILBOX);
            }
            Level { level, kinds: if level == 1 { Vec::new() } else { grouped(rom, &kinds, None) } }
        });
        let helpers = above.as_ref().map_or(Vec::new(), |_| {
            [11, 10, 17, SANTA]
                .iter()
                .filter_map(|&kind| (top.max(1) + 1..26).find(|&l| homes(rom, l).contains(&kind)).map(|l| (kind, l)))
                .collect()
        });
        Folk { near: all, levels, above, helpers }
    }

    /// None on the title screen and the menus.
    pub fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> Option<Seen> {
        let level = ram.u8(P1_MAP_LEVEL);
        let active = [0, 1].map(|p| s8(ram.u8(LIVES + p)) >= 0);
        let places = [0, 1].map(|p: usize| Player {
            x: ram.u16(PLACE[p]),
            y: ram.u16(PLACE[p] + 2),
            level: s8(ram.u8(PLACE[p] + 0x4c)),
        });
        // The level's map is still zeroed on the title and menu screens.
        let playing = (active[0] || active[1])
            && level <= 26
            && ram.u16(P1_MAP) != 0
            && !(active[0] && places[0].x == 0 && places[0].y == 0);
        if !playing {
            self.played_on = None;
            return None;
        }
        // A game begun anew on the same level has fewer squares of its map visited than a moment ago.
        if !self.records.learn(|l| cover_bits(ram, l)) {
            for l in self.records.levels() {
                if self.records.get(l).is_some_and(|k| k.seed == seed(ram, l)) {
                    self.records.cover(l, cover_bits(ram, l), l == level);
                }
            }
        }
        let camera = (ram.u16(CAMERA_X), ram.u16(CAMERA_Y));
        let split = ram.u8(SPLIT_SCREEN) != 0;
        // While a level is being set up its camera still stands at the map's corner, with nobody in view.
        let in_view = (0..2).any(|p| {
            let at = places[p];
            active[p] && at.level == level && (camera.0..camera.0 + 320).contains(&at.x) && (camera.1..camera.1 + 224).contains(&at.y)
        });
        if in_view {
            self.note(ram, level, P1_MAP, camera, if split { 112 } else { 224 });
        }
        // The lower half of a split picture is the second player's, whose map lies beside the first one's.
        let two = places[1];
        if split && active[1] && ram.u8(P2_MAP_LEVEL) == two.level && ram.u16(P2_MAP) != 0 {
            self.note(ram, two.level, P2_MAP, ((two.x - 160).max(0), (two.y - 56).max(0)), 112);
        }
        // Another level under the player's feet: the map comes back to it.
        if self.played_on != Some(level) {
            self.played_on = Some(level);
            self.look = None;
        }
        let mut levels: Vec<i32> = self
            .records
            .levels()
            .into_iter()
            .filter(|&l| self.records.get(l).is_some_and(|k| k.seed == seed(ram, l)))
            .filter(|&l| l == level || (l != 26 && cover_bits(ram, l) > 0))
            .collect();
        levels.sort_unstable();
        self.look = self.look.filter(|l| levels.contains(l));

        let open = (0..2).any(|p| active[p] && ram.u8(LIST_OPEN + p as i32) != 0);
        if open {
            self.calls = Some("presents");
            self.closed = None;
        } else if self.open {
            self.calls = Some("map");
            self.closed = Some(frame);
        } else if self.closed.is_some_and(|at| frame < at || frame - at > 120) {
            self.calls = None;
            self.closed = None;
        }
        self.open = open;

        let players: Vec<usize> = (0..2).filter(|&p| active[p]).collect();
        let together = players.len() > 1;
        let bags = players.iter().map(|&p| bag(rom, ram, p, self.guide.inside)).collect();
        let stats: Vec<Stats> = players.iter().map(|&p| stats(ram, p, together)).collect();
        let mut pieces: Vec<i32> = (0..10).map(|i| ram.u8(SHIP + i)).filter(|&l| l != 0).collect();
        pieces.sort_unstable();
        let on: Vec<(usize, i32)> = players.iter().map(|&p| (p, places[p].level)).collect();
        let food = on
            .iter()
            .map(|&(_, l)| {
                let Some(k) = self.records.get(l) else { return Vec::new() };
                let mut food: Vec<usize> = k
                    .items
                    .iter()
                    .filter(|&&(slot, kind, x, y)| {
                        (FIRST_FOOD..FIRST_FOOD + FOODS.len() as i32).contains(&kind)
                            && !taken(ram, l, slot)
                            && cell_at(x, y).is_some_and(|c| seen(ram, k, l, c))
                    })
                    .map(|i| (i.1 - FIRST_FOOD) as usize)
                    .collect();
                food.sort_unstable();
                food.dedup();
                food
            })
            .collect();
        let look = self.land(rom, ram, self.look.unwrap_or(level), levels);
        let folk = self.folk(rom, ram, &on, frame);
        Some(Seen {
            level,
            players: [0, 1].map(|p| active[p].then_some(places[p])),
            bags,
            known: (0..KINDS_KNOWN).filter(|&id| ram.u8(PRESENT_TABLE + id * 2 + 1) != 0).count() as i32,
            unknown: unknown(rom, ram, together),
            found: 10 - pieces.len() as i32,
            pieces,
            stats,
            look,
            folk,
            food,
            action: if ram.u8(SWAPPED) != 0 { 'C' } else { 'A' },
        })
    }
}

fn seen(ram: &[u8], k: &KeptLevel, level: i32, i: usize) -> bool {
    k.seen[i] || covered(ram, level, i)
}

/// The food by what it does, the best first.
pub fn food_rows(rom: &[u8]) -> Vec<(i32, Vec<&'static str>)> {
    let mut rows: Vec<(i32, Vec<&str>)> = Vec::new();
    for (i, name) in FOODS.iter().enumerate() {
        let health = s8(rom.u8(FOOD_TABLE + i as i32));
        match rows.iter_mut().find(|r| r.0 == health) {
            Some(row) => row.1.push(name),
            None => rows.push((health, vec![name])),
        }
    }
    rows.sort_by_key(|r| -r.0);
    rows
}

/// The rank's name, 1 to 9.
pub fn rank_name(rank: i32) -> &'static str {
    RANK_NAMES.get((rank - 1) as usize).copied().unwrap_or("")
}

