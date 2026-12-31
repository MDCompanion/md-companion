// SPDX-License-Identifier: GPL-3.0-only
//! Holds spoilers. The island as the cartridge keeps it: every room's floor, the doors between rooms, falls and ladders,
//! what stands in each room, chests, shops, and the flags that change them. The places and the shapes of these tables are
//! facts from the public US disassembly (github.com/lordmir/landstalker_disasm, metadata/rom_assets.csv and code/maps),
//! read again and checked on the cartridge.

use shared::Bytes;
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

/// Work RAM: the game's flags, the bag, the chests opened, the rooms entered.
pub const FLAGS: i32 = 0x1000;
pub const BAG: i32 = 0x1040;
const CHESTS_OPEN: i32 = 0x1080;
const SEEN: i32 = 0x10c0;
pub const ROOMS: i32 = 816;

/// Where the tables lie. In the French cartridge some sit a few bytes earlier, the bytes the same.
pub struct Places {
    /// It is the French cartridge, whose letters have other codes.
    pub french: bool,
    rooms: i32,
    exits: i32,
    falls: i32,
    climbs: i32,
    script_lengths: i32,
    scripts: i32,
    variants: i32,
    seen: i32,
    chest_offsets: i32,
    chests: i32,
    door_swaps: i32,
    tree_warps: i32,
    pub stocks: i32,
    sprite_offsets: i32,
    sprites: i32,
    enemies: i32,
    cleared: i32,
    door_sprites: i32,
    pub items: i32,
    pub names: i32,
    pub prices: i32,
}

const fn places(french: bool, shift: i32, items: i32, names: i32, prices: i32) -> Places {
    Places {
        french,
        rooms: 0xa0a12,
        exits: 0x11cea2,
        falls: 0xa1a8,
        climbs: 0xa35a,
        script_lengths: 0x9b058,
        scripts: 0x9b458,
        variants: 0xa3d8,
        seen: 0xc74e,
        chest_offsets: 0x9e78e,
        chests: 0x9eabe,
        door_swaps: 0x50b8,
        tree_warps: 0x5102,
        stocks: 0x9d18,
        sprite_offsets: 0x1b090 - shift,
        sprites: 0x1b932 - shift,
        enemies: 0x1b6f0 - shift,
        cleared: 0x1a9be - shift,
        door_sprites: 0x1aacc - shift,
        items,
        names,
        prices,
    }
}

static US: Places = places(false, 0, 0x29304, 0x29732, 0x24d34);
static FRENCH: Places = places(true, 0xc, 0x28eea, 0x293c0, 0x24dd4);

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Door,
    Fall,
    Climb,
}

/// A way out of a room.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Way {
    pub to: i32,
    pub kind: Kind,
    /// The door's cell; -1 for a fall or a climb.
    pub x: i32,
    pub y: i32,
    /// Where one arrives; -1 for a fall or a climb, which keep the cell.
    pub tx: i32,
    pub ty: i32,
}

/// Something that stands in a room.
#[derive(Clone, Copy, Debug)]
pub struct Thing {
    /// Its place in the room's list, from 0.
    pub n: i32,
    pub kind: i32,
    /// In cells, to a half.
    pub x: f64,
    pub y: f64,
    /// A chest's own number, -1 for anything else.
    pub chest: i32,
    /// The number of the script it runs.
    pub script: i32,
}

/// A room's floor. A cell is the game's word: walls in the high nibble, height in the next, the kind in the low byte.
pub struct Floor {
    pub cols: i32,
    pub rows: i32,
    pub cells: Vec<u16>,
}

pub const CHEST: i32 = 0x12;
pub const ITEM: i32 = 0xc0;
const LOCKED_DOOR: i32 = 0x6c;
/// Kinds of floor, the low bits of a cell.
const PIT: i32 = 7;
const LADDERS: &[i32] = &[11, 12];
const KEYHOLES: [i32; 3] = [26, 27, 28];
pub const WALL: u16 = 0x4000;

/// A floor to compare heights on. A pit or ladder has no single standing surface here.
pub(crate) fn floor_height(cell: i32) -> Option<i32> {
    let kind = cell & 63;
    (cell & i32::from(WALL) == 0 && kind != PIT && !LADDERS.contains(&kind)).then_some((cell >> 8 & 15) * 16)
}

