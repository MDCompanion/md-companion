// SPDX-License-Identifier: GPL-3.0-only
//! What Ecco was told in this level of the first game, on cartridge or CD, read from the game once it has shown it.
//!
//! Everyone who speaks writes the message's number and their own record to two places in Ecco's record, and at once a
//! routine shows the text (ROM $66F7A; on the CD $2FB0A). The texts are named by a table of longs: letters ended by 0, $0A a
//! new line, $0D a new page. The pair stands until the next message or the next start of a level.

use crate::Bytes;
use mdpages::map::At;
use mdpages::ui::{Colour, Page, Pen};
use mdpages::Room;

/// Where a game has all this: offsets in the memory of its records, and in the one of its program for the table.
pub struct Speech {
    pub number: i32,
    pub speaker: i32,
    pub texts: i32,
    pub messages: i32,
    /// The offset of the record at an address; None where none can be.
    pub record: fn(u32) -> Option<i32>,
}

/// The routine sets a time for this one and shows no text.
const SILENT: i32 = 0x2b;
/// In a speaker's record: the head as in Ecco's own, two longs in 1/1024 of a pixel, and the message most of them hold.
const PLACE: i32 = 0x0e;
const SAYS: i32 = 0x41;
/// The most bytes read of one text.
const LONGEST: i32 = 2000;

#[derive(Clone, Debug, PartialEq)]
pub struct Clue {
    number: i32,
    speaker: i32,
    /// Where the speaker was, in pixels of the level.
    pub at: [i32; 2],
    pub pages: Vec<String>,
}

#[derive(Default)]
pub struct Heard {
    level: Option<i32>,
    last: Option<(i32, i32)>,
    /// The newest last.
    clues: Vec<Clue>,
}

/// The message shown last and who said it.
fn told(game: &Speech, ram: &[u8]) -> Option<(i32, i32)> {
    let number = ram.u8(game.number);
    let record = (game.record)(ram.u32(game.speaker))?;
    ((1..game.messages).contains(&number) && number != SILENT).then_some((number, record))
}

/// A message page by page. None when what is there is no text.
fn pages(game: &Speech, rom: &[u8], number: i32) -> Option<Vec<String>> {
    let at = rom.address(game.texts + number * 4);
    let mut pages = vec![String::new()];
    for at in at..at + LONGEST {
        match rom.u8(at) as u8 {
            0 => {
                let pages = pages.iter().map(|page| page.split_whitespace().collect::<Vec<_>>().join(" "));
                let pages: Vec<String> = pages.filter(|page| !page.is_empty()).collect();
                return (at > 0 && !pages.is_empty()).then_some(pages);
            }
            0x0d => pages.push(String::new()),
            0x0a => pages.last_mut()?.push(' '),
            c @ 0x20..0x7f => pages.last_mut()?.push(c as char),
            _ => return None,
        }
    }
    None
}

impl Heard {
    /// After a rewind or a loaded state.
    pub fn forget(&mut self) {
        *self = Heard::default();
    }

    /// `rom` is the memory of the program, `ram` the one of the records.
    pub fn follow(&mut self, game: &Speech, rom: &[u8], ram: &[u8], level: i32) {
        let now = told(game, ram);
        if self.level != Some(level) {
            // At a new level the pair can still be of the one before. In a level that was only just met, a saved one for
            // example, it counts if the speaker is there and still says it.
            let known = self.level.is_none() && now.is_some_and(|(number, record)| ram.u8(record + SAYS) == number);
            *self = Heard { level: Some(level), last: if known { None } else { now }, clues: Vec::new() };
        }
        if now == self.last {
            return;
        }
        self.last = now;
        let Some((number, speaker)) = now else { return };
        let Some(pages) = pages(game, rom, number) else { return };
        let at = [0, 4].map(|n| ram.u32(speaker + PLACE + n) as i32 >> 10);
        self.clues.retain(|c| (c.number, c.speaker) != (number, speaker));
        self.clues.push(Clue { number, speaker, at, pages });
    }

