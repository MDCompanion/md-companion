// SPDX-License-Identifier: GPL-3.0-only
//! What the level asks for, and where the wanted things were last.
//!
//! The byte at $FFD8EC has a bit for each task of the level, the one at $FFD8ED a bit for each done; the level ends when they
//! are equal (ROM $97116, $99FCC). Each task has a box, an object of kind $F0: at +$12 the task's bit, at +$6C the number of
//! its picture in the sprite set at ROM $FB0B8, at +$7C not 0 once it is done. A box with the routine at ROM $9A222 asks for
//! one thing: the object of the kind at +$70 whose words at +$18 and +$1A are the box's at +$64 and +$66 (ROM $99D52).

use crate::level::{records, Jr, FLAGS, KIND};
use shared::ecco::chart::{Chart, Reader as ChartReader};
use shared::ecco::objects::{Picture, Piece};
use shared::ecco::{in_play, level_size, memory, Ecco};
use shared::{Bytes, View};
use std::collections::BTreeMap;
use widescreen::{Machine, Sprite};

const WANTED: i32 = 0xd8ec;
const DONE: i32 = 0xd8ed;
pub const BOX_KIND: i32 = 0xf0;
const FIND_ROUTINE: i32 = 0x9a222;
const PICTURES: u32 = 0xfb0b8;
/// The flags the game draws them with: in front of the planes.
const PICTURE_FLAGS: i32 = 0x8000;
/// The largest side of a picture in pixels.
const LARGEST: i32 = 96;
/// Frames between two looks at the pictures' colours.
const EVERY: u32 = 30;

#[derive(Clone, Debug, PartialEq)]
pub struct Task {
    pub bit: i32,
    pub picture: i32,
    pub done: bool,
}
say::fields!(Task { bit, picture, done });

/// Where a wanted thing was when the game last had it in memory, in pixels of the level.
#[derive(Clone, Debug, PartialEq)]
pub struct Mark {
    pub bit: i32,
    pub picture: i32,
    pub x: i32,
    pub y: i32,
}
say::fields!(Mark { bit, picture, x, y });

/// A picture as the game shows it now: four bytes a pixel, red, green, blue and opacity.
#[derive(Clone, Debug, PartialEq)]
pub struct Icon {
    pub width: i32,
    pub height: i32,
    pub pixels: Vec<u8>,
}

