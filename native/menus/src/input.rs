// SPDX-License-Identifier: GPL-3.0-only
//! The input method in use, the legend at the foot of the screen for it, and controller repeat.

use crate::forms::{Does, Form, Sheet, FAR};
use crate::menu::{Menu, Zone};
use crate::rows::{Kind, Page};
use mdprogram::gamelist::{letter_key, GameList, Mode};
use mdprogram::keys::Pad;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum InputMethod {
    #[default]
    Keys,
    Pad,
    Mouse,
    Finger,
}

/// Buttons with what they do; no buttons where the words are enough.
pub type Control = (Vec<String>, String);

fn on(button: &str, does: impl Into<String>) -> Control {
    (vec![button.into()], does.into())
}

/// The controller legends with the letters printed on a Retroid Pocket Duo; see `keys::pad_name`.
pub fn printed(mut controls: Vec<Control>, duo_letters: bool) -> Vec<Control> {
    if duo_letters {
        for button in controls.iter_mut().flat_map(|(buttons, _)| buttons) {
            let other = match button.as_str() {
                "A" => "B",
                "B" => "A",
                "X" => "Y",
                "Y" => "X",
                _ => continue,
            };
            *button = other.into();
        }
    }
    controls
}

fn say(words: impl Into<String>) -> Control {
    (Vec::new(), words.into())
}

/// The buttons or keys that change the tab; none for a mouse or a finger.
pub fn tab_keys(input: InputMethod) -> Option<[&'static str; 2]> {
    match input {
        InputMethod::Pad => Some(["L1", "R1"]),
        InputMethod::Keys => Some(["PgUp", "PgDn"]),
        _ => None,
    }
}

/// The legend of the menu: what each button or key does where the focus is. Empty for a mouse and a finger, which press
/// the rows themselves.
pub fn menu_controls(menu: &Menu, page: &Page, input: InputMethod) -> Vec<Control> {
    let keys = match input {
        InputMethod::Keys => true,
        InputMethod::Pad => false,
        _ => return Vec::new(),
    };
    let either = |key: &str, button: &str| if keys { key.to_string() } else { button.to_string() };
    if menu.waits() {
        return vec![on(&either("Esc", "Select"), "Cancel")];
    }
    let go = either("Enter", "A");
    let sides = |does: &str| if keys { (vec!["←".into(), "→".into()], does.to_string()) } else { on("‹ ›", does) };
    let back = on(&either("Esc", "B"), if menu.at_tab().is_some() { "Resume" } else { "Back" });
    let row = menu.focused(page).map(|n| &page.rows[n]);
    match menu.zone() {
        Zone::Tabs => vec![sides("Tabs"), on(&go, "Open"), back],
        Zone::Text => vec![if keys { (vec!["↑".into(), "↓".into()], "Scroll".into()) } else { on("D-pad", "Scroll") }, on(&go, "Skip"), back],
        Zone::Foot => vec![on(&go, "Choose"), back],
        Zone::Rows => match row.map(|row| (&row.kind, row)) {
            None => vec![back],
            Some((Kind::Choice(..), _)) => vec![sides("Change"), back],
            Some((Kind::Open(_), _)) => vec![on(&go, "Open"), back],
            Some((Kind::Do, _)) => vec![on(&go, "Choose"), back],
            Some((Kind::Bind(cells), row)) => {
                let mut out = Vec::new();
                out.extend((cells.len() > 1).then(|| sides("Key or button")));
                if cells[menu.focused_cell(row)].fixed.is_none() {
                    out.extend([on(&go, "Change"), on(&either("Delete", "Y"), "Clear")]);
                }
                out.push(back);
                out
            }
        },
    }
}

/// The legend of the game list.
pub fn list_controls(list: &GameList, input: InputMethod) -> Vec<Control> {
    let some = list.rows().len() > 0;
    let games = list.categories()[0].1;
    let by_name = list.sort() == "title";
    let mut out = Vec::new();
    match input {
        InputMethod::Finger if some => out.push(say("Hold a game to remove it")),
        InputMethod::Finger => {}
        InputMethod::Keys | InputMethod::Mouse => {
            let plays = some.then(|| say("Enter plays"));
            match list.mode {
                Mode::Letters => return vec![say("Arrows move"), say("Enter to type"), say("Esc closes search")],
                Mode::Found => {
                    out.extend(plays);
                    out.push(say("Esc returns to letters"));
                }
                Mode::Typing => {
                    out.extend(plays);
                    out.extend(some.then(|| say("Right-click removes")));
                    out.push(say("Esc closes search"));
                }
                Mode::List => {
                    out.extend((games > 0).then(|| say("Type to search")));
                    out.extend(plays);
                    out.extend(some.then(|| say("Delete or right-click removes")));
                    out.push(say("Esc opens menu"));
                    out.extend((list.categories().len() > 1).then(|| say("Left/right changes category")));
                    out.extend((list.rows().len() > list.page).then(|| say("PgUp/PgDn scroll")));
                }
            }
        }
        InputMethod::Pad => {
            let play = some.then(|| on("A", "Play"));
            let remove = some.then(|| on("X", "Remove"));
            match list.mode {
                Mode::Letters => {
                    let types = if letter_key(list.key.0, list.key.1) == "Delete" { "Delete" } else { "Type" };
                    out.extend([on("D-pad", "Move"), on("A", types)]);
                    out.extend(some.then(|| on("Start", "Games")));
                    out.push(on("B", "Close"));
                }
                Mode::Found => out.extend(play.into_iter().chain(remove).chain([on("B", "Letters")])),
                Mode::Typing => out.extend(play.into_iter().chain([on("Y", "Letters")]).chain(remove).chain([on("B", "Close")])),
                Mode::List => {
                    out.extend(play);
                    out.extend((games > 0).then(|| on("Y", "Search")));
                    let jump = if by_name { (list.letters().len() > 1).then_some("Letter") } else { (list.rows().len() > 1).then_some("Page") };
                    out.extend(jump.map(|jump| (vec!["L2".into(), "R2".into()], jump.into())));
                    out.extend(remove);
                    out.push(on("Select", "Menu"));
                }
            }
        }
    }
    out
}