/// From a cell of a door to the same cell of the packed floor.
pub const INSET: i32 = 12;

/// Steps of a script that take two bytes, and three; $5B takes five, any other one. Every script of the game divides
/// evenly so.
const TWO: &[u8] = &[
    0x00, 0x01, 0x11, 0x12, 0x26, 0x2c, 0x30, 0x31, 0x33, 0x34, 0x36, 0x3a, 0x3b, 0x3c, 0x3d, 0x47, 0x4c, 0x4e, 0x4f, 0x50,
    0x57, 0x5a, 0x5d, 0x5f, 0x60, 0x61, 0x62, 0x63, 0x64, 0x65, 0x66,
];
const THREE: &[u8] = &[0x2a, 0x41, 0x42, 0x43, 0x46, 0x48, 0x4b, 0x59];

/// Reads bits, the highest first.
struct Bits<'a> {
    rom: &'a [u8],
    at: i32,
}

impl Bits<'_> {
    fn one(&mut self) -> bool {
        let bit = self.rom.u8(self.at >> 3) >> (7 - (self.at & 7)) & 1;
        self.at += 1;
        bit == 1
    }

    fn read(&mut self, count: u32) -> i32 {
        (0..count).fold(0, |v, _| v * 2 + self.one() as i32)
    }
}

/// Where the rows of a table begin, `size` bytes each. A byte with the high bit ends it.
fn table(rom: &[u8], at: i32, size: i32) -> impl Iterator<Item = i32> + '_ {
    (0..).map(move |n| at + n * size).take_while(move |&e| (e as usize) < rom.len() && rom.u8(e) & 0x80 == 0)
}

/// The floor of a packed room. The two layers of the picture before it are walked over, not kept.
fn unpack_floor(rom: &[u8], start: i32) -> Option<Floor> {
    let mut b = Bits { rom, at: start << 3 };
    b.read(16);
    let wide = b.read(8) + 1;
    let total = 2 * ((b.read(8) + 1) >> 1) * wide;
    let second = b.read(10);
    let (mut low, mut high) = (b.read(10), second);
    let dict: [i32; 8] = std::array::from_fn(|_| b.read(12));
    // Where a run starts, and whether it copies (1) or is written out (2).
    let mut marks = vec![0u8; total as usize + 1];
    let mut pos = -1;
    loop {
        let mut zeros = 0;
        while !b.one() {
            zeros += 1;
            if zeros > 16 {
                return None;
            }
        }
        pos += if zeros > 0 { (1 << zeros) + b.read(zeros) } else { 1 };
        if pos >= total {
            break;
        }
        let kind = b.read(3);
        let mut mark = if kind == 0 { 2 } else { 1 };
        if kind >= 6 && dict[((kind & 1) << 2 | b.read(2)) as usize] == 0xffff {
            mark = 2;
        }
        marks[pos as usize] = mark;
        if !b.one() {
            continue;
        }
        let mut zig = b.one() as i32;
        let mut p = pos;
        loop {
            loop {
                p += wide + zig;
                if p < total {
                    marks[p as usize] = mark;
                }
                if !b.one() {
                    break;
                }
            }
            if !b.one() {
                break;
            }
            zig ^= 1;
        }
    }
    let mut copy = false;
    for &mark in &marks[..total as usize] {
        if mark > 0 {
            copy = mark == 1;
        }
        if copy {
            continue;
        }
        if b.one() {
            *(if b.one() { &mut high } else { &mut low }) += 1;
        } else {
            let far = if b.one() { high - second } else { low };
            b.read(32 - far.leading_zeros());
        }
    }
    let mut p = (b.at + 7) >> 3;
    let (cols, rows) = (rom.u8(p), rom.u8(p + 1));
    p += 2;
    if cols == 0 || rows == 0 || cols > 74 || rows > 74 {
        return None;
    }
    let count = (cols * rows) as usize;
    let mut cells = Vec::with_capacity(count);
    while cells.len() < count {
        let cell = rom.u16(p) as u16;
        p += 2;
        let mut run = 1;
        loop {
            let more = rom.u8(p);
            p += 1;
            run += more;
            if more < 255 {
                break;
            }
        }
        if p as usize > rom.len() {
            return None;
        }
        cells.resize((cells.len() + run as usize).min(count), cell);
    }
    Some(Floor { cols, rows, cells })
}

