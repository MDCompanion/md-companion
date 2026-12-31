// SPDX-License-Identifier: GPL-3.0-only
//! A scene's ground and what stands in it. A round has two or three sections, a section up to eight parts, and each part is
//! a scene with a map of its own. The game unpacks the whole map into work RAM: blocks of 16 pixels, one byte each, in
//! lines of 32, a line being a column in a scene that goes sideways and a row in one that goes up or down. A block is four
//! of the chip's entries in the cartridge. The routines that draw ahead of the camera ($2A6C and $2AD6) read the same, so
//! the whole scene is known from its first picture on.

use shared::Bytes;

pub const ROUND: i32 = 0x37a6;
const SECTION: i32 = 0x37a8;
const PART: i32 = 0x37aa;
/// The scene's camera, across and down.
pub const CAMERA_X: i32 = 0xe000;
pub const CAMERA_Y: i32 = 0xe004;
/// The picture shakes by this many lines.
pub const SHAKE: i32 = 0x16c4;
const MAP: i32 = 0x177c;
const BLOCKS: i32 = 0x16bc;
/// Bit 0 of the second byte: the scene scrolls up and down.
const MODE: i32 = 0x147;
/// The furthest the camera goes to the right.
pub const LAST_X: i32 = 0x14a;
/// The furthest up and down it goes.
const HIGHEST_Y: i32 = 0x14c;
/// The routine that runs the game now, and its step.
const ROUTINE: i32 = 0x2a;
const STEP: i32 = 0x32;
/// The routine that was running, while another takes its place for a moment.
const UNDER: i32 = 0x2e;
/// Play, and the steps of it from the moment the scene stands behind a black screen to the moment it is black again.
const PLAY: u32 = 0xaeda;
const PLAYING: (i32, i32) = (0x14, 0x24);
/// The title's demos.
const DEMO: u32 = 0x7c90;
const SHOWING: (i32, i32) = (8, 0x10);
/// The pause, and the ninjitsu, which stop the rest of the scene.
const OVER: [u32; 3] = [0xb4d2, 0x229d8, 0x22a96];
const LOADING: u32 = 0x115c0;
const LINE: i32 = 32;
const LINES: i32 = 256;

/// The code all addresses here were read from: nothing is asked of a cartridge without it.
const CODE: [(i32, u32); 7] = [
    (0x14ca, 0x34106afa),
    (0x14e6, 0x66e03028),
    (0x2a6c, 0x30280010),
    (0x2b72, 0x4df90080),
    (0x12718, 0x48e7fffe),
    (0x126d2, 0x48e7ff7e),
    (0x26fd4, 0x3038e000),
];

pub fn same_code(rom: &[u8]) -> bool {
    rom.len() >= 0x100000 && CODE.iter().all(|&(at, code)| rom.u32(at) == code)
}

/// The title's demo is on the screen: nobody is playing. It may be paused, in a ninjitsu or loading.
pub fn demo(ram: &[u8]) -> bool {
    let routine = ram.u32(ROUTINE);
    let under = if OVER.contains(&routine) || routine == LOADING { ram.u32(UNDER) } else { routine };
    under == DEMO
}

/// The scene as one number: (round - 1) * 64 + (section - 1) * 8 + part, both counted from 1. None on the title, a card
/// and in the story.
pub fn scene(ram: &[u8]) -> Option<i32> {
    let routine = ram.u32(ROUTINE);
    let over = OVER.contains(&routine);
    let under = if over { ram.u32(UNDER) } else { routine };
    let (first, last) = match under {
        PLAY => PLAYING,
        DEMO => SHOWING,
        _ => return None,
    };
    if !over && !(first..=last).contains(&ram.u16(STEP)) {
        return None;
    }
    let (round, section, part) = (ram.u8(ROUND), ram.u8(SECTION), ram.u8(PART));
    (round <= 6 && section <= 2 && part <= 7).then_some(round * 64 + section * 8 + part)
}

const fn scene_of(round: i32, section: i32, part: i32) -> i32 {
    (round - 1) * 64 + (section - 1) * 8 + part
}

/// On the horse and on the board the ground has no map: both planes go round and round.
pub fn loops(scene: i32) -> bool {
    [scene_of(2, 1, 0), scene_of(4, 1, 0), scene_of(4, 3, 0)].contains(&scene)
}

/// Two guardians fill the console's picture from edge to edge.
pub fn filled(scene: i32) -> bool {
    scene == scene_of(3, 3, 0) || scene == scene_of(7, 3, 0)
}

/// A guardian's room. Its lists of enemies and crates are left over from the section before.
pub fn guarded(scene: i32) -> bool {
    (scene >> 3) & 7 == 2
}

fn upright(ram: &[u8]) -> bool {
    ram.u8(MODE) & 1 == 1
}

/// The chip's entry for a cell of the scene.
pub fn entry(rom: &[u8], ram: &[u8], x: i32, y: i32) -> i32 {
    let (bx, by) = (x >> 1, y >> 1);
    let (line, at) = if upright(ram) { (by, bx) } else { (bx, by) };
    if !(0..LINES).contains(&line) || !(0..LINE).contains(&at) {
        return 0;
    }
    rom.u16(ram.address(BLOCKS) + ram.u8(MAP + line * LINE + at) * 8 + (y & 1) * 4 + (x & 1) * 2)
}

