// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show, read from work RAM.
//!
//! The mission map is two byte maps of 100 by 64 blocks of 32 pixels (the buildings at $FF5C5C, the ground at $FF755C).
//! A square is a building where the buildings map holds a block, open ground where the ground block covers at least 1 in
//! 50 of the map, or other ground. What can be shot down is in the game's own table ($FF49EA, 12 bytes a record, their
//! number at $FF409E): +0 the block it stands on, 0 once destroyed; +2 and +4 its foot; +8 what it leaves behind; +$A
//! its kind. A kind of $10 or more calls a routine of the mission's own when destroyed (the tables at $AA28): those that
//! do something count down an objective.
//!
//! The player's mech is the record at $FFD264: +$1C0 its lasting damage, +$1DA its heat, +$1CA the most it can take.
//! The game's Status page shows ((damage + heat) >> 2) * 100 / most as damage. Only heat falls by itself.

use crate::missions::{Mission, MISSIONS};
use crate::objects::{self, Kind, PLAYER_PIECES};
use crate::wideview::{BUILDINGS, CAMERA_X, CAMERA_Y, GROUND, MAP_COLUMNS, MAP_ROWS};
use shared::Bytes;

const MECH: i32 = PLAYER_PIECES;
/// The player's facing, 0 (up) to 7, clockwise.
const FACING: i32 = 0xd377;
const MISSION: i32 = 0xcb36;
/// The countdown's seconds, $FFFF while there is none.
const COUNTDOWN: i32 = 0xcafe;
const STRUCTURE_COUNT: i32 = 0x409e;
const STRUCTURES: i32 = 0x49ea;
/// Alshain's mission number, how many structure records it has, and the kinds of its four generators.
const ALSHAIN: i32 = 1;
const ALSHAIN_STRUCTURES: i32 = 63;
const ALSHAIN_GENERATORS: [i32; 4] = [0x18, 0x19, 0x1a, 0x1b];
/// The long pointing at the mission's block table, and what it holds from Alshain's start on.
const BLOCK_TABLE: i32 = 0x0030;
const ALSHAIN_BLOCKS: u32 = 0x0758f8;
/// The gate on Alshain: its records are cleared when it is opened, not destroyed.
const GATE: i32 = 0x17;
/// Kinds the game does not count as buildings: the gate and others.
const NOT_BUILDINGS: [i32; 3] = [0x17, 0x1e, 0x1f];
/// For each mission, the kinds $10 to $1F whose routine does something, bit (kind - $10).
const TARGET_KINDS: [i32; 5] = [0x1f7f, 0x1f7e, 0x1f7e, 0x1f7e, 0x1f72];
/// For each mission, the objective (its line, from 1) a target of each kind serves.
const OBJECTIVE_OF_KIND: [&[(i32, i32)]; 5] = [
    &[(0x10, 3), (0x11, 1), (0x12, 2), (0x1c, 3)],
    &[(0x11, 1), (0x12, 3), (0x13, 2), (0x14, 6), (0x16, 4), (0x18, 5), (0x19, 5), (0x1a, 5), (0x1b, 5)],
    &[(0x14, 3)],
    &[(0x14, 3), (0x15, 2), (0x16, 1)],
    &[(0x16, 1)],
];
/// For each mission, what a structure leaves behind that an objective needs: the bomb parts and the gene canisters.
const OBJECTIVE_OF_LEFT: [&[(i32, i32)]; 5] = [&[], &[], &[(0, 1), (1, 1), (2, 1)], &[], &[(4, 2)]];
pub(crate) const WEAPONS: [&str; 9] =
    ["Machine gun", "Autocannon", "Inferno SRM", "Large laser", "Thunder mine", "PPC", "LRM", "Arrow VI", "Gauss rifle"];

#[derive(Clone, Copy, PartialEq)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}
say::fields!(Point { x, y });

#[derive(Clone, Copy, PartialEq)]
pub struct Block {
    pub x: i32,
    pub y: i32,
}
say::fields!(Block { x, y });

