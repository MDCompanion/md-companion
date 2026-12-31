// SPDX-License-Identifier: GPL-3.0-only
//! Draws the game list, the pages beside it and the dialogs over them.

use crate::draw::{blocks, controls, icon, Act, Icon, Out};
use crate::facts::Chosen;
use crate::forms::{Does, Form, Line, Sheet};
use mdprogram::gamelist::{letter_key, letter_of, Entry, GameList, Mode, LETTER_LINES, SORTS};
use mdui::{thousands, when, Own};

/// A scrolled list of which only the rows in view are drawn: height of a row, scroll offset and height of the list.
#[derive(Clone, Copy, Debug, Default)]
pub struct Window {
    pub row: f32,
    pub top: f32,
    pub high: f32,
}

impl Window {
    /// Draws the rows in view, with an empty box for all rows above and another for all below.
    fn draw(&self, p: &mut Out, rows: usize, mut one: impl FnMut(&mut Out, usize)) {
        let first = ((self.top / self.row).floor().max(0.0) as usize).min(rows);
        let last = (first + (self.high / self.row).ceil() as usize + 1).min(rows);
        let room = |p: &mut Out, rows: usize| p.sized("div", &["room"], Own { height: Some(rows as f32 * self.row), ..Own::default() }, |_| {});
        room(p, first);
        (first..last).for_each(|n| one(p, n));
        room(p, rows - last);
    }

    fn own(&self) -> Own {
        Own { height: Some(self.row), ..Own::default() }
    }
}

pub struct ShownList<'a> {
    pub list: &'a GameList,
    pub window: Window,
    /// For a mouse or a keyboard: the search box, the strip of letters and the labelled buttons are always shown.
    pub desk: bool,
    /// Wide enough for all of those.
    pub wide: bool,
    /// Give the category tabs their own wrapping row above the tools.
    pub separate_tabs: bool,
    /// Width in pixels of the column with what the app adds to each game.
    pub adds: f32,
    pub tab_keys: Option<[&'static str; 2]>,
    pub line: &'a str,
    /// A window so short that the line under the games gets one row. A press on it opens the menu, which has all of it.
    pub cramped: bool,
    pub controls: Vec<(Vec<String>, String)>,
}

