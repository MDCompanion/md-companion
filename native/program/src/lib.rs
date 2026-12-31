// SPDX-License-Identifier: GPL-3.0-only
//! The logic between the console and the user interface: the game list, saves, settings and controls. It draws nothing.
//! What it knows of a single game comes from `facts`, apart from the save checks in `proof`.
//!
//! - `disk`, `store`, `keeper`: safe file writes, on their own thread
//! - `saves`, `rewind`: a game's saves and states, and rewinding
//! - `carry`, `shared_folder`: export, import and sync of saves
//! - `legacy`: what the saves folder of the older desktop program holds; it only reads
//! - `settings`, `portable`, `tweaks`, `keys`: the player's settings and controls
//! - `proof`: checks of single games' saves
//! - `rom`, `discs`, `packed`, `zipped`, `library`, `gamelist`: from a folder of files to the game list
//! - `speed`, `picture`: the fast-forward button, and the thumbnail of a state

pub use ::facts;

pub mod carry;
pub mod discs;
pub mod disk;
pub mod gamelist;
pub mod keeper;
pub mod keys;
pub mod legacy;
pub mod library;
pub mod packed;
pub mod picture;
pub mod portable;
pub mod proof;
pub mod rewind;
pub mod rom;
pub mod saves;
pub mod settings;
pub mod shared_folder;
pub mod speed;
pub mod store;
pub mod tweaks;
pub mod zipped;
