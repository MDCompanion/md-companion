// SPDX-License-Identifier: GPL-3.0-only
//! What a `Module` says of its game's second screen, so that the program needs no code for any one game.

use crate::follow::Follow;
use mdpages::ui::Screen;
use mdpages::{Extras, Game, Kept, Shown, Surface};

pub use mdpages::{gamestyle, ui::{contrast, Look}};

pub struct Pages {
    /// The game's rows in the menu under Display > Second screen. The pages find what was chosen in `Kept`, by the row's
    /// name.
    pub rows: &'static [Row],
    pub squares: Squares,
    /// Makes the pages, in their state before the first frame; none when their styles cannot be read. Mostly
    /// `|with| { let game = ...; with.show(game) }`.
    pub open: fn(with: With) -> Option<Box<dyn Second>>,
    /// For a game whose pages kept something in records of their own in earlier versions.
    pub earlier: Option<Earlier>,
}

/// Adds what those records say to what the pages keep now. It runs at every start, and the player may have played on
/// before the records were imported, so nothing that is kept already is replaced (`Kept::fill`). `record` gives one by its
/// name; `view-cartridge.json` is the explored-map data that belongs to the game's own saves.
pub type Earlier = fn(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept);

/// Where the small buttons that open the pages over the game are placed, one for each page and one for all: at the right
/// edge of the screen, at the bottom, unless the game's own displays are there.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Squares {
    /// At the left edge, from the top down.
    pub left: bool,
    /// From the top down.
    pub top: bool,
}

/// One of the game's rows in the menu.
pub struct Row {
    /// Kept as `sfp.<game>.<name>`, as in earlier versions.
    pub name: &'static str,
    pub label: &'static str,
    /// Each value with its label.
    pub choices: &'static [(&'static str, &'static str)],
    pub normal: &'static str,
    pub hint: &'static str,
}

/// For a game whose pages have its own look.
pub const THEME: Row = Row {
    name: "panelStyle",
    label: "Theme",
    choices: &[("game", "Game"), ("standard", "Standard")],
    normal: "game",
    hint: "Use the game's colours, frame and font or the app's Standard style.",
};

/// For a game with a small box beside its own lists (`mdpages::Game::helper`).
pub const HELPER: Row = Row {
    name: "helper",
    label: "Shop helper",
    choices: &[("on", "On"), ("off", "Off")],
    normal: "on",
    hint: "On one screen, show item changes beside the shop list when space allows.",
};

/// The console's buttons, in the order in which the program tells the player's names for them.
pub const BUTTONS: [&str; 8] = ["A", "B", "C", "Start", "X", "Y", "Z", "Mode"];
/// The name of one that nothing presses.
pub const UNASSIGNED: &str = "Unassigned";

/// What the program calls the `BUTTONS` on the controller or the keys in use: `buttons` in `Kept`, with `|` between them.
/// Without it they have the console's names.
pub fn all_button_names(kept: &Kept) -> [String; 8] {
    let mut names = BUTTONS.map(String::from);
    for (name, told) in names.iter_mut().zip(kept.get("buttons").into_iter().flat_map(|told| told.split('|'))) {
        *name = told.into();
    }
    names
}

/// The same for A, B, C and Start alone.
pub fn button_names(kept: &Kept) -> [String; 4] {
    let [a, b, c, start, ..] = all_button_names(kept);
    [a, b, c, start]
}

/// The size of the game's picture on the main screen, which widescreen changes: `picture` in `Kept`, five numbers with `|`
/// between them. Without it, the console's own.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PictureShown {
    /// Columns and rows before the console's own picture.
    pub left: i32,
    pub top: i32,
    pub width: i32,
    pub height: i32,
    /// A pixel's width divided by its height.
    pub aspect: f64,
}

impl Default for PictureShown {
    fn default() -> Self {
        PictureShown { left: 0, top: 0, width: 320, height: 224, aspect: 1.0 }
    }
}

impl PictureShown {
    pub fn of(kept: &Kept) -> PictureShown {
        Self::told(kept).unwrap_or_default()
    }

    /// The same, but None until the program has set it.
    pub fn told(kept: &Kept) -> Option<PictureShown> {
        let numbers: Vec<f64> = kept.get("picture")?.split('|').filter_map(|n| n.parse().ok()).collect();
        let [left, top, width, height, aspect] = numbers[..] else { return None };
        Some(PictureShown { left: left as i32, top: top as i32, width: width as i32, height: height as i32, aspect })
    }

    pub fn write(&self) -> String {
        format!("{}|{}|{}|{}|{}", self.left, self.top, self.width, self.height, self.aspect)
    }
}

/// Reads the disc in the drive as the pages open: from which sector on, and how many. Gives their data, 2048 bytes each. The
/// program allows only a few sectors, so a game reads what it knows the place of.
pub type Sectors<'a> = dyn Fn(i32, usize) -> Option<Vec<u8>> + 'a;

/// What `Pages::open` is given.
pub struct With<'a> {
    /// The cartridge. For a disc, the console's BIOS.
    pub rom: &'a [u8],
    pub disc: Option<&'a Sectors<'a>>,
    pub kept: Kept,
    pub screen: Screen,
    /// A different number each time the program runs.
    pub run: u32,
    /// The pages that every game has.
    pub extras: Extras,
}

impl With<'_> {
    pub fn show<G: Game + Follows + 'static>(self, game: G) -> Option<Box<dyn Second>> {
        Some(Box::new(Surface::with(game, self.screen, self.kept, self.extras).ok()?))
    }
}

/// Implemented for every game's pages: `Some` where the view they read from follows the play. The program then uses that
/// one and not the module's `view`, which is for a program without pages.
pub trait Follows {
    fn follow(&mut self) -> Option<&mut dyn Follow> {
        None
    }
}

pub trait Second {
    fn pages(&mut self) -> &mut dyn Shown;
    fn follow(&mut self) -> Option<&mut dyn Follow>;
}

impl<G: Game + Follows> Second for Surface<G> {
    fn pages(&mut self) -> &mut dyn Shown {
        self
    }

    fn follow(&mut self) -> Option<&mut dyn Follow> {
        self.game.follow()
    }
}

/// Whether the worn font writes every letter of a name: the game's own letters, or else the plain font's, which has
/// nothing from the Japanese signs on (U+3000).
pub fn writable(name: &str, look: Option<&mdpages::ui::Look>) -> bool {
    let own = |c: char| look.is_some_and(|l| l.letters.iter().any(|(ch, rows)| *ch == c && *rows != [0; 16]));
    name.chars().all(|c| c < '\u{3000}' || own(c))
}
