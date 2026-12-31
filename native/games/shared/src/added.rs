// SPDX-License-Identifier: GPL-3.0-only
//! What a game's pages do by themselves, and the choices that stand only on a page of the second screen. Each game
//! says its own in `src/added.rs`, and the Enhancements tab lists them.

pub use mdpages::Now;

/// A game's entries.
pub struct Reviewed {
    /// All of the game's pages have been read through. Else the entries are proved, and there may be more.
    pub all: bool,
    pub list: &'static [Added],
}

pub struct Added {
    /// Short, stable and unique in its game.
    pub key: &'static str,
    /// The name.
    pub label: &'static str,
    /// One sentence on what the player sees.
    pub what: &'static str,
    /// The condition, in one to three words.
    pub when: &'static str,
    pub needs: Needs,
}

/// The entry is left out where the running copy lacks this.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Needs {
    /// Pages of its own.
    Pages,
    /// A wider picture.
    Picture,
    Nothing,
    /// Not a row of its own: it describes the panel with this page id, for pages of the game's own. `what` says what
    /// the panel is good for, and `when` stands at the right of its row.
    Panel(&'static str),
    /// Pages of its own, and a copy the app has verified, not one that is only likely the supported release.
    Verified,
    /// `Panel`, for a verified copy only.
    VerifiedPanel(&'static str),
}