/// A room as it is after some event: the room it stands for, and the flag that says so.
struct Variant {
    base: i32,
    room: i32,
    flag: i32,
}

pub struct World {
    pub rom: Vec<u8>,
    pub p: &'static Places,
    ways: Vec<Vec<Way>>,
    variants: Vec<Variant>,
    script_at: Vec<i32>,
    floors: RefCell<HashMap<i32, Option<Rc<Floor>>>>,
    /// The cells walked to, by room and first cell.
    reached: RefCell<HashMap<i32, Rc<Vec<bool>>>>,
}

impl World {
    /// None for a cartridge whose tables are at no known place.
    pub fn read(rom: &[u8]) -> Option<World> {
        // The first exit, the first foe and the first item of both checked cartridges.
        let fits = |p: &Places| rom.u32(p.exits) == 0x1000_1319 && rom.u32(p.enemies) == 0x3c02_0301 && rom.u32(p.items) == 0x09ff_000f;
        let p = [&US, &FRENCH].into_iter().find(|p| rom.len() >= 0x200000 && fits(p))?;
        let mut ways = vec![Vec::new(); 0x400];
        for e in table(rom, p.exits, 8) {
            let (a, c) = (rom.u16(e) & 0x3ff, rom.u16(e + 4) & 0x3ff);
            let [ax, ay, cx, cy] = [2, 3, 6, 7].map(|n| rom.u8(e + n));
            ways[a as usize].push(Way { to: c, kind: Kind::Door, x: ax, y: ay, tx: cx, ty: cy });
            ways[c as usize].push(Way { to: a, kind: Kind::Door, x: cx, y: cy, tx: ax, ty: ay });
        }
        for (at, kind) in [(p.falls, Kind::Fall), (p.climbs, Kind::Climb)] {
            for e in table(rom, at, 4) {
                let way = Way { to: rom.u16(e + 2), kind, x: -1, y: -1, tx: -1, ty: -1 };
                if let Some(all) = ways.get_mut(rom.u16(e) as usize) {
                    all.push(way);
                }
            }
        }
        let variant = |e| Variant { base: rom.u16(e), room: rom.u16(e + 2), flag: rom.u8(e + 4) * 8 + rom.u8(e + 5) };
        let variants = table(rom, p.variants, 6).map(variant).collect();
        let mut at = p.scripts;
        let script_at = (0..1024).map(|n| {
            let own = at;
            at += rom.u8(p.script_lengths + n);
            own
        });
        let script_at = script_at.collect();
        Some(World { rom: rom.to_vec(), p, ways, variants, script_at, floors: RefCell::default(), reached: RefCell::default() })
    }

