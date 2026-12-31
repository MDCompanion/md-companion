// SPDX-License-Identifier: GPL-3.0-only
//! The game list and the menu of MD Companion, drawn over the game on the main screen and usable by touch, mouse, keys or
//! a controller alone, and the two pages for saves and Tweaks on a second screen.
//!
//! - `facts`: the trait through which the menus read the program's state and report what was chosen
//! - `menus`: the object the program holds, which takes input and returns the list of shapes to draw
//! - `input`: the input method in use, controller repeat, and the legend at the foot of the screen
//! - `rows`, `pages`, `menu`: what each page of the menu shows, and what each press does
//! - `forms`: the pages outside a game (adding games, saves, About) and the dialogs over the list; the list itself is
//!   `mdprogram::gamelist`
//! - `draw*`, `style`, `pictures`: how it looks
//! - `licences`: the texts under Advanced > About > Licences
//! - `shelf`: saves and Tweaks for the second screen, in the look of the game's own pages
//!
//! `native/program/SETTINGS.txt` lists the rows, their order and their defaults.

#[cfg(test)]
extern crate self as mdmenus;

mod draw;
mod draw_list;
mod draw_menu;
pub mod facts;
mod forms;
mod input;
pub mod layouts;
mod licences;
mod menu;
mod menus;
mod pages;
mod pictures;
mod rows;
pub mod shelf;
mod style;
#[cfg(test)]
mod tests;
mod words;

pub use facts::{Chosen, Facts, Local, Program};
pub use forms::Answer;
pub use menu::key_nav;
pub use menus::{Menus, Seen};
pub use pages::Feature;
pub use style::ScreenSize;
