// SPDX-License-Identifier: GPL-3.0-only
//! The automap: the world as the cartridge has it, of which only what the hero has seen is shown, and the sectors and rooms
//! that the game's own map givers revealed. In a dark cave he sees only his own square.

use crate::atlas::{self, town_of, Atlas, Sign, TOWNS, TOWNS_SEEN};
use crate::story::Place;
use crate::world::{letter, World, CAVE_ROOMS, LAND, NOWHERE, SECTOR, SECTORS};
use mdpages::explored::{Explored, Rect};
use shared::Bytes;
use std::rc::Rc;

/// RAM, with the names of the public disassembly (RAMPKORV/sword-of-vermilion-disassembly). $0F while playing.
const PROGRAM_STATE: i32 = 0xc400;
/// 1 to 6 in a town and its houses, $0F and $10 a fight, $13 the overworld, $1F a menu.
pub const STATE: i32 = 0xc412;
/// $FF on the overworld and in caves.
pub const FIRST_PERSON: i32 = 0xc540;
pub const IN_CAVE: i32 = 0xc551;
pub const CAVE_ROOM: i32 = 0xc556;
/// 0 dark, $FF Candle, 1 Lantern.
pub const LIGHT: i32 = 0xc560;
/// 0 north, 2 west, 4 south, 6 east.
const FACING: i32 = 0xc60c;
/// The square in the sector or room, x and y, then the sector.
const SPOT: [i32; 4] = [0xc662, 0xc664, 0xc666, 0xc668];
/// The same as it was when he entered the cave.
const SPOT_OUTSIDE: [i32; 4] = [0xc66a, 0xc66c, 0xc66e, 0xc670];
/// A byte for each sector, row after row.
const REVEALED: i32 = 0xc820;
/// The menu, 0 when none is open.
pub const MENU: i32 = 0xc416;

/// Numbers of the maps in the record of what was seen: the overworld, then the rooms, then the towns.
const OVERWORLD: i32 = 0;
const fn cave_map(room: i32) -> i32 {
    1 + room
}
const fn town_map(town: i32) -> i32 {
    1 + CAVE_ROOMS + town
}

/// Letters of squares, row after row: those of `world::letter`, in a town `.` street, `D` an entrance, `L` closed, `X` the
/// way out and `#` a wall. A space is not known.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Squares {
    pub width: usize,
    pub letters: Rc<Vec<u8>>,
}

impl Squares {
    fn new(width: i32, letters: impl Iterator<Item = u8>) -> Squares {
        Squares { width: width as usize, letters: Rc::new(letters.collect()) }
    }

    pub fn at(&self, x: i32, y: i32) -> u8 {
        self.letters.get(y as usize * self.width + x as usize).copied().unwrap_or(b' ')
    }
}

