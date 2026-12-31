// SPDX-License-Identifier: GPL-3.0-only
//! The state of the menu, and what each press does. Nothing here draws.
//!
//! The menu opens on the Game tab with the focus on Resume. Up and down go through the tabs, a page's long text, its
//! rows and the buttons at the foot, and wrap around; left and right change a setting; Back goes one page back.

use crate::facts::{Chosen, Program};
use crate::layouts::{pick, Layout};
use crate::pages::{fills_of, fixed_note, Feature, View};
use crate::rows::{Do, Kind, Page, PageId, Row, RowId, TABS};
use crate::words::{action_name, stick_for};
use mdprogram::keys::{key_name, pad_name, Bound, Nav, KEPT_KEYS, KEPT_PAD};
use mdprogram::saves::Place;
use mdprogram::settings::LayoutKeys;
use mdprogram::tweaks::{self, Choosing as _};

/// How long the page waits for a new key or button.
const WAIT_MS: u64 = 8000;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Zone {
    Tabs,
    /// The page's long text, which up and down scroll.
    Text,
    #[default]
    Rows,
    /// Change game and Quit app.
    Foot,
}

struct Level {
    page: PageId,
    focus: Option<RowId>,
    zone: Zone,
    seen: bool,
}

/// A question, and what a yes does.
#[derive(Clone, Debug)]
pub struct Asking {
    pub title: String,
    pub body: String,
    pub yes: String,
    pub no: String,
    then: Then,
}

#[derive(Clone, Debug)]
enum Then {
    /// Close the menu, then tell the program.
    Chosen(Chosen),
    ResetButtons,
    /// Set the recommended Tweak too, then do what the question interrupted.
    Tweak(usize, &'static str),
    /// Set the region of the console, with which the game starts again.
    Console(String),
    /// Asked by the program, which is told either answer.
    Answer(u32),
}

/// The key or button that is to be replaced by the next one pressed.
#[derive(Clone, Copy, Debug)]
pub struct Waiting {
    pub action: &'static str,
    pub pad: bool,
    pub place: usize,
    until: u64,
}

/// What to do once the question about a Tweak is answered.
#[derive(Clone, Debug)]
enum Leaving {
    Back,
    Close,
    Tab(usize, bool),
    Focus(RowId, Zone),
    Press(RowId, Part),
    Foot(usize),
}

/// The part of a row a finger or mouse pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Part {
    Whole,
    /// The arrow to the next value, or with false to the previous one.
    Step(bool),
    Cell(usize),
    /// The drawing of a layout.
    Drawing(usize),
}

#[derive(Default)]
pub struct Menu {
    levels: Vec<Level>,
    foot: usize,
    asking: Option<Asking>,
    waiting: Option<Waiting>,
    /// The focused cell in a row of keys: whether it is the controller's, and its place.
    cell: (bool, usize),
    /// A message shown instead of the row's help, such as the result of a new key.
    note: String,
    /// The focused Tweak, and its value when the focus came to it.
    tweak: Option<(usize, &'static str)>,
    leaving: Option<Leaving>,
    /// Size in pixels of the screen the game is on.
    pub screen: (i32, i32),
    /// The page has a long text that needs scrolling, as last drawn.
    pub long_text: bool,
}

impl Menu {
    pub fn new(screen: (i32, i32)) -> Menu {
        Menu { screen, ..Menu::default() }
    }

    pub fn is_open(&self) -> bool {
        !self.levels.is_empty()
    }

    pub fn id(&self) -> PageId {
        self.levels.last().map_or(PageId::Game, |l| l.page)
    }

    pub fn zone(&self) -> Zone {
        self.levels.last().map_or(Zone::Rows, |l| l.zone)
    }

    pub fn set_zone(&mut self, zone: Zone) {
        if let Some(top) = self.levels.last_mut() {
            top.zone = zone;
        }
    }

    pub fn foot(&self) -> usize {
        self.foot
    }

