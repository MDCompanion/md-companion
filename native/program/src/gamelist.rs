// SPDX-License-Identifier: GPL-3.0-only
//! The game list: categories, sort order, search, letters, and the effect of each press. It draws nothing.

use crate::library::title_key;
use std::collections::BTreeMap;

/// The settings that store the category and the sort order.
pub const KEPT_CATEGORY: &str = "psc.list.category";
pub const KEPT_SORT: &str = "psc.list.sort";
pub const LEVELS: [&str; 3] = ["Enhanced", "Supported", "Preliminary"];
const SEGA_CD: &str = "Sega CD";
/// The stored value and the label of each sort order.
pub const SORTS: [(&str, &str); 2] = [("title", "A to Z"), ("recent", "Recently played")];

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Entry {
    pub id: String,
    pub title: String,
    /// "Widescreen + Tweaks"
    pub tag: String,
    pub note: String,
    /// One of `LEVELS`, or "" for a game without special support.
    pub level: String,
    /// At least one listed copy is a Sega CD disc, regardless of support level.
    pub disc: bool,
    /// Time played: "6:40".
    pub time: String,
    /// Removed from the list, and shown because the player asked.
    pub left_out: bool,
    /// The ids its copies had, or would have had, while the program did not know the game.
    pub was: Vec<String>,
}

impl Entry {
    fn is(&self, id: &str) -> bool {
        self.id == id || self.was.iter().any(|was| was == id)
    }

    fn in_category(&self, category: &str) -> bool {
        match category {
            "All" => true,
            SEGA_CD => self.disc,
            level => self.level == level,
        }
    }
}

/// The first two features, which are the most valuable ones.
pub fn tag(features: &[&str]) -> String {
    features.iter().take(2).copied().collect::<Vec<_>>().join(" + ")
}

/// Time played as hours and minutes, or "" for a game not played.
pub fn time_text(seconds: f64) -> String {
    let minutes = (seconds / 60.0) as u64;
    if seconds < 1.0 { String::new() } else { format!("{}:{:02}", minutes / 60, minutes % 60) }
}

/// Measures play time while the game is visible.
#[derive(Default)]
pub struct PlayClock {
    since: Option<u64>,
    counted: u64,
}

impl PlayClock {
    /// Call every few seconds and when the app is hidden or shown. Returns the seconds to add now: every half minute, and on
    /// hiding.
    pub fn tick(&mut self, now_ms: u64, visible: bool) -> f64 {
        let was = std::mem::replace(&mut self.since, visible.then_some(now_ms));
        // After a longer gap the device was asleep.
        self.counted += was.map_or(0, |since| now_ms.saturating_sub(since).min(60_000));
        if self.counted >= 30_000 || !visible { std::mem::take(&mut self.counted) as f64 / 1000.0 } else { 0.0 }
    }
}

/// The part of the page that has the focus.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Mode {
    #[default]
    List,
    /// The letter grid of the search.
    Letters,
    /// The search results beside the grid.
    Found,
    /// The search text is typed on a keyboard.
    Typing,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Press {
    Up,
    Down,
    Left,
    Right,
    PageUp,
    PageDown,
    PreviousTab,
    NextTab,
    PreviousLetter,
    NextLetter,
    Choose,
    Search,
    ToFound,
    /// Remove the game from the list.
    Drop,
    Back,
    Menu,
}

/// The action of a controller button in the list. Buttons are numbered as in `keys`.
pub fn pad_press(button: u32, mode: Mode) -> Option<Press> {
    use Press::*;
    Some(match (mode, button) {
        (_, 12) => Up,
        (_, 13) => Down,
        (Mode::Letters, 14) => Left,
        (Mode::Letters, 15) => Right,
        (_, 0) => Choose,
        (Mode::Letters, 9) => ToFound,
        (_, 9) => Choose,
        (Mode::Letters | Mode::Found | Mode::Typing, 1) => Back,
        (Mode::List | Mode::Found | Mode::Typing, 2) => Drop,
        (Mode::List | Mode::Typing, 3) => Search,
        (Mode::List, 4) => PreviousTab,
        (Mode::List, 5) => NextTab,
        (Mode::List, 6) => PreviousLetter,
        (Mode::List, 7) => NextLetter,
        (Mode::List, 8) => Menu,
        _ => return None,
    })
}

