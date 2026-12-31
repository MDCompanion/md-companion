// SPDX-License-Identifier: GPL-3.0-only
//! The object the program holds: the menu, the game list, and the pages and dialogs of the list.

use crate::draw::{Act, Out};
use crate::draw_list::{page, question, ShownList, Window};
use crate::draw_menu::Shown;
use crate::facts::{Chosen, Program};
use crate::forms::{Answer, Does, Files, Form, Sheet, FAR};
use crate::input::{list_controls, menu_controls, printed, sheet_controls, tab_keys, InputMethod, Presses};
use crate::menu::{key_nav, Menu, Part, Zone};
use crate::pages::{fills_of, Feature};
use crate::pictures::Pictures;
use crate::rows::PageId;
use crate::style::{ScreenSize, Sizes};
use mdprogram::gamelist::{key_press, pad_press, Effect, GameList, Mode, Press, KEPT_CATEGORY, KEPT_SORT};
use mdprogram::keys::{Nav, Navigator, Pad};
use mdprogram::settings::LayoutKeys;
use mdui::{Atlas, List, Screen, Scrolled, SheetError, Ui};

/// The setting for what the player last used the list with, "keys" or "pad".
const KEPT_INPUT: &str = "psc.list.input";
/// Seconds a finger must rest on a game to be asked about it.
const HOLD: f64 = 0.5;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Seen {
    /// Nothing is open: the game has the screen.
    Nothing,
    List,
    Menu,
}

/// An open page or dialog, and the line that has the focus.
struct Open {
    form: Form,
    at: usize,
    fresh: bool,
    first_add: FirstAdd,
    /// Folder scans can insert or remove actions anywhere on Add games.
    add_actions: Vec<(usize, AddAction)>,
}

enum FirstAdd {
    None,
    Waiting,
    Added(String),
}

#[derive(PartialEq)]
enum AddAction {
    All,
    NameMatches,
    Other(Does),
}

impl Open {
    fn keep_add_focus(&mut self, sheet: &Sheet) {
        // In a short window the list's menu gains a first row when a message arrives.
        if !matches!(self.form, Form::Add | Form::Menu) {
            return;
        }
        let selected = self.add_actions.iter().position(|(n, _)| *n == self.at);
        let previous = selected.map(|i| {
            let action = self.add_actions.swap_remove(i).1;
            // Two rows can lead to the same page. Keep the same occurrence.
            let earlier = self.add_actions[..i].iter().filter(|(_, key)| *key == action).count();
            (action, earlier)
        });
        self.add_actions.clear();
        self.add_actions.extend(sheet.all().enumerate().filter_map(|(n, line)| {
            // Add all always precedes name matches. Neither needs a second copy of its file paths.
            let key = match &line.does {
                Does::Nothing => return None,
                Does::Tell(Chosen::Add(_)) if n == sheet.tools.len() => AddAction::All,
                Does::Tell(Chosen::Add(_)) => AddAction::NameMatches,
                action => AddAction::Other(action.clone()),
            };
            Some((n, key))
        }));
        if let Some((action, earlier)) = previous {
            let same = self.add_actions.iter().filter(|(_, key)| *key == action).nth(earlier);
            self.at = same.map_or_else(|| self.form.start(sheet), |(n, _)| *n);
        }
    }
}

/// An open page or dialog as shown, with its lines and the one that has the focus.
type Lined = (Form, Sheet, usize);

/// Scroll offset of a list of rows, and the target of a smooth scroll.
#[derive(Default)]
struct Scroll {
    top: f32,
    glide: Option<f32>,
}

impl Scroll {
    /// Scrolls a row into view, with one more row beyond it. To a near row it scrolls smoothly, so that a held direction does
    /// not jump. A far row is put a third of the way down, so that the rows after it are in view.
    fn reveal(&mut self, at: usize, rows: usize, window: Window, glides: bool) {
        let page = (window.high / window.row).round();
        let high = page * window.row;
        let most = (rows as f32 * window.row - high).max(0.0);
        let spare = if page > 3.0 { window.row } else { 0.0 };
        let y = at as f32 * window.row;
        let from = self.glide.unwrap_or(self.top);
        let near = (y + window.row + spare - high).max(from.min(y - spare)).clamp(0.0, most);
        let close = (near - self.top).abs() <= 3.0 * window.row;
        self.glide = None;
        if (near - self.top).abs() < 1.0 {
            return;
        }
        if close && glides {
            self.glide = Some(near);
        } else {
            self.top = if close { near } else { (y - (page / 3.0).floor() * window.row).clamp(0.0, most) };
        }
    }

    fn tick(&mut self, seconds: f32) -> bool {
        let Some(to) = self.glide else { return false };
        let left = (to - self.top) * 0.65f32.powf(seconds * 60.0);
        self.top = to - left;
        if left.abs() < 1.0 {
            self.top = to;
            self.glide = None;
        }
        true
    }
}

struct Finger {
    at: [f32; 2],
    since: f64,
    moved: bool,
}

pub struct Menus {
    pub ui: Ui<Act>,
    size: ScreenSize,
    sizes: Sizes,
    pictures: Pictures,
    shot: (f32, f32),
    menu: Menu,
    list: Option<GameList>,
    scroll: Scroll,
    /// Row height and height of the game list, as last measured.
    row: Window,
    forms: Vec<Open>,
    /// The topmost page or dialog and the page behind it, kept while the lists only scroll: the ROM folder may hold
    /// thousands of files.
    lined: Option<[Option<Lined>; 2]>,
    files: Files,
    files_scroll: Scroll,
    /// Height in pixels of the list of files, known once it was drawn.
    files_high: f32,
    /// Extra height of wrapped category tabs and messages, known once the game list is drawn.
    list_extra: f32,
    input: InputMethod,
    /// The focus was moved and must be scrolled into view.
    follow: bool,
    /// Space below the menu list, kept through a pointer press so its targets stay put.
    row_gap: f32,
    stale: bool,
    /// The page that alone needs more than the atlas holds, if it is the one shown.
    crowded: Option<(PageId, &'static str)>,
    finger: Option<Finger>,
    navigator: Navigator,
    presses: Presses,
    /// Something was opened: controller buttons already held do not count until they are released.
    await_release: bool,
    /// The system's keyboard is open for a text box.
    typing: bool,
}

impl Menus {
    /// For a screen of this size; call `resize` when that or the device changes.
    pub fn new(size: ScreenSize, program: &dyn Program) -> Result<Menus, SheetError> {
        let sizes = Sizes::of(size, &program.facts().device);
        let screen = Screen { width: size.width, height: size.height, unit: sizes.list * size.ratio / 4.5, ratio: size.ratio };
        let em = sizes.menu * size.ratio;
        let shot = if sizes.roomy { (8.0 * em, 5.6 * em) } else { (4.0 * em, 2.5 * em) };
        Ok(Menus {
            ui: Ui::new(screen, None, &[&sizes.rules(size)], (0.0, 0.0, ""))?,
            size,
            sizes,
            pictures: Pictures::new(shot.0, shot.1),
            shot: ((4.0 * em).round(), (2.5 * em).round()),
            menu: Menu::new((size.width as i32, size.height as i32)),
            list: None,
            scroll: Scroll::default(),
            row: Window::default(),
            forms: Vec::new(),
            lined: None,
            files: Files::default(),
            files_scroll: Scroll::default(),
            files_high: 0.0,
            list_extra: 0.0,
            input: if program.facts().device.own_pad { InputMethod::Pad } else { InputMethod::Keys },
            follow: true,
            row_gap: 0.0,
            stale: true,
            crowded: None,
            finger: None,
            navigator: Navigator::default(),
            presses: Presses::default(),
            await_release: true,
            typing: false,
        })
    }

