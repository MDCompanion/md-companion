// SPDX-License-Identifier: GPL-3.0-only
//! The settings and records of a game's pages that outlast the program: texts by name.

use std::collections::BTreeMap;

/// Seconds between two writes, however often it changes.
const EVERY: f64 = 3.0;

#[derive(Default, Debug)]
pub struct Kept {
    all: BTreeMap<String, String>,
    changed: bool,
    written: Option<f64>,
}

impl Kept {
    /// Reads the form `write` makes; what is damaged is left out.
    pub fn read(text: &str) -> Kept {
        let entry = |line: &str| line.split_once(' ').map(|(name, words)| (name.to_string(), unescape(words)));
        Kept { all: text.lines().filter_map(entry).collect(), ..Kept::default() }
    }

    /// A line for each: its name, a space, the text with `\` and line feeds escaped.
    pub fn write(&self) -> String {
        self.all.iter().map(|(name, words)| format!("{name} {}\n", words.replace('\\', "\\\\").replace('\n', "\\n"))).collect()
    }

    pub fn get(&self, name: &str) -> Option<&str> {
        self.all.get(name).map(String::as_str)
    }

    /// `name` holds no space.
    pub fn set(&mut self, name: &str, words: &str) {
        if self.get(name) != Some(words) {
            self.all.insert(name.to_string(), words.to_string());
            self.changed = true;
        }
    }

    pub fn remove(&mut self, name: &str) {
        self.changed |= self.all.remove(name).is_some();
    }

    /// Takes over what an older version kept, unless there is a value already.
    pub fn fill(&mut self, name: &str, words: &str) {
        if self.get(name).is_none() {
            self.set(name, words);
        }
    }

    /// A setting that is on or off; `usual` until the player chose.
    pub fn is_on(&self, name: &str, usual: bool) -> bool {
        self.get(name).map_or(usual, |words| words == "on")
    }

    pub fn turn(&mut self, name: &str, on: bool) {
        self.set(name, if on { "on" } else { "off" });
    }

    /// The text to be written now, if any. At the end of the program `now` is infinite.
    pub fn due(&mut self, now: f64) -> Option<String> {
        if !self.changed || self.written.is_some_and(|w| now - w < EVERY) {
            return None;
        }
        (self.changed, self.written) = (false, Some(now));
        Some(self.write())
    }
}

fn unescape(words: &str) -> String {
    let mut out = String::new();
    let mut rest = words.chars();
    while let Some(c) = rest.next() {
        out.push(match c {
            '\\' if rest.as_str().starts_with('n') => {
                rest.next();
                '\n'
            }
            '\\' => rest.next().unwrap_or('\\'),
            c => c,
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_come_back_and_are_written_seldom() {
        let mut kept = Kept::default();
        kept.set("a", "one\\n \n two");
        kept.turn("b", true);
        let text = kept.due(1.0).unwrap();
        assert_eq!(Kept::read(&text).all, kept.all);
        assert!(kept.is_on("b", false) && kept.is_on("c", true));
        kept.turn("b", false);
        assert!(kept.due(2.0).is_none());
        assert!(kept.due(f64::INFINITY).is_some() && kept.due(99.0).is_none());
    }
}
