// SPDX-License-Identifier: GPL-3.0-only
use mdpages::ui::Page;
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::{Bytes, View};

#[derive(Clone, Copy, PartialEq)]
pub struct Laps {
    lap: i32,
    last: i32,
    best_lap: i32,
    best: i32,
    previous_best: Option<i32>,
}
mdpages::say::fields!(Laps { lap, last, best_lap, best, previous_best });

// The results screen at ROM offset $11942 reads MM SS 0m mm in packed decimal.
// The race code has already applied the finish-line correction at $B2EC.
fn milliseconds(record: u32) -> Option<i32> {
    let pair = |b: u8| {
        let (hi, lo) = (b >> 4, b & 15);
        (hi < 10 && lo < 10).then_some(i32::from(hi) * 10 + i32::from(lo))
    };
    let [m, s, tenths, rest] = record.to_be_bytes();
    let (minutes, seconds) = (pair(m)?, pair(s)?);
    if record == 0 || minutes >= 60 || seconds >= 60 || tenths > 9 {
        return None;
    }
    Some((minutes * 60 + seconds) * 1000 + i32::from(tenths) * 100 + pair(rest)?)
}

pub struct Reader;

impl View for Reader {
    type Seen = Option<Laps>;

    fn read(&mut self, _: &[u8], ram: &[u8], _: u64) -> Self::Seen {
        // The main loop calls the routine selected at $4C6A. Replay, split screen
        // and the other events use different routines. The clock starts at $3DFC
        // and stops on time out or the finish ($6C08).
        if ram.len() != 0x10000
            || ram.u32(2) != 0x884cbc
            || ram.u8(0xc310) != 5
            || ram.u8(0xc30e) & 0x31 != 0x10
        {
            return None;
        }
        // $7F88 counts the crossing. $3272 appends a time and updates the best.
        // $D00C resets the cursor. Never include a partial lap beyond it, even
        // when the game has put a time there for the results screen.
        let lap = ram.u16(0x902c);
        if !(1..5).contains(&lap) || ram.u16(0xc076) != 0xc200 + 4 * lap {
            return None;
        }
        let best = milliseconds(ram.u32(0xc254))?;
        let mut best_lap = lap;
        let mut previous_best = None;
        for n in 1..lap {
            let ms = milliseconds(ram.u32(0xc200 + 4 * (n - 1)))?;
            if previous_best.is_none_or(|old| ms < old) {
                previous_best = Some(ms);
                best_lap = n;
            }
        }
        let last = milliseconds(ram.u32(0xc200 + 4 * (lap - 1)))?;
        if best != last.min(previous_best.unwrap_or(last)) {
            return None;
        }
        if previous_best.is_some_and(|old| last < old) {
            best_lap = lap;
        }
        Some(Laps { lap, last, best_lap, best, previous_best })
    }
}

fn time(ms: i32) -> String {
    format!("{}:{:02}.{:03}", ms / 60000, ms / 1000 % 60, ms % 1000)
}

const STYLE: &str = "
.laps { height: 100%; overflow-y: auto; line-height: 1.25; color: #eeeff8; font-size: calc(4.5 * var(--mm)); }
.laps .line { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 0 .5em; padding: .25em .4em; background: #16243a; }
.laps b { color: #fff; font-weight: bold; font-size: calc(6 * var(--mm)); }
.laps .delta { margin: .4em; color: #ffcf55; font-weight: bold; }
";

#[derive(Default)]
pub struct Board {
    laps: Option<Laps>,
    changed: bool,
}

impl shared::pages::Follows for Board {}

impl Game for Board {
    type Ask = ();
    const STYLE: Style = Style { sheets: &[STYLE], letters: [4.5, 6.0], look: &[] };

    fn after_frame(&mut self, c: &Console, _: &mut Kept) {
        let next = Reader.read(c.rom, c.ram, c.frame);
        self.changed |= self.laps != next;
        self.laps = next;
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("laps", "Lap times")]
    }

    fn page<'a>(&'a self, _: &str, _: Room<'a>, p: &mut Page<'a, Act<()>>) {
        p.el("div", &["laps"], |p| {
            let Some(laps) = self.laps else {
                p.text("Finish a lap in a single-player five-lap race to see your time.");
                return;
            };
            p.el("div", &["line"], |p| {
                p.say("span", &[], &format!("Last · lap {}", laps.lap));
                p.say("b", &[], &time(laps.last));
            });
            let Some(previous) = laps.previous_best else {
                p.text("Your next lap will be compared with this one.");
                return;
            };
            let delta = laps.last - previous;
            let gap = delta.abs();
            let message = match delta.cmp(&0) {
                std::cmp::Ordering::Less => format!("New best by {}.{:03} s", gap / 1000, gap % 1000),
                std::cmp::Ordering::Equal => "Matched your best".to_owned(),
                std::cmp::Ordering::Greater => format!("{}.{:03} s off your best", gap / 1000, gap % 1000),
            };
            p.say("div", &["delta"], &message);
            p.el("div", &["line"], |p| {
                p.say("span", &[], &format!("Best this race · lap {}", laps.best_lap));
                p.say("b", &[], &time(laps.best));
            });
        });
    }

    fn ask(&mut self, _: (), _: &mut Kept) -> Option<&'static str> {
        None
    }
}
