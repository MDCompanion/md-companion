// SPDX-License-Identifier: GPL-3.0-only
//! Every level's map as it was when a player was last there, kept between plays.

use super::read::CELLS;
use mdpages::Kept;
use shared::serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet, VecDeque};

#[derive(Clone)]
pub struct KeptLevel {
    pub seed: i32,
    pub words: Vec<u16>,
    pub seen: Vec<bool>,
    /// Slot, kind, X and Y of what lay on it.
    pub items: Vec<(i32, i32, i32, i32)>,
    pub lifts: Vec<(i32, i32)>,
    /// Where the ship piece was.
    pub piece: Option<(i32, i32)>,
}

/// The name of a level's record.
pub fn name(level: i32) -> String {
    format!("level-{level}")
}

impl KeptLevel {
    fn new(seed: i32) -> KeptLevel {
        KeptLevel { seed, words: vec![0; CELLS], seen: vec![false; CELLS], items: Vec::new(), lifts: Vec::new(), piece: None }
    }

    /// Reads the record's JSON; `seen` is kept as pairs of a value and how often.
    fn read(text: &str) -> Option<KeptLevel> {
        let v: Value = shared::serde_json::from_str(text).ok()?;
        let number = |v: &Value| v.as_i64().map(|n| n as i32);
        let numbers = |v: &Value| v.as_array()?.iter().map(number).collect::<Option<Vec<i32>>>();
        let place = |v: &Value| Some((number(&v["x"])?, number(&v["y"])?));
        let mut k = KeptLevel::new(number(&v["seed"])?);
        let words = numbers(&v["words"])?;
        let seen: Vec<bool> = numbers(&v["seen"])?.chunks_exact(2).flat_map(|p| std::iter::repeat_n(p[0] != 0, p[1].clamp(0, CELLS as i32) as usize)).collect();
        if words.len() != CELLS || seen.len() != CELLS {
            return None;
        }
        k.words = words.iter().map(|&w| w as u16).collect();
        k.seen = seen;
        for i in v["items"].as_array()? {
            let (x, y) = place(i)?;
            k.items.push((number(&i["slot"])?, number(&i["kind"])?, x, y));
        }
        k.lifts = v["lifts"].as_array()?.iter().map(place).collect::<Option<_>>()?;
        k.piece = place(&v["piece"]);
        Some(k)
    }

    fn write(&self, level: i32) -> String {
        let mut seen: Vec<(u8, i32)> = Vec::new();
        for &s in &self.seen {
            match seen.last_mut() {
                Some(run) if run.0 == s as u8 => run.1 += 1,
                _ => seen.push((s as u8, 1)),
            }
        }
        let place = |&(x, y): &(i32, i32)| json!({ "x": x, "y": y });
        json!({
            "level": level,
            "seed": self.seed,
            "words": self.words,
            "seen": seen.iter().flat_map(|&(v, n)| [v as i32, n]).collect::<Vec<_>>(),
            "items": self.items.iter().map(|&(slot, kind, x, y)| json!({ "slot": slot, "kind": kind, "x": x, "y": y })).collect::<Vec<_>>(),
            "lifts": self.lifts.iter().map(place).collect::<Vec<_>>(),
            "piece": self.piece.as_ref().map(place),
        })
        .to_string()
    }
}

#[derive(Default)]
pub struct Records {
    levels: BTreeMap<i32, KeptLevel>,
    unsaved: BTreeSet<i32>,
    covers: [u32; 27],
    frame: Option<u64>,
    history: VecDeque<Change>,
    expired: [u64; 27],
    /// A state was just loaded and its counts are not yet known.
    loaded: bool,
    /// A bit for each level with nothing visited in the loaded state.
    spared: u32,
}

// The ground and its marks belong together. Only keep the old level on a
// change, and only in memory for this stretch of play.
struct Change {
    frame: u64,
    level: i32,
    before: Option<KeptLevel>,
    cover: u32,
}

impl Records {
    pub fn new(kept: &Kept) -> Records {
        let levels = (0..=26).filter_map(|l| Some((l, KeptLevel::read(kept.get(&name(l))?)?))).collect();
        Records { levels, ..Self::default() }
    }

    /// Loads and power cycles start a separate timeline. A power cycle leaves
    /// the ordinary new-game check in place, with its previous cover counts.
    pub fn break_history(&mut self) {
        self.history.clear();
        self.expired.fill(0);
        self.frame = None;
        self.loaded = false;
        self.spared = 0;
    }

    /// A loaded state may be older than the ground on the map, which stays.
    pub fn load(&mut self) {
        self.break_history();
        self.loaded = true;
    }

    /// True once after a load: takes the counts as they are and wipes nothing.
    pub fn learn(&mut self, bits: impl Fn(i32) -> u32) -> bool {
        if !std::mem::take(&mut self.loaded) {
            return false;
        }
        for (level, cover) in self.covers.iter_mut().enumerate() {
            *cover = bits(level as i32);
            self.spared |= u32::from(*cover == 0) << level;
        }
        true
    }

    /// On release the console draws one replacement frame. Undo even a
    /// change on that frame before sampling it again.
    pub fn begin_frame(&mut self, frame: u64) -> bool {
        if frame <= 1 {
            self.break_history();
        }
        if self.frame.replace(frame).is_none_or(|last| frame > last) {
            return false;
        }
        while self.history.back().is_some_and(|change| change.frame >= frame) {
            let change = self.history.pop_back().unwrap();
            self.covers[change.level as usize] = change.cover;
            if let Some(old) = change.before {
                self.levels.insert(change.level, old);
            } else {
                self.levels.remove(&change.level);
            }
            self.unsaved.insert(change.level);
        }
        // Beyond the retained history, hide only levels whose old contents
        // cannot be reconstructed. Never expose a later visit.
        for (level, through) in self.expired.iter_mut().enumerate() {
            if *through >= frame {
                *through = 0;
                self.covers[level] = 0;
                self.levels.remove(&(level as i32));
                self.unsaved.insert(level as i32);
            }
        }
        true
    }