/// Lines, in blocks: so many empty ones and then so few with something on them are left over from drawing.
const GAP: i32 = 12;
const SCRAP: i32 = 4;

/// Width and height in pixels of the part of the map that has something on it.
pub fn area(ram: &[u8]) -> Option<[i32; 2]> {
    let (mut to, mut end, mut begun, mut after, mut last) = (-1, 0, 0, false, -1);
    for line in 0..LINES {
        let Some(deepest) = (0..LINE).rev().find(|at| ram.u8(MAP + line * LINE + at) != 0) else { continue };
        to = to.max(deepest);
        if line - last > GAP {
            (begun, after) = (line, last >= 0);
        }
        last = line;
        if !after || line - begun >= SCRAP {
            end = line + 1;
        }
    }
    let size = if upright(ram) { [(to + 1) * 16, end * 16] } else { [end * 16, LINE * 16] };
    (end != 0).then_some(size)
}

/// By section, then round: a list for each part of what stands there from the start.
const FIXTURES: i32 = 0x27178;
const FIXTURE_SIZE: i32 = 16;
pub const CRATE: i32 = 8;
pub const DOOR: i32 = 5;

#[derive(Clone, Copy)]
pub struct Fixture {
    /// Its bit in the game's marks for what is started or done with.
    pub number: u32,
    pub kind: i32,
    pub x: i32,
    pub y: i32,
    pub detail: i32,
}

/// The crates, doors, lifts and the like of a scene, from the cartridge. Guardians' rooms have none.
pub fn fixtures(rom: &[u8], scene: i32) -> Vec<Fixture> {
    let section = (scene >> 3) & 7;
    if section > 1 {
        return Vec::new();
    }
    let parts = rom.address(FIXTURES + (section * 8 + (scene >> 6)) * 4);
    // The three parts of the base in round two share one list.
    let part = if scene >> 3 == scene_of(2, 2, 0) >> 3 { 0 } else { scene & 7 };
    let from = rom.address(parts + part * 4);
    if from <= 0 || from as usize >= rom.len() {
        return Vec::new();
    }
    let all = (0..32).map(|n| (n, from + n as i32 * FIXTURE_SIZE)).take_while(|&(_, at)| rom.u16(at) < 0x20);
    all.map(|(number, at)| Fixture { number, kind: rom.u16(at), x: rom.s16(at + 10), y: rom.s16(at + 12), detail: rom.u16(at + 14) })
        .collect()
}

/// The part of a scene a player can see: what a map of it shows.
#[derive(Clone, Copy)]
pub struct Area {
    pub left: i32,
    pub top: i32,
    pub width: i32,
    pub height: i32,
}
say::fields!(Area { left, top, width, height });

/// The status display covers this much of the picture.
const STATUS: i32 = 24;

/// None where the ground goes round and round or a guardian fills the picture.
pub fn room(ram: &[u8]) -> Option<Area> {
    let scene = scene(ram).filter(|&s| !loops(s) && !filled(s))?;
    let [all, _] = area(ram)?;
    let width = all.min(ram.u16(LAST_X) + 320).max(320);
    let (first, last) = (ram.s16(HIGHEST_Y), ram.s16(HIGHEST_Y + 2));
    // Scenes where the camera never leaves the lowest part of the map: what is above is filling.
    let low = scene >> 3 == 0
        || scene == scene_of(3, 1, 0)
        || [0, 1, 4, 5, 6].iter().any(|&p| scene == scene_of(6, 2, p))
        || [0, 2, 3].iter().any(|&p| scene == scene_of(7, 1, p))
        || (guarded(scene) && first == last);
    let top = if low { (last + STATUS) & !15 } else { 0 };
    Some(Area { left: 0, top, width, height: (last + 224 - top).max(224 - STATUS) })
}

/// The eight rooms of the mansion in round six are one maze.
pub fn maze(scene: i32) -> bool {
    scene >> 3 == scene_of(6, 2, 0) >> 3
}

/// Where a door comes out: a room of the maze by its part, or -1, the guardian.
pub fn leads(door: &Fixture) -> i32 {
    door.detail - 1
}

/// The number of the door that is on the shortest way from a room of the maze to the guardian.
pub fn way_out(rom: &[u8], scene: i32) -> Option<u32> {
    if !maze(scene) {
        return None;
    }
    let doors = |part: i32| fixtures(rom, (scene & !7) + part).into_iter().filter(|f| f.kind == DOOR);
    let mut seen = vec![scene & 7];
    let mut edge: Vec<(u32, i32)> = doors(scene & 7).map(|d| (d.number, leads(&d))).collect();
    while !edge.is_empty() {
        let mut next = Vec::new();
        for (first, to) in edge {
            if to < 0 {
                return Some(first);
            }
            if seen.contains(&to) {
                continue;
            }
            seen.push(to);
            next.extend(doors(to).map(|d| (first, leads(&d))));
        }
        edge = next;
    }
    None
}