    /// Index of the open tab; none on the pages opened from one.
    pub fn at_tab(&self) -> Option<usize> {
        if self.levels.len() == 1 { self.id().tab() } else { None }
    }

    pub fn waits(&self) -> bool {
        self.waiting.is_some()
    }

    /// True the first time it is called on a newly opened page, not on one gone back to.
    pub fn arriving(&mut self) -> bool {
        self.levels.last_mut().is_some_and(|top| !std::mem::replace(&mut top.seen, true))
    }

    pub fn page(&self, program: &dyn Program) -> Page {
        self.page_of(self.id(), program)
    }

    fn page_of(&self, id: PageId, program: &dyn Program) -> Page {
        self.view(program).page(id)
    }

    fn view<'a>(&'a self, program: &'a dyn Program) -> View<'a> {
        View { program, facts: program.facts(), asking: self.asking.as_ref(), waiting: self.waiting.as_ref(), screen: self.screen }
    }

    /// The rows of Enhancements in their parts.
    pub fn enhancements(&self, program: &dyn Program) -> Vec<Feature> {
        self.view(program).listed().into_iter().flatten().collect()
    }

    /// The focused row: the remembered one if it can be chosen, else the first that can.
    pub fn focused(&self, page: &Page) -> Option<usize> {
        let wish = self.levels.last()?.focus.as_ref();
        let kept = page.rows.iter().position(|row| Some(&row.id) == wish && !row.greyed);
        kept.or_else(|| page.rows.iter().position(|row| !row.greyed))
    }

    /// The focused cell of a row of keys: in the same column, the one at the same place or else the last.
    pub fn focused_cell(&self, row: &Row) -> usize {
        let Kind::Bind(cells) = &row.kind else { return 0 };
        let column = cells.iter().enumerate().filter(|(_, c)| c.pad == self.cell.0);
        column.clone().find(|(_, c)| c.place == self.cell.1).or(column.last()).map_or(0, |(n, _)| n)
    }

    /// The help text for what has the focus.
    pub fn help(&self, page: &Page) -> String {
        if !self.note.is_empty() {
            return self.note.clone();
        }
        match self.zone() {
            Zone::Text => "Scroll down for options.".into(),
            Zone::Tabs if self.id() == PageId::Enhancements && !page.title.is_empty() => format!("What the app adds to {}.", page.title),
            Zone::Tabs => self.at_tab().map_or("", |n| TABS[n].2).into(),
            Zone::Foot => page.leave.get(self.foot).map_or(String::new(), |row| row.hint.clone()),
            Zone::Rows => self.focused(page).map_or(String::new(), |n| page.rows[n].hint.clone()),
        }
    }

    pub fn open(&mut self) {
        self.open_at(PageId::Game, Some(RowId::Do(Do::Resume)));
    }

    fn open_at(&mut self, page: PageId, focus: Option<RowId>) {
        self.levels = vec![Level { page, focus, zone: Zone::Rows, seen: false }];
        self.foot = 0;
        self.note.clear();
        self.waiting = None;
    }

    fn push(&mut self, page: PageId, focus: Option<RowId>) {
        self.note.clear();
        self.levels.push(Level { page, focus, zone: Zone::Rows, seen: false });
    }

    fn close(&mut self, program: &mut dyn Program) {
        *self = Menu::new(self.screen);
        program.chosen(Chosen::Resume);
    }

    /// Asks over the open page, or over the game alone. The focus starts on `no`.
    pub fn ask(&mut self, title: &str, body: &str, [yes, no]: [&str; 2], number: u32) {
        self.question(title, body, [yes, no], Then::Answer(number), Do::Cancel);
    }

    fn question(&mut self, title: &str, body: &str, [yes, no]: [&str; 2], then: Then, start: Do) {
        if self.id() == PageId::Confirm {
            self.levels.pop();
        }
        self.asking = Some(Asking { title: title.into(), body: body.into(), yes: yes.into(), no: no.into(), then });
        self.push(PageId::Confirm, Some(RowId::Do(start)));
    }