impl say::Say for Squares {
    fn say(&self, at: &str, out: &mut String) {
        let rows: Vec<_> = self.letters.chunks(self.width.max(1)).map(|row| String::from_utf8_lossy(row).into_owned()).collect();
        rows.say(at, out);
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hero {
    pub x: i32,
    pub y: i32,
    pub facing: &'static str,
}
say::fields!(Hero { x, y, facing });

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Spot {
    pub x: i32,
    pub y: i32,
}
say::fields!(Spot { x, y });

#[derive(Clone, Debug, PartialEq)]
pub struct MapView {
    pub on: bool,
    /// "overworld", "town" or "cave".
    pub place: &'static str,
    /// The town's name, "Indoors" or "Upstairs": a map in town steps.
    pub local: Option<&'static str>,
    pub room: Option<i32>,
    pub width: i32,
    pub height: i32,
    pub rows: Squares,
    pub hero: Option<Hero>,
    pub sector: Option<Spot>,
    /// Squares seen on this map.
    pub seen: usize,
    /// Sectors or rooms revealed by the game.
    pub revealed: i32,
    /// Once the player asked for them: ways out, stairs, locked doors and shut chests.
    pub signs: Option<Vec<Sign>>,
    pub towns: Option<Vec<Place>>,
    /// Where the story leads, once the player asked how.
    pub goal: Option<Place>,
}
say::fields!(MapView { on, place, local, room, width, height, rows, hero, sector, seen, revealed, signs, towns, goal });

impl Default for MapView {
    fn default() -> Self {
        MapView {
            on: false,
            place: "overworld",
            local: None,
            room: None,
            width: 0,
            height: 0,
            rows: Squares::default(),
            hero: None,
            sector: None,
            seen: 0,
            revealed: 0,
            signs: None,
            towns: None,
            goal: None,
        }
    }
}

/// What the player asked to be told; kept.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Guide {
    /// Where to look and what to bring, beside the goal.
    pub how: bool,
    /// Ways out, stairs, doors and chests on the maps.
    pub signs: bool,
    /// The names of towns he has not been to.
    pub towns: bool,
}
say::fields!(Guide { how, signs, towns });

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Town {
    pub x: i32,
    pub y: i32,
    pub name: &'static str,
    pub been: bool,
}
say::fields!(Town { x, y, name, been });

/// The whole land, for the page of the towns.
#[derive(Clone, Debug, PartialEq)]
pub struct LandView {
    pub squares: Squares,
    pub towns: Vec<Town>,
    pub hero: Option<Spot>,
    pub goal: Option<Place>,
}
say::fields!(LandView { towns, hero, goal });

pub fn is_playing(ram: &[u8]) -> bool {
    ram.u16(PROGRAM_STATE) == 0x0f
}

fn facing(ram: &[u8]) -> &'static str {
    ["north", "west", "south", "east"][(ram.u16(FACING) >> 1 & 3) as usize]
}

/// The square of the whole land that these words name.
fn spot(ram: &[u8], words: [i32; 4]) -> Option<Spot> {
    let [x, y, sx, sy] = words.map(|at| ram.u16(at));
    let is_there = x < SECTOR && y < SECTOR && sx < SECTORS[0] && sy < SECTORS[1];
    is_there.then_some(Spot { x: sx * SECTOR + x, y: sy * SECTOR + y })
}

/// A street, or a floor of a house. The game copies it into a buffer of 32 by 32 squares that wraps round ($160D0, $16138,
/// $161E8); this is the original.
struct Plan {
    id: i32,
    width: i32,
    height: i32,
    at: [i32; 2],
    name: &'static str,
    /// The steps that lie wholly in the picture.
    shown: Rect,
    /// Its number in the record of what was seen: houses are not kept, their layouts repeat.
    record: Option<i32>,
}

/// The squares of `Plan`, a word each, after its width and height.
const PLAN: i32 = 0x6380;
const PLAN_END: i32 = 0x9000;

impl Plan {
    fn read(ram: &[u8]) -> Option<Plan> {
        let state = ram.u16(STATE);
        if ram.u8(FIRST_PERSON) != 0 || ![2, 4, 6].contains(&state) {
            return None;
        }
        let id = ram.u16(0xc126);
        let [width, height] = [ram.u16(PLAN), ram.u16(PLAN + 2)];
        let [x, y] = [ram.u16(0xc606), ram.u16(0xc608)];
        let [left, top] = [ram.u16(0xc40e), ram.u16(0xc410)];
        let is_whole = [width, height, width * height] == [0xc110, 0xc112, 0xc118].map(|at| ram.u16(at))
            && PLAN + 4 + 2 * width * height <= PLAN_END
            && x < width
            && y < height
            && left + 320 <= width * 16
            && top + 224 <= height * 16;
        // A house is shown only if its whole floor fits the console's picture.
        let is_known = if state == 2 { id < 16 } else { (width, height) == (20, 14) };
        if !is_whole || !is_known {
            return None;
        }
        Some(Plan {
            id,
            width,
            height,
            at: [x, y],
            name: match state {
                2 => TOWNS[town_of(id)].0,
                4 => "Indoors",
                _ => "Upstairs",
            },
            shown: Rect { x0: (left + 15) / 16, y0: (top + 15) / 16, x1: (left + 320) / 16 - 1, y1: (top + 224) / 16 - 1 },
            record: (state == 2).then_some(town_map(id)),
        })
    }

