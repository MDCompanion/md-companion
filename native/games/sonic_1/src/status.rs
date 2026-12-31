// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show: the figures of an act, and its ground.

use crate::act::{self, ActMap, Boss, Hunt, Stage};
use crate::level::{chunk, is_act, CAMERA, LAYOUT, RINGS, ZONE};
use shared::{Bytes, View};
use std::collections::BTreeMap;

const LIVES: i32 = 0xfe12;
const AIR: i32 = 0xfe14;
const MINUTES: i32 = 0xfe23;
const SECONDS: i32 = 0xfe24;
/// A tenth of what the game shows.
const SCORE: i32 = 0xfe26;
/// Sonic's record, and the one after it, which is the status display during an act.
const SONIC: i32 = 0xd000;
const DISPLAY: i32 = 0xd040;
const DISPLAY_ID: i32 = 0x21;
/// In the byte at +$22 of his record.
const UNDER_WATER: i32 = 0x40;

static ZONES: [&str; 6] = ["Green Hill", "Labyrinth", "Marble", "Star Light", "Spring Yard", "Scrap Brain"];

pub struct Ground {
    /// 8 rows of 64 chunk numbers.
    pub layout: Vec<u8>,
    /// Of each chunk 16 rows of blocks: a bit for each block that can be stood on, the lowest the first from the left.
    pub chunks: BTreeMap<u8, Vec<u16>>,
    /// In chunks.
    pub width: usize,
    pub height: usize,
}
say::fields!(Ground { layout, chunks, width, height });

pub struct ActView {
    pub name: String,
    pub lives: i32,
    pub rings: i32,
    pub score: u32,
    pub time: String,
    /// Seconds, while Sonic is under water.
    pub air: Option<i32>,
    pub x: i32,
    pub y: i32,
    pub camera_x: i32,
    pub camera_y: i32,
    pub terrain: Ground,
}
say::fields!(ActView { name, lives, rings, score, time, air, x, y, camera_x, camera_y, terrain });

#[derive(Default)]
pub struct Views {
    /// None outside an act.
    pub act: Option<ActView>,
    /// What lies in the act and what its rings are for; none either for a cartridge whose tables are not known.
    pub map: Option<ActMap>,
    pub hunt: Option<Hunt>,
    pub stage: Option<Stage>,
    pub boss: Option<Boss>,
}
say::fields!(Views { act, map, hunt, stage, boss });

fn act_name(zone: i32, act: i32) -> Option<String> {
    match (zone, act) {
        (1, 3) => Some("Scrap Brain 3".into()),
        (5, 2) => Some("Final Zone".into()),
        (_, 0..=2) => ZONES.get(zone as usize).map(|name| format!("{name} {}", act + 1)),
        _ => None,
    }
}

fn ground(ram: &[u8]) -> Ground {
    let mut ground = Ground { layout: Vec::with_capacity(512), chunks: BTreeMap::new(), width: 0, height: 0 };
    for (y, x) in (0..8).flat_map(|y| (0..64).map(move |x| (y, x))) {
        let number = ram[LAYOUT as usize + y * 0x80 + x];
        ground.layout.push(number);
        if number == 0 {
            continue;
        }
        (ground.width, ground.height) = (ground.width.max(x + 1), y + 1);
        ground.chunks.entry(number).or_insert_with(|| {
            let block = |row: i32, column: i32| ram.u16(chunk(number.into()) + row * 32 + column * 2);
            (0..16).map(|row| (0..16).map(|x| ((block(row, x) >> 13 & 1) as u16) << x).sum()).collect()
        });
    }
    ground
}

pub struct Reader;

impl View for Reader {
    type Seen = Views;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Views {
        let playing = is_act(ram) && ram.u8(SONIC) == 1 && ram.u8(DISPLAY) == DISPLAY_ID;
        let act = act_name(ram.u8(ZONE), ram.u8(ZONE + 1)).filter(|_| playing).map(|name| ActView {
            name,
            lives: ram.u8(LIVES),
            rings: ram.u16(RINGS),
            score: ram.u32(SCORE).wrapping_mul(10),
            time: format!("{}:{:02}", ram.u8(MINUTES), ram.u8(SECONDS)),
            air: (ram.u8(SONIC + 0x22) & UNDER_WATER != 0).then(|| ram.u16(AIR)),
            x: ram.u16(SONIC + 8),
            // The levels are 2048 pixels high and wrap round.
            y: ram.u16(SONIC + 0x0c) & 2047,
            camera_x: ram.u16(CAMERA[0]),
            camera_y: ram.u16(CAMERA[1]) & 2047,
            terrain: ground(ram),
        });
        let (map, hunt) = act.is_some().then_some(rom).filter(|rom| act::has_tables(rom)).map(|rom| act::read(rom, ram)).unzip();
        Views { map, hunt, stage: act::special_stage(ram), boss: act::boss(ram).filter(|_| act.is_some()), act }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_acts_that_stand_elsewhere_in_memory() {
        let names = [(0, 2), (1, 3), (5, 2), (5, 0), (0, 3), (6, 0)].map(|(zone, act)| act_name(zone, act));
        let is = |name: &str| Some(name.to_string());
        assert_eq!(names, [is("Green Hill 3"), is("Scrap Brain 3"), is("Final Zone"), is("Scrap Brain 1"), None, None]);
    }
}
