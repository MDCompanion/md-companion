// SPDX-License-Identifier: GPL-3.0-only
//! The types that describe a game and its cartridges to the program.

/// Pairs in the order of their source, looked up by name or number.
#[derive(Clone, Copy, Debug)]
pub struct Table<K: 'static, V: 'static>(pub &'static [(K, V)]);

impl<K: PartialEq, V> Table<K, V> {
    pub fn get(&self, key: K) -> Option<&'static V> {
        self.0.iter().find(|(k, _)| *k == key).map(|(_, v)| v)
    }
}

pub struct Game {
    pub id: &'static str,
    pub title: &'static str,
    pub six_button: bool,
    /// Fast forward steps through the speeds, a press each.
    pub speed_steps: bool,
    /// A table taller than the screen, which two screens can show whole.
    pub tall_table: bool,
    /// What some of the console's buttons do in this game, in a word or two.
    pub button_names: Table<&'static str, &'static str>,
    /// Shorter words for the buttons on the screen.
    pub touch_names: Table<&'static str, &'static str>,
    /// What a flick of the right stick to a side does: it taps a button of the console, or goes to another tab ("panelPrev"
    /// and "panelNext").
    pub right_stick: Table<&'static str, &'static str>,
    pub title_buttons: &'static [&'static str],
    /// One sentence on the buttons, with its marks.
    pub buttons_help: Option<&'static str>,
    /// This game's own places for some actions: by controller button, and by key.
    pub pad: Table<&'static str, &'static [&'static str]>,
    pub keys: Table<&'static str, &'static [&'static str]>,
    /// The game's own starting values for settings.
    pub settings: Table<&'static str, &'static str>,
    /// Save RAM that the header does not declare, or declares wrongly.
    pub save: Option<Save>,
    /// The save RAM in the header is ignored.
    pub no_save: bool,
    /// How the lines of a serial EEPROM are wired.
    pub eeprom: Option<&'static str>,
}

pub struct Save {
    pub start: u32,
    pub end: u32,
    /// The bytes of the range that are mapped: "odd", "even" or "both".
    pub lane: &'static str,
    pub battery: bool,
}

/// What the list of all games says of one.
pub struct Listed {
    pub id: &'static str,
    /// How far it has come: "Enhanced", "Supported" or "Preliminary". None: nobody has worked on it.
    pub level: Option<&'static str>,
    /// It has a picture bigger than the console's.
    pub wide: bool,
    /// Taps on the picture play it, from the start on a device with a touch screen.
    pub taps: bool,
    /// It takes typed names, from the start.
    pub typing: bool,
    /// It has pages for a second screen, and a small button for each over a single one.
    pub pages: bool,
    pub squares: bool,
}

/// How a cartridge is recognised.
pub struct Cartridge {
    pub title: &'static str,
    /// Text in the serial field at $180, any one of them. Empty: known by its files only.
    pub codes: &'static [&'static str],
    /// Codes of releases with another layout.
    pub other_codes: &'static [&'static str],
    pub size: u32,
    /// Verified files, the main one first.
    pub files: &'static [File],
    pub builds: &'static [Build],
    /// The build that the samples of code stand for.
    pub layout_of: Option<&'static str>,
    /// Code of that build, and what its Tweaks change, where a layout is known by that too.
    pub layout_samples: &'static [Sample],
    /// "runs", "warnings" or "no", and what is missing for the last two.
    pub runs: &'static str,
    pub needs: Option<&'static str>,
}

pub struct File {
    /// Of the whole file, in capitals.
    pub sha1: &'static str,
    /// None for a file that is known only to be refused.
    pub version: Option<&'static str>,
    pub crc32: Option<&'static str>,
    /// The console it needs, where that is not the overseas one at 60 Hz.
    pub region: Option<&'static str>,
    /// The missing hardware, for a file that cannot be run.
    pub refused: Option<&'static str>,
}

pub struct Build {
    /// SHA-1 of the first `size` bytes with $100 to $1FF set to zero.
    pub core: &'static str,
    pub size: u32,
    pub name: &'static str,
    /// "same": the code is where the supported build has it. "other": it has moved.
    pub layout: &'static str,
    pub extras: Option<bool>,
}

pub struct Sample {
    pub at: u32,
    pub hex: &'static str,
}

/// An optional change to the game's rules, off until the player turns it on.
pub struct Tweak {
    pub id: &'static str,
    pub label: &'static str,
    /// The words for the original game.
    pub normal: &'static str,
    pub hint: &'static str,
    pub six_button: bool,
    pub pad: Table<&'static str, &'static [&'static str]>,
    pub keys: Table<&'static str, &'static [&'static str]>,
    /// Several with one value are one choice, with a patch for each release that has the code at other addresses: the
    /// first whose patch fits the cartridge is used.
    pub choices: &'static [Choice],
}

const SHOWN: &[Choice] = &[Choice { value: "on", label: "On", suggest: None, patch: Patch { id: "", edits: &[] }, moves: false }];

impl Tweak {
    /// One that leaves the game as it is: the program draws a mark over the picture, where `Picture::marks` says.
    pub const fn mark(id: &'static str, label: &'static str, hint: &'static str) -> Tweak {
        Tweak { id, label, normal: "Off", hint, six_button: false, pad: Table(&[]), keys: Table(&[]), choices: SHOWN }
    }

    pub fn is_mark(&self) -> bool {
        self.choices.iter().all(|c| c.patch.edits.is_empty())
    }
}

pub struct Choice {
    /// "on", or the word a further choice is stored under.
    pub value: &'static str,
    pub label: &'static str,
    /// Another Tweak to offer with it, and its value.
    pub suggest: Option<Suggest>,
    pub patch: Patch,
    /// Other releases have it at addresses that are not known here. It is refused for them.
    pub moves: bool,
}

pub struct Suggest {
    pub rule: &'static str,
    pub value: &'static str,
}

pub struct Patch {
    pub id: &'static str,
    pub edits: &'static [Change],
}

/// One place in the ROM that a patch changes. `expect` is what it begins with there: enough bytes to know it by. The
/// rest of what it replaces is read from the cartridge.
pub enum Change {
    /// `put` replaces as many bytes.
    Edit { at: u32, expect: &'static [u8], put: &'static [u8] },
    /// A table of `words` 16-bit numbers, each multiplied by `by`.
    Times { at: u32, expect: &'static [u8], words: usize, by: u16 },
}

pub use Change::{Edit, Times};

impl Change {
    pub fn at(&self) -> u32 {
        match *self {
            Edit { at, .. } | Times { at, .. } => at,
        }
    }

    pub fn length(&self) -> usize {
        match *self {
            Edit { put, .. } => put.len(),
            Times { words, .. } => words * 2,
        }
    }
}
