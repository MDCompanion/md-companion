// SPDX-License-Identifier: GPL-3.0-only
//! MD Companion: the program that the host runs. It joins the console (`mdengine`), what single games add
//! (`games`), saves and settings (`mdprogram`), the states of earlier versions (`older`), the game list and menus
//! (`mdmenus`) and the game's pages (`panels`).

pub mod app;
mod beside;
mod bios;
mod buttons;
mod carrying;
mod clock;
mod desk;
pub mod earlier;
mod find;
mod follow;
pub mod games;
mod marks;
mod notes;
mod over;
mod ownsize;
pub mod older;
mod pads;
mod page;
mod panels;
mod place;
mod play;
mod record;
mod roms;
mod tree;
mod tweaks;
mod update;

pub use panels::screen;

use std::io::{self, ErrorKind, Read};

mdhost::program!(app::make);

/// Reads a file to its end. One of more than `most` bytes is refused as `InvalidData`.
fn read_most(file: impl Read, most: u64) -> io::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    file.take(most + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > most { Err(ErrorKind::InvalidData.into()) } else { Ok(bytes) }
}

fn log(text: &str) {
    mdhost::note(text);
}
