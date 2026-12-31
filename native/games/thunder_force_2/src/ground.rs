// SPDX-License-Identifier: GPL-3.0-only
//! The top view's ground enemies that the game has not woken yet, for the margins.
//!
//! Each top view has a list of up to 256 ground enemies at $FFB000, 8 bytes each: x and y in cells of 8 pixels in plane B's
//! world (2,048 by 2,048 pixels, going round), kind (0: none), strength, two bytes for its shots, a spare, and the number
//! of its record while it is awake (0: not awake). Every turn $3AC0 wakes those within 48 pixels left of and above the
//! console's picture, 16 right of it or just under it. It puts away those that leave, and shot ones stay in the list as a
//! wreck. None of them ever moves.
//!
//! A kind's record at $010260 (16 bytes) gives its sprites, tile word and size. Its routine, at $010110, may choose another
//! tile word: kind 2, a turret that opens and shuts, by the turn counter and its strength; kind 9 by the direction to the
//! ship. So for one that waits, both the place and the picture are the ones it has the moment it wakes.
//!
//! Nothing is woken, and flying enemies are not here: the game makes them at the picture's edge.

use shared::Bytes;
use widescreen::Sprite;

const LIST: usize = 0xb000;
const ENTRIES: usize = 256;
const KINDS: i32 = 0x10260;
/// Kinds 1 to 9 are enemies, 14 to 18 wrecks. 10 to 13 have no sprites, and 19 is an explosion, which never waits.
const LAST_KIND: i32 = 18;
const TURRET: i32 = 2;
const AIMING: i32 = 9;
const TURRET_POSES: i32 = 0x10b46;
const AIMING_POSES: i32 = 0x10c0c;
const AIM_TABLE: i32 = 0x1093c;
/// The ship's place in the picture, always the same in the top view.
const SHIP: [i32; 2] = [0x94, 0x5c];
/// Counts the game's turns.
const TURN: i32 = 0x9800;
/// Plane B's camera.
const CAMERA: [i32; 2] = [0x99a2, 0x99a4];
/// The middle of the console's picture.
const MIDDLE: [i32; 2] = [160, 112];

/// The copy of a place in the world, 2,048 pixels round, that is nearest to the middle of the picture.
fn near(place: i32, middle: i32) -> i32 {
    ((place - middle + 1024) & 2047) - 1024 + middle
}

pub struct Cores {
    stage: i32,
    origin: [i32; 2],
    offsets: [[i32; 2]; 4],
    count: usize,
}

impl Cores {
    pub fn targets(&self) -> &[[i32; 2]] {
        &self.offsets[..self.count]
    }

    pub fn sample_key(&self) -> (i32, usize) {
        (self.stage, self.count)
    }

    /// Use the same plane and sample as the cores. The foreground scrolls at a different rate.
    pub fn landmarks(&self, rom: &[u8], ram: &[u8], out: &mut Vec<Landmark>) {
        out.clear();
        if self.count == 0 {
            return;
        }
        let (core, _) = core_of(self.stage);
        for enemy in ram[LIST..LIST + ENTRIES * 8].chunks_exact(8) {
            let wreck = match enemy[2] {
                kind if kind == core => continue,
                2..=9 => false,
                14..=18 => true,
                _ => continue,
            };
            let kind = KINDS + i32::from(enemy[2]) * 16;
            let size = [rom.u8(kind + 4), rom.u8(kind + 5)];
            if size.contains(&0) {
                continue;
            }
            let offset = [0, 1].map(|n| {
                let centre = i32::from(enemy[n]) * 8 + size[n] * 4;
                near(centre, self.origin[n]) - self.origin[n]
            });
            out.push(Landmark { offset, wreck });
        }
    }
}

pub struct Landmark {
    pub offset: [i32; 2],
    pub wreck: bool,
}

/// The cores' kind in a stage, and the way from a record's corner to the middle, by the kind's size. The game lowers its
/// count of cores in two places, the same in Japan: $45D2, in every stage but 5 ($432E), only for a thing of kind 1 (6 by
/// 6 cells), and $47F6, in stage 5, only for one of kind 6 (4 by 8).
fn core_of(stage: i32) -> (u8, [i32; 2]) {
    if stage == 5 { (6, [16, 32]) } else { (1, [24, 24]) }
}

