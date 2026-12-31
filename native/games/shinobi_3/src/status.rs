// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show of a round, from work RAM. The counters are those the game's status window is drawn from ($A5BC to
//! $A6EC); the pointer to the player's record is the long at $FF5EC2 ($A8CA). In the title's demo the pages of a round wait;
//! those of weapons and moves follow it. What the weapons do is what each carries when it is thrown or drawn ($24D52,
//! $2331E, $25DBC).

use crate::level::{self, Area, CAMERA_X, CAMERA_Y};
use crate::pieces::FIXTURES_OUT;
use shared::{Bytes, View};

/// The game's copy of the window's height: 3 rows in play, 12 while paused.
const WINDOW_ROWS: i32 = 0x66;
const PLAYER_POINTER: i32 = 0x5ec2;
const PLAYER: i32 = 0x412e;
/// Bit 7: the power pack is on.
const POWER: i32 = PLAYER + 0x2b;
/// Hits the lightning still takes.
const SHIELD: i32 = PLAYER + 0x30;
/// Which ninjitsu is chosen, 0 to 3.
const CHOSEN: i32 = 0x37e7;
/// Bits 4 and 5: the control type chosen in the game's options.
const TYPE: i32 = 0;
/// The buttons for ninjitsu, attack and jump, by control type.
const BUTTONS: [[&str; 3]; 4] = [["A", "B", "C"], ["A", "C", "B"], ["C", "A", "B"], ["C", "B", "A"]];
/// The crates that stand in the picture: the game's list, and in each record its fixture's number.
const STANDING: i32 = 0x5eda;

#[derive(Clone, Copy, PartialEq)]
pub struct Stats {
    pub health: i32,
    pub lives: i32,
    pub magic: i32,
    pub max: i32,
    pub round: i32,
    pub stars: i32,
}
say::fields!(Stats { health, lives, magic, max, round, stars });