    /// Adapts to a new screen size. What is open stays open.
    pub fn resize(&mut self, size: ScreenSize, program: &dyn Program) -> Result<(), SheetError> {
        let mut new = Menus::new(size, program)?;
        let screen = new.menu.screen;
        new.menu = std::mem::take(&mut self.menu);
        new.menu.screen = screen;
        new.files = std::mem::take(&mut self.files);
        new.forms = std::mem::take(&mut self.forms);
        new.list = self.list.take();
        new.input = self.input;
        // The state of the buttons is kept, so that the next press counts.
        new.navigator = std::mem::take(&mut self.navigator);
        new.presses = std::mem::take(&mut self.presses);
        new.await_release = self.await_release;
        new.typing = self.typing;
        *self = new;
        self.measure(program);
        self.reveal_game(false);
        Ok(())
    }

    pub fn seen(&self) -> Seen {
        if self.menu.is_open() {
            Seen::Menu
        } else if self.list.is_some() {
            Seen::List
        } else {
            Seen::Nothing
        }
    }

    /// The rows of Enhancements for the loaded game in their parts, in the order of the page.
    pub fn enhancements(&self, program: &dyn Program) -> Vec<Feature> {
        self.menu.enhancements(program)
    }

    /// Opens the menu over the game, with the focus on Resume.
    pub fn open_menu(&mut self) {
        self.menu.open();
        self.opened();
    }

    /// Opens the game list, with the page that adds games over it when there are none.
    pub fn open_list(&mut self, program: &dyn Program) {
        let settings = program.settings();
        let games = program.facts().list.games.clone();
        let list = GameList::new(games, settings.raw("psc.lastGame"), settings.played_at(), settings.raw(KEPT_CATEGORY), settings.raw(KEPT_SORT));
        let device = &program.facts().device;
        self.input = match settings.raw(KEPT_INPUT) {
            _ if device.pad_only => InputMethod::Pad,
            _ if device.starting.touch_first => InputMethod::Finger,
            Some("pad") => InputMethod::Pad,
            Some(_) => InputMethod::Keys,
            None if device.own_pad => InputMethod::Pad,
            None => InputMethod::Keys,
        };
        self.list = Some(list);
        self.scroll = Scroll::default();
        self.forms.clear();
        if program.facts().list.games.is_empty() {
            self.go(Form::Add, program);
        }
        self.measure(program);
        self.reveal_game(false);
        self.opened();
    }

    /// Opens the page that exports and imports saves, over the game list.
    pub fn open_saves(&mut self, program: &dyn Program) {
        self.open_list(program);
        self.go(Form::Saves, program);
    }

    /// Closes the menu, the game list and any dialog.
    pub fn close(&mut self) {
        self.menu = Menu::new(self.menu.screen);
        self.list = None;
        self.forms.clear();
        self.opened();
    }

    fn opened(&mut self) {
        self.moved();
        self.await_release = true;
        self.finger = None;
    }

    /// More than a scroll offset changed.
    fn change(&mut self) {
        self.stale = true;
        self.lined = None;
    }

    /// Asks the player, over whatever is on the screen; `Chosen::Answer` returns the answer with this number. `no` has the
    /// focus first.
    pub fn ask(&mut self, title: &str, body: &str, yes: &str, no: &str, number: u32, program: &dyn Program) {
        if self.seen() == Seen::List {
            let answer = |yes, words: &str| Answer { number, yes, words: words.into(), detail: String::new() };
            self.ask_for_one(title, body, vec![answer(true, yes), answer(false, no)], program);
        } else {
            self.menu.ask(title, body, [yes, no], number);
        }
        self.opened();
    }

    /// Asks on the open list for one of several answers. The last must be the one that changes nothing: Back gives it.
    pub fn ask_for_one(&mut self, title: &str, body: &str, answers: Vec<Answer>, program: &dyn Program) {
        self.go(Form::Asked { title: title.into(), body: body.into(), answers }, program);
        self.opened();
    }

    /// The number and the text of the question on the open list. Call `facts_changed` after a change of the text.
    pub fn asking(&mut self) -> Option<(u32, &mut String)> {
        match &mut self.forms.last_mut()?.form {
            Form::Asked { body, answers, .. } => Some((answers.last()?.number, body)),
            _ => None,
        }
    }

    /// Call when the facts have changed.
    pub fn facts_changed(&mut self, program: &dyn Program) {
        let seen = self.game_in_view();
        if let Some(list) = &mut self.list {
            let had_games = list.categories()[0].1 > 0;
            list.set_entries(program.facts().list.games.clone());
            let has_games = list.categories()[0].1 > 0;
            if let Some(page) = self.forms.first_mut().filter(|page| page.form == Form::Add) {
                let folder = &program.facts().folder;
                if had_games && !has_games {
                    page.first_add = FirstAdd::None;
                } else if matches!(page.first_add, FirstAdd::Waiting) && has_games && folder.adding.is_none() {
                    // Reselecting a folder replaces the report, but the first import still owns its summary.
                    page.first_add = match folder.report.first() {
                        Some((count, true)) => {
                            page.at = 0;
                            page.add_actions.clear();
                            page.fresh = true;
                            self.follow = true;
                            FirstAdd::Added(count.clone())
                        }
                        _ => FirstAdd::None,
                    };
                }
            }
            // There the games come and go in the program's own folder while Add games or the list is open.
            if cfg!(target_os = "windows") && !program.facts().device.picks && had_games != has_games {
                if has_games {
                    self.forms.retain(|open| open.form != Form::Add);
                } else if self.forms.is_empty() {
                    self.go(Form::Add, program);
                }
                self.opened();
            }
            self.measure_keeping(program, seen);
        }
        self.change();
    }

