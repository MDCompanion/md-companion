// SPDX-License-Identifier: GPL-3.0-only
//! The pages Status, Foes, Moves and Fighters of Streets of Rage and Streets of Rage 3. Each game gives its sheet of
//! figures and reads its own memory.

use crate::pages::{all_button_names, BUTTONS};
use crate::watched::{Watched, EVERY};
use crate::View;
use mdpages::ui::{when, Look, Own, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style};
use std::collections::BTreeMap;
use std::ops::RangeInclusive;

#[derive(Default, Debug)]
pub struct Status {
    pub lives: i32,
    pub health: i32,
    pub score: u32,
    /// Points missing to the next life.
    pub next: Option<String>,
    pub special: Option<String>,
}
say::fields!(Status { lives, health, score, next, special });

pub struct Foe {
    /// Its place in the game's list, and the game's number for its kind.
    pub slot: i32,
    pub kind: i32,
    pub name: String,
    pub left: i32,
    /// The full strength; 0 from a game that does not store it. Then `most` is the most seen, which the reader fills in.
    pub full: i32,
    pub most: i32,
    pub guardian: bool,
    pub side: &'static str,
}
say::fields!(Foe { slot, kind, name, left, full, most, guardian, side });

impl Foe {
    /// Whether there is something to draw its strength against: a full figure, or a fall seen while it was listed.
    /// A foe first listed may be wounded already, and a full bar would claim an unhurt one.
    fn compares(&self) -> bool {
        self.full != 0 || self.left < self.most
    }
}

/// What widescreen shows beside the console's own picture in the frame that is read; see `mdpages::Game::beside`.
#[derive(Default)]
pub struct Beside {
    pub sides: [i32; 2],
    pub figures: Vec<i32>,
}

impl Beside {
    /// Whether what stands `x` columns from the left of the console's picture is in sight: within `console`, where that
    /// picture has it, or as far out as the sides are drawn, if the game draws it. `record` is its address in work RAM.
    pub fn shows(&self, x: i32, console: RangeInclusive<i32>, record: i32) -> bool {
        let [left, right] = self.sides;
        let wide = console.start() - left..=console.end() + right;
        console.contains(&x) || wide.contains(&x) && self.figures.contains(&record)
    }
}

/// A one-player street.
pub struct Street {
    pub fighter: usize,
    /// The console's button for each word in braces of a move.
    pub pad: BTreeMap<&'static str, &'static str>,
    pub foes: Vec<Foe>,
}
say::fields!(Street { fighter, pad, foes });

pub struct Seen {
    pub status: Option<Status>,
    pub street: Option<Street>,
}
say::fields!(Seen { status, street });

/// A name as the counters write it, "BIG-BEN " as "Big-Ben". None when it is no name.
pub fn name(words: String) -> Option<String> {
    let words = words.trim();
    let sound = |c: char| c.is_ascii_uppercase() || c.is_ascii_digit() || " .-".contains(c);
    if words.is_empty() || !words.chars().all(sound) {
        return None;
    }
    let mut inside = false;
    let lower = |c: char| {
        let c = if inside { c.to_ascii_lowercase() } else { c };
        inside = c.is_ascii_alphabetic();
        c
    };
    Some(words.chars().map(lower).collect())
}

/// The most strength seen of each foe, for a game that keeps no full figure. `W` tells one foe from the next in a place of
/// the game's list. Nothing is carried over a load, a rewind or a gap between two looks.
#[derive(Default)]
pub struct MostSeen<W> {
    frame: u64,
    /// By place: who, the strength at the last look, and the most.
    before: BTreeMap<i32, (W, i32, i32)>,
    now: BTreeMap<i32, (W, i32, i32)>,
}

impl<W: PartialEq> MostSeen<W> {
    pub fn forget(&mut self) {
        self.now.clear();
    }

    /// Begins a look at the game, before `saw` for each foe.
    pub fn look(&mut self, frame: u64) {
        self.before = std::mem::take(&mut self.now);
        if frame <= self.frame || frame - self.frame > EVERY {
            self.before.clear();
        }
        self.frame = frame;
    }

    /// The most strength of this foe. One that has more than at the last look is another in the same place; but strength in
    /// several bars of `bar` can rise for a moment as one of them ends.
    pub fn saw(&mut self, place: i32, who: W, left: i32, bar: i32) -> i32 {
        let same = |(was, last, _): &(W, i32, i32)| *was == who && (left <= *last || *last > bar);
        let most = self.before.remove(&place).filter(same).map_or(left, |(_, _, most)| most.max(left));
        self.now.insert(place, (who, left, most));
        most
    }
}

