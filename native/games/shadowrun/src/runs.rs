// SPDX-License-Identifier: GPL-3.0-only
//! Shadowruns: the one on offer or under way, the taxi, and a log of the runs taken with nuyen and karma over time.
//!
//! The run's record at $FFFBEC holds a type ($FFFF for none), the district and place to collect from, those to deliver to,
//! and the pay. The game writes it while the fixer names the pay, clears it when the player refuses or is paid, and does not
//! mark it when they accept: a run counts as taken once the player has left the area with it, or carries the package.

use crate::names::{district, district_or_number, place, place_or_number, DISTRICTS, WAYS_IN};
use shared::serde_json::{json, Value};
use shared::Bytes;
use std::collections::HashMap;

const RUN: i32 = 0xfbec;
/// 1 from the moment the package or the client is collected until the run ends.
const CARRYING: i32 = 0xfc1c;

pub fn is_carrying(ram: &[u8]) -> bool {
    ram.u8(CARRYING) == 1
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Run {
    pub kind: i32,
    /// District and place.
    pub from: (i32, i32),
    pub to: (i32, i32),
    pub pay: i32,
}

impl Run {
    pub fn read(ram: &[u8]) -> Option<Run> {
        let kind = ram.u16(RUN);
        let two = |at| (ram.u8(RUN + at), ram.u8(RUN + at + 1));
        (kind != 0xffff).then(|| Run { kind, from: two(2), to: two(5), pay: ram.u16(RUN + 8) })
    }

    pub fn next(&self, carrying: bool) -> (i32, i32) {
        if carrying { self.to } else { self.from }
    }

    /// Tells it from others in the log's record.
    fn key(&self) -> String {
        [self.kind, self.from.0, self.from.1, self.to.0, self.to.1, self.pay].map(|n| n.to_string()).join(".")
    }

    fn kind_name(&self) -> String {
        let name = ["Ghoul hunt", "Escort", "Delivery"].get(self.kind as usize);
        name.map_or_else(|| format!("Run of type {}", self.kind), |name| name.to_string())
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Place {
    pub district: i32,
    pub place: i32,
    pub name: String,
    pub district_name: String,
}
say::fields!(Place { district, place, name, district_name });

#[derive(Clone, Debug, PartialEq)]
pub struct RunView {
    pub on: bool,
    pub r#type: String,
    /// "offered", "taken" or "carrying".
    pub stage: &'static str,
    pub from: Place,
    pub to: Place,
    pub pay: i32,
    /// "from" or "to".
    pub next: &'static str,
    /// The next place is in the district on show.
    pub next_here: bool,
    /// On a district's street, where a taxi can be had.
    pub street: bool,
    pub area: i32,
}
say::fields!(RunView { on, r#type, stage, from, to, pay, next, next_here, street, area });

impl RunView {
    pub fn read(rom: &[u8], ram: &[u8], run: Option<Run>, taken: bool, area: i32) -> RunView {
        let Some(run) = run else {
            let nowhere = Place { district: -1, place: -1, name: String::new(), district_name: String::new() };
            return RunView {
                on: false,
                r#type: String::new(),
                stage: "offered",
                from: nowhere.clone(),
                to: nowhere,
                pay: 0,
                next: "from",
                next_here: false,
                street: false,
                area: -1,
            };
        };
        let place = |(district, n)| Place {
            district,
            place: n,
            name: place_or_number(rom, district, n),
            district_name: district_or_number(rom, district),
        };
        let carrying = is_carrying(ram);
        RunView {
            on: true,
            r#type: run.kind_name(),
            stage: if carrying { "carrying" } else if taken { "taken" } else { "offered" },
            from: place(run.from),
            to: place(run.to),
            pay: run.pay,
            next: if carrying { "to" } else { "from" },
            next_here: run.next(carrying).0 == area,
            street: (0..DISTRICTS).contains(&area),
            area,
        }
    }

    pub fn next_place(&self) -> &Place {
        if self.next == "to" { &self.to } else { &self.from }
    }
}

/// Districts in taxi map order, with example fares paid on the opening route and a note for each.
static STOPS: [(i32, Option<i32>, &str); 7] = [
    (2, None, "The start. The Jump House's fixer gives small runs; the motel holds your brother's things (250)."),
    (5, Some(20), "The first ride from Redmond: shops for weapons, cyberware and magic."),
    (0, Some(20), "Roscoe the fixer; the hospital the fallen are brought to from Puyallup."),
    (3, Some(20), "Clubs and corporate offices."),
    (1, Some(40), "Dangerous: people shoot near the terminal."),
    (6, None, "The AmerIndian lands: the cabbie wants a visa first."),
    (4, Some(75), "The cabbie asks before he goes there; say yes."),
];
const SALISH: i32 = 6;

#[derive(Clone, Debug, PartialEq)]
pub struct Stop {
    pub area: i32,
    pub name: String,
    /// "here", "yes" for a ride now, "visa" where one is needed, or "later" while no taxi comes.
    pub ride: &'static str,
    pub fare: Option<i32>,
    pub visited: bool,
    pub note: &'static str,
    pub places: Vec<String>,
}
say::fields!(Stop { area, name, ride, fare, visited, note, places });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Taxi {
    /// -1 inside a building.
    pub here: i32,
    /// No taxi comes until the rent is paid.
    pub waiting: bool,
    pub stops: Vec<Stop>,
}
say::fields!(Taxi { here, waiting, stops });

impl Taxi {
    /// `rent`: the brother's rent is paid. `visa`: the player holds one.
    pub fn read(rom: &[u8], area: i32, visited: &dyn Fn(i32) -> bool, rent: bool, visa: bool) -> Taxi {
        let here = if (0..DISTRICTS).contains(&area) { area } else { -1 };
        let stop = |&(area, fare, note): &(i32, Option<i32>, &'static str)| {
            let mut places: Vec<String> = Vec::new();
            for name in (0..WAYS_IN).map(|n| place(rom, area, n)) {
                if !name.is_empty() && !places.contains(&name) {
                    places.push(name);
                }
            }
            let name = district(rom, area);
            Stop {
                area,
                name: if name.is_empty() { format!("District {area}") } else { name },
                ride: match () {
                    _ if area == here => "here",
                    _ if area == SALISH && !visa => "visa",
                    _ if !rent => "later",
                    _ => "yes",
                },
                fare,
                visited: visited(area),
                note,
                places,
            }
        };
        Taxi { here, waiting: !rent, stops: STOPS.iter().map(stop).collect() }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Logged {
    /// When it was taken, in milliseconds since 1970.
    pub at: f64,
    pub r#type: String,
    /// The place where it was offered.
    pub r#where: String,
    pub from: String,
    pub to: String,
    pub pay: i64,
    /// "open" while under way, "paid" or "unpaid".
    pub outcome: &'static str,
    pub key: String,
}
say::fields!(Logged { at, r#type, r#where, from, to, pay, outcome, key });

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Money {
    pub at: f64,
    pub nuyen: i64,
    pub karma: i64,
}
say::fields!(Money { at, nuyen, karma });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct LogView {
    pub runs: Vec<Logged>,
    pub money: Vec<Money>,
    pub taken: usize,
    /// The log holds all it keeps, so the totals are of its last runs only.
    pub full: bool,
    pub paid: usize,
    /// Nuyen from the paid runs.
    pub earned: i64,
    /// The place whose runs paid most on average, and that average.
    pub best: String,
    pub best_pay: i64,
}
say::fields!(LogView { runs, money, taken, full, paid, earned, best, best_pay });

pub const KEEP_RUNS: usize = 300;
const KEEP_MONEY: usize = 1000;
const SHOW_RUNS: usize = 40;
const SHOW_MONEY: usize = 120;
/// Readings after a run has ended in which its pay may still arrive.
const GRACE: i32 = 40;

struct Pending {
    run: Run,
    area: i32,
    taken: bool,
    nuyen: i64,
    r#where: String,
}

/// The run that ended without pay so far: its key, the nuyen then, and the readings left.
struct Ended {
    entry: usize,
    nuyen: i64,
    left: i32,
}

/// The runs and the money, for all playthroughs together.
///
/// The log follows the line of play. Each jump (a loaded state, a rewind, an undo, a reset, a new start of the app) begins a
/// line, and what is logged is stamped with its line and frame. Only what the line on show had seen by then counts, and
/// nothing is thrown away: the line's name goes with every saved state, so a later state brings its own log back.
#[derive(Default)]
pub struct RunLog {
    runs: Vec<Entry>,
    money: Vec<(Stamp, Money)>,
    pending: Option<Pending>,
    ended: Option<Ended>,
    // shortcut: never pruned, one small line for each jump, because any saved state may name one; prune when the record grows large.
    lines: Vec<Line>,
    head: Option<usize>,
    /// For each line that the one on show goes back to, the last frame of it that counts.
    seen: HashMap<usize, u64>,
    /// The last frame played; None before the first.
    frame: Option<u64>,
    /// The line has just begun: true where it is not known to be exactly the moment the game is at.
    fresh: Option<bool>,
    /// The name of a line begun by a jump, until the program has been told.
    rename: Option<String>,
}

/// A line of play: the one it carried on from and up to which frame of it.
struct Line {
    name: String,
    from: Option<usize>,
    upto: u64,
}

/// The line and frame at which something was logged. None, in a record of an earlier version: it always counts.
type Stamp = Option<(usize, u64)>;

struct Entry {
    /// `outcome` is what it was when it was logged.
    run: Logged,
    at: Stamp,
    /// What became of it since, on one line or another.
    ends: Vec<End>,
}

struct End {
    at: (usize, u64),
    /// "open" again, "paid", "unpaid", or "gone": not in the game, so not shown.
    outcome: &'static str,
}

fn outcome(word: &Value) -> &'static str {
    ["open", "paid", "gone"].into_iter().find(|o| *word == **o).unwrap_or("unpaid")
}

fn keep_last<T>(list: &mut Vec<T>, most: usize) -> usize {
    let gone = list.len().saturating_sub(most);
    list.drain(..gone);
    gone
}

impl RunLog {
    /// Reads the record `record` makes; what is damaged is left out.
    pub fn read(record: &Value) -> RunLog {
        let text = |v: &Value| v.as_str().unwrap_or("").to_string();
        let list = |name: &str| record[name].as_array().into_iter().flatten();
        let stamp = |v: &Value| Some((v["line"].as_u64()? as usize, v["frame"].as_u64()?));
        let end = |e: &Value| Some(End { at: (e[0].as_u64()? as usize, e[1].as_u64()?), outcome: outcome(&e[2]) });
        let run = |r: &Value| {
            let run = Logged {
                key: r["key"].as_str()?.into(),
                at: r["at"].as_f64().unwrap_or(0.0),
                r#type: text(&r["type"]),
                r#where: text(&r["where"]),
                from: text(&r["from"]),
                to: text(&r["to"]),
                pay: r["pay"].as_i64().unwrap_or(0),
                outcome: outcome(&r["outcome"]),
            };
            Some(Entry { run, at: stamp(r), ends: r["ends"].as_array().into_iter().flatten().filter_map(end).collect() })
        };
        let sample = |m: &Value| {
            let money = Money { at: m["at"].as_f64().unwrap_or(0.0), nuyen: m["nuyen"].as_i64()?, karma: m["karma"].as_i64().unwrap_or(0) };
            Some((stamp(m), money))
        };
        let line = |l: &Value| Line {
            name: text(&l[0]),
            from: l[1].as_u64().map(|n| n as usize),
            upto: l[2].as_u64().unwrap_or(u64::MAX),
        };
        let mut log = RunLog { runs: list("runs").filter_map(run).collect(), money: list("money").filter_map(sample).collect(), ..RunLog::default() };
        log.lines = list("lines").map(line).collect();
        log.head = record["head"].as_u64().map(|n| n as usize).filter(|&n| n < log.lines.len());
        keep_last(&mut log.runs, KEEP_RUNS);
        keep_last(&mut log.money, KEEP_MONEY);
        log
    }

    pub fn record(&self) -> Value {
        let stamped = |mut v: Value, at: Stamp| {
            if let Some((line, frame)) = at {
                (v["line"], v["frame"]) = (json!(line), json!(frame));
            }
            v
        };
        let run = |e: &Entry| {
            let r = &e.run;
            let mut v = json!({ "at": r.at as i64, "type": r.r#type, "where": r.r#where, "from": r.from, "to": r.to, "pay": r.pay, "outcome": r.outcome, "key": r.key });
            if !e.ends.is_empty() {
                v["ends"] = e.ends.iter().map(|end| json!([end.at.0, end.at.1, end.outcome])).collect();
            }
            stamped(v, e.at)
        };
        let sample = |(at, m): &(Stamp, Money)| stamped(json!({ "at": m.at as i64, "nuyen": m.nuyen, "karma": m.karma }), *at);
        let line = |l: &Line| json!([l.name, l.from, (l.upto != u64::MAX).then_some(l.upto)]);
        json!({
            "runs": self.runs.iter().map(run).collect::<Vec<_>>(),
            "money": self.money.iter().map(sample).collect::<Vec<_>>(),
            "lines": self.lines.iter().map(line).collect::<Vec<_>>(),
            "head": self.head,
        })
    }

    pub fn forget(&mut self) {
        (self.runs, self.money, self.pending, self.ended) = (Vec::new(), Vec::new(), None, None);
    }

    /// After every frame played. A frame number lower than the last is a reset, which is told no other way; the first frame
    /// is a new start. The name of a new line, for the program to keep with saved states.
    pub fn played(&mut self, frame: u64, now: f64) -> Option<String> {
        if self.frame.replace(frame).is_none_or(|last| frame < last) {
            self.branch(self.head, u64::MAX, true, now);
        }
        self.rename.take()
    }

    /// A saved state was loaded, or a rewind has ended: `name` came with it.
    pub fn jumped(&mut self, frame: u64, name: &str, now: f64) {
        self.frame = Some(frame);
        // A state with no name of ours was made by an earlier version.
        let known = self.lines.iter().rposition(|l| l.name == name);
        self.branch(known.or(self.head), frame, known.is_none(), now);
    }

    fn branch(&mut self, from: Option<usize>, upto: u64, unsure: bool, now: f64) {
        let name = format!("runs-{:x}-{}", now as u64, self.lines.len());
        self.lines.push(Line { name: name.clone(), from, upto });
        self.head = Some(self.lines.len() - 1);
        self.seen.clear();
        let (mut at, mut most) = (self.head, u64::MAX);
        while let Some(n) = at {
            self.seen.insert(n, most);
            let line = &self.lines[n];
            most = most.min(line.upto);
            // Only an earlier line, so that a damaged record cannot go round.
            at = line.from.filter(|&from| from < n);
        }
        (self.pending, self.ended, self.fresh, self.rename) = (None, None, Some(unsure), Some(name));
    }

    fn counts(&self, at: Stamp) -> bool {
        at.is_none_or(|(line, frame)| self.seen.get(&line).is_some_and(|&most| frame <= most))
    }

    fn outcome(&self, e: &Entry) -> &'static str {
        e.ends.iter().rev().find(|end| self.counts(Some(end.at))).map_or(e.run.outcome, |end| end.outcome)
    }

    /// The newest run of the line on show.
    fn newest(&self, key: Option<&str>) -> Option<usize> {
        self.runs.iter().rposition(|e| self.counts(e.at) && self.outcome(e) != "gone" && key.is_none_or(|key| e.run.key == key))
    }

    fn mark(&mut self, entry: usize, outcome: &'static str, frame: u64) {
        match self.head {
            Some(line) => self.runs[entry].ends.push(End { at: (line, frame), outcome }),
            None => self.runs[entry].run.outcome = outcome,
        }
    }

    /// The run is out of the game's record: paid if the money has risen by the pay, else unpaid unless it follows.
    fn finish(&mut self, entry: usize, before: i64, nuyen: i64, frame: u64) {
        let paid = nuyen - before >= self.runs[entry].run.pay;
        self.mark(entry, if paid { "paid" } else { "unpaid" }, frame);
        if !paid {
            self.ended = Some(Ended { entry, nuyen, left: GRACE });
        }
    }

    /// Whether the run in the game's record is known to be taken.
    pub fn is_taken(&self) -> bool {
        self.pending.as_ref().is_some_and(|p| p.taken)
    }

    /// One reading while a game is under way, in area `area`, which the map calls `name`. True when the record changed.
    pub fn observe(&mut self, rom: &[u8], ram: &[u8], area: i32, name: &str, (nuyen, karma): (i64, i64), (frame, now): (u64, f64)) -> bool {
        let mut new = false;
        let run = Run::read(ram);
        let key = run.map_or(String::new(), |run| run.key());
        let stamp = self.head.map(|line| (line, frame));
        let last = self.money.iter().rev().find(|m| self.counts(m.0)).map(|m| (m.1.nuyen, m.1.karma));
        if let Some(unsure) = self.fresh.take() {
            if let Some(entry) = self.newest(None) {
                let open = self.outcome(&self.runs[entry]) == "open";
                if open && self.runs[entry].run.key != key {
                    // At an exact moment it has just ended. Else it is from a later time than the game, or ended unheard.
                    match last {
                        Some(before) if !unsure => self.finish(entry, before.0, nuyen, frame),
                        _ => self.mark(entry, "gone", frame),
                    }
                    new = true;
                }
            }
            // Back in the game's record after a reset without a game save: the same run, not a second one.
            if let Some(entry) = self.newest(Some(&key)).filter(|_| unsure) {
                if self.runs[entry].at.is_some() && self.outcome(&self.runs[entry]) != "open" {
                    self.mark(entry, "open", frame);
                    new = true;
                }
            }
        }
        if last != Some((nuyen, karma)) {
            self.money.push((stamp, Money { at: now, nuyen, karma }));
            keep_last(&mut self.money, KEEP_MONEY);
            new = true;
        }
        if let Some(ended) = &mut self.ended {
            ended.left -= 1;
            // At least the run's pay: not loot or a sale.
            if nuyen - ended.nuyen >= self.runs[ended.entry].run.pay {
                let entry = ended.entry;
                self.mark(entry, "paid", frame);
                self.ended = None;
                new = true;
            } else if ended.left <= 0 {
                self.ended = None;
            }
        }
        if let Some(gone) = self.pending.take_if(|p| p.run.key() != key).filter(|p| p.taken) {
            let open = self.newest(Some(&gone.run.key())).filter(|&n| self.outcome(&self.runs[n]) == "open");
            if let Some(entry) = open {
                self.finish(entry, gone.nuyen, nuyen, frame);
                new = true;
            }
        }
        let Some(run) = run else { return new };
        // One still open in the log from an earlier play is the same run.
        let open = self.newest(Some(&key)).is_some_and(|n| self.outcome(&self.runs[n]) == "open");
        let pending = self.pending.get_or_insert_with(|| Pending { run, area, taken: open, nuyen, r#where: name.into() });
        pending.nuyen = nuyen;
        if !pending.taken && (area != pending.area || is_carrying(ram)) {
            pending.taken = true;
            let place = |(district, n)| format!("{} ({})", place_or_number(rom, district, n), district_or_number(rom, district));
            let run = Logged {
                at: now,
                r#type: run.kind_name(),
                r#where: if pending.r#where.is_empty() { name.into() } else { pending.r#where.clone() },
                from: place(run.from),
                to: place(run.to),
                pay: run.pay.into(),
                outcome: "open",
                key,
            };
            self.runs.push(Entry { run, at: stamp, ends: Vec::new() });
            let gone = keep_last(&mut self.runs, KEEP_RUNS);
            self.ended = self.ended.take().filter(|e| e.entry >= gone).map(|e| Ended { entry: e.entry - gone, ..e });
            new = true;
        }
        new
    }

    pub fn view(&self) -> LogView {
        let shown: Vec<Logged> = self
            .runs
            .iter()
            .filter(|e| self.counts(e.at))
            .map(|e| Logged { outcome: self.outcome(e), ..e.run.clone() })
            .filter(|r| r.outcome != "gone")
            .collect();
        let money: Vec<Money> = self.money.iter().filter(|m| self.counts(m.0)).map(|m| m.1).collect();
        let paid: Vec<&Logged> = shown.iter().filter(|r| r.outcome == "paid").collect();
        let mut by: Vec<(&str, i64, i64)> = Vec::new();
        for run in &paid {
            let place = if run.r#where.is_empty() { "a fixer" } else { &run.r#where };
            match by.iter_mut().find(|b| b.0 == place) {
                Some(b) => (b.1, b.2) = (b.1 + run.pay, b.2 + 1),
                None => by.push((place, run.pay, 1)),
            }
        }
        // The first of several with the same average.
        let (mut best, mut average) = ("", 0.0);
        for (place, sum, count) in by {
            if sum as f64 / count as f64 > average {
                (best, average) = (place, sum as f64 / count as f64);
            }
        }
        LogView {
            runs: shown.iter().rev().take(SHOW_RUNS).cloned().collect(),
            money: thin(&money, SHOW_MONEY),
            taken: shown.len(),
            full: self.runs.len() >= KEEP_RUNS,
            paid: paid.len(),
            earned: paid.iter().map(|r| r.pay).sum(),
            best: best.into(),
            best_pay: average.round() as i64,
        }
    }
}

/// At most `most` of them, evenly spread, with the last.
fn thin(list: &[Money], most: usize) -> Vec<Money> {
    let Some(last) = list.last().filter(|_| list.len() > most) else { return list.to_vec() };
    let step = list.len() as f64 / most as f64;
    (0..most - 1).map(|n| list[(n as f64 * step) as usize]).chain([*last]).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A game with `nuyen`, in `area`, with or without a delivery for 50 in the record.
    fn see(log: &mut RunLog, frame: u64, area: i32, nuyen: i64, run: bool) {
        let mut ram = vec![0; 0x10000];
        let at = RUN as usize;
        if run {
            ram[at..at + 2].copy_from_slice(&2u16.to_be_bytes());
            ram[at + 8..at + 10].copy_from_slice(&50u16.to_be_bytes());
        } else {
            ram[at..at + 2].copy_from_slice(&0xffffu16.to_be_bytes());
        }
        log.observe(&vec![0; 0x200000], &ram, area, "Bar", (nuyen, 0), (frame, 0.0));
    }

    fn counts(log: &RunLog) -> (usize, usize, i64, i64) {
        let v = log.view();
        (v.taken, v.paid, v.earned, v.money.last().map_or(0, |m| m.nuyen))
    }

    /// Accepted at frame 110 and paid at 130; the names before accepting, after it and after the pay.
    fn finished() -> (RunLog, String) {
        let mut log = RunLog::default();
        let name = log.played(100, 1.0).unwrap();
        see(&mut log, 100, 1, 10, true);
        see(&mut log, 110, 2, 10, true);
        see(&mut log, 130, 2, 60, false);
        log.played(130, 1.0);
        assert_eq!(counts(&log), (1, 1, 50, 60));
        (log, name)
    }

    #[test]
    fn going_back_before_accepting_forgets_the_run_and_the_later_state_brings_it_back() {
        let (mut log, name) = finished();
        log.jumped(105, &name, 2.0);
        see(&mut log, 106, 1, 10, true);
        assert_eq!(counts(&log), (0, 0, 0, 10));
        see(&mut log, 107, 1, 10, false);
        assert_eq!(counts(&log), (0, 0, 0, 10));
        log.jumped(130, &name, 3.0);
        see(&mut log, 131, 2, 60, false);
        assert_eq!(counts(&log), (1, 1, 50, 60));
    }

    #[test]
    fn a_run_finished_twice_counts_once() {
        let (mut log, name) = finished();
        log.jumped(120, &name, 2.0);
        see(&mut log, 121, 2, 10, true);
        assert_eq!(counts(&log), (1, 0, 0, 10));
        see(&mut log, 140, 2, 60, false);
        assert_eq!(counts(&log), (1, 1, 50, 60));
        // A reset, which only the frame number tells, and the game's own save from before the pay.
        assert!(log.played(1, 3.0).is_some());
        see(&mut log, 5, 2, 10, true);
        assert_eq!(counts(&log), (1, 0, 0, 10));
        see(&mut log, 20, 2, 60, false);
        assert_eq!(counts(&log), (1, 1, 50, 60));
        let again = RunLog::read(&log.record());
        assert_eq!(again.record(), log.record());
    }

    #[test]
    fn the_totals_say_so_once_the_log_is_full() {
        for (logged, taken, full) in [(299, 299, false), (300, 300, true), (301, 300, true)] {
            let runs = vec![json!({ "key": "k", "pay": 40, "outcome": "paid" }); logged];
            let v = RunLog::read(&json!({ "runs": runs })).view();
            assert_eq!((v.taken, v.full, v.earned), (taken, full, taken as i64 * 40));
        }
    }

    #[test]
    fn an_old_record_opens_and_stays_as_it_was() {
        let old = json!({ "runs": [{ "key": "k", "pay": 40, "outcome": "unpaid" }], "money": [{ "nuyen": 10 }] });
        let mut log = RunLog::read(&old);
        assert_eq!(counts(&log), (1, 0, 0, 10));
        log.played(1, 1.0);
        see(&mut log, 2, 1, 10, false);
        log.jumped(1, "a name from before", 2.0);
        see(&mut log, 3, 1, 10, false);
        assert_eq!(counts(&log), (1, 0, 0, 10));
    }
}