    fn answer(&mut self, yes: bool, program: &mut dyn Program) {
        let Some(asking) = self.asking.take() else { return };
        self.levels.pop();
        if !self.is_open() {
            program.chosen(Chosen::Resume);
        }
        match (asking.then, yes) {
            (Then::Chosen(what), true) => {
                self.close(program);
                program.chosen(what);
            }
            (Then::ResetButtons, true) => {
                let (keys, pad) = program.maps_mut();
                keys.reset();
                pad.reset();
                keep_maps(program);
                self.note = "Default controls restored.".into();
            }
            (Then::Answer(number), yes) => program.chosen(Chosen::Answer(number, yes)),
            (Then::Tweak(n, value), true) => set_tweak(n, value, program),
            (Then::Console(value), true) => {
                let game = program.facts().game.traits.clone();
                program.settings_mut().set("console", &value, &game);
                program.chosen(Chosen::Setting("console"));
            }
            _ => {}
        }
        if let Some(leaving) = self.leaving.take() {
            self.leave_for(leaving, program);
        }
    }

    /// Remembers the value of a Tweak as the focus comes to it.
    fn note_tweak(&mut self, program: &dyn Program) {
        if self.id() != PageId::Tweaks || self.zone() != Zone::Rows {
            return;
        }
        let page = self.page(program);
        if let Some(RowId::Tweak(n)) = self.focused(&page).map(|at| page.rows[at].id.clone()) {
            if self.tweak.is_none_or(|(kept, _)| kept != n) {
                let game = &program.facts().game;
                self.tweak = Some((n, game.tweaks[n].value(program.settings(), &game.traits)));
            }
        }
    }

    /// Does what leaves a Tweak's row, after the question about a recommended Tweak if there is one.
    fn leave(&mut self, leaving: Leaving, program: &mut dyn Program) {
        if let Some((n, before)) = self.tweak.take() {
            let game = &program.facts().game;
            let owed = tweaks::question(game.tweaks, &game.tweaks[n], before, program.settings(), &game.traits);
            let owed = owed.and_then(|(title, other, value)| Some((title, game.tweaks.iter().position(|t| t.id == other.id)?, value)));
            if let Some((title, other, value)) = owed {
                self.leaving = Some(leaving);
                self.question(&title, "", ["Apply", "Keep current"], Then::Tweak(other, value), Do::Yes);
                return;
            }
        }
        self.leave_for(leaving, program);
    }

    fn leave_for(&mut self, leaving: Leaving, program: &mut dyn Program) {
        self.note.clear();
        match leaving {
            Leaving::Back if self.levels.len() <= 1 => self.close(program),
            Leaving::Back => {
                self.levels.pop();
            }
            Leaving::Close => self.close(program),
            Leaving::Tab(to, into_rows) => {
                let page = TABS[to].0;
                self.open_at(page, None);
                if !into_rows {
                    self.set_zone(Zone::Tabs);
                }
            }
            Leaving::Focus(id, zone) => {
                self.set_focus(id);
                self.set_zone(zone);
            }
            Leaving::Press(id, part) => {
                self.set_focus(id);
                self.set_zone(Zone::Rows);
                self.note_tweak(program);
                self.press_focused(part, program);
            }
            Leaving::Foot(n) => {
                self.set_zone(Zone::Foot);
                self.foot = n;
                self.press_foot(program);
            }
        }
        if self.is_open() {
            self.note_tweak(program);
        }
    }

    fn set_focus(&mut self, id: RowId) {
        if let Some(top) = self.levels.last_mut() {
            top.focus = Some(id);
        }
    }