    /// Where the rows of a table in the cartridge begin, `size` bytes each.
    pub fn rows(&self, at: i32, size: i32) -> impl Iterator<Item = i32> + '_ {
        table(&self.rom, at, size)
    }

    pub fn floor(&self, room: i32) -> Option<Rc<Floor>> {
        let read = || {
            let known = (0..ROOMS).contains(&room);
            known.then(|| unpack_floor(&self.rom, self.rom.address(self.p.rooms + room * 8))).flatten().map(Rc::new)
        };
        self.floors.borrow_mut().entry(room).or_insert_with(read).clone()
    }

    /// The room a changed room stands for: doors, falls and chests are kept under that one.
    pub fn base(&self, mut room: i32) -> i32 {
        for _ in 0..8 {
            match self.variants.iter().rfind(|v| v.room == room) {
                Some(v) => room = v.base,
                None => break,
            }
        }
        room
    }

    /// The room as it is now: some change for good after an event.
    pub fn now(&self, ram: &[u8], mut room: i32) -> i32 {
        for v in &self.variants {
            if v.base == room && flag(ram, v.flag) {
                room = v.room;
            }
        }
        room
    }

    fn own_ways(&self, room: i32) -> &[Way] {
        self.ways.get(room as usize).map_or(&[], |all| all)
    }

    /// Every way out of a room as it is: a changed room has its own beside those of the room it stands for.
    pub fn ways_of(&self, room: i32) -> impl Iterator<Item = &Way> {
        let base = self.base(room);
        let more = if base == room { &[] } else { self.own_ways(base) };
        self.own_ways(room).iter().chain(more)
    }

    /// The ways out of a room and of all that it may become.
    pub fn all_ways(&self, room: i32) -> impl Iterator<Item = &Way> {
        let after = self.variants.iter().filter(move |v| self.base(v.room) == room);
        self.own_ways(room).iter().chain(after.flat_map(|v| self.own_ways(v.room)))
    }

    pub fn things(&self, room: i32) -> Vec<Thing> {
        let (rom, p) = (&self.rom[..], self.p);
        let offset = rom.u16(p.sprite_offsets + room * 2);
        if offset == 0 {
            return Vec::new();
        }
        let mut chest = rom.u8(p.chest_offsets + self.base(room));
        let first = p.sprites + offset - 1;
        let there = (0..16).map(|n| (n, first + n * 8)).take_while(|&(_, e)| rom.u8(e) != 0xff);
        let read = |(n, e): (i32, i32)| {
            let kind = rom.u8(e + 5);
            let half = |bit: i32| f64::from(rom.u8(e + 3) >> bit & 1) / 2.0;
            let own = if kind == CHEST { chest } else { -1 };
            chest += (kind == CHEST) as i32;
            Thing {
                n,
                kind,
                x: f64::from(rom.u8(e) & 63) + half(7),
                y: f64::from(rom.u8(e + 1) & 63) + half(6),
                chest: own,
                script: (rom.u8(e + 4) & 3) << 8 | rom.u8(e + 7),
            }
        };
        there.map(read).collect()
    }

    /// The steps of a script: the command, then what goes with it.
    pub fn script(&self, n: i32) -> Vec<&[u8]> {
        let at = self.script_at[n as usize];
        let mut rest = self.rom.get(at as usize..(at + self.rom.u8(self.p.script_lengths + n)) as usize).unwrap_or(&[]);
        let mut out = Vec::new();
        while let Some(&step) = rest.first() {
            let size = match step {
                0x5b => 5,
                _ if TWO.contains(&step) => 2,
                _ if THREE.contains(&step) => 3,
                _ => 1,
            };
            let (one, more) = rest.split_at(rest.len().min(size));
            out.push(one);
            rest = more;
        }
        out
    }

    /// What a chest holds: an item's number, 63 for nothing.
    pub fn in_chest(&self, chest: i32) -> i32 {
        self.rom.u8(self.p.chests + chest)
    }

    /// The game's own mark that a room was entered.
    pub fn seen(&self, ram: &[u8], room: i32) -> bool {
        bit(ram, SEEN, self.rom.u16(self.p.seen + room * 2))
    }

    /// The flag that says a way's lock is open; none for a way without one.
    pub fn lock_of(&self, room: i32, way: &Way) -> Option<i32> {
        let floor = self.floor(room).filter(|_| way.kind == Kind::Door)?;
        let (rom, p) = (&self.rom[..], self.p);
        let base = self.base(room);
        let row = |at: i32, fits: &dyn Fn(i32) -> bool| {
            table(rom, at, 4).find(|&e| [room, base].contains(&rom.u16(e)) && fits(rom.u8(e + 3)))
        };
        let kind = cell_at(&floor, way.x, way.y) as i32 & 63;
        if let Some(hole) = KEYHOLES.iter().position(|&k| k == kind) {
            let e = row(p.door_swaps, &|last| last >> 3 & 15 == hole as i32 + 1)?;
            return Some(rom.u8(e + 2) * 8 + (rom.u8(e + 3) & 7));
        }
        let door = self.things(room).into_iter().find(|t| t.kind == LOCKED_DOOR && apart(t, way) < 5.0)?;
        let e = row(p.door_sprites, &|last| last & 31 == door.n)?;
        Some(rom.u8(e + 2) * 8 + (rom.u8(e + 3) >> 5))
    }

    /// Warps between the big trees run only once both ends were found and the trees are well.
    fn trees_shut(&self, ram: &[u8], room: i32, to: i32) -> bool {
        let rom = &self.rom[..];
        let own = table(rom, self.p.tree_warps, 4).filter(|&e| rom.u16(e) == room).last();
        let other = table(rom, self.p.tree_warps, 4).any(|e| rom.u16(e) == to);
        let Some(own) = own.filter(|_| other) else { return false };
        let found = rom.u8(own + 2) * 8 + (rom.u8(own + 3) & 7);
        !(flag(ram, TREES_WELL) && flag(ram, found) && flag(ram, found + 1))
    }

    /// Whether a gate stands in a way: shut until the foes are beaten or a switch is worked, unless it opened for good.
    fn gated(&self, ram: &[u8], room: i32, way: &Way) -> bool {
        let gate = self.things(room).into_iter().find(|t| GATES.contains(&t.kind) && apart(t, way) < 4.0);
        let Some(gate) = gate else { return false };
        let rom = &self.rom[..];
        let open = |e: i32| {
            let last = rom.u8(e + 3);
            rom.u16(e) == room && gate.n >= last & 31 && flag(ram, rom.u8(e + 2) * 8 + (last >> 5))
        };
        !table(rom, self.p.cleared, 4).any(open)
    }

    /// The cells of a room walked to from one of them: a step or a jump up of one level, any drop, a jump over three
    /// cells. Lifts, boxes and gates are not known here.
    fn walked(&self, room: i32, floor: &Floor, x: i32, y: i32) -> Rc<Vec<bool>> {
        let key = room << 14 | x << 7 | y;
        if let Some(known) = self.reached.borrow().get(&key) {
            return known.clone();
        }
        let mut seen = vec![false; floor.cells.len()];
        let at = |i: i32, j: i32| {
            let inside = i >= 0 && j >= 0 && i < floor.cols && j < floor.rows;
            inside.then(|| (j * floor.cols + i) as usize).filter(|&k| floor.cells[k] & WALL == 0)
        };
        let mut todo: Vec<usize> = at(x - INSET, y - INSET).into_iter().collect();
        todo.iter().for_each(|&k| seen[k] = true);
        while let Some(k) = todo.pop() {
            let from = i32::from(floor.cells[k]);
            if from & 63 == PIT {
                continue;
            }
            let (i, j, up) = (k as i32 % floor.cols, k as i32 / floor.cols, (from >> 8 & 15) + 1);
            for (dx, dy) in [(1, 0), (-1, 0), (0, 1), (0, -1)] {
                for d in 1..=4 {
                    let Some(k) = at(i + dx * d, j + dy * d).filter(|&k| i32::from(floor.cells[k]) >> 8 & 15 <= up) else { break };
                    if !std::mem::replace(&mut seen[k], true) {
                        todo.push(k);
                    }
                }
            }
        }
        let seen = Rc::new(seen);
        let mut reached = self.reached.borrow_mut();
        if reached.len() > 600 {
            reached.clear();
        }
        reached.insert(key, seen.clone());
        seen
    }
}