impl ShownList<'_> {
    pub fn draw(&self, p: &mut Out) {
        self.top(p);
        let list = self.list;
        let block = matches!(list.mode, Mode::Letters | Mode::Found);
        p.el("div", &["mid"], |p| {
            if block {
                p.el("div", &["block"], |p| {
                    letters(p, list);
                    p.say("p", &[], "Search covers all categories.");
                });
            }
            let rows: Vec<&Entry> = list.rows().collect();
            if rows.is_empty() {
                p.say("p", &["none", "gap"], if list.mode == Mode::List { "No games in this category." } else { "No matches. Try a shorter title." });
            } else {
                p.el("div", &["rows", when(block, "finding"), when(self.desk && self.wide, "desk")], |p| {
                    self.window.draw(p, rows.len(), |p, n| self.game(p, n, rows[n]));
                });
            }
            if self.desk && list.mode == Mode::List && list.sort() == SORTS[0].0 {
                self.strip(p);
            }
        });
        if !self.line.is_empty() {
            if self.cramped {
                p.press("div", &["under", "cut"], Act::ListMenu, |p| p.text(self.line));
            } else {
                p.say("div", &["under"], self.line);
            }
        }
        p.el("div", &["foot"], |p| controls(p, &self.controls));
    }

    fn top(&self, p: &mut Out) {
        let list = self.list;
        let categories = list.categories();
        let finding = list.mode != Mode::List;
        let block = matches!(list.mode, Mode::Letters | Mode::Found);
        let show_tabs = !finding || (self.desk && !block);
        let separate = self.separate_tabs && categories.len() > 1;
        let tabs = |p: &mut Out| {
            let key = |p: &mut Out, n: usize| {
                let keys = self.tab_keys.filter(|_| !finding);
                if separate {
                    // Keep hit targets still when a tap replaces controller input.
                    p.el("div", &["tabkey"], |p| {
                        if let Some(keys) = keys {
                            p.say("div", &["kbd"], keys[n]);
                        }
                    });
                } else if let Some(keys) = keys {
                    p.say("div", &["kbd"], keys[n]);
                }
            };
            key(p, 0);
            p.el("div", &["cats", when(!separate && categories.len() >= 4, "many")], |p| {
                for &(name, games) in &categories {
                    let now = !finding && name == list.category();
                    p.press("div", &["cat", when(now, "now")], Act::Category(name), |p| {
                        p.text(name);
                        p.say("i", &[], &thousands(games));
                        if now {
                            p.el("div", &["line"], |_| {});
                        }
                    });
                }
            });
            key(p, 1);
        };
        if show_tabs && separate {
            p.el("div", &["catbar"], tabs);
        }
        p.el("div", &["top"], |p| {
            if show_tabs && !separate {
                tabs(p);
            }
            if block {
                p.press("div", &["box", "typed", "said"], Act::Search, |p| {
                    p.say("div", &["words"], &list.query().to_uppercase());
                    p.el("div", &["caret"], |_| {});
                });
            } else if self.desk || finding {
                typed(p, list.query(), "Search games", list.mode == Mode::Typing, Act::Search);
            }
            if finding {
                p.say("div", &["count"], &format!("{} of {} games", thousands(list.rows().len()), thousands(categories[0].1)));
            }
            p.el("div", &["gap"], |_| {});
            if self.desk && self.wide && !finding {
                let sort = SORTS.iter().find(|(kept, _)| *kept == list.sort()).map_or("", |(_, words)| words);
                p.press("div", &["tool", "worded"], Act::Sort, |p| p.text(&format!("Sort: {sort}")));
                p.press("div", &["tool", "worded"], Act::Add, |p| p.text("Add games"));
            }
            let mut tool = |act, picture| p.press("div", &["tool"], act, |p| p.drawing(&["icon"], move |pen| icon(pen, picture)));
            match (finding, self.desk) {
                (true, _) => tool(Act::CloseSearch, Icon::Cross),
                (false, false) => {
                    tool(Act::Search, Icon::Search);
                    tool(Act::ListMenu, Icon::Lines);
                }
                (false, true) => p.press("div", &["tool", "worded"], Act::ListMenu, |p| p.text("Menu")),
            }
        });
    }

    fn game(&self, p: &mut Out, n: usize, game: &Entry) {
        let on = n == self.list.at && self.list.mode != Mode::Letters;
        p.press_sized("div", &["row", when(on, "on"), when(game.left_out, "out-of-list")], self.window.own(), Act::Game(n), |p| {
            // The name takes the room of columns that are empty.
            let beside = if !game.tag.is_empty() { "tagged" } else { when(!game.level.is_empty(), "rated") };
            p.el("div", &["name", beside], |p| {
                p.say("div", &["title"], &game.title);
                if !game.note.is_empty() {
                    p.say("div", &["note"], &game.note);
                }
            });
            if !game.tag.is_empty() {
                p.sized("div", &["adds"], Own { width: Some(self.adds), ..Own::default() }, |p| p.text(&game.tag));
            }
            if !beside.is_empty() {
                p.say("div", &["level", &game.level.to_lowercase()], &game.level);
            }
            p.say("div", &["time"], &game.time);
        });
    }

    fn strip(&self, p: &mut Out) {
        let there = self.list.letters();
        let here = self.list.selected().map(|game| letter_of(&game.title));
        p.el("div", &["strip"], |p| {
            for letter in std::iter::once('#').chain('A'..='Z') {
                let names = ["jump", when(!there.contains(&letter), "off"), when(here == Some(letter), "now")];
                p.press("div", &names, Act::Letter(letter), |p| p.text(letter.encode_utf8(&mut [0; 4])));
            }
        });
    }
}

/// A text box with what was typed, or its placeholder.
fn typed(p: &mut Out, text: &str, about: &str, on: bool, act: Act) {
    p.press("div", &["box", when(on || !text.is_empty(), "typed")], act, |p| {
        p.say("div", &["words"], if text.is_empty() && !on { about } else { text });
        if on {
            p.el("div", &["caret"], |_| {});
        }
    });
}

/// The grid of letters for a search.
fn letters(p: &mut Out, list: &GameList) {
    let at = letter_key(list.key.0, list.key.1);
    p.el("div", &["keys"], |p| {
        for line in 0..LETTER_LINES.len() {
            for column in 0..10 {
                let key = letter_key(line, column);
                let wide = key.len() > 1;
                if wide && column % 2 == 1 {
                    continue;
                }
                let place = match (wide, column) {
                    (true, 6) => "k7",
                    (true, _) => "k9",
                    _ => "",
                };
                let on = list.mode == Mode::Letters && key == at;
                p.press("div", &["letter", place, when(on, "on")], Act::Key(line, column), |p| p.text(&key));
            }
        }
    });
}