/// An enemy, wreck, aircraft or pick-up, in blocks.
#[derive(Clone, PartialEq)]
pub struct Mark {
    pub x: f64,
    pub y: f64,
    pub kind: &'static str,
}
say::fields!(Mark { x, y, kind });

/// A structure still standing, in blocks: "building", "target" or "other".
#[derive(Clone, PartialEq)]
pub struct Structure {
    pub x: f64,
    pub y: f64,
    pub kind: &'static str,
    /// The line of the Missions page it serves, and whether that is the objective now.
    pub objective: Option<i32>,
    pub now: Option<bool>,
}
say::fields!(Structure { x, y, kind, objective, now });

#[derive(Clone, Default, PartialEq)]
pub struct Map {
    pub on: bool,
    pub width: i32,
    pub height: i32,
    /// One digit a block, row by row: 0 nothing, 1 open ground, 2 other ground, 3 building.
    pub squares: String,
    /// The block at the middle of the console's picture.
    pub at: Option<Block>,
    pub mech: Option<Point>,
    pub facing: i32,
    pub marks: Vec<Mark>,
    pub structures: Vec<Structure>,
    pub down: i32,
    /// Where the destroyed ones stood.
    pub fallen: Vec<Point>,
}
say::fields!(Map { on, width, height, squares, at, mech, facing, marks, structures, down, fallen });

#[derive(Clone, PartialEq)]
pub struct Weapon {
    pub button: &'static str,
    pub name: &'static str,
    pub rounds: i32,
}
say::fields!(Weapon { button, name, rounds });

#[derive(Clone, Default, PartialEq)]
pub struct Mech {
    pub on: bool,
    /// The mission in the order played, and its planet.
    pub mission: i32,
    pub planet: &'static str,
    pub lives: i32,
    /// 0 to 100, as the game's Status page has it; the mech is lost at 100.
    pub damage: i32,
    /// The part of the damage that is heat.
    pub heat: i32,
    pub weapons: Vec<Weapon>,
    pub mechs: i32,
    pub enemies: i32,
    pub buildings: i32,
    /// Hits as a share of shots, or -1 before the first shot.
    pub hit_ratio: i32,
}
say::fields!(Mech { on, mission, planet, lives, damage, heat, weapons, mechs, enemies, buildings, hit_ratio });

#[derive(Clone, PartialEq)]
pub struct Objective {
    pub text: &'static str,
    pub done: bool,
    /// The one the game's Mission page shows now.
    pub now: bool,
    pub count: Option<String>,
}
say::fields!(Objective { text, done, now, count });

#[derive(Clone, Default, PartialEq)]
pub struct Missions {
    pub on: bool,
    pub mission: i32,
    pub planet: &'static str,
    pub objectives: Vec<Objective>,
}
say::fields!(Missions { on, mission, planet, objectives });

#[derive(PartialEq)]
pub struct Views {
    pub map: Map,
    pub mech: Mech,
    pub missions: Missions,
}
say::fields!(Views { map, mech, missions });

impl Views {
    pub fn read(ram: &[u8]) -> Views {
        let map = map(ram);
        let mission = MISSIONS.get(ram.u16(MISSION) as usize).filter(|_| map.on);
        let mech = mission.map_or_else(|| Mech { hit_ratio: -1, ..Mech::default() }, |m| mech(ram, m));
        let missions = mission.map_or_else(Missions::default, |m| missions(ram, m));
        Views { map, mech, missions }
    }
}