    pub fn press(&mut self, nav: Nav, program: &mut dyn Program) {
        if !self.is_open() {
            return;
        }
        let page = self.page(program);
        let row = self.focused(&page).map(|n| page.rows[n].clone());
        let on_question = self.id() == PageId::Confirm;
        match nav {
            Nav::PreviousTab | Nav::NextTab => {
                let first = self.levels[0].page.tab();
                if let (Some(tab), false) = (first, on_question) {
                    let on = if nav == Nav::NextTab { 1 } else { TABS.len() - 1 };
                    let on_tabs = self.at_tab().is_some() && self.zone() == Zone::Tabs;
                    self.leave(Leaving::Tab((tab + on) % TABS.len(), !on_tabs), program);
                }
            }
            Nav::Back => self.back(program),
            Nav::Close if on_question => self.back(program),
            Nav::Close => self.leave(Leaving::Close, program),
            Nav::Up | Nav::Down => self.step(&page, nav == Nav::Down, program),
            Nav::Left | Nav::Right => {
                let on = nav == Nav::Right;
                match (self.zone(), self.at_tab()) {
                    (Zone::Tabs, Some(tab)) => {
                        let to = (tab + if on { 1 } else { TABS.len() - 1 }) % TABS.len();
                        self.leave_for(Leaving::Tab(to, false), program);
                    }
                    (Zone::Foot, _) => self.foot = if on { (self.foot + 1).min(page.leave.len().saturating_sub(1)) } else { self.foot.saturating_sub(1) },
                    (Zone::Rows, _) => match row.as_ref().map(|r| &r.kind) {
                        Some(Kind::Choice(..)) => self.press_focused(Part::Step(on), program),
                        Some(Kind::Bind(cells)) => {
                            let at = self.focused_cell(row.as_ref().unwrap());
                            let to = if on { (at + 1).min(cells.len() - 1) } else { at.saturating_sub(1) };
                            self.cell = (cells[to].pad, cells[to].place);
                            self.note.clear();
                        }
                        _ => {}
                    },
                    _ => {}
                }
            }
            Nav::Choose => match self.zone() {
                Zone::Tabs => self.step(&page, true, program),
                // Skips the rest of the text.
                Zone::Text => self.set_zone(Zone::Rows),
                Zone::Rows => self.press_focused(Part::Whole, program),
                Zone::Foot => self.press_foot(program),
            },
            Nav::Clear => {
                if let (Zone::Rows, Some(row)) = (self.zone(), row) {
                    self.clear(&row, program);
                }
            }
        }
    }

    /// B, Esc, the device's own Back and the arrow at the top.
    pub fn back(&mut self, program: &mut dyn Program) {
        if self.waiting.take().is_some() {
            self.note = "Unchanged.".into();
        } else if self.id() == PageId::Confirm {
            self.answer(false, program);
        } else {
            self.leave(Leaving::Back, program);
        }
    }

    /// Moves up or down through the whole page, wrapping around at the ends.
    fn step(&mut self, page: &Page, down: bool, program: &mut dyn Program) {
        self.note.clear();
        let free: Vec<usize> = (0..page.rows.len()).filter(|&n| !page.rows[n].greyed).collect();
        let focused = self.focused(page);
        if self.zone() == Zone::Rows {
            let mut on = free.iter().filter(|&&n| if down { Some(n) > focused } else { Some(n) < focused });
            if let Some(&to) = if down { on.next() } else { on.last() } {
                return self.leave(Leaving::Focus(page.rows[to].id.clone(), Zone::Rows), program);
            }
        }
        let mut zones = Vec::new();
        zones.extend(self.at_tab().map(|_| Zone::Tabs));
        zones.extend((self.long_text && self.id().reads()).then_some(Zone::Text));
        zones.extend((!free.is_empty()).then_some(Zone::Rows));
        zones.extend((!page.leave.is_empty()).then_some(Zone::Foot));
        if zones.is_empty() {
            return;
        }
        let here = zones.iter().position(|z| *z == self.zone()).unwrap_or(0);
        let to = zones[(here + if down { 1 } else { zones.len() - 1 }) % zones.len()];
        self.foot = self.foot.min(page.leave.len().saturating_sub(1));
        // Entering the rows from above marks the first, from below the last.
        let into = if to == Zone::Rows { if down { free.first() } else { free.last() } } else { focused.as_ref() };
        match into {
            Some(&n) => self.leave(Leaving::Focus(page.rows[n].id.clone(), to), program),
            None => self.set_zone(to),
        }
    }