    /// True when the screen must be drawn again.
    pub fn stale(&self) -> bool {
        self.stale
    }

    /// Opens a page or a dialog; a dialog replaces the one before it.
    fn go(&mut self, form: Form, program: &dyn Program) {
        if form.is_page() {
            self.forms.clear();
        } else if self.forms.last().is_some_and(|open| !open.form.is_page()) {
            self.forms.pop();
        }
        if form == Form::Files {
            self.files = Files::default();
            self.files_scroll = Scroll::default();
        }
        let sheet = self.sheet(&form, program);
        let mut open = Open { at: form.start(&sheet), form, fresh: true, first_add: FirstAdd::None, add_actions: Vec::new() };
        open.keep_add_focus(&sheet);
        self.forms.push(open);
        self.follow = true;
    }

    fn sheet(&self, form: &Form, program: &dyn Program) -> Sheet {
        let first_add = self.forms.first().and_then(|page| match &page.first_add {
            FirstAdd::Added(count) => Some(count.as_str()),
            _ => None,
        });
        let mut sheet = form.sheet(program, &self.files, self.list.as_ref().map_or("title", |l| l.sort()), first_add);
        let line = &program.facts().list.line;
        if *form == Form::Menu && !line.is_empty() && self.cramped(program) {
            // All of the message that the list cuts to one row. It can have the focus, so that a controller reaches it.
            sheet.lines.insert(0, crate::forms::Line::new(Does::Open(Form::Menu), line.as_str(), ""));
        }
        sheet
    }

    /// Too short for the category tabs, two rows of games and a message of several lines.
    fn cramped(&self, program: &dyn Program) -> bool {
        self.separate_tabs(program) && self.size.height / self.size.ratio < 15.0 * self.sizes.list
    }

    /// The topmost page or dialog with its rows. Moves the focus to a row that can have it.
    fn top(&mut self, program: &dyn Program) -> Option<Lined> {
        let form = self.forms.last()?.form.clone();
        let sheet = self.sheet(&form, program);
        let open = self.forms.last_mut()?;
        open.keep_add_focus(&sheet);
        let stops = sheet.stops();
        if !stops.contains(&open.at) {
            open.at = stops.iter().copied().find(|&n| n > open.at).or(stops.last().copied()).unwrap_or(0);
        }
        Some((form, sheet, open.at))
    }

    fn em(&self) -> f32 {
        self.sizes.list * self.size.ratio
    }

    fn separate_tabs(&self, program: &dyn Program) -> bool {
        // The permanent desktop search box also needs room beside the tools.
        let limit = if self.desk(program) { 36.0 } else { 26.0 };
        self.size.width / self.size.ratio < limit * self.sizes.list
    }

    /// The game list's rows, their height adjusted so that a whole number of them fills the room.
    fn window(&self, program: &dyn Program) -> Window {
        let line = if program.facts().list.line.is_empty() { 0.0 } else { 1.6 * self.em() };
        let extra = if line > 0.0 || self.separate_tabs(program) { self.list_extra } else { 0.0 };
        let high = (self.size.height - (2.45 + 2.05) * self.em() - line - extra).max(1.0);
        let rows = (high / (2.15 * self.em())).round().max(1.0);
        Window { row: high / rows, top: self.scroll.top, high }
    }

    /// Whether the selected game is wholly in view, or will be when the glide ends.
    fn game_in_view(&self) -> bool {
        let Some(list) = &self.list else { return false };
        let (top, y) = (self.scroll.glide.unwrap_or(self.scroll.top), list.at as f32 * self.row.row);
        self.row.row > 0.0 && y >= top - 1.0 && y + self.row.row <= top + self.row.high + 1.0
    }

    fn measure(&mut self, program: &dyn Program) {
        self.measure_keeping(program, self.game_in_view());
    }

    /// Measures the rows. A game that was `seen` stays in view when the room for them changes.
    fn measure_keeping(&mut self, program: &dyn Program, seen: bool) {
        let window = self.window(program);
        if let Some(list) = &mut self.list {
            list.page = (window.high / window.row).round() as usize;
            if seen && window.high != self.row.high {
                let y = list.at as f32 * window.row;
                let top = self.scroll.glide.as_mut().unwrap_or(&mut self.scroll.top);
                *top = top.max(y + window.row - window.high).min(y);
            }
            self.scroll.top = self.scroll.top.clamp(0.0, (list.rows().len() as f32 * window.row - window.high).max(0.0));
        }
        self.row = window;
    }

    fn reveal_game(&mut self, glides: bool) {
        if let Some(list) = &self.list {
            let window = Window { top: self.scroll.top, ..self.row };
            if window.row > 0.0 {
                self.scroll.reveal(list.at, list.rows().len(), window, glides);
            }
        }
    }

    /// The rows of the list of files, in the room that the dialog leaves them. The list may have become shorter since it
    /// was scrolled.
    fn files_window(&self, lines: usize) -> Window {
        let em = self.em();
        let high = if self.files_high > 0.0 { self.files_high } else { self.size.height / 2.0 };
        let row = high / (high / (2.05 * em)).floor().max(1.0);
        Window { row, top: self.files_scroll.top.min((lines as f32 * row - high).max(0.0)), high }
    }

    fn desk(&self, program: &dyn Program) -> bool {
        let device = &program.facts().device;
        !device.pad_only && !device.starting.touch_first
    }

    /// Call once per frame with the state of the controller.
    pub fn pad(&mut self, pad: &Pad, now: u64, program: &mut dyn Program) {
        if std::mem::take(&mut self.await_release) {
            self.navigator.reset(pad);
            self.presses.reset(pad);
        }
        let seen = self.seen();
        if seen == Seen::Menu && !self.menu.waits() {
            self.presses.reset(pad);
            for nav in self.navigator.update(pad, now) {
                self.uses(InputMethod::Pad, program);
                self.nav(nav, program);
                if self.menu.waits() {
                    // The press that started the wait is not the new button.
                    self.presses.reset(pad);
                    break;
                }
            }
            return;
        }
        for (button, again) in self.presses.update(pad, now) {
            if seen == Seen::Menu {
                if !again && self.menu.waits() {
                    self.menu.new_button(button, program);
                    self.navigator.reset(pad);
                    self.moved();
                }
            } else if seen == Seen::List {
                self.uses(InputMethod::Pad, program);
                self.button(button, again, program);
            }
            if self.await_release {
                break;
            }
        }
    }