/// Cells between a thing and a door.
fn apart(t: &Thing, way: &Way) -> f64 {
    (t.x - f64::from(way.x)).abs() + (t.y - f64::from(way.y)).abs()
}

/// A cell of a room in the doors' own count, or `WALL` beyond its floor.
fn cell_at(f: &Floor, x: i32, y: i32) -> u16 {
    let (i, j) = (x - INSET, y - INSET);
    let inside = i >= 0 && j >= 0 && i < f.cols && j < f.rows;
    if inside { f.cells[(j * f.cols + i) as usize] } else { WALL }
}

fn bit(ram: &[u8], at: i32, n: i32) -> bool {
    ram.u8(at + (n >> 3)) & 1 << (n & 7) != 0
}

pub fn flag(ram: &[u8], n: i32) -> bool {
    bit(ram, FLAGS, n)
}

pub fn chest_open(ram: &[u8], chest: i32) -> bool {
    bit(ram, CHESTS_OPEN, chest)
}

const TREES_WELL: i32 = 0x127;

/// Doors that are not there until something happened: the two rooms and the flag that says it did.
const EVENTS: &[(i32, i32, i32)] = &[
    (172, 404, 0x1c5),
    (172, 410, 0x1c0),
    (172, 422, 0x1c2),
    (406, 411, 0x1c0),
    (171, 637, 0x139),
    (638, 645, 0x71),
    (667, 646, 0xa0),
    (533, 815, 0x21),
    (177, 176, 0x00),
    (480, 479, 0x13e),
    (160, 162, 0x04),
];
const GATES: [i32; 2] = [0x67, 0x68];

