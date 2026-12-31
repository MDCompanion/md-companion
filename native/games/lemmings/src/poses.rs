// SPDX-License-Identifier: GPL-3.0-only
//! The lemmings as the game draws them (Japan/US revision 01), for any part of the level.
//!
//! They are not sprites. Once a step the game's painter ($908C) ORs each into a picture of 256 x 160 dots at $FF9600, which
//! goes to plane A. It leaves out those beside its own 240 dots; `paint` follows it dot by dot and can go on past them.

use crate::level::{self, FIELD, LEVEL_H, VIEW_W};
use shared::Bytes;

/// The game's own picture of the lemmings: four bits a dot, 128 bytes a row.
const PAINTED: usize = 0x9600;
const PAINTED_W: i32 = 256;
const PAINTED_BYTES: usize = 0x5000;

/// The poses in the cartridge, four bits a dot. The cloud of one that blows up lies before them, four columns of 8 x 32.
const TABLE: i32 = 0x040644;
const CLOUD: i32 = 0x040444;
/// Then it is 80 specks, 160 bytes a frame: across and down from the feet, and $80 for one that is gone.
const SPECKS: i32 = 0x080000;
/// The figures of the countdown, 8 x 5 dots each.
const FIGURES: i32 = 0x9e42;
const BLOWING_UP: i32 = 3;

struct Pose {
    /// The first frame, from `TABLE`, and the bytes of each.
    at: i32,
    bytes: i32,
    rows: i32,
    /// 16 dots across instead of 8.
    wide: bool,
    /// A lemming that faces left has frames of its own, as far on as its record says.
    turns: bool,
    /// With the feet this low, the rows below them are left out.
    floor: Option<i32>,
}

const fn pose(at: i32, bytes: i32, rows: i32, wide: bool, turns: bool, floor: Option<i32>) -> Option<Pose> {
    Some(Pose { at, bytes, rows, wide, turns, floor })
}

/// By what a lemming does, from the branches at $9158. The frames of 6 have a row more than the game draws.
static POSES: [Option<Pose>; 20] = [
    pose(0x0000, 0x28, 10, false, true, None),
    pose(0x0db0, 0x28, 10, false, false, Some(160)),
    pose(0x02d0, 0x28, 10, false, false, None),
    None,
    pose(0x0550, 0x28, 10, false, true, None),
    pose(0x0000, 0x28, 10, false, true, None),
    pose(0x0690, 0x34, 12, false, false, None),
    pose(0x0830, 0x2c, 11, false, true, None),
    pose(0x0af0, 0x2c, 11, false, true, None),
    pose(0x1030, 0x28, 10, false, true, None),
    pose(0x0550, 0x28, 10, false, true, Some(160)),
    pose(0x5530, 0x80, 16, true, true, Some(160)),
    pose(0x12b0, 0x40, 8, true, false, None),
    pose(0x1bb0, 0x70, 14, true, false, Some(158)),
    pose(0x16b0, 0x50, 10, true, false, None),
    pose(0x34b0, 0x68, 13, true, true, None),
    pose(0x5d30, 0x50, 10, true, false, None),
    pose(0x4830, 0x68, 13, true, true, None),
    pose(0x22b0, 0x48, 9, true, true, None),
    pose(0x5530, 0x80, 16, true, true, None),
];

/// A picture of lemmings, `LEVEL_H` rows high: a colour of palette line 2 a dot, 0 where there is nothing.
pub struct Dots {
    /// The column of the console's picture at which it begins.
    first: i32,
    width: i32,
    dots: Vec<u8>,
}

impl Dots {
    pub fn new(first: i32, width: i32) -> Self {
        Dots { first, width, dots: vec![0; (width * LEVEL_H) as usize] }
    }

    fn place(&self, x: i32, y: i32) -> Option<usize> {
        let column = x - self.first;
        ((0..self.width).contains(&column) && (0..LEVEL_H).contains(&y)).then(|| (y * self.width + column) as usize)
    }

    /// The colour at column `x` of the console's picture and row `y` of the level, 0 outside.
    pub fn dot(&self, x: i32, y: i32) -> u8 {
        self.place(x, y).map_or(0, |at| self.dots[at])
    }