    fn view(&self, ram: &[u8], seen: &Explored, guide: Guide) -> MapView {
        let cells = self.record.and_then(|n| seen.map(n));
        let is_seen = |n: i32| self.record.is_none() || cells.is_some_and(|c| c.has(n % self.width, n / self.width));
        // The game's own test of a step ($39C0) looks at the high four bits.
        let street = |n: i32| match ram.u8(PLAN + 4 + 2 * n) >> 4 {
            0 | 3 | 14 => b'.',
            2 => b'D',
            9 => b'L',
            15 => b'X',
            _ => b'#',
        };
        let count = self.width * self.height;
        let [x, y] = self.at;
        MapView {
            on: true,
            place: "town",
            local: Some(self.name),
            width: self.width,
            height: self.height,
            rows: Squares::new(self.width, (0..count).map(|n| if is_seen(n) { street(n) } else { b' ' })),
            hero: Some(Hero { x, y, facing: facing(ram) }),
            seen: self.record.map_or(count as usize, |n| seen_on(seen, n)),
            signs: (guide.signs && self.record.is_some()).then(|| atlas::town_signs(ram, self.id)),
            ..MapView::default()
        }
    }
}

fn seen_on(seen: &Explored, map: i32) -> usize {
    seen.map(map).map_or(0, |cells| cells.seen.iter().filter(|&&s| s).count())
}

/// Marks what the hero sees now; true when some of it is new.
pub fn mark_seen(ram: &[u8], seen: &mut Explored) -> bool {
    if !is_playing(ram) {
        return false;
    }
    if ram.u8(FIRST_PERSON) != 0xff {
        let Some(plan) = Plan::read(ram).filter(|_| ram.u16(MENU) == 0) else { return false };
        let Some(record) = plan.record else { return false };
        return seen.mark(record, plan.width as usize, plan.height as usize, plan.shown);
    }
    let round = |Spot { x, y }, r| Rect { x0: x - r, y0: y - r, x1: x + r, y1: y + r };
    let [x, y] = [ram.u16(SPOT[0]), ram.u16(SPOT[1])];
    if x >= SECTOR || y >= SECTOR {
        return false;
    }
    if ram.u8(IN_CAVE) != 0 {
        let room = ram.u16(CAVE_ROOM);
        let sight = i32::from(ram.u8(LIGHT) != 0);
        return room < CAVE_ROOMS && seen.mark(cave_map(room), SECTOR as usize, SECTOR as usize, round(Spot { x, y }, sight));
    }
    spot(ram, SPOT).is_some_and(|at| seen.mark(OVERWORLD, LAND[0] as usize, LAND[1] as usize, round(at, 1)))
}

/// The land as far as it is known, made again only when more of it is.
#[derive(Default)]
pub struct Land {
    squares: Squares,
    seen: usize,
    revealed: Vec<bool>,
}

impl Land {
    pub fn read(&mut self, ram: &[u8], world: &World, explored: &Explored) -> &Squares {
        let revealed: Vec<bool> = (0..SECTORS[0] * SECTORS[1]).map(|n| ram.u8(REVEALED + n) != 0).collect();
        let seen = seen_on(explored, OVERWORLD);
        if (seen, &revealed) != (self.seen, &self.revealed) {
            let cells = explored.map(OVERWORLD);
            let squares = world.overworld.iter().zip(0..).map(|(&square, n)| {
                let (x, y) = (n % LAND[0], n / LAND[0]);
                let is_open = revealed[(y / SECTOR * SECTORS[0] + x / SECTOR) as usize] || cells.is_some_and(|c| c.has(x, y));
                if square != NOWHERE && is_open { letter(square) } else { b' ' }
            });
            self.squares = Squares::new(LAND[0], squares);
            (self.seen, self.revealed) = (seen, revealed);
        }
        &self.squares
    }