impl say::Say for Icon {
    fn say(&self, at: &str, out: &mut String) {
        let pixels: String = self.pixels.iter().map(|b| format!("{b:02x}")).collect();
        let all: [(&str, &dyn say::Say); 3] = [("width", &self.width), ("height", &self.height), ("pixels", &pixels)];
        say::named(all.map(|(name, value)| (name.to_string(), value)).into(), at, out);
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Find {
    /// By their bits.
    pub tasks: Vec<Task>,
    /// Tasks not done, and all.
    pub left: i32,
    pub total: i32,
    pub marks: Vec<Mark>,
    /// By the pictures' numbers.
    pub icons: BTreeMap<i32, Icon>,
}
say::fields!(Find { tasks, left, total, marks, icons });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct JrViews {
    pub map: Chart,
    pub find: Find,
}
say::fields!(JrViews { map, find });

/// The tasks with a box, each with the place of its thing if that is in memory.
fn tasks(ram: &[u8]) -> Vec<(Task, Option<[i32; 2]>)> {
    let all = records(ram);
    let (required, accepted) = (ram.u8(WANTED), ram.u8(DONE));
    let mut out: Vec<(Task, Option<[i32; 2]>)> = Vec::new();
    for &at in &all {
        let bit = ram.u16(at + 0x12);
        if ram.u8(at + KIND) != BOX_KIND || ram.u16(at + FLAGS) == 0 || bit > 7 {
            continue;
        }
        // Use the level's two masks for the pictures and ticks as well as the count.
        if required >> bit & 1 == 0 || out.iter().any(|t| t.0.bit == bit) {
            continue;
        }
        let done = accepted >> bit & 1 != 0;
        let is_wanted = |thing: &&i32| {
            let same = |own: i32, wanted: i32| ram.u16(**thing + own) == ram.u16(at + wanted);
            ram.u8(**thing + KIND) == ram.u8(at + 0x70) && ram.u16(**thing + FLAGS) != 0 && same(0x18, 0x64) && same(0x1a, 0x66)
        };
        let finds = !done && ram.address(at + 0x0c) == FIND_ROUTINE;
        let thing = all.iter().find(is_wanted).filter(|_| finds);
        let place = thing.map(|thing| [0x24, 0x28].map(|n| ram.u16(thing + n)));
        out.push((Task { bit, picture: ram.u16(at + 0x6c), done }, place));
    }
    out.sort_by_key(|t| t.0.bit);
    out
}

/// A picture's pieces as one. None when its tiles are not in the cartridge, or it is too large.
fn icon(m: &Machine, number: i32) -> Option<Icon> {
    let mut pieces: Vec<Piece> = Vec::new();
    let picture = Picture { set: PICTURES, animation: 0, frame: number, flags: PICTURE_FLAGS };
    picture.pieces(&Jr::FACTS, m.rom, m.ram, [0, 0], &mut pieces);
    let box_of = |p: &Piece| Sprite { x: p.x, y: p.y, size: p.size, attr: p.attr, bank: false };
    let (left, top) = (pieces.iter().map(|p| p.x).min()?, pieces.iter().map(|p| p.y).min()?);
    let width = pieces.iter().map(|p| p.x + box_of(p).width()).max()? - left;
    let height = pieces.iter().map(|p| p.y + box_of(p).height()).max()? - top;
    if width > LARGEST || height > LARGEST {
        return None;
    }
    let mut pixels = vec![0; (width * height * 4) as usize];
    // The first piece is in front.
    for p in pieces.iter().rev() {
        let (wide, high) = (box_of(p).width(), box_of(p).height());
        let (bytes, at) = memory(m.rom, m.ram, p.tiles?, wide * high / 2)?;
        for (x, y) in (0..high).flat_map(|y| (0..wide).map(move |x| (x, y))) {
            let from = if p.attr & 0x0800 != 0 { wide - 1 - x } else { x };
            let down = if p.attr & 0x1000 != 0 { high - 1 - y } else { y };
            // A sprite's tiles follow each other down, column by column.
            let tile = (from >> 3) * (high >> 3) + (down >> 3);
            let two = bytes.u8(at + tile * 32 + (down & 7) * 4 + (from & 7) / 2);
            let number = if from & 1 != 0 { two & 15 } else { two >> 4 };
            if number != 0 {
                let c = m.vdp.cram[((p.attr >> 13 & 3) * 16 + number) as usize];
                let to = (((p.y - top + y) * width + p.x - left + x) * 4) as usize;
                pixels[to..to + 4].copy_from_slice(&[part(c, 1), part(c, 5), part(c, 9), 255]);
            }
        }
    }
    Some(Icon { width, height, pixels })
}

fn part(colour: u16, shift: u32) -> u8 {
    (colour >> shift & 7) as u8 * 36
}

/// Reads all this. Marks are forgotten with another level and when another moment is loaded.
#[derive(Default)]
pub struct Reader {
    pub chart: ChartReader<Jr>,
    icons: BTreeMap<i32, Icon>,
    marks: Vec<Mark>,
    level: Vec<u32>,
    last: u64,
    wait: u32,
}

impl Reader {
    /// Loading another position can move time forward on the very same map.
    pub(crate) fn forget(&mut self) {
        self.chart.forget();
        self.marks.clear();
    }

    fn mark(&mut self, ram: &[u8], tasks: &[(Task, Option<[i32; 2]>)]) {
        // Remember an animal that swam out of range only while its task is still open.
        self.marks.retain(|mark| {
            tasks.iter().any(|(task, _)| !task.done && task.bit == mark.bit && task.picture == mark.picture)
        });
        let Some(size) = level_size::<Jr>(ram) else { return };
        for (task, place) in tasks {
            if let Some([x, y]) = place {
                let mark = Mark { bit: task.bit, picture: task.picture, x: x.rem_euclid(size[0]), y: y.rem_euclid(size[1]) };
                match self.marks.iter_mut().find(|m| m.bit == task.bit) {
                    Some(own) => *own = mark,
                    None => self.marks.push(mark),
                }
            }
        }
    }
}

impl View for Reader {
    type Seen = JrViews;

    fn after_frame(&mut self, m: &Machine) {
        self.chart.after_frame(m);
        self.wait += 1;
        if self.wait < EVERY {
            return;
        }
        self.wait = 0;
        if in_play::<Jr>(m) {
            for (task, _) in tasks(m.ram) {
                if let Some(icon) = icon(m, task.picture) {
                    self.icons.insert(task.picture, icon);
                }
            }
        }
    }

    fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> JrViews {
        let level = Jr::level_key(ram);
        if level != self.level || frame < self.last {
            self.marks.clear();
        }
        (self.level, self.last) = (level, frame);
        let all = tasks(ram);
        self.mark(ram, &all);
        let map = self.chart.read(rom, ram, frame);
        let mut find = Find { icons: self.icons.clone(), ..Find::default() };
        if map.on {
            let (wanted, done) = (ram.u8(WANTED), ram.u8(DONE));
            find.tasks = all.into_iter().map(|t| t.0).collect();
            (find.left, find.total) = ((wanted & !done).count_ones() as i32, wanted.count_ones() as i32);
            find.marks.clone_from(&self.marks);
        }
        JrViews { map, find }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_box_names_its_thing() {
        let mut ram = vec![0; 0x10000];
        let mut put = |at: i32, bytes: &[u8]| ram[at as usize..][..bytes.len()].copy_from_slice(bytes);
        put(0xd8b0, &[255, 255, 0xb0, 0]);
        put(WANTED, &[3, 0]);
        // The box, then the thing.
        put(0xb000, &[255, 255, 0xb0, 0x80]);
        put(0xb00c, &(FIND_ROUTINE as u32).to_be_bytes());
        put(0xb010, &[0x80, 0x11, 0, 1, BOX_KIND as u8]);
        put(0xb064, &[0, 7, 0, 3]);
        put(0xb06c, &[0, 2, 0, 0, 0x3f]);
        put(0xb090, &[0xc0, 0x11, 0, 0, 0x3f]);
        put(0xb098, &[0, 7, 0, 3]);
        put(0xb0a4, &[1, 0, 0, 0, 2, 0]);
        let found = tasks(&ram);
        assert_eq!(found, [(Task { bit: 1, picture: 2, done: false }, Some([0x100, 0x200]))]);
        ram[DONE as usize] = 2;
        assert_eq!(tasks(&ram)[0], (Task { bit: 1, picture: 2, done: true }, None));
    }
}