    /// Scrolls a long text up or down. False when it does not go further that way.
    fn reads(&mut self, down: bool) -> bool {
        let text = match self.forms.last() {
            Some(open) => matches!(open.form, Form::Licence(_)),
            None => self.menu.zone() == Zone::Text,
        };
        let inside = |act: &Act| matches!(act, Act::Text | Act::Row(_) | Act::Line(_));
        let Some(room) = self.ui.scrolled(inside).filter(|_| text) else { return false };
        let by = (room.bottom - room.top) / 3.0;
        let moved = self.ui.scroll(inside, if down { by } else { -by });
        if moved {
            self.scrolled();
        }
        moved
    }

    fn nav(&mut self, nav: Nav, program: &mut dyn Program) {
        if matches!(nav, Nav::Up | Nav::Down) && self.reads(nav == Nav::Down) {
            return;
        }
        self.menu.press(nav, program);
        self.moved();
    }

    fn button(&mut self, button: u32, again: bool, program: &mut dyn Program) {
        if self.forms.is_empty() {
            let mode = self.list.as_ref().map_or(Mode::List, |l| l.mode);
            if let Some(press) = pad_press(button, mode) {
                // Only movement repeats while a button is held.
                if !again || matches!(press, Press::Up | Press::Down | Press::Left | Press::Right | Press::PreviousLetter | Press::NextLetter) {
                    self.list_press(press, again, program);
                }
            }
            return;
        }
        let Some((form, sheet, _)) = self.top(program) else { return };
        if self.files.letters.is_some() && form == Form::Files {
            match button {
                1 | 9 => self.files.letters = None,
                _ => {
                    if let Some(press) = pad_press(button, Mode::Letters) {
                        self.files.letters_press(press);
                        self.files_scroll = Scroll::default();
                    }
                }
            }
            return self.moved();
        }
        match button {
            12 | 14 => self.step(-1, program),
            13 | 15 => self.step(1, program),
            4 => self.step(-(FAR as isize), program),
            5 => self.step(FAR as isize, program),
            9 if sheet.start.is_some() => {
                if sheet.start.is_some_and(|s| !s.is_empty()) {
                    self.does(Does::AddTicked, program);
                }
            }
            0 | 9 if !again => self.choose(program),
            1 if !again => self.does(Does::Back, program),
            8 if !again && form == Form::Menu => self.does(Does::Back, program),
            _ => {}
        }
    }

    /// A key by its code ("KeyZ"), with the text it types, if any. `alone` is false with Ctrl, Alt or the Windows key held;
    /// `again` is true for a repeat.
    pub fn key(&mut self, code: &str, text: Option<&str>, alone: bool, again: bool, program: &mut dyn Program) {
        match self.seen() {
            Seen::Nothing => {}
            Seen::Menu if self.menu.waits() => {
                if !again {
                    self.menu.new_key(code, alone, program);
                    self.moved();
                }
            }
            Seen::Menu => {
                if let (true, Some(nav)) = (alone, key_nav(code)) {
                    self.uses(InputMethod::Keys, program);
                    self.nav(nav, program);
                }
            }
            Seen::List if alone => {
                self.uses(InputMethod::Keys, program);
                if self.forms.is_empty() { self.list_key(code, text, again, program) } else { self.form_key(code, text, program) }
            }
            Seen::List => {}
        }
    }

    /// The system's own Back: one step back, and from the list to its menu.
    pub fn back(&mut self, program: &mut dyn Program) {
        match self.seen() {
            Seen::Nothing => {}
            Seen::Menu => self.menu.back(program),
            Seen::List if self.files.letters.take().is_some() => {}
            Seen::List if !self.forms.is_empty() => self.does(Does::Back, program),
            Seen::List => {
                let back = self.list.as_ref().is_some_and(|l| l.mode != Mode::List);
                self.list_press(if back { Press::Back } else { Press::Menu }, false, program);
            }
        }
        self.moved();
    }

    fn list_key(&mut self, code: &str, text: Option<&str>, again: bool, program: &mut dyn Program) {
        let desk = self.desk(program);
        let Some(list) = &mut self.list else { return };
        if let Some(press) = key_press(code, list.mode) {
            return self.list_press(press, again, program);
        }
        let mut query = list.query().to_string();
        match (code, text) {
            ("Backspace", _) if list.mode != Mode::List => {
                query.pop();
            }
            (_, Some(text)) if !text.chars().any(char::is_control) => query += text,
            _ => return,
        }
        if query.is_empty() && desk { list.close() } else { list.find(&query, true) }
        self.reveal_game(false);
        self.moved();
    }

    fn form_key(&mut self, code: &str, text: Option<&str>, program: &mut dyn Program) {
        let Some((form, sheet, at)) = self.top(program) else { return };
        let on_box = sheet.line(at).is_some_and(|l| l.does == Does::Box);
        match code {
            "Escape" if self.files.letters.take().is_some() => self.moved(),
            "ArrowDown" => self.step(1, program),
            "ArrowUp" => self.step(-1, program),
            "ArrowRight" if !on_box => self.step(1, program),
            "ArrowLeft" if !on_box => self.step(-1, program),
            "PageDown" => self.step(FAR as isize, program),
            "PageUp" => self.step(-(FAR as isize), program),
            // Enter in the text box goes on to the files instead of adding them.
            "Enter" | "NumpadEnter" if on_box => self.step(3, program),
            "Enter" | "NumpadEnter" => self.choose(program),
            "Space" if !on_box => self.choose(program),
            "Escape" => self.does(Does::Back, program),
            "Backspace" if form != Form::Files => self.does(Does::Back, program),
            _ if form == Form::Files => {
                match (code, text) {
                    ("Backspace", _) => drop(self.files.text.pop()),
                    (_, Some(text)) if !text.chars().any(char::is_control) => self.files.text += text,
                    _ => return,
                }
                self.files.letters = None;
                self.files_scroll = Scroll::default();
                if let Some(open) = self.forms.last_mut() {
                    open.at = 0;
                }
                self.moved();
            }
            _ => {}
        }
    }

    /// Whether a text box still wants the system's keyboard.
    pub fn types(&self) -> bool {
        self.typing
            && match self.forms.last() {
                Some(open) => open.form == Form::Files && self.files.letters.is_none(),
                None => self.list.as_ref().is_some_and(|list| list.mode == Mode::Typing),
            }
    }