/// The action of a key; `None` for a key that types into the search.
pub fn key_press(code: &str, mode: Mode) -> Option<Press> {
    use Press::*;
    Some(match (mode, code) {
        (_, "ArrowUp") => Up,
        (_, "ArrowDown") => Down,
        (_, "Enter" | "NumpadEnter") => Choose,
        (Mode::List, "Escape") => Menu,
        (_, "Escape") => Back,
        (Mode::Letters, "ArrowLeft") => Left,
        (Mode::Letters, "ArrowRight") => Right,
        (Mode::Letters, _) => return None,
        (_, "ContextMenu") => Drop,
        (_, "PageUp") => PageUp,
        (_, "PageDown") => PageDown,
        (Mode::List, "ArrowLeft") => PreviousTab,
        (Mode::List, "ArrowRight") => NextTab,
        (Mode::List, "Delete") => Drop,
        (Mode::List, "Space") => Choose,
        _ => return None,
    })
}

/// What the program must do after a press. The list handles everything else itself.
#[derive(Clone, Debug, PartialEq)]
pub enum Effect {
    Play(String),
    Drop(String),
    Menu,
}

/// The letter grid: ten keys to a line. The third line ends in two wide keys, Space and Delete.
pub const LETTER_LINES: [&str; 4] = ["ABCDEFGHIJ", "KLMNOPQRST", "UVWXYZ", "1234567890"];

pub fn letter_key(line: usize, column: usize) -> String {
    match LETTER_LINES[line].get(column..column + 1) {
        Some(letter) => letter.into(),
        None if column < 8 => "Space".into(),
        None => "Delete".into(),
    }
}

/// Removes the accent from a lowercase letter, for the accents that occur in game titles.
fn plain_letter(c: char) -> char {
    match c {
        'à'..='å' | 'ā' => 'a',
        'ç' => 'c',
        'è'..='ë' | 'ē' => 'e',
        'ì'..='ï' => 'i',
        'ñ' => 'n',
        'ò'..='ö' | 'ō' => 'o',
        'ù'..='ü' | 'ū' => 'u',
        _ => c,
    }
}

/// The letter a title is listed under; '#' for a digit or a symbol.
pub fn letter_of(title: &str) -> char {
    let first = title_key(title).to_lowercase().chars().next().map(plain_letter);
    first.filter(char::is_ascii_lowercase).map_or('#', |c| c.to_ascii_uppercase())
}

/// The text reduced to unaccented lowercase letters and digits, and the byte offset of each word in it.
fn plain(text: &str) -> (String, Vec<usize>) {
    let text = text.to_lowercase().replace('&', " and ").replace(['\'', '’'], "");
    let (mut out, mut starts) = (String::new(), Vec::new());
    for word in text.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()) {
        starts.push(out.len());
        out.extend(word.chars().map(plain_letter));
    }
    (out, starts)
}

pub struct GameList {
    /// Sorted by title.
    entries: Vec<Entry>,
    /// Indexes into `entries` of the games shown.
    rows: Vec<usize>,
    /// The selected row.
    pub at: usize,
    category: String,
    recent: bool,
    pub mode: Mode,
    query: String,
    /// The selected key of the letter grid: line and column.
    pub key: (usize, usize),
    /// How many rows fit on the screen.
    pub page: usize,
    played_at: BTreeMap<String, f64>,
    /// The game played last.
    last: Option<String>,
    /// The game that was selected before the search.
    before: Option<String>,
}

impl GameList {
    /// `category` and `sort` are the stored values. Selects the game played last.
    pub fn new(entries: Vec<Entry>, last: Option<&str>, played_at: BTreeMap<String, f64>, category: Option<&str>, sort: Option<&str>) -> GameList {
        let mut list = GameList {
            entries: Vec::new(),
            rows: Vec::new(),
            at: 0,
            category: category.unwrap_or("All").into(),
            recent: sort == Some("recent"),
            mode: Mode::List,
            query: String::new(),
            key: (0, 0),
            page: 10,
            played_at,
            last: last.map(String::from),
            before: None,
        };
        list.set_entries(entries);
        if let Some(last) = last {
            if !list.select(last) && list.entries.iter().any(|e| e.is(last)) {
                list.category = "All".into();
                list.fill();
                list.select(last);
            }
        }
        list
    }

    /// Replaces the entries and keeps the selected game.
    pub fn set_entries(&mut self, entries: Vec<Entry>) {
        let game = self.selected().map(|e| e.id.clone());
        self.entries = entries;
        if !self.categories().iter().any(|(name, _)| *name == self.category) {
            self.category = "All".into();
        }
        self.fill();
        if !game.is_some_and(|game| self.select(&game)) {
            self.at = self.at.min(self.rows.len().saturating_sub(1));
        }
    }

    pub fn rows(&self) -> impl ExactSizeIterator<Item = &Entry> {
        self.rows.iter().map(|&n| &self.entries[n])
    }

    pub fn selected(&self) -> Option<&Entry> {
        self.rows.get(self.at).map(|&n| &self.entries[n])
    }

    pub fn category(&self) -> &str {
        &self.category
    }

    pub fn query(&self) -> &str {
        &self.query
    }

