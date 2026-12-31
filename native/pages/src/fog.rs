// SPDX-License-Identifier: GPL-3.0-only
//! What has been explored, kept correct when time jumps: a rewind takes back what was seen since, and saved states and
//! the game's own saves each have their own record. In doubt it holds less, never more.

use crate::explored::{Explored, Rect};
use std::collections::VecDeque;

/// Records kept for the game's own saves; the oldest goes first, but never that of a save still in the cartridge.
const SAVES: usize = 32;
/// Marks kept to step back by. Past this many the older half can no longer be taken back.
const LOG: usize = 100_000;
/// Loads of the game's own saves that can be stepped back over.
const EARLIER: usize = 4;

/// The game wrote or read one of its own saves; the number is a checksum of that save.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Slot {
    Saved(u32),
    Loaded(u32),
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum What {
    Seen { map: i32, width: usize, height: usize, rect: Rect },
    Fact(u32),
}

/// What was noted since `base`, from the frame `start` on.
#[derive(Clone, Default, Debug)]
struct Log {
    base: Explored,
    start: u64,
    marks: VecDeque<(u64, What)>,
}

impl Log {
    fn from(base: &Explored, start: u64) -> Log {
        Log { base: base.clone(), start, marks: VecDeque::new() }
    }

    fn push(&mut self, frame: u64, what: What) {
        if self.marks.back().is_some_and(|m| m.1 == what) {
            return;
        }
        self.marks.push_back((frame, what));
        if self.marks.len() > LOG {
            for (_, what) in self.marks.drain(..LOG / 2) {
                note(&mut self.base, what);
            }
            self.start = self.marks[0].0;
        }
    }
}

fn note(all: &mut Explored, what: What) -> bool {
    match what {
        What::Seen { map, width, height, rect } => all.mark(map, width, height, rect),
        What::Fact(fact) => all.learn(fact),
    }
}

#[derive(Default, Debug)]
pub struct Fog {
    explored: Explored,
    log: Log,
    earlier: Vec<Log>,
    saves: VecDeque<(u32, String)>,
    /// The frame expected next.
    next: Option<u64>,
    /// Time went back: `explored` is made anew when play goes on, not at every step back.
    stale: bool,
}

impl Fog {
    pub fn explored(&self) -> &Explored {
        &self.explored
    }

    /// Call this first in every frame.
    pub fn frame(&mut self, frame: u64, slot: Option<Slot>) {
        let expected = self.next.replace(frame + 1);
        match expected {
            Some(expected) if frame < expected => self.stepped_back(frame),
            // A jump ahead, or the first frame there is.
            Some(expected) if frame > expected => self.restart(Explored::default(), frame),
            _ => self.refresh(),
        }
        match slot {
            Some(Slot::Saved(key)) => {
                self.saves.retain(|s| s.0 != key);
                self.saves.push_back((key, self.explored.write()));
            }
            Some(Slot::Loaded(key)) => {
                self.stale = false;
                let found = self.saves.iter().find(|s| s.0 == key).map(|s| Explored::read(&s.1));
                self.explored = found.unwrap_or_default();
                let before = std::mem::replace(&mut self.log, Log::from(&self.explored, frame));
                self.earlier.push(before);
                if self.earlier.len() > EARLIER {
                    self.earlier.remove(0);
                }
            }
            None => {}
        }
    }

    /// Notes what this frame's picture shows of a map, in cells.
    pub fn seen(&mut self, map: i32, width: usize, height: usize, rect: Rect) {
        self.note(What::Seen { map, width, height, rect });
    }

    pub fn learn(&mut self, fact: u32) {
        self.note(What::Fact(fact));
    }

    fn note(&mut self, what: What) {
        note(&mut self.explored, what);
        self.log.push(self.next.map_or(0, |n| n - 1), what);
    }

    fn restart(&mut self, explored: Explored, frame: u64) {
        self.log = Log::from(&explored, frame);
        self.earlier.clear();
        self.explored = explored;
        self.stale = false;
    }

    fn stepped_back(&mut self, frame: u64) {
        while frame < self.log.start {
            match self.earlier.pop() {
                Some(before) => self.log = before,
                None => return self.restart(Explored::default(), frame),
            }
        }
        while self.log.marks.back().is_some_and(|m| m.0 >= frame) {
            self.log.marks.pop_back();
        }
        self.stale = true;
    }

    fn refresh(&mut self) {
        if std::mem::take(&mut self.stale) {
            self.explored = self.log.base.clone();
            for (_, what) in &self.log.marks {
                note(&mut self.explored, *what);
            }
        }
    }

    /// What goes into a saved state.
    pub fn save(&mut self) -> String {
        self.refresh();
        self.explored.write()
    }

    /// A saved state was loaded; `frame` is the next one played. Without a record nothing is explored.
    pub fn load(&mut self, record: Option<&str>, frame: u64) {
        self.restart(record.map(Explored::read).unwrap_or_default(), frame);
        self.next = Some(frame);
    }

    /// What is kept beside the game's own saves, a line for each. Call it once after each of them, with the checksums of
    /// all that are in the cartridge now: one record goes when there are too many, and it is none of these.
    pub fn keep(&mut self, there: &[u32]) -> String {
        if self.saves.len() > SAVES {
            if let Some(oldest) = self.saves.iter().position(|s| !there.contains(&s.0)) {
                self.saves.remove(oldest);
            }
        }
        self.saves.iter().map(|(key, record)| format!("{key:08x} {record}\n")).collect()
    }