    /// Dots that meet are ORed, as in the game.
    fn add(&mut self, x: i32, y: i32, colour: u8) {
        if let Some(at) = self.place(x, y) {
            self.dots[at] |= colour;
        }
    }

    /// Eight dots from four bytes of the cartridge.
    fn eight(&mut self, x: i32, y: i32, rom: &[u8], at: i32) {
        let bits = rom.u32(at);
        for n in 0..8 {
            self.add(x + n, y, (bits >> (28 - 4 * n) & 15) as u8);
        }
    }
}

/// Draws the lemmings of these records (`level::records`) as the console shows them with the level's column `view` at its
/// left. `cut`: with the game's own rules at the edges of its 240 dots, otherwise all of them wherever they are.
pub fn paint(rom: &[u8], records: &[u8], view: i32, cut: bool, to: &mut Dots) {
    records.chunks_exact(level::RECORD).for_each(|lemming| one(rom, lemming, view, cut, to));
}

fn one(rom: &[u8], lemming: &[u8], view: i32, cut: bool, to: &mut Dots) {
    let flags = lemming.u8(5);
    if flags & 8 != 0 {
        return;
    }
    let signed = |at: i32| lemming.u8(at) as i8 as i32;
    let (x, y) = (lemming.u16(0) - view + FIELD, lemming.u8(2));
    let (left, top) = (x + signed(3), y + signed(4));
    let (frame, doing) = (lemming.u8(6), lemming.u8(7));
    if doing == BLOWING_UP {
        return if frame == 0 { cloud(rom, left, top, cut, to) } else { specks(rom, frame, x, y, to) };
    }
    let Some(Some(pose)) = POSES.get(doing as usize) else { return };
    let seen = if pose.wide { -8..=VIEW_W + 7 } else { 1..=VIEW_W + 7 };
    if cut && !seen.contains(&left) {
        return;
    }
    let turned = if flags & 1 != 0 { lemming.s16(14) } else { 0 };
    // Where a pose does not turn, the game compares with the high byte of `turned` still in its register.
    let feet = if pose.turns || y < 128 { y } else { turned & !0xff | y };
    let rows = pose.rows - pose.floor.map_or(0, |floor| (feet - floor).max(0));
    if rows < pose.wide as i32 {
        return;
    }
    let from = TABLE + pose.at + frame * pose.bytes + if pose.turns { turned } else { 0 };
    // The game draws only the inner half of a wide pose that crosses an edge, and no figure with it.
    let halves = match pose.wide {
        false => 0..1,
        true if cut && left <= 0 => 1..2,
        true if cut && left >= VIEW_W => 0..1,
        true => 0..2,
    };
    let across = if pose.wide { 8 } else { 4 };
    for row in 0..rows {
        for half in halves.clone() {
            to.eight(left + half * 8, top + row, rom, from + row * across + half * 4);
        }
    }
    let fuse = lemming.u8(8);
    if fuse != 0 && !(cut && pose.wide && !(1..VIEW_W).contains(&left)) {
        let left = left + if pose.wide { 4 } else { 0 };
        for row in 0..5 {
            to.eight(left, top.max(0) - 6 + row, rom, FIGURES + (fuse >> 4) * 20 + row * 4);
        }
    }
}

fn cloud(rom: &[u8], left: i32, top: i32, cut: bool, to: &mut Dots) {
    for column in 0..4 {
        let x = left + column * 8;
        if !cut || (0..=PAINTED_W - 8).contains(&x) {
            (0..32).for_each(|row| to.eight(x, top + row, rom, CLOUD + column * 0x80 + row * 4));
        }
    }
}

fn specks(rom: &[u8], frame: i32, x: i32, y: i32, to: &mut Dots) {
    for n in 0..80 {
        let at = SPECKS + frame * 160 + n * 2;
        let (across, down) = (rom.u8(at) as i8 as i32, rom.u8(at + 1) as i8 as i32);
        if across != -128 {
            to.add(x + across, y + down, (79 - n & 15) as u8);
        }
    }
}

