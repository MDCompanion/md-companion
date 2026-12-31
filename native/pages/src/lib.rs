// SPDX-License-Identifier: GPL-3.0-only
//! What the second-screen pages of the games share.

pub mod artmap;
pub mod beside;
pub mod compare;
pub mod console;
pub mod crawl;
pub mod explored;
pub mod fog;
pub mod gamestyle;
pub mod keep;
pub mod map;
pub mod nav;
pub mod sentence;
pub mod sheet;
pub mod shown;
pub mod signs;
pub mod surface;
mod textbox;
pub mod unpack;

pub use console::{Bytes, Console};
pub use keep::Kept;
pub use nav::{Entry, Kind, Wanted};
pub use shown::{Came, Finger, Shown};
pub use surface::{Act, Extra, Extras, Game, Now, Room, Shelf, Style, Surface, Wish};
pub use textbox::{Key, Question};

/// The crate that lays out and draws pages, so that a game needs only this one.
pub use mdui as ui;
pub use say;
