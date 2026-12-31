// SPDX-License-Identifier: GPL-3.0-only
//! Tells the line of play from the console's memory, and keeps the record on it.
//!
//! The game counts ticks at $35E76, in its menus too ($80A8). It writes them down just before it makes a save ($BE1A), as
//! the first of what the save holds, and takes them from there after a restore, from its menu ($BF7C) or its title
//! ($1690A). A new party starts them at zero ($168E8). So the ticks run on for as long as play does, and after any jump
//! they say what happened: at zero a new party, at what is written down a restore. That number, with the place and the
//! party, is also the save's mark: the game writes the same bytes back that it saved ($F85C, $F946).
//!
//! The record's place is in the name that every saved state and rewind state carries, with the ticks at the time, so a
//! name that does not belong to the memory it came with is not believed.

use crate::floor::{beside, side, Exit, Floor};
use crate::record::{point_in, point_word, Record, Seen};
use crate::Here;
use mdpages::Bytes;
use shared::follow::Around;

const TICKS: usize = 0x35e76;
const SAVED_TICKS: usize = 0x3d3bc;
/// Between two frames, or between a jump and the first frame that shows it.
const STEP: u32 = 4;
/// A name is that of the frame before the state.
const NAME_STEP: u32 = 2 * STEP;

const NAME: &str = "beholder";
const FILE: &str = "beholder-map.txt";
/// Milliseconds between two writings of the record.
const EVERY: u64 = 10_000;

/// A new floor's square is in memory before the floor is ($1553C, $2ABF4), so a square counts once the party has stood
/// on it for this many frames, or has gone on from it.
const STOOD: u32 = 10;

fn party_at(slot: usize) -> usize {
    0x3cddc + slot * 0xf0
}

/// The floor, square and facing, and who is in the party with what experience.
fn mark(ram: &[u8]) -> u64 {
    let who = (0..6).flat_map(|slot| {
        let at = party_at(slot);
        [at + 1..at + 9, at + 0x28..at + 0x34]
    });
    let bytes = std::iter::once(0x3d37c..0x3d382).chain(who).flat_map(|range| &ram[range]);
    // FNV-1a.
    bytes.fold(0xcbf2_9ce4_8422_2325, |sum, &b| (sum ^ u64::from(b)).wrapping_mul(0x100_0000_01b3))
}

/// The mark of the save that these ticks were written down for.
fn save_mark(ram: &[u8]) -> u64 {
    (mark(ram) ^ u64::from(ram.u32(SAVED_TICKS))).wrapping_mul(0x100_0000_01b3)
}

/// The names of those who are in the party.
fn names(ram: &[u8]) -> [Option<[u8; 7]>; 6] {
    std::array::from_fn(|slot| {
        let at = party_at(slot);
        ram[at + 2..at + 9].try_into().ok().filter(|_| ram[at + 1] & 1 != 0)
    })
}

#[derive(Clone, Copy)]
struct Last {
    names: [Option<[u8; 7]>; 6],
    ticks: u32,
    saved: u32,
    mark: u64,
}

struct Standing {
    floor: usize,
    square: usize,
    seen: Seen,
    /// The way the party looked and the kind of face it looked at.
    ahead: Option<(usize, usize)>,
    frames: u32,
}

#[derive(Default)]
pub struct Watch {
    pub record: Record,
    pub walk: Walk,
    around: Option<Around>,
    /// The stored record could not be read. It is left as it is, and nothing is stored.
    pub locked: bool,
    last: Option<Last>,
    /// The name of the state that was loaded, until its memory is seen.
    named: Option<String>,
    /// A restore or a new party is under way: nothing is recorded until the ticks say which.
    between: bool,
    standing: Option<Standing>,
    /// Where the squares at the last place, on this floor, would take the party.
    exits: (usize, Vec<Exit>),
    unwritten: bool,
    written: u64,
}