    pub fn tap_tab(&mut self, tab: usize, program: &mut dyn Program) {
        self.waiting = None;
        self.leave(Leaving::Tab(tab, true), program);
    }

    pub fn tap_foot(&mut self, n: usize, program: &mut dyn Program) {
        self.waiting = None;
        self.leave(Leaving::Foot(n), program);
    }

    pub fn tap_close(&mut self, program: &mut dyn Program) {
        if self.id() == PageId::Confirm { self.back(program) } else { self.leave(Leaving::Close, program) }
    }

    pub fn tap_row(&mut self, n: usize, part: Part, program: &mut dyn Program) {
        let page = self.page(program);
        let Some(row) = page.rows.get(n).filter(|row| !row.greyed) else { return };
        if self.focused(&page) == Some(n) && self.zone() == Zone::Rows {
            self.press_focused(part, program);
        } else {
            self.leave(Leaving::Press(row.id.clone(), part), program);
        }
    }

    /// Marks the row under the mouse. False when nothing changed.
    pub fn point_at(&mut self, n: usize, program: &mut dyn Program) -> bool {
        let page = self.page(program);
        let same = self.focused(&page) == Some(n) && self.zone() == Zone::Rows;
        let Some(row) = page.rows.get(n).filter(|row| !row.greyed && !same && self.waiting.is_none()) else { return false };
        self.leave(Leaving::Focus(row.id.clone(), Zone::Rows), program);
        true
    }

    fn press_focused(&mut self, part: Part, program: &mut dyn Program) {
        let page = self.page(program);
        let Some(row) = self.focused(&page).map(|n| &page.rows[n]) else { return };
        if !matches!(row.kind, Kind::Bind(_)) {
            self.waiting = None;
            self.note.clear();
        }
        match (&row.kind, part) {
            (Kind::Choice(choices, at), part) => {
                let last = choices.len() - 1;
                let to = match part {
                    Part::Step(true) => (at + 1).min(last),
                    Part::Step(false) => at.saturating_sub(1),
                    Part::Drawing(n) => n.min(last),
                    _ => (at + 1) % choices.len(),
                };
                if to != *at {
                    self.set(&row.id, &choices[to].0, program);
                }
            }
            (Kind::Open(page), _) => {
                let slot = program.settings().get("slot", &program.facts().game.traits, program.facts().device.starting);
                // All states opens with the current slot focused.
                let states = || (*page == PageId::States).then(|| RowId::State(Place::Slot(slot.parse().unwrap_or(0))));
                let focus = row.opens_on.clone().or_else(states);
                self.push(*page, focus);
                self.note_tweak(program);
            }
            (Kind::Bind(cells), part) => {
                let at = if let Part::Cell(n) = part { n.min(cells.len() - 1) } else { self.focused_cell(row) };
                let RowId::Bind(action) = row.id else { return };
                let cell = &cells[at];
                self.cell = (cell.pad, cell.place);
                if let Some(why) = cell.fixed {
                    self.note = why.into();
                    return;
                }
                let name = &row.label;
                self.waiting = Some(Waiting { action, pad: cell.pad, place: cell.place, until: program.now() + WAIT_MS });
                self.note = if cell.pad {
                    format!("Press a button for {name}. Select cancels.")
                } else {
                    format!("Press the new key for {name}. Esc cancels.")
                };
            }
            (Kind::Do, _) => match &row.id {
                RowId::State(Place::Slot(n)) => {
                    self.set(&RowId::Setting("slot"), &n.to_string(), program);
                    let held = program.facts().states.slots[usize::from(*n)].is_some();
                    self.push(PageId::Slot, Some(RowId::Do(if held { Do::LoadState } else { Do::SaveState })));
                }
                RowId::State(Place::Auto(n)) => self.close_and(Chosen::LoadAuto(*n), program),
                RowId::State(Place::Exit) => self.close_and(Chosen::LoadExit, program),
                RowId::Do(what) => self.run(*what, program),
                _ => {}
            },
        }
    }