/// What a game provides.
pub struct Reads {
    pub status: fn(ram: &[u8]) -> Option<Status>,
    /// None outside a one-player street, and for a release whose figures were not checked.
    pub street: fn(rom: &[u8], ram: &[u8], beside: &Beside) -> Option<Street>,
}

pub struct Reader {
    reads: Reads,
    most: MostSeen<i32>,
    beside: Beside,
}

impl Reader {
    pub fn new(reads: Reads) -> Reader {
        Reader { reads, most: MostSeen::default(), beside: Beside::default() }
    }

    fn forget(&mut self) {
        self.most.forget();
    }
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> Seen {
        let mut street = (self.reads.street)(rom, ram, &self.beside);
        self.most.look(frame);
        if let Some(street) = &mut street {
            for foe in street.foes.iter_mut().filter(|foe| foe.full == 0) {
                // Their strength is one bar, however long.
                foe.most = self.most.saw(foe.slot, foe.kind, foe.left, i32::MAX);
            }
        }
        Seen { status: (self.reads.status)(ram), street }
    }
}

pub struct Move {
    pub name: &'static str,
    /// How it is made, with words in braces for the buttons.
    pub press: &'static str,
    /// By fighter.
    pub harm: &'static [&'static str],
}

pub struct Sheet {
    pub fighters: &'static [&'static str],
    pub moves: &'static [Move],
    /// Rows of the Moves page with no harm figure: name, how, what it does.
    pub also: &'static [[&'static str; 3]],
    /// Other figures of the Fighters page.
    pub figures: &'static [(&'static str, &'static [i32])],
    pub note: &'static str,
}

const WAIT: &str = "Enter a one-player stage.";
const OTHER: &str = "Shown for the US release.";