/// Recent history belongs to one uninterrupted walk. Exploration records can
/// merge across ambiguous saves, but a route must never do so.
#[derive(Default)]
pub struct Walk {
    pub journal: crate::guide::Journal,
    pub finds: Vec<crate::heroes::Find>,
    pub locate: Option<crate::heroes::Find>,
    pub steps: Vec<(usize, usize)>,
    pub links: Vec<(usize, Exit)>,
    pending: Option<(usize, Exit)>,
}

fn adjacent(a: usize, b: usize) -> bool {
    (a % 32).abs_diff(b % 32) + (a / 32).abs_diff(b / 32) == 1
}

impl Walk {
    pub fn located(&self, floor: usize) -> Option<&crate::heroes::Find> {
        self.locate.as_ref().filter(|i| i.level == floor + 1 && self.finds.contains(i))
    }

    pub fn goal(&self, floor: usize) -> Option<(usize, usize)> {
        self.located(floor).map(|i| (floor, i.square)).or(self.journal.trace.filter(|t| t.0 == floor))
    }

    /// Reverse the part of this walk since the last sighting. Cancel
    /// detours only at a repeated square. A passage may have closed since.
    pub fn trail(&self, from: (usize, usize), to: (usize, usize)) -> Option<Vec<usize>> {
        if self.steps.last() != Some(&from) || from.0 != to.0 || from == to {
            return None;
        }
        let start = self.steps.iter().rposition(|&at| at == to)?;
        let mut path = Vec::new();
        for &(floor, n) in self.steps[start..].iter().rev() {
            if floor != from.0 || path.last().is_some_and(|&a| !adjacent(a, n)) {
                return None;
            }
            if let Some(i) = path.iter().position(|&here| here == n) {
                path.truncate(i + 1);
            } else {
                path.push(n);
            }
        }
        Some(path)
    }

    pub fn backtrack(&self, from: (usize, usize), to: (usize, usize)) -> Option<String> {
        let path = self.trail(from, to)?;
        let mut legs: Vec<(&str, usize)> = Vec::new();
        for step in path.windows(2) {
            let way = match step[1] as i32 - step[0] as i32 {
                -32 => "N", 1 => "E", 32 => "S", -1 => "W", _ => return None,
            };
            match legs.last_mut() {
                Some((previous, count)) if *previous == way => *count += 1,
                _ => legs.push((way, 1)),
            }
        }
        Some(legs.iter().map(|(w, n)| format!("{w} {n}")).collect::<Vec<_>>().join(", "))
    }

    fn settle(&mut self, floor: usize, square: usize) {
        if let Some((source, exit)) = self.pending.take() {
            if (exit.floor, exit.to) == (floor, square) {
                self.links.retain(|&(f, e)| (f, e.from) != (source, exit.from));
                if self.links.len() >= 32 {
                    self.links.remove(0);
                }
                self.links.push((source, exit));
            }
        }
        if self.steps.last() == Some(&(floor, square)) {
            return;
        }
        if self.steps.last().is_some_and(|&(f, n)| f != floor || !adjacent(n, square)) {
            self.steps.clear();
        }
        if self.steps.len() >= 256 {
            self.steps.remove(0);
        }
        self.steps.push((floor, square));
    }
}

fn new_id(around: &mut Option<Around>) -> u64 {
    let mut bytes = [0; 8];
    if let Some(around) = around {
        (around.random)(&mut bytes);
    }
    u64::from_le_bytes(bytes)
}

impl Watch {
    pub fn position(&self) -> Option<(usize, usize)> {
        self.standing.as_ref().filter(|s| s.frames >= STOOD).map(|s| (s.floor, s.square))
    }

    pub fn guide_action(&mut self, action: crate::guide::Action) {
        if let Some(at) = self.position() {
            let facing = self.standing.as_ref().and_then(|s| s.ahead).map(|(way, _)| way);
            self.walk.journal.act(at, facing, action);
        }
    }

    pub fn open(&mut self, around: Around) {
        self.walk = Walk::default();
        let record = match around.notes.note(FILE) {
            Ok(None) => Some(Record::default()),
            Ok(Some(bytes)) => std::str::from_utf8(&bytes).ok().and_then(Record::read),
            Err(()) => None,
        };
        self.locked = record.is_none();
        self.record = record.unwrap_or_default();
        self.record.begin(true);
        self.around = Some(around);
    }