fn missions(ram: &[u8], mission: &Mission) -> Missions {
    let mut current = false;
    let objectives = mission.steps.iter().map(|step| {
        let parts = step.flags.iter().filter(|&&flag| ram.u8(flag) != 0).count();
        let done = !step.flags.is_empty() && parts == step.flags.len();
        let now = !done && !current;
        current |= now;
        let clock = ram.u16(COUNTDOWN);
        let count = if step.timed && now && clock != 0xffff {
            Some(format!("{clock} s left"))
        } else if let Some((left, of)) = step.left {
            let gone = if done { of } else { (of - ram.u16(left)).clamp(0, of) };
            Some(format!("{gone} of {of}"))
        } else {
            (step.flags.len() > 1).then(|| format!("{parts} of {}", step.flags.len()))
        };
        Objective { text: step.text, done, now, count }
    });
    Missions { on: true, mission: mission.order, planet: mission.planet, objectives: objectives.collect() }
}

fn mech(ram: &[u8], mission: &Mission) -> Mech {
    let most = ram.u16(MECH + 0x1ca);
    let heat = ram.u16(MECH + 0x1da);
    let share = |part: i32| if most != 0 { (part * 100 / most).min(100) } else { 0 };
    let shots = ram.u16(MECH + 0x160);
    let hits = ram.u16(MECH + 0x162).min(shots);
    let weapons = ["A", "B", "C"].into_iter().zip(0..).map(|(button, i)| Weapon {
        button,
        name: WEAPONS.get(ram.u16(0xd44e + i * 2) as usize).copied().unwrap_or("Lost"),
        rounds: ram.u16(0xd45a + i * 2),
    });
    Mech {
        on: true,
        mission: mission.order,
        planet: mission.planet,
        lives: ram.u16(0xcac6),
        damage: share((ram.u16(MECH + 0x1c0) + heat) >> 2),
        heat: share(heat >> 2),
        weapons: weapons.collect(),
        mechs: ram.u16(0xca7e),
        enemies: ram.u16(0xca7c),
        buildings: ram.u16(0xca80),
        hit_ratio: if shots != 0 { hits * 100 / shots } else { -1 },
    }
}

/// A place in world pixels as blocks, to one place after the point.
fn blocks(pixels: i32) -> f64 {
    (f64::from(pixels) / 32.0 * 10.0 + 0.5).floor() / 10.0
}

fn on_map(x: i32, y: i32) -> bool {
    (0..MAP_COLUMNS * 32).contains(&x) && (0..MAP_ROWS * 32).contains(&y)
}

fn squares(ram: &[u8]) -> String {
    let cells = 0..MAP_COLUMNS * MAP_ROWS;
    let mut count = [0; 256];
    for i in cells.clone() {
        count[ram.u8(GROUND + i) as usize] += 1;
    }
    let open = MAP_COLUMNS * MAP_ROWS / 50;
    cells
        .map(|i| match ram.u8(GROUND + i) {
            _ if ram.u8(BUILDINGS + i) != 0 => '3',
            0 => '0',
            ground if count[ground as usize] >= open => '1',
            _ => '2',
        })
        .collect()
}

/// Off unless the camera is on the map, there is ground there and the mission's table has a building or target, standing
/// or destroyed. Every mission has some from its start; the opening scenes have other bytes where the maps lie, and none.
/// The maps and the table keep their bytes after a mission.
fn map(ram: &[u8]) -> Map {
    let (camera_x, camera_y) = (ram.u16(CAMERA_X), ram.u16(CAMERA_Y));
    let at = Block { x: (camera_x + 160) >> 5, y: (camera_y + 112) >> 5 };
    if at.x >= MAP_COLUMNS || at.y >= MAP_ROWS || ram.u8(GROUND + at.y * MAP_COLUMNS + at.x) == 0 {
        return Map::default();
    }
    let (structures, fallen) = structures(ram);
    if left_over(ram) || fallen.is_empty() && structures.iter().all(|s| s.kind == "other") {
        return Map::default();
    }
    let solid = objects::solid(ram);
    let player = solid.iter().find(|o| o.player);
    let mech_x = player.map(|o| o.x).filter(|x| (0..MAP_COLUMNS * 32).contains(x)).unwrap_or(camera_x + 160);
    let mech_y = player.map(|o| o.y).filter(|y| (0..MAP_ROWS * 32).contains(y)).unwrap_or(camera_y + 112);
    let pickups = objects::pool(ram).filter(|o| o.kind == Kind::Pickup);
    let marks = solid
        .into_iter()
        .chain(objects::aircraft(ram))
        .chain(pickups)
        .filter(|o| !o.player && on_map(o.x, o.y))
        .map(|o| {
            let kind = match o.kind {
                Kind::Pickup => "pickup",
                Kind::Aircraft => "aircraft",
                _ if o.destroyed => "wreck",
                _ => "enemy",
            };
            Mark { x: blocks(o.x), y: blocks(o.y), kind }
        });
    Map {
        on: true,
        width: MAP_COLUMNS,
        height: MAP_ROWS,
        squares: squares(ram),
        at: Some(at),
        mech: Some(Point { x: blocks(mech_x), y: blocks(mech_y) }),
        facing: ram.u8(FACING) & 7,
        marks: marks.collect(),
        structures,
        down: fallen.len() as i32,
        fallen,
    }
}