    /// The text now in the field of the system's keyboard; `done` when that was closed.
    pub fn typed(&mut self, text: &str, done: bool) {
        if !self.types() {
            return;
        }
        if self.forms.is_empty() {
            let Some(list) = self.list.as_mut().filter(|list| list.query() != text) else { return self.stop_typing(done) };
            list.find(text, true);
            self.reveal_game(false);
        } else if self.files.text != text {
            self.files.text = text.into();
            self.files_scroll = Scroll::default();
        }
        self.moved();
        self.stop_typing(done);
    }

    fn stop_typing(&mut self, done: bool) {
        self.typing &= !done;
        // Closed with nothing typed: show the whole list again.
        if let Some(list) = self.list.as_mut().filter(|list| done && list.mode == Mode::Typing && list.query().is_empty()) {
            list.close();
            self.reveal_game(false);
            self.moved();
        }
    }

    pub fn down(&mut self, x: f32, y: f32, seconds: f64, mouse: bool, program: &mut dyn Program) {
        self.uses(if mouse { InputMethod::Mouse } else { InputMethod::Finger }, program);
        self.scroll.glide = None;
        self.ui.touch_down(x, y, seconds);
        self.finger = Some(Finger { at: [x, y], since: seconds, moved: mouse });
    }

    pub fn moves(&mut self, x: f32, y: f32, seconds: f64) {
        if let Some(finger) = &mut self.finger {
            let far = (x - finger.at[0]).hypot(y - finger.at[1]) > 8.0 * self.size.ratio;
            finger.moved |= far;
        }
        if self.ui.touch_move(x, y, seconds) {
            self.scrolled();
        }
    }

    pub fn up(&mut self, x: f32, y: f32, seconds: f64, program: &mut dyn Program) {
        // Without a finger, a long press has already been handled.
        if self.finger.take().is_none() {
            return self.ui.touch_cancel();
        }
        if let Some(act) = self.ui.touch_up(x, y, seconds) {
            self.pressed(act, program);
        }
    }

    /// The system cancelled the touch.
    pub fn cancel(&mut self) {
        self.finger = None;
        self.ui.touch_cancel();
    }

    /// The mouse moved with no button down: the focus follows it.
    pub fn hover(&mut self, x: f32, y: f32, program: &mut dyn Program) {
        match self.ui.under(x, y).cloned() {
            Some(Act::Row(n) | Act::Step(n, _) | Act::Cell(n, _)) if self.menu.is_open() => {
                if self.menu.point_at(n, program) {
                    self.change();
                }
            }
            Some(Act::Game(n)) if self.list.as_ref().is_some_and(|l| l.mode != Mode::Letters && l.at != n) => {
                self.list.as_mut().unwrap().at = n;
                self.change();
            }
            Some(Act::Line(n)) => {
                if let Some(open) = self.forms.last_mut().filter(|open| open.at != n) {
                    open.at = n;
                    self.change();
                }
            }
            _ => {}
        }
    }

    /// The mouse's wheel, in pixels down.
    pub fn wheel(&mut self, by: f32) {
        self.scroll.glide = None;
        let forms = !self.forms.is_empty();
        let of = |act: &Act| match act {
            Act::Game(_) => !forms,
            Act::Row(_) | Act::Text | Act::Line(_) => true,
            _ => false,
        };
        if self.ui.scroll(of, by) {
            self.scrolled();
        }
    }

    /// A right click or a long press: asks about the game under it.
    pub fn other_press(&mut self, x: f32, y: f32, program: &mut dyn Program) {
        if let (Some(Act::Game(n)), true) = (self.ui.under(x, y).cloned(), self.forms.is_empty()) {
            if let Some(list) = &mut self.list {
                list.at = n;
            }
            self.list_press(Press::Drop, false, program);
        }
    }

    /// A list was scrolled by touch or the wheel: the focus stays where it is.
    fn scrolled(&mut self) {
        self.stale = true;
        self.follow = false;
        if let (true, Some(at)) = (self.forms.is_empty(), self.ui.scrolled(|a| matches!(a, Act::Game(_)))) {
            self.scroll.top = at.at;
        }
        if self.forms.last().is_some_and(|open| open.form == Form::Files) {
            if let Some(at) = self.ui.scrolled(|a| matches!(a, Act::Line(n) if *n > 2)) {
                self.files_scroll.top = at.at;
            }
        }
    }

    fn pressed(&mut self, act: Act, program: &mut dyn Program) {
        self.moved();
        match act {
            Act::Card | Act::Text => {}
            Act::Outside | Act::Close if self.menu.is_open() => self.menu.tap_close(program),
            Act::Outside | Act::Close => self.does(Does::Back, program),
            Act::Back => self.menu.back(program),
            Act::Tab(n) => self.menu.tap_tab(n, program),
            Act::Foot(n) => self.menu.tap_foot(n, program),
            Act::Row(n) => self.menu.tap_row(n, Part::Whole, program),
            Act::Step(n, on) => self.menu.tap_row(n, Part::Step(on), program),
            Act::Cell(n, cell) => self.menu.tap_row(n, Part::Cell(cell), program),
            Act::Drawing(n, layout) => self.menu.tap_row(n, Part::Drawing(layout), program),
            Act::Line(n) => {
                if let Some(open) = self.forms.last_mut() {
                    open.at = n;
                }
                let on_box = self.top(program).is_some_and(|(_, sheet, at)| sheet.line(at).is_some_and(|line| line.does == Does::Box));
                if on_box && program.facts().device.types {
                    (self.typing, self.files.letters) = (true, None);
                    return program.chosen(Chosen::Type(self.files.text.clone()));
                }
                self.choose(program);
            }
            Act::Key(line, column) if self.files.letters.is_some() => {
                if let Some(letters) = &mut self.files.letters {
                    letters.key = (line, column);
                }
                self.files.letters_press(Press::Choose);
                self.files_scroll = Scroll::default();
            }
            Act::ListMenu => self.go(Form::Menu, program),
            Act::Add => self.go(Form::Add, program),
            Act::Sort => self.does(Does::Sort, program),
            Act::Game(n) => {
                if let Some(list) = &mut self.list {
                    list.at = n;
                }
                self.list_press(Press::Choose, false, program);
            }
            Act::Category(_) | Act::Letter(_) | Act::Key(..) | Act::Search | Act::CloseSearch => {
                let desk = self.desk(program);
                let Some(list) = &mut self.list else { return };
                match act {
                    Act::Category(name) => list.set_category(name),
                    Act::Letter(letter) => list.to_letter(letter),
                    Act::Key(line, column) => {
                        list.key = (line, column);
                        list.mode = Mode::Letters;
                        list.press(Press::Choose, false);
                    }
                    Act::CloseSearch => list.close(),
                    _ if program.facts().device.types => {
                        let query = list.query().to_string();
                        list.find(&query, true);
                        self.typing = true;
                        program.chosen(Chosen::Type(query));
                    }
                    // Without a system keyboard, typed keys go to the text box, or the grid of letters opens.
                    _ if desk => {
                        let query = list.query().to_string();
                        list.find(&query, true);
                    }
                    _ if list.mode != Mode::Letters => drop(list.press(Press::Search, false)),
                    _ => {}
                }
                self.keep_list(program);
                self.reveal_game(false);
            }
        }
    }