    /// The name for states made from now on.
    pub fn name(&self) -> Option<String> {
        if self.named.is_some() {
            return self.named.clone();
        }
        let (last, partial) = (self.last?, u8::from(self.record.is_partial()));
        Some(format!("{NAME}:{}:{partial}:{:x}", point_word(self.record.at()), last.ticks))
    }

    pub fn jumped(&mut self, name: &str) {
        self.named = Some(name.into());
        self.walk = Walk::default();
        self.standing = None;
        self.exits.1.clear();
    }

    /// False while it is not known which party is in the memory: before the first, and until a restore is done.
    pub fn is_in_play(&self) -> bool {
        self.last.is_some() && self.named.is_none() && !self.between
    }

    /// Writes the record if there is something new and it is time to, or `now` is none.
    pub fn keep(&mut self, now: Option<u64>) {
        let due = now.is_none_or(|now| now.abs_diff(self.written) >= EVERY);
        if !self.unwritten || !due || self.locked {
            return;
        }
        if let Some(around) = &mut self.around {
            around.notes.keep_note(FILE, self.record.text().into_bytes());
            self.unwritten = false;
            self.written = now.unwrap_or(self.written);
        }
    }

    /// Goes to the point in a state's name, if it was made with this memory.
    fn believe(&mut self, name: &str, ticks: u32) -> bool {
        let words: Vec<&str> = name.split(':').collect();
        let [NAME, point, partial, then] = words[..] else { return false };
        let (Some(point), Ok(then)) = (point_in(point), u32::from_str_radix(then, 16)) else { return false };
        let fits = ticks.checked_sub(then).is_some_and(|d| d <= NAME_STEP);
        if fits {
            self.record.go(point, partial != "0");
        }
        fits
    }

    /// The ticks do not go on from what was seen before.
    fn arrive(&mut self, ram: &[u8], ticks: u32, saved: u32) {
        self.walk = Walk::default();
        self.between = false;
        self.standing = None;
        self.exits.1.clear();
        if saved > STEP && ticks.checked_sub(saved).is_some_and(|d| d <= STEP) {
            let around = &mut self.around;
            self.record.restored(save_mark(ram), || new_id(around));
            self.unwritten = true;
        } else {
            self.record.begin(ticks > STEP);
        }
    }

    /// After every frame. `here` is where the party walks, none while it does not. True: the map changed.
    pub fn observe(&mut self, ram: &[u8], here: Option<&Here>) -> bool {
        if ram.len() != 0x80000 {
            self.walk = Walk::default();
            self.exits.1.clear();
            self.standing = None;
            self.last = None;
            return true;
        }
        let now = Last { ticks: ram.u32(TICKS), saved: ram.u32(SAVED_TICKS), mark: mark(ram), names: names(ram) };
        let before = self.last.replace(now);
        if let Some(name) = self.named.take() {
            self.between = false;
            if !self.believe(&name, now.ticks) {
                self.arrive(ram, now.ticks, now.saved);
            }
            return true;
        }
        let Some(before) = before.filter(|b| now.ticks.checked_sub(b.ticks).is_some_and(|d| d <= STEP)) else {
            self.arrive(ram, now.ticks, now.saved);
            return true;
        };
        if now.saved != before.saved {
            self.standing = None;
            self.exits.1.clear();
            self.walk.pending = None;
            if (before.ticks..=now.ticks).contains(&now.saved) && now.mark == before.mark && !self.between {
                self.record.saved(save_mark(ram));
                self.unwritten = true;
                self.keep(None);
                return false;
            }
            // What a save holds is being put back; its ticks follow.
            self.walk = Walk::default();
            self.record.begin(true);
            self.between = true;
            return true;
        }
        // Members leave and join one at a time, so this is another party, or none.
        if !self.between && !now.names.iter().flatten().any(|name| before.names.contains(&Some(*name))) {
            self.walk = Walk::default();
            self.exits.1.clear();
            self.standing = None;
            self.record.begin(true);
            self.between = true;
            return true;
        }
        let Some(here) = here.filter(|_| !self.between) else {
            // The party may come back to another square.
            self.standing = self.standing.take().filter(|s| s.frames >= STOOD);
            return false;
        };
        self.stand(ram, here)
    }