    pub fn take_kept(&mut self, text: &str) {
        let read = |line: &str| {
            let (key, record) = line.split_once(' ')?;
            Some((u32::from_str_radix(key, 16).ok()?, record.to_string()))
        };
        self.saves = text.lines().filter_map(read).collect();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn see(fog: &mut Fog, frame: u64, x: i32, slot: Option<Slot>) {
        fog.frame(frame, slot);
        fog.seen(1, 100, 1, Rect { x0: x, y0: 0, x1: x, y1: 0 });
    }

    fn seen(fog: &Fog) -> Vec<i32> {
        (0..100).filter(|&x| fog.explored().map(1).is_some_and(|c| c.has(x, 0))).collect()
    }

    #[test]
    fn what_was_seen_goes_with_time() {
        let mut fog = Fog::default();
        for frame in 0..10 {
            see(&mut fog, frame, frame as i32, None);
        }
        see(&mut fog, 4, 50, None);
        fog.refresh();
        assert_eq!(seen(&fog), [0, 1, 2, 3, 50]);
        see(&mut fog, 5, 51, Some(Slot::Saved(7)));
        see(&mut fog, 6, 52, None);
        // The save holds what was seen before its own frame.
        see(&mut fog, 7, 60, Some(Slot::Loaded(7)));
        assert_eq!(seen(&fog), [0, 1, 2, 3, 50, 60]);
        // Back to before the load.
        see(&mut fog, 6, 70, None);
        fog.refresh();
        assert_eq!(seen(&fog), [0, 1, 2, 3, 50, 51, 70]);
        let state = fog.save();
        let mut other = Fog::default();
        other.load(Some(&state), 900);
        see(&mut other, 900, 80, None);
        assert_eq!(seen(&other), [0, 1, 2, 3, 50, 51, 70, 80]);
        other.take_kept(&fog.keep(&[7]));
        see(&mut other, 901, 90, Some(Slot::Loaded(7)));
        assert_eq!(seen(&other), [0, 1, 2, 3, 50, 90]);
        // Never seen before: nothing is known.
        see(&mut other, 902, 91, Some(Slot::Loaded(8)));
        assert_eq!(seen(&other), [91]);
    }

    /// What a load of this save brings back from the text that was kept.
    fn loaded(text: &str, key: u32) -> Vec<i32> {
        let mut fog = Fog::default();
        fog.take_kept(text);
        fog.frame(0, Some(Slot::Loaded(key)));
        seen(&fog)
    }

    /// One save in another slot, then this many in the first, whose checksums count from 0.
    fn many(saves: u32, other: u32, there: impl Fn(u32) -> Vec<u32>) -> (Fog, String) {
        let (mut fog, mut text) = (Fog::default(), String::new());
        see(&mut fog, 0, 40, None);
        see(&mut fog, 1, 41, Some(Slot::Saved(other)));
        fog.keep(&[other]);
        for n in 0..saves {
            see(&mut fog, n as u64 + 2, 42, Some(Slot::Saved(n)));
            text = fog.keep(&there(n));
        }
        (fog, text)
    }

    #[test]
    fn the_record_of_a_save_in_the_cartridge_stays() {
        let (mut fog, text) = many(33, 1000, |n| vec![n, 1000]);
        assert_eq!(text.lines().count(), SAVES);
        assert_eq!(loaded(&text, 1000), [40]);
        assert_eq!(loaded(&text, 32), [40, 41, 42]);
        // The oldest of the first slot went instead.
        assert_eq!((loaded(&text, 1), loaded(&text, 2)), (vec![], vec![40, 41, 42]));
        // The other slot is written over: its old record is now the oldest that may go.
        see(&mut fog, 35, 43, Some(Slot::Saved(1001)));
        let text = fog.keep(&[32, 1001]);
        assert_eq!(text.lines().count(), SAVES);
        assert_eq!((loaded(&text, 1000), loaded(&text, 2)), (vec![], vec![40, 41, 42]));
    }

    #[test]
    fn what_is_not_known_stays_unknown() {
        // Nothing is known of the cartridge: the oldest goes.
        let (_, text) = many(32, 1000, |_| Vec::new());
        assert_eq!((text.lines().count(), loaded(&text, 1000)), (SAVES, vec![]));
        // A save in the cartridge without a record gets none, and takes no other's place.
        let (_, text) = many(33, 1000, |n| vec![n, 1000, 5555]);
        assert_eq!((text.lines().count(), loaded(&text, 5555)), (SAVES, vec![]));
        // A damaged record tells nothing, and a line without a checksum is left out. More records than are kept now, as
        // brought over from an older version, are not cut down at once.
        let mut fog = Fog::default();
        let old: String = (0..40).map(|n| format!("{n:08x} 1;1:100:1:5,1\n")).collect();
        fog.take_kept(&format!("no line of ours\n000003e8 rubbish\n{old}"));
        fog.frame(0, Some(Slot::Saved(2000)));
        let text = fog.keep(&[1000, 2000]);
        assert_eq!(text.lines().count(), 41);
        assert_eq!((loaded(&text, 1000), loaded(&text, 0), loaded(&text, 1)), (vec![], vec![], vec![5]));
    }
}