    fn moved(&mut self) {
        self.follow = true;
        self.change();
    }

    fn uses(&mut self, input: InputMethod, program: &mut dyn Program) {
        let input = if program.facts().device.pad_only { InputMethod::Pad } else { input };
        if self.input == input {
            return;
        }
        self.input = input;
        self.change();
        if self.list.is_some() && input != InputMethod::Finger {
            program.settings_mut().set_raw(KEPT_INPUT, Some(if input == InputMethod::Pad { "pad" } else { "keys" }));
        }
    }

    fn keep_list(&mut self, program: &mut dyn Program) {
        if let Some(list) = &self.list {
            for (kept, value) in [(KEPT_CATEGORY, list.category()), (KEPT_SORT, list.sort())] {
                if program.settings().raw(kept).is_some_and(|was| was != value) || !["All", "title"].contains(&value) {
                    program.settings_mut().set_raw(kept, Some(value));
                }
            }
        }
    }

    fn list_press(&mut self, press: Press, again: bool, program: &mut dyn Program) {
        let row = self.row.row;
        self.change();
        let Some(list) = &mut self.list else { return };
        // After scrolling by touch the focus may be out of view: the first press moves it to a visible row.
        if matches!(press, Press::Up | Press::Down) && list.mode != Mode::Letters && self.scroll.glide.is_none() && list.rows().len() > 0 {
            let first = (self.scroll.top / row - 0.05).ceil().max(0.0) as usize;
            let near = list.at.clamp(first, (first + list.page).saturating_sub(1).max(first));
            if near != list.at {
                let last = list.rows().len() - 1;
                list.at = near.min(last);
                return;
            }
        }
        let same = |l: &GameList| (l.mode, l.category().to_string(), l.query().len());
        let before = same(list);
        let effect = list.press(press, again);
        let glides = same(list) == before;
        self.keep_list(program);
        self.reveal_game(glides);
        match effect {
            Some(Effect::Menu) => self.go(Form::Menu, program),
            Some(Effect::Drop(game)) => self.go(Form::Remove(game), program),
            Some(Effect::Play(game)) => {
                let copies = program.facts().list.copies.iter().find(|(id, _)| *id == game).map_or(0, |(_, copies)| copies.len());
                if copies > 1 { self.go(Form::Copies(game), program) } else { program.chosen(Chosen::Play(game, 0)) }
            }
            None => {}
        }
    }

    /// Moves the focus of a page or dialog. Single steps wrap around at the ends, longer ones stop there.
    fn step(&mut self, by: isize, program: &dyn Program) {
        let Some((form, sheet, at)) = self.top(program) else { return };
        if matches!(form, Form::Licence(_)) {
            // A licence page has only one line that can have the focus, so this only scrolls.
            self.reads(by > 0);
            return;
        }
        let stops = sheet.stops();
        let Some(now) = stops.iter().position(|&n| n == at) else { return };
        let count = stops.len() as isize;
        let to = now as isize + by;
        let to = if by.abs() == 1 { to.rem_euclid(count) } else { to.clamp(0, count - 1) };
        self.forms.last_mut().unwrap().at = stops[to as usize];
        if self.forms.last().unwrap().form == Form::Files {
            let first = sheet.tools.len();
            let line = stops[to as usize];
            if (first..first + sheet.lines.len()).contains(&line) {
                self.files_scroll.reveal(line - first, sheet.lines.len(), self.files_window(sheet.lines.len()), true);
            }
        }
        self.moved();
    }

    fn choose(&mut self, program: &mut dyn Program) {
        if let Some((_, sheet, at)) = self.top(program) {
            if let Some(line) = sheet.line(at) {
                self.does(line.does.clone(), program);
            }
        }
    }

    fn does(&mut self, does: Does, program: &mut dyn Program) {
        self.moved();
        let have_games = !program.facts().list.games.is_empty();
        if matches!(does, Does::Tell(Chosen::Add(_))) || (does == Does::AddTicked && !self.files.ticked.is_empty()) {
            if let Some(page) = self.forms.first_mut().filter(|page| page.form == Form::Add) {
                page.first_add = if have_games { FirstAdd::None } else { FirstAdd::Waiting };
            }
        }
        match does {
            Does::Nothing => {}
            Does::Open(form) => self.go(form, program),
            Does::Tell(what) => program.chosen(what),
            Does::TellAndClose(what) => {
                self.forms.pop();
                program.chosen(what);
            }
            Does::Back => {
                let Some(top) = self.forms.last() else { return };
                if let Form::Asked { answers, .. } = &top.form {
                    let last = answers.last().map(|a| Chosen::Answer(a.number, a.yes));
                    self.forms.pop();
                    return last.into_iter().for_each(|answer| program.chosen(answer));
                }
                if let Some((form, at)) = top.form.before() {
                    self.go(form, program);
                    self.forms.last_mut().expect("it was opened").at = at;
                    return;
                }
                match (top.form.is_page(), have_games) {
                    (false, _) | (_, true) => drop(self.forms.pop()),
                    (true, false) if top.form != Form::Add => self.go(Form::Add, program),
                    _ => {}
                }
            }
            Does::ToGames => self.forms.clear(),
            Does::Sort => {
                if let Some(list) = &mut self.list {
                    list.set_sort(if list.sort() == "title" { "recent" } else { "title" });
                }
                self.forms.clear();
                self.keep_list(program);
                self.reveal_game(false);
            }
            Does::AddFiles if program.facts().folder.name.is_empty() => program.chosen(Chosen::ChooseFolder),
            Does::AddFiles => {
                if !program.facts().folder.files.is_empty() {
                    self.go(Form::Files, program);
                }
            }
            Does::TickSaves => {
                if let Some(Form::RemoveSure { saves_too, .. }) = self.forms.last_mut().map(|open| &mut open.form) {
                    *saves_too = !*saves_too;
                }
            }
            Does::Box if self.input == InputMethod::Keys => {}
            Does::Box => self.files.open_letters(),
            Does::Tick(path) => self.files.tick(&path),
            Does::TickShown => self.files.tick_shown(&program.facts().folder),
            Does::LikelyOnly => {
                self.files.likely_only();
                self.files_scroll = Scroll::default();
            }
            Does::Up | Does::Into(_) => {
                if let Does::Into(dir) = &does { self.files.enter(dir) } else { self.files.up() }
                self.files_scroll = Scroll::default();
                let at = Form::Files.start(&self.sheet(&Form::Files, program));
                self.forms.last_mut().unwrap().at = at;
            }
            Does::AddTicked => {
                self.forms.pop();
                if !self.files.ticked.is_empty() {
                    program.chosen(Chosen::Add(self.files.ticked.iter().cloned().collect()));
                }
            }
        }
    }