#[derive(Clone, Copy)]
pub struct Arms {
    pub buttons: [&'static str; 3],
    pub chosen: usize,
    pub lives: i32,
    pub magic: i32,
    pub power: bool,
    pub shield: i32,
}
say::fields!(Arms { buttons, chosen, lives, magic, power, shield });

#[derive(Clone, Copy)]
pub struct Point {
    pub x: i32,
    pub y: i32,
    pub hit: bool,
}
say::fields!(Point { x, y, hit });

#[derive(Clone, Copy)]
pub struct Camera {
    pub x: i32,
    pub y: i32,
}
say::fields!(Camera { x, y });

/// A crate not yet broken, and what it holds, 0 to 7.
#[derive(Clone, Copy)]
pub struct Crate {
    pub x: i32,
    pub y: i32,
    pub holds: i32,
}
say::fields!(Crate { x, y, holds });

/// A door of the maze: the room it comes out in, from 1, or 0 for the guardian.
#[derive(Clone, Copy)]
pub struct Door {
    pub x: i32,
    pub y: i32,
    pub to: i32,
    pub way: bool,
}
say::fields!(Door { x, y, to, way });

/// What a map of the scene marks. Places are pixels of its picture.
pub struct Ground {
    pub area: Area,
    pub crates: Vec<Crate>,
    pub doors: Vec<Door>,
    /// The part of the round, or the room of the maze, from 1.
    pub part: i32,
    pub round: i32,
    pub scene: i32,
}
say::fields!(Ground { area, crates, doors, part, round, scene });

pub struct Seen {
    pub arms: Option<Arms>,
    pub camera: Option<Camera>,
    pub ground: Option<Ground>,
    pub stats: Option<Stats>,
    pub trail: Vec<Point>,
}
say::fields!(Seen { arms, camera, ground, stats, trail });

pub fn stats(ram: &[u8]) -> Option<Stats> {
    let (rows, round) = (ram.u8(WINDOW_ROWS), ram.u8(level::ROUND) + 1);
    let (health, max, lives) = (ram.u8(0x37e9), ram.u8(0x37e8), ram.u8(0x37e0));
    if (rows != 3 && rows != 12) || max == 0 || health > max || round > 7 || lives > 9 {
        return None;
    }
    // Bit 7 of the second option byte: shuriken without end.
    let stars = if ram.u8(1) & 128 != 0 { 999 } else { ram.u16(0x37e2) };
    Some(Stats { health, lives, magic: ram.u8(0x37e6), max, round, stars })
}

fn arms(ram: &[u8], stats: Stats) -> Arms {
    let shield = ram.u16(SHIELD);
    Arms {
        buttons: BUTTONS[(ram.u8(TYPE) >> 4 & 3) as usize],
        chosen: (ram.u8(CHOSEN) & 3) as usize,
        lives: stats.lives,
        magic: stats.magic,
        power: ram.u8(POWER) & 0x80 != 0,
        shield: if shield <= 4 { shield } else { 0 },
    }
}

/// The parts of a round are counted through its sections, by round: how many go before each section.
const BEFORE: [[i32; 3]; 7] = [[0, 3, 6], [0, 1, 4], [0, 3, 4], [0, 1, 4], [0, 4, 8], [0, 0, 8], [0, 4, 8]];

fn ground(rom: &[u8], ram: &[u8]) -> Option<Ground> {
    if !level::same_code(rom) {
        return None;
    }
    let (area, scene) = (level::room(ram)?, level::scene(ram)?);
    let out = ram.u32(FIXTURES_OUT);
    // A crate in the picture is marked as started, like a broken one: the one that stands has its record.
    let mut standing = Vec::new();
    let mut p = STANDING;
    while ram.u16(p) == 0xff && standing.len() < 40 {
        let at = ram.u16(p + 2);
        standing.push(ram.u16(at + 0x2a));
        p = at + 0x50;
    }
    let way = level::way_out(rom, scene);
    let (mut crates, mut doors) = (Vec::new(), Vec::new());
    for f in level::fixtures(rom, scene) {
        let (x, y) = (f.x - area.left, f.y - area.top);
        if x < 0 || y < 0 || x >= area.width || y > area.height {
            continue;
        }
        if f.kind == level::CRATE && (out >> f.number & 1 == 0 || standing.contains(&(f.number as i32))) {
            crates.push(Crate { x, y: y - 12, holds: f.detail & 7 });
        }
        if f.kind == level::DOOR && level::maze(scene) {
            doors.push(Door { x, y: y - 24, to: level::leads(&f) + 1, way: way == Some(f.number) });
        }
    }
    let part = BEFORE[(scene >> 6) as usize][(scene >> 3 & 7) as usize] + (scene & 7) + 1;
    Some(Ground { area, crates, doors, part, round: (scene >> 6) + 1, scene })
}

/// The pages' reader. It keeps the recent movement, which a checkpoint, another scene or a jump in time cuts off.
#[derive(Default)]
pub struct Reader {
    points: Vec<Point>,
    previous: Option<u64>,
    health: i32,
    scene: Option<i32>,
    lives: i32,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> Seen {
        let stats = stats(ram);
        let arms = stats.map(|s| arms(ram, s));
        // The demo's counters and movement are nobody's.
        let stats = stats.filter(|_| !level::demo(ram));
        let player = ram.u32(PLAYER_POINTER);
        let scene = level::scene(ram);
        let (Some(now), Some(_), true) = (stats, scene, player == 0xff_0000 | PLAYER as u32) else {
            self.points.clear();
            self.previous = None;
            return Seen { arms, camera: None, ground: None, stats, trail: Vec::new() };
        };
        let (x, y) = (ram.s16(PLAYER + 32), ram.s16(PLAYER + 36));
        let jumped = self.previous.is_none_or(|p| frame < p || frame - p > 60)
            || scene != self.scene
            || now.lives != self.lives
            || self.points.last().is_some_and(|l| (l.x - x).abs() > 320 || (l.y - y).abs() > 224);
        if jumped {
            self.points.clear();
        }
        let hit = !self.points.is_empty() && now.health < self.health;
        if hit || self.points.last().is_none_or(|l| l.x != x || l.y != y) {
            self.points.push(Point { x, y, hit });
            let extra = self.points.len().saturating_sub(256);
            self.points.drain(..extra);
        }
        (self.scene, self.previous, self.health, self.lives) = (scene, Some(frame), now.health, now.lives);
        let camera = Camera { x: ram.s16(CAMERA_X), y: ram.s16(CAMERA_Y) };
        Seen { arms, camera: Some(camera), ground: ground(rom, ram), stats, trail: self.points.clone() }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_demo_is_nobodys_round() {
        let mut ram = vec![0u8; 0x10000];
        // A status window, 8 of 16 health, two lives and the player's record.
        (ram[0x66], ram[0x37e8], ram[0x37e9], ram[0x37e0]) = (3, 16, 8, 2);
        ram[0x5ec2..0x5ec6].copy_from_slice(&0xff_412e_u32.to_be_bytes());
        let mut reader = Reader::default();
        let mut at = |ram: &mut Vec<u8>, routine: u32, under: u32, step: u8, frame: u64| {
            ram[0x2a..0x2e].copy_from_slice(&routine.to_be_bytes());
            ram[0x2e..0x32].copy_from_slice(&under.to_be_bytes());
            ram[0x33] = step;
            reader.read(&[], ram, frame)
        };
        // The demo, and the demo under a ninjitsu.
        for (routine, under) in [(0x7c90, 0), (0x22a96, 0x7c90)] {
            let seen = at(&mut ram, routine, under, 0x10, 1);
            assert!(seen.stats.is_none() && seen.camera.is_none() && seen.trail.is_empty());
            assert!(seen.arms.is_some());
        }
        // Play, with the demo's routine still left in the word under it.
        let seen = at(&mut ram, 0xaeda, 0x7c90, 0x14, 2);
        assert!(seen.stats.is_some() && seen.camera.is_some() && seen.trail.len() == 1);
        // The title: no status window.
        ram[0x66] = 0;
        let seen = at(&mut ram, 0, 0x7c90, 0, 3);
        assert!(seen.stats.is_none() && seen.camera.is_none() && seen.trail.is_empty() && seen.arms.is_none());
    }
}