/// What a lemming's record says it does, as one bit; 0 for what no pose is known for.
pub fn doing(record: &[u8]) -> u32 {
    let doing = record.u8(7);
    if (doing as usize) < POSES.len() { 1 << doing } else { 0 }
}

/// What the lemmings inside the game's own 240 columns do, a bit each: those are in its picture.
pub fn inside(records: &[u8], view: i32) -> u32 {
    let there = |one: &&[u8]| one.u8(5) & 8 == 0 && one.u8(2) < LEVEL_H && (0..VIEW_W).contains(&(one.u16(0) - view));
    records.chunks_exact(level::RECORD).filter(there).fold(0, |all, one| all | doing(one))
}

/// How many dots of the game's own picture `paint` has wrong, and the column and row of the first. Holds only right after
/// the game has painted (`wideview::STEP`): soon afterwards it turns that memory into tiles.
pub fn unequal(rom: &[u8], ram: &[u8]) -> (usize, Option<(i32, i32)>) {
    let mut own = Dots::new(0, PAINTED_W);
    paint(rom, level::records(ram), level::view_x(ram), true, &mut own);
    let game = ram[PAINTED..PAINTED + PAINTED_BYTES].iter().flat_map(|two| [two >> 4, two & 15]);
    let mut wrong = (0..).zip(own.dots.iter().zip(game)).filter(|(_, (own, game))| *own != game).map(|(n, _)| (n % PAINTED_W, n / PAINTED_W));
    let first = wrong.next();
    (first.is_some() as usize + wrong.count(), first)
}

#[cfg(test)]
mod tests {
    use super::*;

    const WALKS: u8 = 0;
    /// 16 dots wide, 16 rows.
    const WIDE: u8 = 0x13;

    /// A cartridge whose poses, figures and cloud are all of colour 1.
    fn rom() -> Vec<u8> {
        let mut rom = vec![0; SPECKS as usize + 480];
        rom[CLOUD as usize..0x47000].fill(0x11);
        rom[FIGURES as usize..][..320].fill(0x11);
        rom
    }

    /// Its record. The feet are at column 100 of the level, and the pose begins there, `up` rows higher.
    fn lemming(doing: u8, y: u8, up: i8) -> [u8; 16] {
        let mut record = [0; 16];
        (record[1], record[2], record[4], record[7]) = (100, y, -up as u8, doing);
        record
    }

    /// The columns and rows drawn on, with the pose's left edge at column `left` of the console's picture.
    fn drawn(rom: &[u8], record: &[u8], left: i32, cut: bool) -> Vec<(i32, i32)> {
        let mut dots = Dots::new(0, PAINTED_W);
        paint(rom, record, 100 + FIELD - left, cut, &mut dots);
        (0..LEVEL_H).flat_map(|y| (0..PAINTED_W).map(move |x| (x, y))).filter(|&(x, y)| dots.dot(x, y) != 0).collect()
    }

    #[test]
    fn a_pose_faces_both_ways() {
        let mut rom = rom();
        rom[TABLE as usize + 0x140..][..4].copy_from_slice(&[0x23, 0x45, 0x67, 0x89]);
        let mut record = lemming(WALKS, 80, 10);
        record[14..].copy_from_slice(&[0x01, 0x40]);
        let row = |record: &[u8]| {
            let mut dots = Dots::new(0, PAINTED_W);
            paint(&rom, record, 0, true, &mut dots);
            [107, 108, 109, 115, 116].map(|x| dots.dot(x, 70))
        };
        assert_eq!(row(&record), [0, 1, 1, 1, 0]);
        record[5] = 1;
        assert_eq!(row(&record), [0, 2, 3, 9, 0]);
    }

    #[test]
    fn poses_of_8_and_16_dots() {
        let mut rom = rom();
        let walks = drawn(&rom, &lemming(WALKS, 80, 10), 50, true);
        assert_eq!((walks.len(), walks[0], walks[79]), (80, (50, 70), (57, 79)));
        let wide = drawn(&rom, &lemming(WIDE, 80, 16), 51, true);
        assert_eq!((wide.len(), wide[0], wide[255]), (256, (51, 64), (66, 79)));
        // Both halves of a row follow each other.
        rom[TABLE as usize + 0x5530..][..8].copy_from_slice(&[1, 0, 0, 0, 0, 0, 0, 1]);
        assert_eq!(drawn(&rom, &lemming(WIDE, 80, 16), 51, true)[..2], [(52, 64), (66, 64)]);
    }