    fn see(&mut self, floor: usize, square: usize, seen: Seen) -> bool {
        let around = &mut self.around;
        let fresh = self.record.see(floor, square, seen, || new_id(around));
        self.unwritten |= fresh;
        fresh
    }

    fn stand(&mut self, ram: &[u8], here: &Here) -> bool {
        let (floor, square) = (here.level as usize - 1, here.square as usize);
        let on = Floor(ram);
        let mut known = self.record.floors().floor(floor)[square];
        if let Some(s) = self.standing.as_ref().filter(|s| (s.floor, s.square) == (floor, square)) {
            known = s.seen.over(known);
        }
        let mut seen = Seen::default().on_foot().with_spot(on.plain_spot(square));
        // The picture shows what is ahead and at both sides, never what is behind.
        for way in [here.way + 3, here.way, here.way + 1].map(|w| w & 3) {
            let side = on.side(square, way);
            let hidden = matches!(side, side::SWITCH | side::SECRET) && known.side(way) != side;
            seen = seen.with_side(way, if hidden { side::WALL } else { side });
        }
        let ahead = on.ahead(square, here.way).map(|face| (here.way, face));
        let mut fresh = false;
        match self.standing.take() {
            Some(s) if (s.floor, s.square) == (floor, square) => {
                if s.ahead != ahead {
                    self.walk.journal.hint = 0;
                }
                let mut seen = seen.over(s.seen);
                // A switch that was used shows another face.
                if s.ahead != ahead && s.ahead.zip(ahead).is_some_and(|(a, b)| a.0 == b.0) && on.side(square, here.way) == side::SWITCH {
                    seen = seen.with_side(here.way, side::SWITCH);
                }
                self.standing = Some(Standing { frames: s.frames + 1, seen, ahead, ..s });
            }
            left => {
                if self.walk.locate.as_ref().is_some_and(|item| item.level != floor + 1) {
                    self.walk.locate = None;
                }
                self.walk.journal.hint = 0;
                self.walk.pending = None;
                if let Some(s) = left.as_ref() {
                    if s.floor == floor && adjacent(s.square, square) {
                        self.walk.settle(s.floor, s.square);
                    } else {
                        self.walk.steps.clear();
                        let mut matches = self.exits.1.iter().filter(|e| {
                            (e.floor, e.to) == (floor, square)
                                && (e.from == s.square || adjacent(s.square, e.from))
                        });
                        if let Some(&exit) = matches.next() {
                            if matches.next().is_none() && self.exits.0 == s.floor && s.frames >= STOOD {
                                self.walk.pending = Some((s.floor, exit));
                            }
                        }
                    }
                }
                let step = left.as_ref().filter(|s| s.floor == floor && adjacent(s.square, square))
                    .and_then(|s| (0..4).find(|&way| beside(s.square, way) == square));
                if let Some((s, way)) = left.zip(step) {
                    let secret = on.side(s.square, way) == side::SECRET;
                    fresh = self.see(s.floor, s.square, if secret { s.seen.with_side(way, side::SECRET) } else { s.seen });
                }
                self.exits = (floor, (0..4).map(|way| beside(square, way)).chain([square]).filter_map(|n| on.exit(n)).collect());
                self.standing = Some(Standing { floor, square, seen, ahead, frames: 1 });
            }
        }
        if let Some(s) = self.standing.as_ref().filter(|s| s.frames >= STOOD) {
            let (floor, square, seen, frames) = (s.floor, s.square, s.seen, s.frames);
            if frames == STOOD {
                if let Some((source, exit)) = self.walk.pending {
                    if (exit.floor, exit.to) == (floor, square) {
                        self.see(source, exit.from, Seen::default().on_foot().with_spot(exit.spot));
                    }
                }
                self.walk.settle(floor, square);
                fresh = true;
            }
            if (frames - STOOD) % 12 == 0 {
                fresh |= crate::heroes::remember(ram, floor + 1, square, &mut self.walk.finds);
                if self.walk.located(floor).is_none() {
                    self.walk.locate = None;
                }
            }
            fresh |= self.see(floor, square, seen);
        }
        fresh
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::record::{Point, SQUARES};
    use shared::follow::Notes;
    use std::cell::RefCell;
    use std::collections::BTreeMap;
    use std::rc::Rc;

    #[derive(Clone, Default)]
    struct Shelf(Rc<RefCell<BTreeMap<String, Vec<u8>>>>);

    impl Notes for Shelf {
        fn note(&self, name: &str) -> Result<Option<Vec<u8>>, ()> {
            Ok(self.0.borrow().get(name).cloned())
        }
        fn keep_note(&mut self, name: &str, bytes: Vec<u8>) {
            self.0.borrow_mut().insert(name.into(), bytes);
        }
    }

    /// The console and the program, with made-up memory.
    #[derive(Clone)]
    struct Console(Vec<u8>);

    impl Console {
        fn put(&mut self, at: usize, value: u32) {
            self.0[at..at + 4].copy_from_slice(&value.to_be_bytes());
        }

        fn new_party(&mut self, name: &[u8; 4]) {
            self.0[party_at(0) + 1] = 1;
            self.0[party_at(0) + 2..party_at(0) + 6].copy_from_slice(name);
            self.put(TICKS, 0);
        }

        fn to(&mut self, square: i32) -> Here {
            self.0[0x3d37e..0x3d380].copy_from_slice(&(square as u16).to_be_bytes());
            Here { level: 1, square, way: 0, facing: "north", members: Default::default() }
        }

        fn stand(&mut self, watch: &mut Watch, square: i32) {
            let here = self.to(square);
            for _ in 0..STOOD + 2 {
                self.put(TICKS, self.0.u32(TICKS) + 1);
                watch.observe(&self.0, Some(&here));
            }
        }

        /// The ticks are written down, then some frames of the menu pass.
        fn save(&mut self, watch: &mut Watch) -> Vec<u8> {
            self.put(SAVED_TICKS, self.0.u32(TICKS));
            for _ in 0..3 {
                watch.observe(&self.0, None);
                self.put(TICKS, self.0.u32(TICKS) + 1);
            }
            self.0.clone()
        }

        /// The place and the party come first, and the ticks some frames later.
        fn restore(&mut self, watch: &mut Watch, save: &[u8]) {
            for range in [0x3d37c..0x3d3dc, 0x3cddc..0x3d37c] {
                self.0[range.clone()].copy_from_slice(&save[range]);
            }
            for _ in 0..3 {
                self.put(TICKS, self.0.u32(TICKS) + 1);
                watch.observe(&self.0, None);
            }
            self.put(TICKS, self.0.u32(SAVED_TICKS));
            watch.observe(&self.0, None);
        }
    }

    fn program(shelf: &Shelf, seed: u8) -> Watch {
        let mut watch = Watch::default();
        let mut next = seed;
        let random = move |bytes: &mut [u8]| {
            next += 1;
            bytes.fill(next);
        };
        watch.open(Around { notes: Box::new(shelf.clone()), random: Box::new(random) });
        watch
    }

    fn walked(watch: &Watch) -> Vec<usize> {
        let floor = watch.record.floors().floor(0);
        (0..SQUARES).filter(|&n| floor[n].walked()).collect()
    }

    #[test]
    fn no_party_and_no_save_sees_the_map_of_another() {
        let shelf = Shelf::default();
        let mut watch = program(&shelf, 0);
        let mut console = Console(vec![0; 0x80000]);
        // The title screen.
        console.put(TICKS, 900);
        watch.observe(&console.0, None);

        // One party walks, saves in the game, walks on and saves the state.
        console.new_party(b"Ada ");
        console.stand(&mut watch, 490);
        console.stand(&mut watch, 458);
        let save = console.save(&mut watch);
        console.stand(&mut watch, 426);
        let (state, name) = (console.clone(), watch.name().unwrap());
        console.stand(&mut watch, 394);
        assert_eq!(walked(&watch), [394, 426, 458, 490]);
        assert_eq!(watch.record.floors().floor(0)[490].side(0), side::WALL);
        assert_eq!(watch.record.floors().floor(0)[490].side(2), 0, "what is behind was not seen");
        assert!(!watch.record.is_partial());

        // Another begins with an empty map, and saves too.
        console.new_party(b"Bea ");
        console.stand(&mut watch, 490);
        console.stand(&mut watch, 490);
        console.stand(&mut watch, 491);
        assert_eq!(walked(&watch), [490, 491]);
        let other = console.save(&mut watch);

        // Back to the first by its save, by its state, and by its save after the program was closed.
        console.restore(&mut watch, &save);
        assert_eq!(walked(&watch), [458, 490]);
        console.stand(&mut watch, 459);
        assert_eq!(walked(&watch), [458, 459, 490]);
        watch.jumped(&name);
        console = state.clone();
        console.stand(&mut watch, 426);
        assert_eq!(walked(&watch), [426, 458, 490]);
        console.restore(&mut watch, &other);
        assert_eq!(walked(&watch), [490, 491]);
        watch.keep(None);
        let mut watch = program(&shelf, 100);
        console = Console(vec![0; 0x80000]);
        watch.observe(&console.0, None);
        console.restore(&mut watch, &save);
        assert_eq!(walked(&watch), [458, 490]);
        assert!(!watch.record.is_partial());

        // A name with another state's memory, and a save that was never seen being made: nothing, and it says so.
        watch.jumped(&name);
        console.put(TICKS, 5000);
        console.stand(&mut watch, 700);
        assert_eq!(walked(&watch), [700]);
        assert!(watch.record.is_partial());
        let mut strange = save.clone();
        strange[SAVED_TICKS + 3] ^= 0x40;
        console.restore(&mut watch, &strange);
        assert!(walked(&watch).is_empty() && watch.record.is_partial());

        // Other names before the ticks begin again: the next party is being made.
        console.stand(&mut watch, 700);
        console.0[party_at(0) + 2] = b'Z';
        console.stand(&mut watch, 701);
        assert!(walked(&watch).is_empty() && !watch.is_in_play());

        // The same save from two maps: only what both have.
        watch.record.go(Some(Point { run: u64::from_le_bytes([1; 8]), items: 1 }), false);
        watch.record.saved(save_mark(&save));
        console.restore(&mut watch, &save);
        assert_eq!(walked(&watch), [490]);
        assert!(watch.record.is_partial());
    }

    #[test]
    fn a_record_that_cannot_be_read_stays_as_it_is() {
        let shelf = Shelf::default();
        shelf.0.borrow_mut().insert(FILE.into(), b"eye-of-the-beholder map 2\n".to_vec());
        let mut watch = program(&shelf, 0);
        let mut console = Console(vec![0; 0x80000]);
        console.put(TICKS, 900);
        watch.observe(&console.0, None);
        console.new_party(b"Ada ");
        console.stand(&mut watch, 490);
        watch.keep(None);
        assert_eq!(walked(&watch), [490]);
        assert!(watch.locked && shelf.0.borrow()[FILE] == b"eye-of-the-beholder map 2\n");
    }

    #[test]
    fn the_next_floors_square_is_not_put_on_this_floor() {
        let mut watch = program(&Shelf::default(), 0);
        let mut console = Console(vec![0; 0x80000]);
        console.put(TICKS, 900);
        watch.observe(&console.0, None);
        console.new_party(b"Ada ");
        console.stand(&mut watch, 754);
        let here = console.to(755);
        watch.observe(&console.0, Some(&here));
        watch.observe(&console.0, None);
        assert_eq!(walked(&watch), [754]);
    }
}
