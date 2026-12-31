// SPDX-License-Identifier: GPL-3.0-only
//! Speech changes in this visit to a level. Nothing here goes into a save.

use crate::status::SPEECH;
use shared::ecco::heard::Heard;
use shared::Bytes;
use std::collections::VecDeque;

// Keep the inputs to Heard, including the speaker's position at the time
// of speaking. Reading its current position would move old pins on rewind.
const PLACE: usize = 0x0e;
const SAYS: usize = 0x41;
// Keep this many recent changes and at most as many older speaker/message pairs.
const LIMIT: usize = 256;

struct Change {
    frame: u64,
    number: u8,
    pointer: u32,
    position: [u8; 8],
    says: u8,
    initial: bool,
}

impl Change {
    fn matches(&self, number: u8, pointer: u32) -> bool {
        self.number == number && (SPEECH.record)(self.pointer) == (SPEECH.record)(pointer)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn words() -> Vec<u8> {
        let mut rom = vec![0; 0x7000];
        for number in 1..=3usize {
            let table = SPEECH.texts as usize + 4 * number;
            let at = 0x6800 + 2 * number;
            rom[table..table + 4].copy_from_slice(&(at as u32).to_be_bytes());
            rom[at] = b'A' + number as u8;
        }
        rom
    }

    fn message(number: u8, x: u32) -> Vec<u8> {
        let mut ram = vec![0; 0x10000];
        let speaker = 0xc000 + usize::from(number) * 0x80;
        ram[SPEECH.number as usize] = number;
        let pointer = SPEECH.speaker as usize;
        ram[pointer..pointer + 4].copy_from_slice(&(0xffff0000 | speaker as u32).to_be_bytes());
        ram[speaker + SAYS] = number;
        let at = speaker + PLACE;
        ram[at..at + 4].copy_from_slice(&(x << 10).to_be_bytes());
        ram
    }

    #[test]
    fn rewind_replaces_the_redrawn_frame_and_restores_the_original_speaker() {
        let (mut history, mut heard, rom) = (History::default(), Heard::default(), words());
        history.observe(&mut heard, &rom, &message(1, 10), 10, 1, true);
        history.observe(&mut heard, &rom, &message(2, 20), 20, 1, true);
        history.observe(&mut heard, &rom, &message(1, 30), 21, 1, true);
        assert_eq!(heard.places().collect::<Vec<_>>(), [[20, 0], [30, 0]]);
        history.rollback(&mut heard, &rom, 20);
        history.observe(&mut heard, &rom, &message(2, 25), 21, 1, true);
        assert_eq!(heard.places().collect::<Vec<_>>(), [[10, 0], [20, 0]]);
        assert!(heard.numbers(1, [100, 100]).is_some());
        history.rollback(&mut heard, &rom, 10);
        history.observe(&mut heard, &rom, &message(3, 40), 21, 1, true);
        history.rollback(&mut heard, &rom, 20);
        assert_eq!(heard.places().collect::<Vec<_>>(), [[10, 0]]);
        assert_eq!(heard.texts().count(), 1);
    }

    #[test]
    fn a_crossing_a_load_and_a_restart_do_not_share_clues() {
        let (mut history, mut heard, rom) = (History::default(), Heard::default(), words());
        history.observe(&mut heard, &rom, &message(1, 10), 10, 1, true);
        history.observe(&mut heard, &rom, &message(1, 10), 11, 2, false);
        history.observe(&mut heard, &rom, &message(1, 10), 12, 2, true);
        history.observe(&mut heard, &rom, &message(2, 20), 13, 2, true);
        history.rollback(&mut heard, &rom, 12);
        assert_eq!(heard.texts().count(), 0);
        history.observe(&mut heard, &rom, &message(2, 20), 13, 2, true);
        history.clear(&mut heard);
        history.observe(&mut heard, &rom, &message(3, 30), 40, 2, true);
        history.rollback(&mut heard, &rom, 13);
        assert_eq!(heard.places().count(), 0);
        history.observe(&mut heard, &rom, &message(1, 10), 20, 2, true);
        history.observe(&mut heard, &rom, &[], 1, 2, false);
        assert_eq!(heard.places().count(), 0);
    }
}

#[derive(Default)]
pub(super) struct History {
    frame: u64,
    level: Option<i32>,
    previous: Option<i32>,
    older: VecDeque<Change>,
    changes: VecDeque<Change>,
}

impl History {
    pub fn clear(&mut self, heard: &mut Heard) {
        *self = Self::default();
        heard.forget();
    }