    /// The towns that may be named: `all`, or those he has been to or whose gate he has seen.
    fn towns<'a>(&'a self, ram: &'a [u8], all: bool) -> impl Iterator<Item = Town> + 'a {
        let towns = TOWNS.into_iter().zip(TOWNS_SEEN..).map(|((name, [x, y]), at)| Town { x, y, name, been: ram.u8(at) != 0 });
        towns.filter(move |t| all || t.been || self.squares.at(t.x, t.y) != b' ')
    }

    /// Call `read` first.
    pub fn view(&self, ram: &[u8], guide: Guide, goal: Option<Place>) -> LandView {
        LandView {
            squares: self.squares.clone(),
            towns: self.towns(ram, guide.towns).collect(),
            hero: spot(ram, if ram.u8(IN_CAVE) != 0 { SPOT_OUTSIDE } else { SPOT }),
            goal: goal.filter(|_| guide.how),
        }
    }
}

impl MapView {
    pub fn read(ram: &[u8], world: &World, atlas: &Atlas, seen: &Explored, land: &mut Land, guide: Guide, goal: Option<Place>) -> MapView {
        if !is_playing(ram) {
            return MapView::default();
        }
        if let Some(plan) = Plan::read(ram) {
            return plan.view(ram, seen, guide);
        }
        let state = ram.u16(STATE);
        if [1, 3, 5, 0x1f].contains(&state) {
            return MapView::default();
        }
        if ram.u8(IN_CAVE) != 0 {
            let room = ram.u16(CAVE_ROOM);
            let Some(squares) = world.caves.get(room as usize).and_then(|room| room.as_ref()) else { return MapView::default() };
            let is_open = ram.u8(atlas::CAVE_OPEN + room) != 0;
            let cells = seen.map(cave_map(room));
            let is_seen = |n: i32| is_open || cells.is_some_and(|c| c.has(n % SECTOR, n / SECTOR));
            // The cave flag alone does not establish a live first-person position.
            let [x, y] = [ram.u16(SPOT[0]), ram.u16(SPOT[1])];
            let exploring = state == 0x16 && ram.u8(FIRST_PERSON) == 0xff
                && x < SECTOR && y < SECTOR && matches!(ram.u16(FACING), 0 | 2 | 4 | 6);
            return MapView {
                on: true,
                place: "cave",
                room: Some(room),
                width: SECTOR,
                height: SECTOR,
                rows: Squares::new(SECTOR, squares.iter().zip(0..).map(|(&s, n)| if is_seen(n) { letter(s) } else { b' ' })),
                hero: exploring.then(|| Hero { x, y, facing: facing(ram) }),
                seen: seen_on(seen, cave_map(room)),
                revealed: is_open.into(),
                signs: guide.signs.then(|| atlas.cave_signs(ram, squares, room)),
                ..MapView::default()
            };
        }
        let rows = land.read(ram, world, seen).clone();
        let hero = spot(ram, SPOT);
        let in_town = ram.u8(FIRST_PERSON) != 0xff && (1..=6).contains(&state);
        MapView {
            on: true,
            place: if in_town { "town" } else { "overworld" },
            width: LAND[0],
            height: LAND[1],
            rows,
            hero: hero.map(|Spot { x, y }| Hero { x, y, facing: facing(ram) }),
            sector: hero.map(|Spot { x, y }| Spot { x: x / SECTOR, y: y / SECTOR }),
            seen: land.seen,
            revealed: land.revealed.iter().filter(|&&open| open).count() as i32,
            towns: Some(land.towns(ram, guide.towns).map(|t| Place { x: t.x, y: t.y, name: t.name }).collect()),
            signs: guide.signs.then(|| atlas.road_signs(ram, hero.map(|at| [at.x, at.y]))),
            goal: goal.filter(|_| guide.how),
            ..MapView::default()
        }
    }
}