    fn press_foot(&mut self, program: &mut dyn Program) {
        if let Some(RowId::Do(what)) = self.page(program).leave.get(self.foot).map(|row| row.id.clone()) {
            self.run(what, program);
        }
    }

    fn close_and(&mut self, what: Chosen, program: &mut dyn Program) {
        self.close(program);
        program.chosen(what);
    }

    fn run(&mut self, what: Do, program: &mut dyn Program) {
        match what {
            Do::Resume => self.close(program),
            Do::Continue => {
                let last = program.facts().states.autos.iter().find(|(_, s)| !s.other).map(|(n, _)| *n);
                if let Some(n) = last {
                    self.close_and(Chosen::LoadAuto(n), program);
                }
            }
            Do::SaveState => self.close_and(Chosen::SaveState, program),
            Do::LoadState => self.close_and(Chosen::LoadState, program),
            Do::UndoLoad => self.close_and(Chosen::UndoLoad, program),
            Do::UndoSave => self.close_and(Chosen::UndoSave, program),
            Do::ResetGame => {
                let body = "Unsaved progress will be lost.";
                self.question("Reset game?", body, ["Reset game", "Cancel"], Then::Chosen(Chosen::ResetGame), Do::Cancel);
            }
            Do::ChangeGame => self.ask_leave("Change game", Chosen::ChangeGame, program),
            Do::Quit => self.ask_leave("Quit app", Chosen::Quit, program),
            Do::CarrySaves => self.ask_leave("Leave the game", Chosen::CarrySaves, program),
            Do::ResetButtons => {
                let body = "Restore default keys and buttons for all games? Other settings stay the same.";
                self.question("Reset to defaults?", body, ["Reset", "Cancel"], Then::ResetButtons, Do::Cancel);
            }
            Do::ResetLayout => {
                let facts = program.facts();
                let (game, shape) = (facts.game.traits.id.clone(), facts.device.shape);
                let keys = LayoutKeys::of(&game, shape);
                for kept in [&keys.layout, &keys.places, &keys.side] {
                    program.settings_mut().set_raw(kept, None);
                }
                program.chosen(Chosen::Layout);
                self.note = "Default layout restored.".into();
            }
            Do::Mark => program.chosen(Chosen::Mark),
            Do::SaveReport => program.chosen(Chosen::SaveReport),
            Do::MovePlace(n) => program.chosen(Chosen::MovePlace(n)),
            Do::OpenPlaces => program.chosen(Chosen::OpenPlaces),
            Do::Back => self.back(program),
            Do::Yes => self.answer(true, program),
            Do::Cancel => self.answer(false, program),
        }
    }

    fn ask_leave(&mut self, words: &str, what: Chosen, program: &mut dyn Program) {
        let play = &program.facts().play;
        if play.comes_back {
            return self.close_and(what, program);
        }
        let body = if play.keeps_exit {
            "Saves an exit state before leaving."
        } else if matches!(what, Chosen::ChangeGame | Chosen::Quit) && self.view(program).value("exitsave") == "off" {
            "Unsaved progress will be lost. See Game > All states > Auto save state on exit."
        } else {
            "Unsaved progress will be lost."
        };
        self.question(&format!("{words}?"), body, [words, "Cancel"], Then::Chosen(what), Do::Cancel);
    }