    /// One for each place.
    pub fn places(&self) -> impl Iterator<Item = [i32; 2]> + '_ {
        self.clues.iter().map(|c| c.at)
    }

    /// Only a one-to-one match can give both pages the same labels.
    pub fn numbers(&self, level: i32, bounds: [i32; 2]) -> Option<Numbers<'_>> {
        if self.level != Some(level) || self.clues.len() < 2 {
            return None;
        }
        // Message numbers are bytes. Mark both sides of each collision.
        let mut unique = [true; 256];
        for (i, clue) in self.clues.iter().enumerate() {
            let [x, y] = clue.at;
            if !(0..bounds[0]).contains(&x) || !(0..bounds[1]).contains(&y) {
                return None;
            }
            for c in &self.clues[..i] {
                if c.number == clue.number || c.speaker == clue.speaker || c.at == clue.at
                    || c.pages.iter().flat_map(|p| p.split_whitespace())
                        .eq(clue.pages.iter().flat_map(|p| p.split_whitespace()))
                {
                    unique[c.number as usize] = false;
                    unique[clue.number as usize] = false;
                }
            }
        }
        self.clues.iter().any(|c| unique[c.number as usize]).then_some(Numbers { heard: self, unique, bounds })
    }

    /// Each text once, the newest first.
    pub fn texts(&self) -> impl Iterator<Item = &Clue> {
        let clues = &self.clues;
        let newest = move |&(n, c): &(usize, &Clue)| clues[n + 1..].iter().all(|later| later.number != c.number);
        clues.iter().enumerate().rev().filter(newest).map(|(_, c)| c)
    }
}

/// The square of a clue on the map, and the bar beside its words.
const CLUE: Colour = [201, 162, 255, 255];

/// The message number stays with the words even when a repeat moves them to the top.
pub struct Numbers<'a> {
    heard: &'a Heard,
    unique: [bool; 256],
    bounds: [i32; 2],
}

impl Numbers<'_> {
    pub fn list<A: Clone + PartialEq>(&self, p: &mut Page<A>) {
        p.say("div", &["note"], "Heard in this level. Squares show matching numbers where space allows.");
        for clue in self.heard.texts() {
            p.el("div", &["clue"], |p| {
                if self.unique[clue.number as usize] {
                    p.say("b", &[], &format!("Clue {}", clue.number));
                }
                for page in &clue.pages {
                    p.say("div", &[], page);
                }
            });
        }
    }

    /// Draw over a square only when the entire badge is clear. Leave the other squares intact.
    pub fn draw(&self, pen: &mut Pen, at: &At, step: f32, room: &Room, blocked: impl Fn([f32; 2], f32) -> bool) {
        let size = (4.6 * room.unit).round();
        if size < 12.0 { return }
        let half = (size * 0.85).ceil();
        let point = |place: [i32; 2]| at.to(place.map(|n| n as f32 / step));
        let [left, top] = point([0, 0]);
        let [right, bottom] = point(self.bounds);
        for clue in &self.heard.clues {
            if !self.unique[clue.number as usize] { continue }
            let [x, y] = point(clue.at);
            if x - half < left.max(0.0) || y - half < top.max(0.0)
                || x + half > right.min(pen.width) || y + half > bottom.min(pen.height)
                || blocked([x, y], half)
                || self.heard.clues.iter().any(|other| {
                    let [u, v] = point(other.at);
                    other.number != clue.number && (x - u).abs() <= 2.0 * half && (y - v).abs() <= 2.0 * half
                })
            {
                continue;
            }
            let words = clue.number.to_string();
            let width = pen.width_of(&words, size);
            if width > 1.6 * half { continue }
            pen.fill(x - half, y - half, 2.0 * half, 2.0 * half, [7, 13, 25, 255]);
            pen.edge(x - half, y - half, 2.0 * half, 2.0 * half, room.ratio.round().max(1.0), CLUE);
            pen.text(&words, x - width / 2.0, y + size * 0.35, size, CLUE);
        }
    }
}