/// A core has its stage's kind, whether awake or waiting. A wreck has a different kind.
pub fn cores(ram: &[u8], previous: Option<Cores>, refresh: bool) -> Option<Cores> {
    let stage = ram.u16(crate::status::STAGE);
    let previous = previous.filter(|seen| seen.stage == stage);
    let remaining = ram.u16(0x9a84) as usize;
    let list = ram.get(LIST..LIST + ENTRIES * 8)?;
    if remaining > 4 || [ram.u16(0x8010), ram.u16(0x8012)] != SHIP {
        return None;
    }
    // An empty list while loading isn't evidence that the last core is gone.
    if remaining == 0 && previous.as_ref().is_none_or(|seen| seen.count > 1) {
        return None;
    }
    // A change of count can't wait for the next regular position sample.
    if !refresh && previous.as_ref().is_some_and(|seen| seen.count == remaining) {
        return previous;
    }
    let origin = [0, 1].map(|n| ram.u16(CAMERA[n]) + SHIP[n] + 12);
    let mut offsets = [[0; 2]; 4];
    let mut count = 0;
    let (core, middle) = core_of(stage);
    for enemy in list.chunks_exact(8).filter(|e| e[2] == core) {
        // Each record gives the corner. Aim at the middle.
        *offsets.get_mut(count)? = [0, 1].map(|n| near(i32::from(enemy[n]) * 8 + middle[n], origin[n]) - origin[n]);
        count += 1;
    }
    // A stage being loaded or a core blowing up can leave the list and the remaining count out of step.
    (count == remaining).then_some(Cores { stage, origin, offsets, count })
}

#[test]
fn core_changes_between_position_samples() {
    let mut ram = [0u8; 0x10000];
    ram[crate::status::STAGE as usize + 1] = 1;
    ram[0x8011] = SHIP[0] as u8;
    ram[0x8013] = SHIP[1] as u8;
    ram[0x99a2..0x99a4].copy_from_slice(&1880u16.to_be_bytes());
    ram[0x99a4..0x99a6].copy_from_slice(&1936u16.to_be_bytes());
    assert!(cores(&ram, None, true).is_none());

    // Ship at (2040, 2040), with the second core just across both seams.
    ram[LIST..LIST + 3].copy_from_slice(&[252, 252, 1]);
    ram[LIST + 10] = 1;
    ram[0x9a85] = 2;
    let both = cores(&ram, None, true).unwrap();
    assert_eq!(both.targets(), &[[0, 0], [32, 32]]);
    ram[LIST + 2] = 16;
    ram[0x9a85] = 1;
    let last = cores(&ram, Some(both), false).unwrap();
    assert_eq!(last.targets(), &[[32, 32]]);

    ram[0x9a85] = 0;
    assert!(cores(&ram, Some(last), false).is_none());
    ram[0x9a85] = 1;
    let last = cores(&ram, None, true);
    ram[LIST + 10] = 16;
    ram[0x9a85] = 0;
    let empty = cores(&ram, last, false).unwrap();
    assert!(empty.targets().is_empty());
    ram[crate::status::STAGE as usize + 1] = 2;
    assert!(cores(&ram, Some(empty), true).is_none());

    // In stage 5 the cores are kind 6, and the kind 1 still in the list is not one.
    ram[crate::status::STAGE as usize + 1] = 5;
    ram[LIST + 2] = 6;
    ram[LIST + 10] = 1;
    ram[0x9a85] = 1;
    assert_eq!(cores(&ram, None, true).unwrap().targets(), &[[-8, 8]]);
}

/// The game's own direction, 0 to 15, from a place to the ship ($0108A2).
fn direction(rom: &[u8], dx: i32, dy: i32) -> i32 {
    let quadrant = (dx < 0) as i32 | ((dy < 0) as i32) << 1;
    let (run, rise) = (dx.abs() * 3, dy.abs() * 400);
    let steep = if quadrant < 2 { 4 } else { 12 };
    if run == 0 {
        return steep;
    }
    // Where the quotient does not fit, the processor leaves the number as it was.
    let slope = if rise / run > 0xffff { rise & 0xffff } else { rise / run };
    let step = [0x13, 0x42, 0x95, 0x1f6].iter().position(|&most| slope <= most);
    step.map_or(steep, |step| rom.u8(AIM_TABLE + quadrant * 4 + step as i32))
}