    pub fn levels(&self) -> Vec<i32> {
        self.levels.keys().copied().collect()
    }

    pub fn get(&self, level: i32) -> Option<&KeptLevel> {
        self.levels.get(&level)
    }

    /// The record of the level a player stands on, begun anew when it is another game's.
    pub fn level(&mut self, level: i32, seed: i32) -> &mut KeptLevel {
        let k = self.levels.entry(level).or_insert_with(|| KeptLevel::new(seed));
        if k.seed != seed {
            *k = KeptLevel::new(seed);
        }
        k
    }

    pub fn changed(&mut self, level: i32, before: Option<KeptLevel>) {
        self.unsaved.insert(level);
        self.remember(level, before);
    }

    fn remember(&mut self, level: i32, before: Option<KeptLevel>) {
        let Some(frame) = self.frame else { return };
        // Cover, upper picture and lower picture can all change one level
        // in the same sample. Only the version before the first change matters.
        if self.history.iter().rev().take_while(|c| c.frame == frame).any(|c| c.level == level) {
            return;
        }
        // Keep the longest rewind setting (five minutes), with headroom
        // for the console's fractional frame rate and one replacement frame.
        const WINDOW: u64 = 5 * 60 * 61;
        while self.history.front().is_some_and(|c| frame.saturating_sub(c.frame) > WINDOW) {
            let old = self.history.pop_front().unwrap();
            self.expired[old.level as usize] = old.frame;
        }
        self.history.push_back(Change { frame, level, before, cover: self.covers[level as usize] });
    }

    pub fn cover(&mut self, level: i32, bits: u32, current: bool) {
        let was = self.covers[level as usize];
        // A count that falls is a new game, also one begun after a load.
        if bits < was {
            self.spared = 0;
        }
        let forget = (bits == 0 && !current && self.spared & (1 << level) == 0) || bits < was;
        let Some(k) = self.levels.get_mut(&level) else { return };
        let clear = forget && k.seen.contains(&true);
        if bits == was && !clear {
            return;
        }
        let before = k.clone();
        if clear {
            k.seen.fill(false);
            self.unsaved.insert(level);
        }
        self.remember(level, Some(before));
        self.covers[level as usize] = bits;
    }

    pub fn save(&mut self, kept: &mut Kept) {
        for level in std::mem::take(&mut self.unsaved) {
            if let Some(k) = self.levels.get(&level) {
                kept.set(&name(level), &k.write(level));
            } else if kept.get(&name(level)).is_some() {
                kept.set(&name(level), "");
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn visit(records: &mut Records, frame: u64, cell: usize) {
        records.begin_frame(frame);
        let before = records.get(1).cloned();
        records.level(1, 42).seen[cell] = true;
        records.changed(1, before);
    }

    #[test]
    fn rewind_keeps_earlier_ground_and_replaces_the_discarded_branch() {
        let mut records = Records::default();
        let mut kept = Kept::default();
        visit(&mut records, 7, 0);
        records.cover(1, 2, true);
        records.begin_frame(11);
        records.cover(1, 3, true);
        let before = records.get(1).cloned();
        records.level(1, 42).seen[1] = true;
        records.level(1, 42).piece = Some((10, 20));
        records.changed(1, before);
        records.level(2, 43).seen[0] = true;
        records.changed(2, None);
        records.save(&mut kept);

        assert!(records.begin_frame(9));
        records.cover(1, 2, true);
        visit(&mut records, 11, 2);
        records.save(&mut kept);
        let saved = Records::new(&kept);
        let level = saved.get(1).unwrap();
        assert_eq!(&level.seen[..3], &[true, false, true]);
        assert!(level.piece.is_none());
        assert!(saved.get(2).is_none());
        assert!(records.begin_frame(11));
        assert_eq!(&records.get(1).unwrap().seen[..3], &[true, false, false]);
    }

    #[test]
    fn forward_restart_and_power_cycle_do_not_replay_old_ground() {
        for boundary in [0, 1] {
            let mut records = Records::default();
            visit(&mut records, 7, 0);
            records.cover(1, 2, true);
            visit(&mut records, 11, 1);
            match boundary {
                0 => assert!(!records.begin_frame(15)),
                _ => assert!(!records.begin_frame(1)),
            }
            records.cover(1, 1, true);
            assert!(!records.get(1).unwrap().seen.contains(&true));
        }
    }

    #[test]
    fn a_load_keeps_the_ground_until_a_new_game() {
        let mut records = Records::default();
        visit(&mut records, 7, 0);
        records.level(2, 43).seen[0] = true;
        records.cover(1, 3, true);
        records.cover(2, 2, false);

        records.load();
        assert!(!records.begin_frame(5));
        assert!(records.learn(|level| u32::from(level == 1)));
        // The sample after it: level 2 has nothing visited in this state.
        assert!(!records.learn(|_| 0));
        records.cover(1, 1, true);
        records.cover(2, 0, false);
        assert!(records.get(1).unwrap().seen[0]);
        assert!(records.get(2).unwrap().seen[0]);

        // A new game straight after: a count falls, then every level is dark.
        records.cover(1, 0, true);
        records.cover(2, 0, false);
        assert!(!records.get(1).unwrap().seen[0]);
        assert!(!records.get(2).unwrap().seen[0]);
    }
}