/// The style of the pages, for `status` alone too.
pub const STYLE: &str = "
.street { font-size: calc(4.5 * var(--mm)); line-height: 1.6; }
.street .row { display: flex; justify-content: space-between; gap: 1em; }
.street b { font-weight: bold; }
.sor { height: 100%; overflow-y: auto; font-size: calc(4.2 * var(--mm)); line-height: 1.35; }
.sor p { margin: calc(var(--mm) * 2) 0; }
.sor .table { display: grid; align-items: stretch; }
.sor .moves { grid-template-columns: auto auto auto; }
.sor .three { grid-template-columns: auto repeat(3, auto); }
.sor .four { grid-template-columns: auto repeat(4, auto); }
.sor .table span { padding: 0 0.3em; border-bottom: 1px solid #4d6480; }
.sor .table .head { font-weight: bold; }
.sor .table .mine { color: #ffd21e; }
.sor .foe { display: flex; align-items: center; gap: 0.6em; margin: 0.2em 0; }
.sor .foe b { font-weight: bold; }
.sor .foe .bar { flex: 1; height: 0.8em; background: #05080c; border: 1px solid #4d6480; }
.sor .foe .bar i { display: block; height: 100%; background: #ff5a4a; }
.sor .foe .room { flex: 1; }
.sor .big { font-size: 1.8em; color: #ffd21e; }
";

/// Larger letters in the game's own look need closer lines and columns.
const LOOK: &str = "
.look .street, .look .sor { line-height: 1.2; }
.look .sor { overflow: auto; }
.look .sor .table span { padding: 0 0.15em; }
";

type P<'a> = Page<'a, Act<()>>;

/// The Status page of all three games.
pub fn status<A: Clone>(p: &mut Page<'_, Act<A>>, status: Option<&Status>) {
    p.el("div", &["street"], |p| {
        let Some(s) = status else {
            return p.say("div", &[], "Start a one-player game.");
        };
        p.say("b", &[], "Player 1");
        let rows = [
            ("Lives", Some(s.lives.to_string())),
            ("Health", Some(s.health.to_string())),
            ("Score", Some(s.score.to_string())),
            ("Next life in", s.next.clone()),
            ("Special", s.special.clone()),
        ];
        for (label, value) in rows {
            let Some(value) = value else { continue };
            p.el("div", &["row"], |p| {
                p.say("span", &[], label);
                p.say("b", &[], &value);
            });
        }
    });
}

pub struct StreetPages {
    pub watched: Watched<Reader>,
    sheet: &'static Sheet,
    look: Option<Look>,
    /// The player's own names for `BUTTONS`.
    buttons: [String; 8],
    /// Set for a copy that the figures were not read from: the rows of the list that it lacks.
    lacks: Option<&'static [&'static str]>,
}

impl StreetPages {
    pub fn new(reads: Reads, sheet: &'static Sheet) -> StreetPages {
        StreetPages { watched: Watched::new(Reader::new(reads)), sheet, look: None, buttons: BUTTONS.map(String::from), lacks: None }
    }

    /// The sheet's figures and the foes do not hold for this copy: `rows` of the game's list are absent, the Fighters
    /// page keeps the names alone.
    pub fn lacking(mut self, rows: &'static [&'static str]) -> Self {
        self.lacks = Some(rows);
        self
    }

    pub fn with_look(mut self, look: Option<Look>) -> Self {
        self.look = look;
        self
    }

    fn foes(&self, p: &mut P, street: &Street) {
        if street.foes.is_empty() {
            return p.say("p", &[], "No foes listed.");
        }
        for foe in &street.foes {
            p.el("div", &["foe", when(foe.guardian, "big")], |p| {
                p.say("b", &[], &format!("{}, {}", foe.name, foe.side));
                // The room keeps the bar's place, so that nothing moves when it appears.
                if foe.compares() {
                    p.el("div", &["bar"], |p| {
                        let part = 100.0 * foe.left as f32 / foe.full.max(foe.most).max(1) as f32;
                        p.sized("i", &[], Own::percent(part), |_| {});
                    });
                } else {
                    p.el("div", &["room"], |_| {});
                }
                let words = match foe {
                    Foe { left, full: 0, most, .. } if left == most => left.to_string(),
                    Foe { left, full: 0, most, .. } => format!("{left}, had {most}"),
                    Foe { left, full, .. } => format!("{left} of {full}"),
                };
                p.say("span", &[], &words);
            });
        }
    }

    fn moves(&self, p: &mut P, street: &Street) {
        let name = |b: &str| BUTTONS.iter().position(|own| *own == b).map_or(b.to_string(), |n| self.buttons[n].clone());
        let how = |press: &str| street.pad.iter().fold(press.to_string(), |s, (word, b)| s.replace(&format!("{{{word}}}"), &name(b)));
        p.el("div", &["table moves"], |p| {
            for head in [self.sheet.fighters[street.fighter], "Press", "Harm"] {
                p.say("span", &["head"], head);
            }
            for m in self.sheet.moves {
                for words in [m.name, &how(m.press), m.harm[street.fighter]] {
                    p.say("span", &[], words);
                }
            }
            for [name, press, does] in self.sheet.also {
                for words in [name, &how(press)[..], does] {
                    p.say("span", &[], words);
                }
            }
        });
    }

    fn fighters(&self, p: &mut P, mine: Option<usize>) {
        let sheet = self.sheet;
        let row = |p: &mut P, head: &str, name: &str, cells: &[String]| {
            p.say("span", &[head], name);
            for (n, words) in cells.iter().enumerate() {
                p.say("span", &[head, when(mine == Some(n), "mine")], words);
            }
        };
        p.el("div", &["table", if sheet.fighters.len() == 3 { "three" } else { "four" }], |p| {
            let words = |all: &[&str]| all.iter().map(|s| s.to_string()).collect::<Vec<_>>();
            row(p, "head", "", &words(sheet.fighters));
            if self.lacks.is_some() {
                return;
            }
            for (name, figures) in sheet.figures {
                row(p, "", name, &figures.iter().map(i32::to_string).collect::<Vec<_>>());
            }
            for m in sheet.moves {
                row(p, "", m.name, &words(m.harm));
            }
        });
        p.say("p", &[], if self.lacks.is_some() { OTHER } else { sheet.note });
    }
}

impl crate::pages::Follows for StreetPages {}

impl Game for StreetPages {
    type Ask = ();

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 5.2], look: &[LOOK] };
    const FIRST: &'static str = "foes";

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        if self.watched.after_frame(c) {
            self.buttons = all_button_names(kept);
        }
    }

    fn beside(&mut self, sides: [i32; 2], figures: &[i32]) {
        self.watched.view.beside = Beside { sides, figures: figures.to_vec() };
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.watched.view.forget();
    }

    fn added_now(&self, key: &str) -> Now {
        if self.lacks.is_some_and(|rows| rows.contains(&key)) {
            Now::Absent
        } else {
            Now::Unknown
        }
    }

    fn entries(&self) -> Vec<Entry> {
        [("status", "Status"), ("foes", "Foes"), ("moves", "Moves"), ("fighters", "Fighters")].map(|(id, title)| Entry::new(id, title)).into()
    }

    fn page<'a>(&'a self, id: &str, _room: Room<'a>, p: &mut P<'a>) {
        let Some(seen) = self.watched.seen() else { return };
        let street = seen.street.as_ref();
        match (id, street) {
            ("status", _) => status(p, seen.status.as_ref()),
            ("fighters", _) => p.el("div", &["sor"], |p| self.fighters(p, street.map(|s| s.fighter))),
            (_, None) => p.el("div", &["sor"], |p| p.say("p", &[], if self.lacks.is_some() { OTHER } else { WAIT })),
            ("moves", Some(street)) => p.el("div", &["sor"], |p| self.moves(p, street)),
            (_, Some(street)) => p.el("div", &["sor"], |p| self.foes(p, street)),
        }
    }

    fn ask(&mut self, _ask: (), _kept: &mut Kept) -> Option<&'static str> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_foe_has_a_bar_only_once_it_was_seen_to_fall() {
        // Made-up memory: the strength of a foe of kind 1 in each of two places, 0 for none.
        fn street(_rom: &[u8], ram: &[u8], _beside: &Beside) -> Option<Street> {
            let foe = |slot: usize| Foe {
                slot: slot as i32,
                kind: 1,
                name: "Foe".into(),
                left: ram[slot].into(),
                full: 0,
                most: 0,
                guardian: false,
                side: "left",
            };
            Some(Street { fighter: 0, pad: BTreeMap::new(), foes: (0..2).filter(|&s| ram[s] != 0).map(foe).collect() })
        }
        let mut reader = Reader::new(Reads { status: |_| None, street });
        let see = |reader: &mut Reader, ram: [u8; 2], frame| {
            let street = reader.read(&[], &ram, frame).street.unwrap();
            street.foes.iter().map(|f| (f.left, f.most, f.compares())).collect::<Vec<_>>()
        };
        // Already there, then a newcomer: neither is known to be unhurt.
        assert_eq!(see(&mut reader, [40, 0], 3), [(40, 40, false)]);
        assert_eq!(see(&mut reader, [40, 60], 7), [(40, 40, false), (60, 60, false)]);
        // A hit brings the bar, and it stays.
        assert_eq!(see(&mut reader, [40, 45], 11), [(40, 40, false), (45, 60, true)]);
        assert_eq!(see(&mut reader, [30, 45], 15), [(30, 40, true), (45, 60, true)]);
        // Gone for a look and back wounded.
        assert_eq!(see(&mut reader, [30, 0], 19), [(30, 40, true)]);
        assert_eq!(see(&mut reader, [30, 45], 23), [(30, 40, true), (45, 45, false)]);
        reader.forget();
        assert_eq!(see(&mut reader, [30, 20], 27), [(30, 30, false), (20, 20, false)]);
        // A step back, then a gap.
        assert_eq!(see(&mut reader, [25, 20], 31), [(25, 30, true), (20, 20, false)]);
        assert_eq!(see(&mut reader, [20, 20], 15), [(20, 20, false), (20, 20, false)]);
        assert_eq!(see(&mut reader, [10, 20], 99), [(10, 10, false), (20, 20, false)]);
        // A full figure that the game gives is compared with from the start.
        let known = Foe { slot: 0, kind: 1, name: "Foe".into(), left: 80, full: 80, most: 0, guardian: true, side: "left" };
        assert!(known.compares());
    }

    #[test]
    fn the_most_strength_stays_with_one_foe() {
        let mut most = MostSeen::default();
        let mut see = |frame, who, left| {
            most.look(frame);
            most.saw(0, who, left, 104)
        };
        assert_eq!([see(3, 1, 90), see(7, 1, 40)], [90, 90]);
        // Another of its kind, another kind, a rewind, and a gap.
        assert_eq!([see(11, 1, 60), see(15, 2, 50), see(19, 2, 30), see(15, 2, 20), see(99, 2, 10)], [60, 50, 50, 20, 10]);
        // A second bar begins.
        assert_eq!([see(103, 3, 210), see(107, 3, 312), see(111, 3, 208)], [210, 312, 312]);
        most.forget();
        most.look(115);
        assert_eq!(most.saw(0, 3, 100, 104), 100);
    }
}