    pub fn observe(&mut self, heard: &mut Heard, rom: &[u8], ram: &[u8], frame: u64, level: i32, shown: bool) {
        // A power cycle restarts the counter without a jump notification.
        if frame < self.frame {
            self.clear(heard);
        }
        self.frame = frame;
        if self.level != Some(level) {
            self.previous = self.level.replace(level);
            self.older.clear();
            self.changes.clear();
            heard.forget();
        }
        // The chart can still be showing the previous level for a few frames.
        if !shown { return }
        let number = ram.u8(SPEECH.number) as u8;
        let pointer = ram.u32(SPEECH.speaker);
        let last = self.changes.back().or(self.older.back());
        if last.is_some_and(|c| c.matches(number, pointer)) {
            return;
        }
        let initial = last.is_none();
        if initial {
            self.begin(heard, rom);
        }
        let mut change = Change { frame, number, pointer, position: [0; 8], says: 0, initial };
        if let Some(record) = (SPEECH.record)(pointer) {
            let at = record as usize + PLACE;
            let Some(position) = ram.get(at..at + 8) else { return };
            change.position.copy_from_slice(position);
            change.says = ram.u8(record + SAYS as i32) as u8;
        }
        if self.changes.len() == LIMIT {
            // Heard keeps the latest place for each pair, in speech order.
            // Compact only the part outside the exact rewind window.
            if let Some(old) = self.changes.pop_front() {
                self.older.retain(|c| !c.matches(old.number, old.pointer));
                if self.older.len() == LIMIT {
                    self.older.pop_front();
                }
                self.older.push_back(old);
            }
        }
        self.changes.push_back(change);
        heard.follow(&SPEECH, rom, ram, level);
    }

    fn begin(&self, heard: &mut Heard, rom: &[u8]) {
        // Preserve Heard's distinction between loading into a level and
        // crossing a boundary with the old message still in the record.
        if let Some(previous) = self.previous {
            heard.follow(&SPEECH, rom, &[], previous);
        }
    }

    pub fn rollback(&mut self, heard: &mut Heard, rom: &[u8], frame: u64) {
        self.frame = frame;
        let Some(level) = self.level else { return };
        if self.changes.back().or(self.older.back()).is_none_or(|c| c.frame <= frame) { return }
        self.changes.retain(|c| c.frame <= frame);
        // Earlier occurrences may have been replaced inside the compacted
        // part. Never use that snapshot before its last observation.
        if self.older.back().is_some_and(|c| c.frame > frame) {
            self.older.clear();
        }
        heard.forget();
        let Some(first) = self.older.front().or(self.changes.front()) else { return };
        if first.initial {
            self.begin(heard, rom);
        } else {
            // The original arrival was superseded. A later speech must not
            // be mistaken for a message carried over from another level.
            heard.follow(&SPEECH, rom, &[], level);
        }
        // Private scratch for the shared reader only. Replay changes in order
        // so a repeated message also restores the earlier order and place.
        let mut scratch = vec![0; 0x10000];
        for c in self.older.iter().chain(&self.changes) {
            if let Some(record) = (SPEECH.record)(c.pointer) {
                let at = record as usize + PLACE;
                scratch[at..at + 8].copy_from_slice(&c.position);
                scratch[record as usize + SAYS] = c.says;
            }
            scratch[SPEECH.number as usize] = c.number;
            let at = SPEECH.speaker as usize;
            scratch[at..at + 4].copy_from_slice(&c.pointer.to_be_bytes());
            heard.follow(&SPEECH, rom, &scratch, level);
        }
    }
}