/// The table is another mission's, left behind: after a mission the game's opening sets the mission number back to
/// Alshain and leaves the table. Alshain's own has 63 records, four of them its generators, which keep their kind when
/// destroyed. With Alshain's number it is left over when both the count and the generators are missing, or when the
/// block table is another mission's and the count or the generators are missing. So a mission in play never loses its
/// map, even if one of these values were wrong.
fn left_over(ram: &[u8]) -> bool {
    let number = ram.u16(STRUCTURE_COUNT);
    let count = number == ALSHAIN_STRUCTURES;
    let generator = (0..number.min(200)).any(|i| ALSHAIN_GENERATORS.contains(&ram.u16(STRUCTURES + i * 12 + 10)));
    let blocks = ram.u32(BLOCK_TABLE);
    let others = blocks != 0 && blocks != ALSHAIN_BLOCKS;
    ram.u16(MISSION) == ALSHAIN && (!count && !generator || others && !(count && generator))
}

/// The structures standing, and where the destroyed ones stood.
fn structures(ram: &[u8]) -> (Vec<Structure>, Vec<Point>) {
    let (mut standing, mut fallen) = (Vec::new(), Vec::new());
    let number = ram.u16(STRUCTURE_COUNT);
    // Room for 200 records lies before the buildings map; a mission uses about 65.
    if number > 200 {
        return (standing, fallen);
    }
    let mission = ram.u16(MISSION) as usize;
    let now = MISSIONS.get(mission).and_then(|m| missions(ram, m).objectives.iter().position(|o| o.now));
    for at in (0..number).map(|i| STRUCTURES + i * 12) {
        let (x, y) = (ram.u16(at + 2), ram.u16(at + 4));
        if !on_map(x, y) {
            continue;
        }
        // Raised half a block, to the middle of its picture.
        let place = Point { x: blocks(x), y: blocks((y - 16).max(0)) };
        let kind = ram.u16(at + 10);
        if ram.u16(at) == 0 {
            if kind != GATE {
                fallen.push(place);
            }
            continue;
        }
        let target = (0x10..=0x1f).contains(&kind) && TARGET_KINDS.get(mission).is_some_and(|mask| mask >> (kind - 0x10) & 1 != 0);
        let find = |table: &[&[(i32, i32)]; 5], key| table.get(mission).and_then(|t| t.iter().find(|e| e.0 == key)).map(|e| e.1);
        let objective = find(&OBJECTIVE_OF_KIND, kind).filter(|_| target).or_else(|| find(&OBJECTIVE_OF_LEFT, ram.u16(at + 8)));
        let kind = if target || objective.is_some() {
            "target"
        } else if NOT_BUILDINGS.contains(&kind) {
            "other"
        } else {
            "building"
        };
        let now = objective.filter(|&o| now == Some(o as usize - 1)).map(|_| true);
        standing.push(Structure { x: place.x, y: place.y, kind, objective, now });
    }
    (standing, fallen)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn put(ram: &mut [u8], at: i32, word: u16) {
        let at = at as usize;
        ram[at..at + 2].copy_from_slice(&word.to_be_bytes());
    }

    fn on(ram: &[u8]) -> [bool; 3] {
        let views = Views::read(ram);
        [views.map.on, views.mech.on, views.missions.on]
    }

    #[test]
    fn a_mission_is_on_only_with_its_structures() {
        // The opening scenes: other bytes where the maps lie, the camera in the corner, the first mission's number.
        let mut ram = vec![0u8; 0x10000];
        ram[BUILDINGS as usize..(GROUND + MAP_COLUMNS * MAP_ROWS) as usize].fill(7);
        put(&mut ram, MISSION, 1);
        for number in [0, 201, 0xffff] {
            put(&mut ram, STRUCTURE_COUNT, number);
            assert_eq!(on(&ram), [false; 3], "{number} records");
        }
        // Comstar with one building, standing and then destroyed.
        put(&mut ram, MISSION, 4);
        table(&mut ram, &[(0x05, 1)]);
        assert_eq!(on(&ram), [true; 3]);
        put(&mut ram, STRUCTURES, 0);
        assert_eq!(on(&ram), [true; 3]);
        assert_eq!(Views::read(&ram).map.down, 1);
    }

    /// A structure table with this many standing records of each kind.
    fn table(ram: &mut [u8], kinds: &[(u16, i32)]) {
        let mut number = 0;
        for &(kind, many) in kinds {
            for _ in 0..many {
                for (i, word) in (0..).zip([420, 672, 144, 280, 0xffff, kind]) {
                    put(ram, STRUCTURES + number * 12 + i * 2, word);
                }
                number += 1;
            }
        }
        put(ram, STRUCTURE_COUNT, number as u16);
    }

    #[test]
    fn the_last_mission_does_not_stay_on_the_panels() {
        let ground = GROUND as usize..(GROUND + MAP_COLUMNS * MAP_ROWS) as usize;
        let mut ram = vec![0u8; 0x10000];
        ram[ground.clone()].fill(7);
        // Comstar in play, then the opening after it: Alshain's number first, other ground later.
        put(&mut ram, MISSION, 4);
        table(&mut ram, &[(0x16, 2), (0x12, 10), (0x13, 21), (0x1f, 32)]);
        assert_eq!(on(&ram), [true; 3]);
        put(&mut ram, MISSION, 1);
        assert_eq!(on(&ram), [false; 3]);
        ram[ground].fill(9);
        assert_eq!(on(&ram), [false; 3]);
        // Alshain in play, whole and with everything destroyed.
        table(&mut ram, &[(0x18, 1), (0x19, 1), (0x1a, 1), (0x1b, 1), (0x17, 4), (0x13, 55)]);
        assert_eq!(on(&ram), [true; 3]);
        for i in 0..63 {
            put(&mut ram, STRUCTURES + i * 12, 0);
        }
        assert_eq!(on(&ram), [true; 3]);
        // The number of records or a generator alone is enough for the map to stay.
        table(&mut ram, &[(0x13, 63)]);
        assert_eq!(on(&ram), [true; 3]);
        table(&mut ram, &[(0x13, 1), (0x18, 1)]);
        assert_eq!(on(&ram), [true; 3]);
        // With another mission's block table (Comstar's), one of the two is not enough.
        let block = BLOCK_TABLE as usize..BLOCK_TABLE as usize + 4;
        ram[block].copy_from_slice(&0x08478cu32.to_be_bytes());
        table(&mut ram, &[(0x13, 63)]);
        assert_eq!(on(&ram), [false; 3]);
        table(&mut ram, &[(0x13, 1), (0x18, 1)]);
        assert_eq!(on(&ram), [false; 3]);
        table(&mut ram, &[(0x18, 1), (0x19, 1), (0x1a, 1), (0x1b, 1), (0x17, 4), (0x13, 55)]);
        assert_eq!(on(&ram), [true; 3]);
    }
}