/// One room gone through on the way: the way out of it, and what is known to be in between.
#[derive(Clone, Copy, Debug)]
pub struct Leg {
    pub room: i32,
    pub way: Way,
    /// Walking and jumping alone do not lead there: a lift, a switch, a box or a fight is in between.
    pub work: bool,
    /// Locked, and not open yet.
    pub locked: bool,
    /// A gate stands in it that opens for work done in the room.
    pub gate: bool,
}

const WORK: usize = 25;
const LOCK: usize = 8;
const GATE: usize = 5;

struct Node {
    room: i32,
    x: i32,
    y: i32,
    /// The room gone through before, and the leg out of it.
    from: Option<(usize, Leg)>,
}

impl Node {
    fn key(&self) -> i32 {
        self.room << 14 | self.x << 7 | self.y
    }
}

/// A search for the way from a cell of a room to the nearest of some rooms, through as few rooms with work in them as can
/// be. It is done a little at a time.
pub struct Route {
    goals: Vec<i32>,
    nodes: Vec<Node>,
    /// Costs are small whole numbers: a list of nodes for each does for a queue.
    lists: Vec<Vec<usize>>,
    cost: usize,
    best: HashMap<i32, usize>,
}

impl Route {
    pub fn new(w: &World, room: i32, [x, y]: [i32; 2], to: &[i32]) -> Route {
        Route {
            goals: to.iter().map(|&r| w.base(r)).collect(),
            nodes: vec![Node { room, x, y, from: None }],
            lists: vec![vec![0]],
            cost: 0,
            best: HashMap::new(),
        }
    }

    /// Goes on for at most `steps` rooms, which are counted down. The inner answer is None when no door leads there.
    pub fn run(&mut self, w: &World, ram: &[u8], steps: &mut u32) -> Option<Option<Vec<Leg>>> {
        while self.cost < self.lists.len() {
            let Some(at) = self.lists[self.cost].pop() else {
                self.cost += 1;
                continue;
            };
            let (room, key) = (self.nodes[at].room, self.nodes[at].key());
            if self.goals.contains(&w.base(room)) {
                let mut legs: Vec<Leg> = std::iter::successors(self.nodes[at].from, |&(n, _)| self.nodes[n].from).map(|(_, leg)| leg).collect();
                legs.reverse();
                return Some(Some(legs));
            }
            if self.best.get(&key).is_some_and(|&b| b <= self.cost) {
                continue;
            }
            self.best.insert(key, self.cost);
            self.open(w, ram, at);
            *steps = steps.saturating_sub(1);
            if *steps == 0 {
                return None;
            }
        }
        Some(None)
    }

