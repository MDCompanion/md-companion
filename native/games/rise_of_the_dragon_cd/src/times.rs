// SPDX-License-Identifier: GPL-3.0-only
//! When each thing was learned. The game remembers that something happened but not when, so the pages note it while they
//! watch. A time holds only as long as they saw the play go on without a break from that moment: after a load it is
//! gone, unless the saved state brought its own notes.

use crate::story::{clears, flagged, rooms_of, Story, BEGUN, EVENTS};

/// The time of each event as the game packs it; 0: not yet.
pub type Log = [u32; EVENTS];
/// It happened, but nobody saw when.
pub const UNKNOWN: u32 = 1;

/// The course that goes on: the notes as they stood from each frame on in which they changed.
#[derive(Default)]
pub struct Times(Vec<(u64, Log)>);

/// Whether `log` says exactly what the game says, and nothing later than now.
fn fits(log: &Log, happened: &[bool; EVENTS], now: u32) -> bool {
    (0..EVENTS).all(|i| log[i] <= now && (!flagged(i) || happened[i] == (log[i] != 0)))
}

impl Times {
    pub fn now(&self) -> Option<&Log> {
        self.0.last().map(|l| &l.1)
    }

    pub fn end(&mut self) {
        self.0.clear();
    }

    /// A rewind to a frame of this very course: what was noted by then is still seen without a break.
    pub fn goes_back(&mut self, frame: u64, happened: &[bool; EVENTS], now: u32) -> bool {
        self.0.retain(|l| l.0 <= frame);
        self.now().is_some_and(|log| fits(log, happened, now))
    }

    /// After a break. `exact` are the notes that came with a saved state.
    pub fn begin(&mut self, frame: u64, story: &Story, happened: &[bool; EVENTS], exact: Option<Log>) {
        let log = exact.filter(|log| fits(log, happened, story.clock)).unwrap_or_else(|| {
            let mut log = happened.map(|h| if h { UNKNOWN } else { 0 });
            if story.fresh() {
                log[BEGUN] = story.clock;
            }
            log
        });
        self.0 = vec![(frame, log)];
    }

    /// `happened` at `now`, as play goes on.
    pub fn follow(&mut self, frame: u64, happened: &[bool; EVENTS], now: u32) {
        let Some(&(_, before)) = self.0.last() else { return };
        let mut log = before;
        for i in 0..EVENTS {
            if happened[i] && log[i] == 0 {
                log[i] = now;
            } else if clears(i) && !happened[i] {
                log[i] = 0;
            }
        }
        if log != before {
            self.0.push((frame, log));
        }
    }
}

pub fn line(log: &Log) -> String {
    log.iter().map(|t| format!("{t:x}")).collect::<Vec<_>>().join(",")
}

pub fn parse(line: &str) -> Option<Log> {
    let times: Vec<u32> = line.split(',').map(|t| u32::from_str_radix(t, 16)).collect::<Result<_, _>>().ok()?;
    times.try_into().ok()
}

/// Scenes whose scripts set the clock themselves: Karyn's date, sleep at home and outside, the cell.
const CLOCK_SCENES: [&str; 5] = ["KDATE", "SLPBED", "SLPOUT", "SYAKU", "TAIHO"];
/// The scenes that the program opens after its two arcade fights, with the one before.
const FIGHTS: [(&str, &str); 3] = [("HELPJK", "HELPEDJK"), ("DREVL1", "BLWIN"), ("DREVL1", "DKILBL")];
/// The most that one press on the clock buttons of the inventory adds, and the minute that may pass meanwhile.
const LONGEST_WAIT: i32 = 61;

/// What one reading of the game must follow from.
pub struct Point {
    room: String,
    /// The room that the program returns to after a scene.
    back: String,
    clock: u32,
    trip: i32,
    happened: [bool; EVENTS],
}

impl Point {
    pub fn of(story: &Story, happened: &[bool; EVENTS]) -> Point {
        Point { room: story.room_name().into(), back: story.back().into(), clock: story.clock, trip: story.trip(), happened: *happened }
    }

    /// Whether the game can have come from here to `story` by play alone. When in doubt it did not.
    pub fn leads_to(&self, story: &Story, happened: &[bool; EVENTS]) -> bool {
        self.clock_goes_on(story) && self.room_goes_on(story) && self.marks_go_on(story, happened)
    }

    /// By the running minute, the trip just begun, the clock buttons of the inventory or a scene that sets the clock.
    fn clock_goes_on(&self, story: &Story) -> bool {
        if CLOCK_SCENES.iter().any(|s| *s == self.room || *s == story.room_name()) {
            return true;
        }
        let Some(passed) = story.minutes_since(self.clock) else { return false };
        let trip = if story.trip() == 0 { self.trip } else { 0 };
        (0..=1).contains(&(passed - trip)) || story.inventory() && (0..=LONGEST_WAIT).contains(&passed)
    }

    /// By a door, which notes the room it leaves; by a planned scene, which notes the room to return to; by that return.
    fn room_goes_on(&self, story: &Story) -> bool {
        let room = story.room_name();
        room == self.room || story.came_from() == self.room || story.back() == self.room || room == self.back || FIGHTS.iter().any(|f| f.0 == self.room && f.1 == room)
    }

    /// A mark comes only in a room whose script sets it, and only the marks of the date go again, where a script says so.
    fn marks_go_on(&self, story: &Story, happened: &[bool; EVENTS]) -> bool {
        let here = |rooms: &[&str]| rooms.iter().any(|r| *r == self.room || *r == story.room_name());
        (0..EVENTS).filter(|&i| flagged(i)).all(|i| match (self.happened[i], happened[i]) {
            (false, true) => here(rooms_of(i)),
            (true, false) => clears(i) && here(&["RECORD", "KDATE", "CDYDATE", "JQDED"]),
            _ => true,
        })
    }
}