    /// Stores a choice under its settings key, and tells the program.
    fn set(&mut self, id: &RowId, value: &str, program: &mut dyn Program) {
        if *id == RowId::Setting("console") {
            let body = "Changing region will erase unsaved progress.";
            return self.question("Restart the game?", body, ["Restart", "Cancel"], Then::Console(value.into()), Do::Cancel);
        }
        let game = program.facts().game.traits.clone();
        let device = &program.facts().device;
        let (shape, android) = (device.shape, device.android);
        let keys = LayoutKeys::of(&game.id, shape);
        let what = match id {
            RowId::Setting(key) => {
                program.settings_mut().set(key, value, &game);
                Chosen::Setting(key)
            }
            RowId::Tweak(n) => {
                let tweak = &program.facts().game.tweaks[*n];
                return set_tweak(*n, tweak.choices().iter().find(|(v, _)| *v == value).map_or("off", |(v, _)| v), program);
            }
            RowId::Own(n) => {
                let own = program.facts().game.own[*n].clone();
                program.settings_mut().set_own(&own, value);
                Chosen::Own(own.kept)
            }
            RowId::Panels => {
                program.settings_mut().set_panels_place(value, &game, shape, android);
                Chosen::Layout
            }
            RowId::FullScreen => Chosen::FullScreen(value == "on"),
            RowId::Layout => {
                program.settings_mut().set_raw(&keys.layout, Some(value));
                Chosen::Layout
            }
            RowId::LayoutPlace(n) => {
                let places = pick(&fills_of(program), *n, value).join(",");
                program.settings_mut().set_raw(&keys.places, Some(&places));
                Chosen::Layout
            }
            RowId::LayoutSide | RowId::LayoutLetters => {
                let kept = if *id == RowId::LayoutSide { &keys.side } else { &keys.letters };
                program.settings_mut().set_raw(kept, Some(value));
                Chosen::Layout
            }
            _ => return,
        };
        program.chosen(what);
    }

    fn clear(&mut self, row: &Row, program: &mut dyn Program) {
        let (RowId::Bind(action), Kind::Bind(cells)) = (&row.id, &row.kind) else { return };
        let cell = &cells[self.focused_cell(row)];
        let name = &row.label;
        if let Some(why) = fixed_note(action, cell.pad) {
            self.note = why.into();
            return;
        }
        let (keys, pad) = program.maps();
        let map = if cell.pad { pad } else { keys };
        if map.places(action).get(cell.place).is_none_or(String::is_empty) {
            let stick = cell.pad && !stick_for(action, &program.facts().game).is_empty();
            self.note = if stick { format!("{name} is fixed to the right stick.") } else { format!("{name} is already unassigned.") };
            return;
        }
        let (keys, pad) = program.maps_mut();
        (if cell.pad { pad } else { keys }).clear(action, cell.place);
        keep_maps(program);
        let what = if cell.pad { "button" } else { "key" };
        self.note = format!("{name}: {what} cleared. Reset to defaults restores all controls.");
    }

    /// Takes every key while a new one is waited for. `alone` is false with Ctrl, Alt or the Windows key held.
    pub fn new_key(&mut self, code: &str, alone: bool, program: &mut dyn Program) {
        if code == "Escape" {
            self.waiting = None;
            self.note = "Unchanged.".into();
        } else if self.waiting.is_some_and(|w| !w.pad) {
            let name = Some(key_name(code)).filter(|n| !n.is_empty()).unwrap_or("That key".into());
            let why = program.maps().0.refusal(code).map(|why| format!("{name} cannot be used: {why}."));
            let why = why.or((!alone).then(|| "Use a single key without Ctrl, Alt or Windows.".into()));
            self.take(code, name, why.map(|why| format!("{why} Try another key or press Esc to cancel.")), program);
        }
    }