    /// The stored value of the sort order.
    pub fn sort(&self) -> &'static str {
        SORTS[usize::from(self.recent)].0
    }

    /// The categories that hold a game, with their counts. "All" is always included.
    pub fn categories(&self) -> Vec<(&'static str, usize)> {
        let count = |name: &str| self.entries.iter().filter(|e| e.in_category(name)).count();
        let categories = LEVELS.into_iter().chain([SEGA_CD]).map(|name| (name, count(name))).filter(|(_, n)| *n > 0);
        [("All", self.entries.len())].into_iter().chain(categories).collect()
    }

    pub fn set_category(&mut self, name: &str) {
        let game = if self.mode == Mode::List { self.selected().map(|e| e.id.clone()) } else { self.before.take() };
        self.mode = Mode::List;
        self.query.clear();
        self.category = name.into();
        self.fill();
        self.select_or_top(game);
    }

    /// "Recently played" selects the top row; "A to Z" keeps the selected game.
    pub fn set_sort(&mut self, sort: &str) {
        let game = self.selected().map(|e| e.id.clone());
        self.recent = sort == "recent";
        self.fill();
        self.select_or_top(game.filter(|_| !self.recent));
    }

    /// Sets the search text. `typing` if it comes from a keyboard, not from the letter grid.
    pub fn find(&mut self, query: &str, typing: bool) {
        if self.mode == Mode::List {
            self.before = self.selected().map(|e| e.id.clone());
        }
        if typing {
            self.mode = Mode::Typing;
        }
        self.query = query.chars().take(40).collect();
        self.fill();
        self.at = 0;
    }

    /// Leaves the search and restores the list.
    pub fn close(&mut self) {
        self.mode = Mode::List;
        self.query.clear();
        self.fill();
        let before = self.before.take();
        self.select_or_top(before);
    }

    /// The letters of the games shown, in the list's order.
    pub fn letters(&self) -> Vec<char> {
        let mut out: Vec<char> = Vec::new();
        for letter in self.rows().map(|e| letter_of(&e.title)) {
            if !out.contains(&letter) {
                out.push(letter);
            }
        }
        out
    }

    pub fn to_letter(&mut self, letter: char) {
        let at = self.rows().position(|e| letter_of(&e.title) == letter);
        self.at = at.unwrap_or(self.at);
    }

    /// Handles one press; `again` if it repeats because it is held.
    pub fn press(&mut self, press: Press, again: bool) -> Option<Effect> {
        let rows = self.rows.len();
        if self.mode == Mode::Letters && matches!(press, Press::Up | Press::Down | Press::Left | Press::Right | Press::Choose) {
            self.press_grid(press);
            return None;
        }
        match press {
            Press::Up if rows > 0 => self.at = if self.at > 0 { self.at - 1 } else if again { 0 } else { rows - 1 },
            Press::Down if rows > 0 => self.at = if self.at + 1 < rows { self.at + 1 } else if again { self.at } else { 0 },
            Press::PageUp => self.jump(false),
            Press::PageDown => self.jump(true),
            Press::PreviousTab | Press::NextTab if !again => {
                let all = self.categories();
                let at = all.iter().position(|(name, _)| *name == self.category).unwrap_or(0);
                let on = if press == Press::NextTab { 1 } else { all.len() - 1 };
                if all.len() > 1 {
                    self.set_category(all[(at + on) % all.len()].0);
                }
            }
            Press::PreviousLetter => self.step_letter(false),
            Press::NextLetter => self.step_letter(true),
            Press::Search => {
                if self.mode == Mode::List {
                    self.before = self.selected().map(|e| e.id.clone());
                    self.mode = Mode::Letters;
                    self.fill();
                    self.at = 0;
                }
                self.mode = Mode::Letters;
                self.key = (0, 0);
            }
            Press::ToFound if rows > 0 => self.mode = Mode::Found,
            Press::Back if self.mode == Mode::Found => self.mode = Mode::Letters,
            Press::Back if self.mode != Mode::List => self.close(),
            Press::Choose => return self.selected().map(|e| Effect::Play(e.id.clone())),
            Press::Drop => return self.selected().map(|e| Effect::Drop(e.id.clone())),
            Press::Menu => return Some(Effect::Menu),
            _ => {}
        }
        None
    }

    /// Handles a key of the letter grid, touched or selected.
    pub fn type_key(&mut self, key: &str) {
        let mut query = self.query.clone();
        match key {
            "Delete" => {
                query.pop();
            }
            "Space" if query.is_empty() || query.ends_with(' ') => {}
            "Space" => query.push(' '),
            letter => query.push_str(letter),
        }
        self.find(&query, false);
    }

    fn select(&mut self, id: &str) -> bool {
        let at = self.rows().position(|e| e.is(id));
        self.at = at.unwrap_or(self.at);
        at.is_some()
    }

    fn select_or_top(&mut self, game: Option<String>) {
        if !game.is_some_and(|game| self.select(&game)) {
            self.at = 0;
        }
    }

    fn jump(&mut self, down: bool) {
        let to = if down { self.at + self.page } else { self.at.saturating_sub(self.page) };
        self.at = to.min(self.rows.len().saturating_sub(1));
    }

    /// Selects the first game of the next letter, or of the one before. In "Recently played" it moves a page.
    fn step_letter(&mut self, on: bool) {
        if self.recent {
            return self.jump(on);
        }
        let letters: Vec<char> = self.rows().map(|e| letter_of(&e.title)).collect();
        let Some(here) = letters.get(self.at) else { return };
        if on {
            self.at = (self.at..letters.len()).find(|&n| letters[n] != *here).unwrap_or(self.at);
        } else {
            let last = (0..self.at).rev().find(|&n| letters[n] != *here).unwrap_or(0);
            self.at = (0..=last).rev().take_while(|&n| letters[n] == letters[last]).last().unwrap_or(0);
        }
    }

    fn press_grid(&mut self, press: Press) {
        let (line, column) = self.key;
        let here = letter_key(line, column);
        match press {
            Press::Up => self.key.0 = (line + LETTER_LINES.len() - 1) % LETTER_LINES.len(),
            Press::Down => self.key.0 = (line + 1) % LETTER_LINES.len(),
            Press::Left | Press::Right => {
                let on = if press == Press::Right { 1 } else { 9 };
                let mut to = (column + on) % 10;
                while letter_key(line, to) == here {
                    to = (to + on) % 10;
                }
                // A wide key covers two columns; the first one is stored.
                self.key.1 = if line == 2 && to >= 6 { to & !1 } else { to };
            }
            _ => self.type_key(&here),
        }
    }

    fn fill(&mut self) {
        if self.mode != Mode::List || !self.query.is_empty() {
            self.rows = self.found();
            return;
        }
        self.rows = (0..self.entries.len()).filter(|&n| self.entries[n].in_category(&self.category)).collect();
        if self.recent {
            let when = |n: &usize| {
                let entry = &self.entries[*n];
                let at = entry.was.iter().chain([&entry.id]).filter_map(|id| self.played_at.get(id).copied()).reduce(f64::max);
                at.unwrap_or(if self.last.as_ref().is_some_and(|last| entry.is(last)) { 1.0 } else { 0.0 })
            };
            self.rows.sort_by(|a, b| when(b).total_cmp(&when(a)));
        }
    }

    /// Games whose title begins with the text, then those with a word that does, then those that contain it.
    fn found(&self) -> Vec<usize> {
        let want = plain(&self.query).0;
        let mut found: Vec<(usize, usize)> = Vec::new();
        for (n, entry) in self.entries.iter().enumerate() {
            let (name, starts) = plain(&entry.title);
            // Past a leading "The".
            let start = name.len() - plain(title_key(&entry.title)).0.len();
            let rank = if name[start..].starts_with(&want) {
                0
            } else if starts.iter().any(|&at| name[at..].starts_with(&want)) {
                1
            } else if name.contains(&want) {
                2
            } else {
                continue;
            };
            found.push((rank, n));
        }
        found.sort();
        found.into_iter().map(|(_, n)| n).collect()
    }
}