    /// Advances scrolling animations and expired timers. True while it must be called again soon.
    pub fn tick(&mut self, seconds: f32, clock: f64, program: &mut dyn Program) -> bool {
        let mut busy = self.scroll.tick(seconds) | self.files_scroll.tick(seconds);
        self.stale |= busy;
        if self.ui.tick(seconds) {
            self.scrolled();
            busy = true;
        }
        if self.menu.waits() {
            self.stale |= self.menu.time_out(program.now());
            busy = true;
        }
        if let Some(finger) = &self.finger {
            busy = true;
            if !finger.moved && clock - finger.since >= HOLD && self.seen() == Seen::List {
                let [x, y] = finger.at;
                if matches!(self.ui.under(x, y), Some(Act::Game(_))) {
                    self.cancel();
                    self.other_press(x, y, program);
                }
            }
        }
        busy
    }

    /// Builds the shapes of what is on the screen, which `drawn` returns. With nothing open there are none.
    pub fn show(&mut self, program: &dyn Program) {
        self.stale = false;
        self.describe(program);
        let page = (self.menu.id(), self.forms.last().map_or("", |open| form_name(&open.form)));
        if self.ui.is_full() && self.crowded != Some(page) {
            // The pages shown before may have filled the atlas: this one gets it to itself.
            self.ui.empty_atlas();
            self.pictures.clear();
            self.describe(program);
            self.crowded = self.ui.is_full().then_some(page);
        }
    }

    fn describe(&mut self, program: &dyn Program) {
        match self.seen() {
            Seen::Nothing => self.ui.show(|_| {}),
            Seen::Menu => self.show_menu(program),
            Seen::List => self.show_list(program),
        }
    }

    pub fn drawn(&mut self) -> (&List, &mut Atlas) {
        self.ui.drawn()
    }

    /// Scroll offset of the page, and its maximum.
    #[cfg(test)]
    pub(crate) fn text_seen(&self) -> (f32, f32) {
        self.ui.scrolled(|act| matches!(act, Act::Text | Act::Row(_) | Act::Line(_))).map_or((0.0, 0.0), |s| (s.at, s.hidden))
    }

    /// Style values that could not be read, which means a mistake in our own styles.
    pub fn faults(&self) -> &[SheetError] {
        self.ui.faults()
    }

    fn show_menu(&mut self, program: &dyn Program) {
        let facts = program.facts();
        let arriving = self.menu.arriving();
        let id = self.menu.id();
        let following = self.follow && self.menu.zone() == Zone::Rows && matches!(id, PageId::Game | PageId::Enhancements | PageId::Display);
        if !following || arriving || self.finger.is_none() {
            self.row_gap = 0.0;
        }
        let fit = following && self.input == InputMethod::Pad && self.finger.is_none();
        // Drawn again after the page was scrolled, or when its text proves to need scrolling.
        for turn in 0..3 {
            let page = self.menu.page(program);
            for place in page.rows.iter().filter_map(|row| row.picture) {
                self.pictures.ready(place, facts, &mut self.ui);
            }
            let slots = page.rows.iter().filter(|row| row.picture.is_some()).count();
            let gallery = self.sizes.roomy && id == PageId::States && slots <= 6;
            let grow = if gallery { 2.0 } else { 1.0 };
            let layout = (id == PageId::Layout).then(|| {
                let keys = LayoutKeys::of(&facts.game.traits.id, facts.device.shape);
                let left = program.settings().raw(&keys.side) == Some("left");
                (self.menu.screen.0, self.menu.screen.1, left, fills_of(program))
            });
            let Menus { ui, menu, pictures, shot, size, input, .. } = self;
            let shown = Shown {
                menu,
                page: &page,
                // Keep the same layout tree when only the spacer height changes.
                row_gap: (fit || self.row_gap > 0.0).then_some(self.row_gap),
                tab_keys: tab_keys(*input),
                controls: printed(menu_controls(menu, &page, *input), facts.device.duo_letters),
                pictures: &|place| pictures.of(place),
                shot: (shot.0 * grow, shot.1 * if gallery { 2.24 } else { 1.0 }),
                ratio: size.ratio,
                layout,
                panels: &facts.game.panels,
            };
            ui.show(|p| shown.draw(p));
            let inside = |act: &Act| matches!(act, Act::Text | Act::Row(_));
            let mut again = false;
            let mut before = None;
            if turn == 0 {
                let room = ui.scrolled(inside).filter(|s| s.hidden > 0.0);
                if fit {
                    before = room;
                }
                let text = ui.rect(&Act::Text).map_or(0.0, |[.., high]| high);
                menu.long_text = id.reads() && room.is_some_and(|s| text > (s.bottom - s.top) / 2.0);
                if arriving {
                    again |= ui.scroll(inside, -1e9);
                }
                // A page with long text opens at its top, with the focus on the text.
                if arriving && menu.long_text && menu.zone() == Zone::Rows {
                    menu.set_zone(Zone::Text);
                    again = true;
                } else if menu.zone() == Zone::Text && !menu.long_text {
                    menu.set_zone(Zone::Rows);
                    again = true;
                }
            }
            if self.follow && menu.zone() == Zone::Rows {
                if let Some(n) = menu.focused(&page) {
                    if !again {
                        let last = !page.rows[n + 1..].iter().any(|row| !row.greyed);
                        // For the last row, scroll to the very end: there may be more below it.
                        again = if last && n > 0 { ui.scroll(inside, 1e9) } else { ui.reveal(&Act::Row(n)) };
                    }
                    if let Some(gap) = before.and_then(|room| row_gap(ui, room, n, page.rows.len())) {
                        self.row_gap = gap;
                        again = true;
                    }
                }
            }
            if !again {
                break;
            }
        }
    }