    #[test]
    fn the_four_edges() {
        let rom = rom();
        let count = |doing, left, cut| drawn(&rom, &lemming(doing, 80, 10), left, cut).len();
        // Left and right: the game drops a narrow pose and halves a wide one.
        assert_eq!([count(WALKS, 1, true), count(WALKS, 0, true), count(WALKS, 0, false), count(WALKS, -4, false)], [80, 0, 80, 40]);
        assert_eq!([count(WALKS, 247, true), count(WALKS, 248, true), count(WALKS, 248, false)], [80, 0, 80]);
        assert_eq!([count(WIDE, 1, true), count(WIDE, 0, true), count(WIDE, 0, false)], [256, 128, 256]);
        assert_eq!([count(WIDE, 239, true), count(WIDE, 240, true), count(WIDE, 240, false)], [256, 128, 256]);
        assert_eq!(drawn(&rom, &lemming(WIDE, 80, 10), 0, true)[0].0, 8);
        // Top and bottom.
        let top = drawn(&rom, &lemming(WALKS, 7, 10), 50, true);
        assert_eq!((top.len(), top[0]), (56, (50, 0)));
        let bottom = drawn(&rom, &lemming(0x0a, 163, 10), 50, true);
        assert_eq!((bottom.len(), bottom[55]), (56, (57, 159)));
        assert!(drawn(&rom, &lemming(0x0b, 176, 16), 50, true).is_empty());
    }

    #[test]
    fn the_countdown_stands_over_the_pose() {
        let mut rom = rom();
        // The figure 3 is one dot at its top left.
        rom[FIGURES as usize + 60..][..20].fill(0);
        rom[FIGURES as usize + 60] = 0x10;
        let mut walks = lemming(WALKS, 80, 10);
        walks[8] = 0x35;
        let mut wide = lemming(WIDE, 80, 10);
        wide[8] = 0x35;
        assert_eq!(drawn(&rom, &walks, 50, true)[..2], [(50, 64), (50, 70)]);
        assert_eq!(drawn(&rom, &wide, 50, true)[..2], [(54, 64), (50, 70)]);
        // None on a pose cut in half.
        assert_eq!(drawn(&rom, &wide, 0, true)[0], (8, 70));
        walks[8] = 0x45;
        assert_eq!(drawn(&rom, &walks, 50, true).len(), 80 + 40);
    }

    #[test]
    fn one_that_blows_up() {
        let mut rom = rom();
        let mut record = lemming(BLOWING_UP as u8, 80, 20);
        assert_eq!(drawn(&rom, &record, 50, true).len(), 32 * 32);
        rom[SPECKS as usize + 160..][..160].fill(0x80);
        rom[SPECKS as usize + 160..][..2].copy_from_slice(&[3, 0xfe]);
        record[6] = 1;
        assert_eq!(drawn(&rom, &record, 50, true), [(53, 78)]);
    }

    #[test]
    fn an_empty_record_draws_nothing() {
        let rom = rom();
        let mut gone = lemming(WALKS, 80, 10);
        gone[5] = 8;
        assert!(drawn(&rom, &gone, 50, false).is_empty() && drawn(&rom, &[], 50, false).is_empty());
        // Nobody is out yet, whatever the list still holds.
        assert!(level::records(&vec![0; 0x10000]).is_empty());
    }

    #[test]
    fn only_those_in_the_field_count_as_met() {
        let mut gone = lemming(0x0e, 80, 10);
        gone[5] = 8;
        let all = [lemming(WALKS, 80, 10), lemming(WIDE, 80, 10), gone, lemming(0x20, 80, 10)].concat();
        // Their feet are at column 100 of the level: the field's last column, one past it, its first, one before.
        assert_eq!([100 - 239, 100 - 240, 100, 101].map(|view| inside(&all, view)), [1 << WALKS | 1 << WIDE, 0, 1 << WALKS | 1 << WIDE, 0]);
    }
}
