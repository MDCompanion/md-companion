// SPDX-License-Identifier: GPL-3.0-only
//! The contents of a page of the menu, as data.

use mdprogram::saves::Place;

/// The menu pages. TABS sets the order across the top.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum PageId {
    Game,
    Enhancements,
    Display,
    Controls,
    Advanced,
    States,
    Slot,
    Autosave,
    Speed,
    Tweaks,
    /// About one enhancement that has no page of its own, by its place in the list.
    FeatureInfo(usize),
    SecondScreen,
    SingleScreen,
    Layout,
    GameButtons,
    Shortcuts,
    AllControls,
    Help,
    Welcome,
    About,
    Licences,
    /// One licence text, by its index in `licences::WORKS`.
    Licence(usize),
    Folders,
    TestReport,
    /// A question.
    Confirm,
}

/// Each tab with its name and its line of help.
pub const TABS: [(PageId, &str, &str); 5] = [
    (PageId::Game, "Game", "Resume, save states, rewind, speed, volume, reset and Tweaks."),
    (PageId::Enhancements, "Enhancements", "What the app adds to this game."),
    (PageId::Display, "Display", "Screens, panels, zoom, filters and effects."),
    (PageId::Controls, "Controls", "Keys, controller buttons and touch."),
    (PageId::Advanced, "Advanced", "Help, About, console region, processor speed and diagnostics."),
];

impl PageId {
    pub fn tab(self) -> Option<usize> {
        TABS.iter().position(|(id, ..)| *id == self)
    }

    /// Whether the page's text can have the focus, to scroll it.
    pub fn reads(self) -> bool {
        !matches!(self, PageId::Confirm | PageId::Tweaks)
    }
}

/// Identifies a row, so that it keeps the focus while the page changes.
#[derive(Clone, Debug, PartialEq)]
pub enum RowId {
    Setting(&'static str),
    /// A setting of the game's own, by index.
    Own(usize),
    Tweak(usize),
    /// A row of Enhancements, by its place in the list.
    Feature(usize),
    /// Display > Second screen > Panels.
    Panels,
    FullScreen,
    Layout,
    LayoutPlace(usize),
    LayoutSide,
    LayoutLetters,
    Open(PageId),
    /// The keys and the button of an action.
    Bind(&'static str),
    State(Place),
    Do(Do),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Do {
    Resume,
    Continue,
    SaveState,
    LoadState,
    UndoLoad,
    UndoSave,
    ResetGame,
    CarrySaves,
    ResetButtons,
    ResetLayout,
    Mark,
    SaveReport,
    MovePlace(usize),
    OpenPlaces,
    ChangeGame,
    Quit,
    Back,
    Yes,
    Cancel,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Kind {
    Do,
    Open(PageId),
    /// One of several values: the kept value and label of each, and the index of the current one.
    Choice(Vec<(String, String)>, usize),
    Bind(Vec<Cell>),
}

/// One key or button in the row of an action.
#[derive(Clone, Debug, PartialEq)]
pub struct Cell {
    pub pad: bool,
    /// Index among the keys, or among the buttons, of the action.
    pub place: usize,
    pub words: String,
    /// The page waits for the new key or button.
    pub waiting: bool,
    /// Why it cannot be changed.
    pub fixed: Option<&'static str>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Row {
    pub id: RowId,
    pub kind: Kind,
    pub label: String,
    /// Start of a group. Keep captions for bindings and game names on Tweaks and Controls.
    pub group: Option<String>,
    pub hint: String,
    /// Text at the right, such as a date.
    pub detail: String,
    /// A small badge after the label.
    pub tag: String,
    pub greyed: bool,
    /// Shows the picture of this saved state, or an empty frame where there is none.
    pub picture: Option<Place>,
    /// The row to focus on the page that this one opens.
    pub opens_on: Option<RowId>,
}

impl Row {
    pub fn new(id: RowId, label: &str, kind: Kind, hint: &str) -> Row {
        Row {
            id,
            kind,
            label: label.into(),
            group: None,
            hint: hint.into(),
            detail: String::new(),
            tag: String::new(),
            greyed: false,
            picture: None,
            opens_on: None,
        }
    }

    pub fn action(what: Do, label: &str, hint: &str) -> Row {
        Row::new(RowId::Do(what), label, Kind::Do, hint)
    }

    pub fn open(page: PageId, label: &str, hint: &str) -> Row {
        Row::new(RowId::Open(page), label, Kind::Open(page), hint)
    }

    /// `value` is one of the kept values; anything else counts as the first.
    pub fn choice<V: AsRef<str>, W: AsRef<str>>(id: RowId, label: &str, choices: &[(V, W)], value: &str, hint: &str) -> Row {
        let at = choices.iter().position(|(v, _)| v.as_ref() == value).unwrap_or(0);
        let choices = choices.iter().map(|(v, w)| (v.as_ref().into(), w.as_ref().into())).collect();
        Row::new(id, label, Kind::Choice(choices, at), hint)
    }

    pub fn back() -> Row {
        Row::action(Do::Back, "Back", "")
    }

    pub fn under(mut self, group: &str) -> Row {
        self.group = Some(group.into());
        self
    }

    pub fn with(mut self, detail: impl Into<String>) -> Row {
        self.detail = detail.into();
        self
    }

    pub fn greyed(mut self, greyed: bool) -> Row {
        self.greyed = greyed;
        self
    }

    pub fn shows(mut self, place: Place) -> Row {
        self.picture = Some(place);
        self
    }
}

/// Text above the rows, with the markup of `words`.
#[derive(Clone, Debug, PartialEq)]
pub enum Block {
    Words(String),
    /// In smaller letters, where the style has them.
    Small(String),
    /// A line of headings, then the lines: name, its keys, its button. Without the flag the keys are left out.
    Table(Vec<[String; 3]>, bool),
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Page {
    pub title: String,
    pub text: Vec<Block>,
    pub rows: Vec<Row>,
    /// Below the rows: a heading, and buttons with what they do.
    pub below: Option<(String, Vec<(String, String)>)>,
    /// Change game and Quit app.
    pub leave: Vec<Row>,
}

impl Page {
    pub fn new(title: &str, rows: Vec<Row>) -> Page {
        Page { title: title.into(), rows, ..Page::default() }
    }

    pub fn says(mut self, text: Vec<Block>) -> Page {
        self.text = text;
        self
    }
}

/// Puts the game's name as a heading above the first of its own rows.
pub fn under_game(mut rows: Vec<Row>, game: &str) -> Vec<Row> {
    if let Some(first) = rows.first_mut() {
        first.group = Some(game.into());
    }
    rows
}