/// A page beside the list. `at` is the line with the focus, or `None` while a dialog covers the page, whose lines then
/// cannot be pressed.
pub fn page(p: &mut Out, sheet: &Sheet, at: Option<usize>, name: &str, foot: &[(Vec<String>, String)]) {
    p.el("div", &["middle"], |p| {
        p.el("div", &["sheet", name], |p| {
            let one = |p: &mut Out, n: usize, line: &Line| self::line(p, line, at == Some(n), if at.is_some() { Act::Line(n) } else { Act::Card });
            p.say("div", &["title"], &sheet.title);
            sheet.tools.iter().enumerate().for_each(|(n, line)| one(p, n, line));
            blocks(p, &sheet.text);
            sheet.lines.iter().enumerate().for_each(|(n, line)| one(p, sheet.tools.len() + n, line));
        });
    });
    // This stays visible however far the page is scrolled.
    if !sheet.said.is_empty() {
        p.say("div", &["news"], &sheet.said);
    }
    p.el("div", &["foot"], |p| controls(p, foot));
}

/// A dialog over a page. `window` is for a long list of files; `typing` is the grid of letters while it is open.
pub fn question(p: &mut Out, sheet: &Sheet, at: usize, name: &str, window: Option<Window>, typing: Option<&GameList>) {
    p.press("div", &["dim"], Act::Outside, |p| {
        p.press("div", &["dialog", when(window.is_some(), "files")], Act::Card, |p| {
            p.say("div", &["title"], &sheet.title);
            blocks(p, &sheet.text);
            let first = sheet.tools.len();
            if first > 0 {
                p.el("div", &["across", "tools"], |p| {
                    for (n, tool) in sheet.tools.iter().enumerate() {
                        if tool.does == Does::Box {
                            p.press("div", &["press", "typing", when(n == at, "on")], Act::Line(n), |p| p.say("div", &["t"], &tool.label));
                        } else {
                            line(p, tool, n == at, Act::Line(n));
                        }
                    }
                });
            }
            match (typing, window) {
                (Some(list), _) => p.el("div", &["lines"], |p| letters(p, list)),
                (_, Some(window)) => p.el("div", &["lines", name], |p| {
                    window.draw(p, sheet.lines.len(), |p, n| {
                        p.sized("div", &["file"], window.own(), |p| line(p, &sheet.lines[n], first + n == at, Act::Line(first + n)));
                    });
                }),
                _ => p.el("div", &["lines", name], |p| {
                    for (n, one) in sheet.lines.iter().enumerate() {
                        line(p, one, first + n == at, Act::Line(first + n));
                    }
                }),
            }
            if !sheet.buttons.is_empty() {
                p.el("div", &["across"], |p| {
                    let first = first + sheet.lines.len();
                    for (n, button) in sheet.buttons.iter().enumerate() {
                        line(p, button, first + n == at, Act::Line(first + n));
                    }
                });
            }
            if !sheet.said.is_empty() {
                p.say("p", &[], &sheet.said);
            }
        });
    });
}

fn line(p: &mut Out, line: &Line, on: bool, act: Act) {
    if let Some(good) = line.good {
        return p.say("div", &[if good { "good" } else { "bad" }], &line.label);
    }
    if line.does == Does::Nothing {
        return p.say("div", &["said"], &line.label);
    }
    let folder = matches!(line.does, Does::Tell(Chosen::ChooseFolder | Chosen::BiosFolder | Chosen::SavesFolder(_)) | Does::Open(Form::StopSavesFolder));
    p.press("div", &["press", when(on, "on"), when(folder, "location"), when(line.primary, "primary")], act, |p| {
        if let Some(ticked) = line.tick {
            if ticked {
                p.ornament(&["tickbox", "yes"], |pen| icon(pen, Icon::Tick));
            } else {
                p.el("div", &["tickbox"], |_| {});
            }
        }
        p.say("div", &["t"], &line.label);
        if !line.note.is_empty() {
            p.say("div", &["g"], &line.note);
        }
        if !line.detail.is_empty() {
            p.say("div", &["n"], &line.detail);
        }
    });
}