/// The enemies of one moment, with the tile word of each that waits, and 0 for the others.
struct Moment {
    list: [u8; ENTRIES * 8],
    tiles: [i32; ENTRIES],
}

pub struct Ground {
    /// As they were when the game built its latest sprites, and as they were for those now on show.
    built: Box<Moment>,
    shown: Box<Moment>,
    /// Plane B's camera at the latest build.
    camera: [i32; 2],
}

impl Default for Ground {
    fn default() -> Self {
        let nothing = || Box::new(Moment { list: [0; ENTRIES * 8], tiles: [0; ENTRIES] });
        Ground { built: nothing(), shown: nothing(), camera: [0; 2] }
    }
}

impl Ground {
    /// The game starts to build a turn's sprites.
    pub fn build(&mut self, rom: &[u8], ram: &[u8]) {
        let Moment { list, tiles } = &mut *self.built;
        list.copy_from_slice(&ram[LIST..][..ENTRIES * 8]);
        // The game chose the pictures the turn before.
        let camera = std::mem::replace(&mut self.camera, CAMERA.map(|at| ram.u16(at)));
        for (enemy, tile) in list.chunks_exact(8).zip(tiles) {
            let waits = (1..=LAST_KIND).contains(&enemy.u8(2)) && enemy[7] == 0;
            *tile = if waits { tile_of(rom, enemy, ram.u16(TURN), camera) } else { 0 };
        }
    }

    /// Those sprites go to the chip: the game may build the next ones before this picture is drawn.
    pub fn send(&mut self) {
        std::mem::swap(&mut self.built, &mut self.shown);
    }

    /// Nothing waits until the game builds its next list.
    pub fn clear(&mut self) {
        self.built.tiles.fill(0);
        self.shown.tiles.fill(0);
    }

    /// Adds the waiting enemies that touch a picture reaching `beyond` pixels past the console's, sideways and up and down.
    /// `origin` is plane B's place in this frame.
    pub fn waiting(&self, rom: &[u8], origin: [i32; 2], beyond: [i32; 2], extras: &mut Vec<Sprite>) {
        let Moment { list, tiles } = &*self.shown;
        for (enemy, &tile) in list.chunks_exact(8).zip(tiles).filter(|(_, &tile)| tile != 0) {
            let kind = KINDS + enemy.u8(2) * 16;
            let (wide, tall) = (rom.u8(kind + 4), rom.u8(kind + 5));
            let [x, y] = [0, 1].map(|n| near(enemy.u8(n) * 8 - origin[n as usize], MIDDLE[n as usize]));
            let across = x < 320 + beyond[0] && x + wide * 8 > -beyond[0];
            if !across || y >= 224 + beyond[1] || y + tall * 8 <= -beyond[1] {
                continue;
            }
            // Pieces of 4 by 4 cells, row by row, each with the tiles after the last one's ($00524E).
            let mut attr = tile;
            for (cy, cx) in (0..tall).step_by(4).flat_map(|cy| (0..wide).step_by(4).map(move |cx| (cy, cx))) {
                let (w, h) = ((wide - cx).min(4), (tall - cy).min(4));
                extras.push(Sprite { x: x + cx * 8, y: y + cy * 8, size: (w - 1) << 2 | (h - 1), attr, bank: false });
                attr += w * h;
            }
        }
    }
}

/// The tile word an enemy would have if it were awake.
fn tile_of(rom: &[u8], enemy: &[u8], turn: i32, camera: [i32; 2]) -> i32 {
    let kind = KINDS + enemy.u8(2) * 16;
    match enemy.u8(2) {
        TURRET => {
            let count = (enemy.u8(3) & 7) * 16 + turn - 1;
            rom.u16(kind + 2) + rom.u8(TURRET_POSES + (count >> 3 & 15))
        }
        AIMING => {
            let [dx, dy] = [0, 1].map(|n| {
                let own = rom.u8(kind + 6 + n) as i8 as i32;
                let n = n as usize;
                SHIP[n] - near(enemy.u8(n as i32) * 8 - camera[n], MIDDLE[n]) - own
            });
            rom.u16(AIMING_POSES + ((direction(rom, dx, dy) + 1 & 15) >> 1) * 2)
        }
        _ => rom.u16(kind + 2),
    }
}
