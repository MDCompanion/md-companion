// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show: the figures, and the level as far as it was seen, with what is still to be found there.

use crate::level::{marks, status, Kind, Level, Mark, Status, CAMERA, KINDS};
use crate::wideview::playing;
use mdpages::explored::{cells_shown, Cells, Explored};
use shared::pages::PictureShown;
use shared::{Bytes, View};
use widescreen::{is_dark, Machine};

/// The level's blocks in rows of cells, and which cells may be shown; none for all.
#[derive(Default)]
pub struct Ground {
    pub columns: usize,
    pub rows: usize,
    pub blocks: Vec<u8>,
    pub seen: Option<Vec<bool>>,
}

impl say::Say for Ground {
    fn say(&self, at: &str, out: &mut String) {
        let shown = |n: usize| self.seen.as_ref().is_none_or(|seen| seen[n]);
        let cell = |(n, &block): (usize, &u8)| if shown(n) { char::from_u32(256 + block as u32).unwrap_or(' ') } else { ' ' };
        self.blocks.iter().enumerate().map(cell).collect::<String>().say(at, out)
    }
}

/// How many of each kind the Key lists.
pub struct Counts(pub [i32; 8]);

impl say::Say for Counts {
    fn say(&self, at: &str, out: &mut String) {
        let all = KINDS.iter().zip(&self.0).map(|(kind, n)| (kind.id().to_string(), n as &dyn say::Say));
        say::named(all.collect(), at, out)
    }
}

impl say::Say for Mark {
    fn say(&self, at: &str, out: &mut String) {
        (self.kind.id(), self.x, self.y).say(at, out)
    }
}

impl say::Say for Kind {
    fn say(&self, at: &str, out: &mut String) {
        self.id().say(at, out)
    }
}

pub struct Seen {
    pub status: Option<Status>,
    /// The unexplored is hidden.
    pub hidden: bool,
    pub columns: i32,
    pub rows: i32,
    pub cells: Ground,
    /// What the Map marks: only on seen ground while the unexplored is hidden, and not the kinds turned off in the Key.
    pub marks: Vec<Mark>,
    /// Those on seen ground while the unexplored is hidden, all when it is shown.
    pub counts: Counts,
    pub off: Vec<Kind>,
    /// Whether the level has an exit, seen or not.
    pub exit: bool,
}
say::fields!(Seen { status, hidden, columns, rows, cells, marks, counts, off, exit });

pub struct Reader {
    pub hidden: bool,
    pub off: Vec<Kind>,
    pub explored: Explored,
    /// Something was seen for the first time since the last record of it.
    pub new: bool,
    /// The level being played, while the chip shows it.
    pub(crate) scene: Option<i32>,
    pub(crate) picture: PictureShown,
}

impl Default for Reader {
    fn default() -> Reader {
        Reader { hidden: true, off: Vec::new(), explored: Explored::default(), new: false, scene: None, picture: PictureShown::default() }
    }
}

/// The number a level's ground is kept under; a passage is another map.
fn number(l: &Level) -> i32 {
    l.number + l.layer
}

fn ground(ram: &[u8], l: &Level, cells: Option<&Cells>, hidden: bool) -> Ground {
    let (columns, rows) = (l.width * 2, l.height * 2);
    let blocks = (0..rows).flat_map(|y| (0..columns).map(move |x| (x >> 1) * l.height + (y >> 1)));
    let seen = hidden.then(|| cells.map_or_else(|| vec![false; (columns * rows) as usize], |cells| cells.seen.clone()));
    Ground { columns: columns as usize, rows: rows as usize, blocks: blocks.map(|n| l.block(ram, n) as u8).collect(), seen }
}

impl Reader {
    pub(crate) fn observe(&mut self, m: &Machine) -> Option<Level> {
        let shown = Level::read(m.rom, m.ram).filter(|l| !is_dark(m.vdp) && playing(m, l));
        self.scene = shown.map(|l| l.number);
        shown
    }
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let level = Level::read(rom, ram);
        let playing = level.filter(|l| self.scene == Some(l.number));
        if let Some(l) = &playing {
            let [x, y] = CAMERA.map(|at| ram.u16(at));
            let PictureShown { left, top, width, height, .. } = self.picture;
            let shown = cells_shown([x - left, y - top], [width, height]);
            self.new |= self.explored.mark(number(l), l.width as usize * 2, l.height as usize * 2, shown);
        }
        let status = playing.and_then(|l| status(&l, ram));
        let mut seen = Seen {
            hidden: self.hidden,
            columns: level.map_or(0, |l| l.width * 2),
            rows: level.map_or(0, |l| l.height * 2),
            cells: Ground::default(),
            marks: Vec::new(),
            counts: Counts([0; 8]),
            off: self.off.clone(),
            exit: false,
            status,
        };
        let Some(l) = playing.filter(|_| seen.status.is_some()) else { return seen };
        let cells = self.explored.map(number(&l));
        seen.cells = ground(ram, &l, cells, self.hidden);
        // While the unexplored is hidden, so is what stands on it.
        let known = |m: &Mark| !self.hidden || cells.is_some_and(|cells| cells.has(m.x >> 3, m.y >> 3));
        let all = marks(&l, ram);
        seen.exit = all.iter().any(|m| m.kind == Kind::Exit);
        for mark in all.into_iter().filter(known) {
            seen.counts.0[mark.kind as usize] += 1;
            if !self.off.contains(&mark.kind) {
                seen.marks.push(mark);
            }
        }
        seen
    }

    fn after_frame(&mut self, m: &Machine) {
        self.observe(m);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::level::tests::level;

    #[test]
    fn what_stands_on_unseen_ground_is_not_told() {
        let (mut ram, level) = level();
        for x in [5, 35] {
            ram[(level.at.flags + x * 30 + 7) as usize] = 16;
        }
        let mut reader = Reader { scene: Some(3), ..Reader::default() };
        let seen = reader.read(&[], &ram, 0);
        assert_eq!((seen.marks.len(), seen.counts.0[Kind::Aid as usize]), (1, 1));
        reader.hidden = false;
        reader.off = vec![Kind::Aid];
        let seen = reader.read(&[], &ram, 0);
        assert_eq!((seen.marks.len(), seen.counts.0[Kind::Aid as usize]), (0, 2));
    }
}