    fn show_list(&mut self, program: &dyn Program) {
        self.measure(program);
        let facts = program.facts();
        let desk = self.desk(program);
        let separate_tabs = self.separate_tabs(program);
        let cramped = self.cramped(program);
        let over = self.forms.last().is_some_and(|open| !open.form.is_page());
        let lined = self.lined.take().unwrap_or_else(|| {
            let behind = self.forms.first().filter(|open| over && open.form.is_page()).map(|open| (open.form.clone(), open.at));
            let behind = behind.map(|(form, at)| (form.clone(), self.sheet(&form, program), at));
            [self.top(program), behind]
        });
        let [top, behind] = &lined;
        let page_shown = if over { behind } else { top };
        let lines = top.as_ref().map_or(0, |(_, sheet, _)| sheet.lines.len());
        let mut files = self.files_window(lines);
        let input = self.input;
        let fresh = self.forms.last_mut().is_some_and(|open| std::mem::take(&mut open.fresh));
        for turn in 0..3 {
            let Menus { ui, list: Some(list), scroll, files: ticks, size, sizes, row, .. } = self else { return };
            let widest = list.rows().map(|game| game.tag.chars().count()).max().unwrap_or(0);
            let em = sizes.list * size.ratio;
            let foot = |on_top: bool| match top {
                Some((form, sheet, at)) if on_top => {
                    printed(sheet_controls(form, sheet, *at, ticks.letters.as_ref().filter(|_| *form == Form::Files), input), facts.device.duo_letters)
                }
                _ => printed(list_controls(list, input), facts.device.duo_letters),
            };
            let shown = ShownList {
                list,
                window: Window { top: scroll.top, ..*row },
                desk,
                wide: size.width / size.ratio >= 1180.0,
                separate_tabs,
                adds: (widest as f32 * 0.5 + 0.4).max(if desk { 14.4 } else { 0.0 }) * em,
                tab_keys: tab_keys(input).filter(|_| input == InputMethod::Pad && list.categories().len() > 1),
                line: &facts.list.line,
                cramped,
                controls: foot(top.is_some()),
            };
            ui.show(|p: &mut Out| {
                p.el("div", &["out"], |p| {
                    match page_shown {
                        Some((form, sheet, at)) => page(p, sheet, (!over).then_some(*at), form_name(form), &foot(true)),
                        None => shown.draw(p),
                    }
                    if let (true, Some((form, sheet, at))) = (over, top) {
                        let window = (*form == Form::Files).then_some(files);
                        question(p, sheet, *at, form_name(form), window, ticks.letters.as_ref().filter(|_| window.is_some()));
                    }
                });
            });
            let mut again = false;
            // Tabs and long messages can wrap. Give the rows the room the layout leaves them.
            let games = self.ui.scrolled(|act| matches!(act, Act::Game(_))).filter(|_| page_shown.is_none());
            if let Some(shown) = games.filter(|_| separate_tabs || !facts.list.line.is_empty()) {
                let more = (self.list_extra + self.row.high - (shown.bottom - shown.top)).max(0.0);
                if (more - self.list_extra).abs() > self.em() / 2.0 {
                    self.list_extra = more;
                    self.measure(program);
                    again = true;
                }
            }
            let list_top = self.scroll.top;
            if top.as_ref().is_some_and(|(form, ..)| *form == Form::Files) {
                let room = self.ui.scrolled(|act| matches!(act, Act::Line(n) if *n > 2)).map_or(0.0, |s| s.bottom - s.top);
                if room > 0.0 && (room - files.high).abs() >= 0.5 {
                    self.files_high = room;
                    files = self.files_window(lines);
                    again = true;
                }
            }
            let ui = &mut self.ui;
            // The rows were drawn for our own scroll offset, so the list is scrolled to match.
            let mut follow = |of: &dyn Fn(&Act) -> bool, to: f32| {
                if let Some(now) = ui.scrolled(of).filter(|now| (now.at - to.clamp(0.0, now.hidden)).abs() >= 0.5) {
                    again |= ui.scroll(of, to - now.at);
                }
            };
            if page_shown.is_none() {
                follow(&|act| matches!(act, Act::Game(_)), list_top);
            }
            if let Some((form, _, at)) = top {
                if *form == Form::Files {
                    follow(&|act| matches!(act, Act::Line(n) if *n > 2), files.top);
                } else {
                    if fresh && turn == 0 {
                        again |= ui.scroll(|act| matches!(act, Act::Line(_)), -1e9);
                    }
                    again |= self.follow && ui.reveal(&Act::Line(*at));
                }
            }
            if !again {
                break;
            }
        }
        self.lined = Some(lined);
    }
}

/// Trim a partial row from the first layout. The row bounds still precede the scroll to the focus.
fn row_gap(ui: &Ui<Act>, room: Scrolled, focus: usize, rows: usize) -> Option<f32> {
    let moved = ui.scrolled(|act| matches!(act, Act::Row(_)))?.at.round() - room.at.round();
    let (top, bottom) = (room.top + moved, room.bottom + moved);
    let [_, at, _, high] = ui.rect(&Act::Row(focus))?;
    if at < top || at + high > bottom {
        return None;
    }
    let mut shortest = f32::INFINITY;
    let mut cut = None;
    for n in 0..rows {
        let [_, y, _, h] = ui.rect(&Act::Row(n))?;
        shortest = shortest.min(h);
        let gap = if y < top && y + h > top {
            // Only a focus against the bottom will move up by exactly the space we reserve.
            if at + high != bottom {
                return None;
            }
            y + h - top
        } else if y < bottom && y + h > bottom {
            bottom - y
        } else {
            continue;
        };
        if cut.is_some() {
            return None;
        }
        cut = Some((gap, h));
    }
    let (gap, height) = cut?;
    // Allow a pixel for rounding, but leave tall pictures and wrapped rows alone.
    (height <= shortest + 1.0).then_some(gap)
}

/// A class for each page and dialog, so that each has its own scroll offset.
fn form_name(form: &Form) -> &'static str {
    match form {
        Form::Add => "f-add",
        Form::Saves => "f-saves",
        Form::About => "f-about",
        Form::Licences => "f-licences",
        Form::Licence(_) => "f-licence",
        Form::Menu => "f-menu",
        Form::Copies(_) => "f-copies",
        Form::Files => "f-files",
        _ => "f-question",
    }
}