    /// Adds the rooms that the ways out of a node lead to.
    fn open(&mut self, w: &World, ram: &[u8], at: usize) {
        let Node { room, x, y, .. } = self.nodes[at];
        let Some(f) = w.floor(room) else { return };
        let near = w.walked(room, &f, x, y);
        for way in w.ways_of(room) {
            let leg = if way.kind == Kind::Door {
                let events = |&&(a, b, _): &&(i32, i32, i32)| (a, b) == (room, way.to) || (b, a) == (room, way.to);
                let shut = EVENTS.iter().find(events).is_some_and(|e| !flag(ram, e.2));
                if shut || w.trees_shut(ram, room, way.to) {
                    continue;
                }
                let there = near.get(((way.y - INSET) * f.cols + way.x - INSET) as usize) == Some(&true);
                let locked = w.lock_of(room, way).is_some_and(|lock| !flag(ram, lock));
                Leg { room, way: *way, work: !there, locked, gate: w.gated(ram, room, way) }
            } else {
                let kinds = if way.kind == Kind::Fall { &[PIT] } else { LADDERS };
                let fits = |c: &u16| kinds.contains(&(i32::from(*c) & 63));
                let at = f.cells.iter().zip(&near[..]).position(|(c, &on)| on && fits(c));
                let work = at.is_none();
                // A ladder that hangs down into the room is in no list of floors: somewhere here is all that is known.
                let at = at.or_else(|| f.cells.iter().position(fits)).or_else(|| f.cells.iter().position(|c| c & WALL == 0));
                let at = at.map_or(-1, |at| at as i32);
                let (x, y) = (at % f.cols + INSET, at / f.cols + INSET);
                Leg { room, way: Way { x, y, tx: x, ty: y, ..*way }, work, locked: false, gate: false }
            };
            let price = |on: bool, much: usize| if on { much } else { 0 };
            let next = self.cost + 1 + price(leg.work, WORK) + price(leg.locked, LOCK) + price(leg.gate, GATE) + price(way.kind == Kind::Fall, 2);
            let node = Node { room: w.now(ram, way.to), x: leg.way.tx, y: leg.way.ty, from: Some((at, leg)) };
            if self.best.get(&node.key()).is_some_and(|&b| b <= next) {
                continue;
            }
            if self.lists.len() <= next {
                self.lists.resize(next + 1, Vec::new());
            }
            self.lists[next].push(self.nodes.len());
            self.nodes.push(node);
        }
    }
}

/// The rooms the story begins in, before the island: the game walks Nigel through them, by no doors.
pub const OPENING: &str = "Before the island";
/// The places of the island, in the order a room is looked up: the first and the last room of each run.
const AREAS: &[(&str, &[(i32, i32)])] = &[
    ("Under the Castle", &[(37, 50), (76, 76), (80, 82), (91, 91), (92, 92)]),
    ("Swamp Shrine", &[(0, 30)]),
    ("Mercator Castle", &[(31, 110)]),
    ("King Nole's Palace", &[(111, 138), (421, 421)]),
    ("King Nole's Cave", &[(144, 147), (149, 173)]),
    ("Waterfall Shrine", &[(174, 182)]),
    ("Thieves' Hideout", &[(183, 226)]),
    ("Verla Mines", &[(227, 269), (470, 470), (471, 471)]),
    ("Destel Well", &[(270, 290)]),
    ("Lake Shrine", &[(291, 354)]),
    ("King Nole's Labyrinth", &[(355, 423), (738, 738)]),
    ("Greenmaze", &[(560, 591)]),
    ("Mountain caves", &[(546, 555)]),
    ("Inside the big trees", &[(510, 513), (534, 539)]),
    (OPENING, &[(139, 143)]),
    ("Tibor", &[(533, 533), (808, 815)]),
    ("Helga's hut", &[(479, 479), (480, 480), (785, 802)]),
    // The towns' streets lie on the island itself; their houses are places of their own.
    ("The island", &[(148, 148), (424, 476), (478, 478), (481, 488), (490, 490), (492, 498), (500, 515), (518, 525), (528, 532), (540, 545), (556, 559)]),
    ("The island", &[(592, 592), (601, 601), (602, 602), (603, 603), (610, 610), (611, 611), (630, 645), (711, 711), (712, 712), (726, 726)]),
    ("Massan's houses", &[(593, 600)]),
    ("Gumi's houses", &[(604, 609)]),
    ("Ryuma's houses", &[(612, 629)]),
    ("Mercator's houses", &[(660, 710)]),
    ("Mercator crypt", &[(646, 659)]),
    ("Verla's houses", &[(713, 725)]),
    ("Destel's houses", &[(727, 736)]),
    ("Kazalt", &[(737, 737), (739, 749)]),
    ("Mir's Tower", &[(750, 784)]),
    ("Under Massan", &[(803, 807)]),
    ("Houses by the way", &[(477, 527)]),
];

pub fn area_of(room: i32) -> Option<&'static str> {
    AREAS.iter().find(|(_, runs)| runs.iter().any(|&(a, b)| (a..=b).contains(&room))).map(|a| a.0)
}