    /// Takes every button while a new one is waited for.
    pub fn new_button(&mut self, button: u32, program: &mut dyn Program) {
        if button == mdprogram::keys::SELECT {
            self.waiting = None;
            self.note = "Unchanged.".into();
        } else if self.waiting.is_some_and(|w| w.pad) {
            let code = button.to_string();
            let duo = program.facts().device.duo_letters;
            let name = pad_name(&code, duo);
            let why = program.maps().1.refusal(&code);
            let why = why.map(|why| format!("{name} cannot be used: {why}. Try another button or press Select to cancel."));
            self.take(&code, name, why, program);
        }
    }

    fn take(&mut self, code: &str, name: String, refused: Option<String>, program: &mut dyn Program) {
        let Some(waiting) = &mut self.waiting else { return };
        if let Some(why) = refused {
            waiting.until = program.now() + WAIT_MS;
            self.note = why;
            return;
        }
        let Waiting { action, pad, place, .. } = *waiting;
        self.waiting = None;
        let (keys, buttons) = program.maps_mut();
        let done = (if pad { buttons } else { keys }).bind(action, place, code);
        let duo = program.facts().device.duo_letters;
        let row = |action: &str| action_name(action, &program.facts().game);
        let own = row(action);
        self.note = match &done {
            Bound::Refused(why) => format!("{name} cannot be used: {why}."),
            Bound::Unchanged => format!("{name} is already {own}."),
            Bound::Done(None) => format!("{own}: {name}."),
            Bound::Done(Some((other, _))) if other == action => format!("{own}: {name} (moved)."),
            Bound::Done(Some((other, now))) => {
                let now = if now.is_empty() { "unassigned".into() } else if pad { pad_name(now, duo) } else { key_name(now) };
                format!("{own}: {name} (swapped: {} is now {now}).", row(other))
            }
        };
        if matches!(done, Bound::Done(_)) {
            keep_maps(program);
        }
    }

    /// Ends a wait for a key or button that has run out, and keeps the old one; true when it did.
    pub fn time_out(&mut self, now: u64) -> bool {
        let over = self.waiting.is_some_and(|w| now >= w.until);
        if over {
            self.waiting = None;
            self.note = "Unchanged.".into();
        }
        over
    }
}

fn set_tweak(n: usize, value: &str, program: &mut dyn Program) {
    let game = &program.facts().game;
    let (tweak, traits) = (&game.tweaks[n], game.traits.clone());
    tweak.set(value, program.settings_mut(), &traits);
    program.chosen(Chosen::Own(mdprogram::settings::tweak_kept_as(tweak.id, &traits)));
}

/// Writes both layouts to the settings, as far as they differ from the defaults.
fn keep_maps(program: &mut dyn Program) {
    let (keys, pad) = program.maps();
    let kept = [(KEPT_KEYS, keys.to_keep()), (KEPT_PAD, pad.to_keep())];
    for (name, layout) in kept {
        program.settings_mut().set_raw(name, layout.as_deref());
    }
    program.chosen(Chosen::Buttons);
}

/// The layouts drawn on the Layout page, in the order of the row's choices.
pub fn drawn_layouts(row: &Row) -> Vec<Layout> {
    let Kind::Choice(choices, _) = &row.kind else { return Vec::new() };
    choices.iter().map(|(kept, _)| Layout::of(kept)).collect()
}

/// What a key does in the menu. Z and X are included because they are the default keys for A and B in the game.
pub fn key_nav(code: &str) -> Option<Nav> {
    Some(match code {
        "ArrowUp" => Nav::Up,
        "ArrowDown" => Nav::Down,
        "ArrowLeft" => Nav::Left,
        "ArrowRight" => Nav::Right,
        "Enter" | "NumpadEnter" | "Space" | "KeyZ" => Nav::Choose,
        "Escape" | "Backspace" | "KeyX" => Nav::Back,
        "Delete" => Nav::Clear,
        "PageUp" => Nav::PreviousTab,
        "PageDown" => Nav::NextTab,
        _ => return None,
    })
}