pub const STYLE: &str = "
.eccos .clue { flex: none; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); padding-left: calc(var(--mm) * 2); border-left: calc(var(--mm) * 0.8) solid #c9a2ff; }
.eccos .note { flex: none; }
";

/// The words, for the Status page. Only what the game has already told.
pub fn clues<A: Clone + PartialEq>(p: &mut Page<A>, heard: &Heard) {
    let mut any = false;
    for clue in heard.texts() {
        if !std::mem::replace(&mut any, true) {
            p.say("div", &["note"], "Heard in this level. The squares on the map show where.");
        }
        p.el("div", &["clue"], |p| clue.pages.iter().for_each(|page| p.say("div", &[], page)));
    }
}

/// The places, on a map with `step` pixels of the level to one of its picture.
pub fn squares(pen: &mut Pen, at: &At, heard: &Heard, step: f32, room: &Room) {
    for place in heard.places() {
        let [x, y] = at.to(place.map(|n| n as f32 / step));
        let (half, thick) = ((1.8 * room.unit).round(), room.ratio.round().max(1.0));
        for (thick, colour) in [(thick * 3.0, [0, 0, 0, 255]), (thick, CLUE)] {
            pen.edge(x.round() - half, y.round() - half, half * 2.0, half * 2.0, thick, colour);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const GAME: Speech = Speech {
        number: 0xb7c5,
        speaker: 0xb7c6,
        texts: 0x61bc,
        messages: 51,
        record: |address| (address >> 16 == 0xffff).then_some((address & 0xffff) as i32),
    };

    fn cartridge() -> Vec<u8> {
        let mut rom = vec![0; 0x7000];
        for (number, text) in [(5, &b"\n\n SWIM\nTO ME\rNOW!\0"[..]), (6, b"\nWAIT\0")] {
            let at = 0x6900 + number * 0x20;
            rom[GAME.texts as usize + number * 4..][..4].copy_from_slice(&(at as u32).to_be_bytes());
            rom[at..][..text.len()].copy_from_slice(text);
        }
        rom
    }

    fn say(ram: &mut [u8], number: u8, record: u16, x: u32) {
        ram[GAME.number as usize] = number;
        ram[GAME.speaker as usize..][..4].copy_from_slice(&(0xffff_0000 | u32::from(record)).to_be_bytes());
        ram[usize::from(record) + PLACE as usize..][..4].copy_from_slice(&(x << 10).to_be_bytes());
        ram[usize::from(record) + SAYS as usize] = number;
    }

    #[test]
    fn it_keeps_what_was_heard_in_this_level() {
        let (rom, mut ram, mut heard) = (cartridge(), vec![0; 0x10000], Heard::default());
        heard.follow(&GAME, &rom, &ram, 1);
        assert_eq!(heard.texts().count(), 0);
        say(&mut ram, 5, 0xc000, 300);
        heard.follow(&GAME, &rom, &ram, 1);
        assert_eq!(heard.texts().next().unwrap().pages, ["SWIM TO ME", "NOW!"]);
        // The same words of another are one text at two places.
        say(&mut ram, 6, 0xc080, 400);
        heard.follow(&GAME, &rom, &ram, 1);
        say(&mut ram, 5, 0xc100, 500);
        heard.follow(&GAME, &rom, &ram, 1);
        assert_eq!(heard.texts().map(|c| c.number).collect::<Vec<_>>(), [5, 6]);
        assert_eq!(heard.places().map(|at| at[0]).collect::<Vec<_>>(), [300, 400, 500]);
        // What still stands from the level before was not heard in this one.
        heard.follow(&GAME, &rom, &ram, 2);
        assert_eq!(heard.texts().count(), 0);
        // A loaded state gives the last one back while its speaker is there.
        heard.forget();
        heard.follow(&GAME, &rom, &ram, 2);
        assert_eq!(heard.texts().count(), 1);
    }
}
