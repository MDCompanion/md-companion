// SPDX-License-Identifier: GPL-3.0-only
//! The page and menu toolkit of MD Companion.
//!
//! A page is a function that describes its contents: boxes, text, pictures and drawings, each with class names. Styles
//! are written in a small subset of CSS; anything outside it is an error. From these the crate computes the layout and one
//! display list of shapes, which is drawn into memory (`memory`) or with OpenGL ES 3 (`gles`).
//!
//! ```text
//! page function -> description -> layout -> list of shapes -> memory or OpenGL
//!   (page.rs)      (page.rs)    (place.rs)    (paint.rs)
//! ```
//!
//! All sizes are screen pixels and nothing is scaled afterwards, so the pixels of a game's font stay square.

#[cfg(any(target_os = "android", target_os = "linux", target_os = "windows"))]
pub mod gles;
mod input;
mod land;
mod letters;
mod look;
pub mod memory;
mod page;
mod paint;
mod place;
mod shape;
mod small;
mod style;
#[cfg(test)]
mod tests;
mod text;
mod ui;

pub use input::{Gesture, Tap, Way};
pub use land::{Land, Unseen};
pub use letters::{Atlas, PictureId};
pub use look::{contrast, readable, Look};
pub use page::{thousands, when, Own, Page};
pub use shape::{Colour, List, Pen, Shape, FILL, LAND, LINE, ROUND, TRIANGLE};
pub use small::{small_width, SMALL_HIGH};
pub use style::SheetError;
pub use ui::{Album, Did, Screen, Scrolled, Ui};