#[test]
fn sega_cd_includes_discs_across_levels() {
    let game = |id: &str, level: &str, disc| Entry { id: id.into(), title: id.into(), level: level.into(), disc, ..Entry::default() };
    let cart = game("Cart", "Supported", false);
    let games = vec![cart.clone(), game("One", "Enhanced", true), game("Two", "Supported", true), game("Unknown", "", true)];
    let mut list = GameList::new(games, Some("Two"), BTreeMap::new(), Some("Sega CD"), None);
    assert_eq!(list.categories(), [("All", 4), ("Enhanced", 1), ("Supported", 2), ("Sega CD", 3)]);
    assert_eq!(list.rows().map(|e| e.id.as_str()).collect::<Vec<_>>(), ["One", "Two", "Unknown"]);
    list.find("Cart", true);
    assert_eq!(list.selected(), Some(&cart));
    list.close();
    assert_eq!((list.category(), list.selected().unwrap().id.as_str()), ("Sega CD", "Two"));
    list.press(Press::PreviousTab, false);
    assert_eq!((list.category(), list.rows().len()), ("Supported", 2));
    list.press(Press::NextTab, false);
    list.set_entries(vec![cart]);
    assert_eq!(list.categories(), [("All", 1), ("Supported", 1)]);
    assert_eq!(list.category(), "All");
}