/// The legend of a page beside the list, or of a dialog.
pub fn sheet_controls(form: &Form, sheet: &Sheet, at: usize, letters: Option<&GameList>, input: InputMethod) -> Vec<Control> {
    if let Some(letters) = letters {
        let types = if letter_key(letters.key.0, letters.key.1) == "Delete" { "Delete" } else { "Type" };
        return match input {
            InputMethod::Pad => vec![on("D-pad", "Move"), on("A", types), on("Start", "Files"), on("B", "Close")],
            InputMethod::Finger => Vec::new(),
            _ => vec![say("Type to filter"), say("Esc closes letters")],
        };
    }
    let line = sheet.line(at);
    let ticks = line.and_then(|l| l.tick);
    let stops = sheet.stops().len();
    let reads = matches!(form, Form::Licence(_));
    let does = match (line.map(|l| &l.does), ticks) {
        (Some(Does::Box), _) => "Letters",
        (Some(Does::Tell(crate::facts::Chosen::StopAdding)), _) => "Stop adding",
        (_, Some(true)) => "Untick",
        (_, Some(false)) => "Tick",
        _ => "Choose",
    };
    let mut out = Vec::new();
    match input {
        InputMethod::Finger if reads => out.push(say("Drag to scroll")),
        InputMethod::Finger => {}
        InputMethod::Keys | InputMethod::Mouse => {
            out.extend(reads.then(|| say("Up and Down scroll")));
            out.extend((stops > 1).then(|| say("Up and Down move")));
            out.push(match line.map(|l| &l.does) {
                Some(Does::Box) => say("Type to filter"),
                _ if does == "Stop adding" => say("Enter: Stop adding"),
                _ => say(format!("Enter {}s", does.to_lowercase())),
            });
            out.extend((stops > FAR).then(|| say(format!("PgUp/PgDn move {FAR} rows"))));
            out.extend(sheet.back.map(|back| if back == "Back" { say("Esc goes back") } else { say(format!("Esc {}s", back.to_lowercase())) }));
        }
        InputMethod::Pad => {
            out.extend(reads.then(|| on("D-pad", "Scroll")));
            out.extend((stops > 1).then(|| on("D-pad", "Move")));
            out.push(on("A", does));
            out.extend((stops > FAR).then(|| (vec!["L1".into(), "R1".into()], format!("{FAR} rows"))));
            out.extend(sheet.start.iter().filter(|s| !s.is_empty()).map(|s| on("Start", s.clone())));
            // Going back is last, because the end is cut off when room is short.
            out.extend(sheet.back.filter(|_| *form != Form::Add || stops > 0).map(|back| on("B", back)));
        }
    }
    out
}

const FIRST_REPEAT_MS: u64 = 350;

/// Controller presses outside the menu. Directions, shoulder buttons and triggers repeat while held.
#[derive(Default)]
pub struct Presses {
    was: u32,
    ignored: u32,
    due: [u64; 16],
}

impl Presses {
    /// Ignores what is held now until it is released.
    pub fn reset(&mut self, pad: &Pad) {
        self.was = pad.with_stick();
        self.ignored = self.was;
    }

    /// The buttons that count now, and whether each is a repeat.
    pub fn update(&mut self, pad: &Pad, now: u64) -> Vec<(u32, bool)> {
        let bits = pad.with_stick();
        self.ignored &= bits;
        let bits = bits & !self.ignored;
        let mut out = Vec::new();
        for button in 0..17 {
            if bits >> button & 1 == 0 {
                continue;
            }
            let every = match button {
                12 | 13 | 4 | 5 => 70,
                14 | 15 => 120,
                6 | 7 => 160,
                _ => 0,
            };
            if self.was >> button & 1 == 0 {
                out.push((button, false));
                if every > 0 {
                    self.due[button as usize] = now + FIRST_REPEAT_MS;
                }
            } else if every > 0 && now >= self.due[button as usize] {
                out.push((button, true));
                self.due[button as usize] = now + every;
            }
        }
        self.was = bits;
        out
    }
}
