// SPDX-License-Identifier: GPL-3.0-only
//! Turns a file into a recognised cartridge. This is slow, so `Roms` does it on a background thread.

use crate::bios::NoBios;
use crate::games::FACTS;
use crate::read_most;
use mdcd::disc::Disc;
use mdprogram::library::{self, Folder, Held, Library, RomFile, RomFolder, MOST_ROM};
use mdprogram::rom::{self, Copy};
use std::fs::File;
use std::io::ErrorKind;
use std::path::PathBuf;
use std::sync::Arc;

pub enum Wanted {
    /// A file in the ROM folder.
    Name(String),
    /// An open file, from another app or from the system's picker.
    File { name: String, file: File },
}

pub struct Found {
    pub copy: Copy,
    /// For a disc, the BIOS that starts it.
    pub rom: Arc<Vec<u8>>,
    pub disc: Option<Inserted>,
}

pub struct Inserted {
    pub disc: Disc,
    /// Tells it from every other one, as `discs::mark` gives it.
    pub mark: String,
}

/// Why a game does not start.
pub enum Stopped {
    /// A line for the player.
    Said(String),
    /// The disc is there, and only its BIOS is missing.
    NoBios(NoBios),
}

impl From<String> for Stopped {
    fn from(line: String) -> Stopped {
        Stopped::Said(line)
    }
}

/// The error is a line for the player.
pub fn find(wanted: &Wanted, folder: PathBuf) -> Result<Found, String> {
    let roms = Folder(folder);
    let place = roms.0.display();
    match wanted {
        Wanted::Name(name) => {
            let bytes = roms.read(name).map_err(|e| format!("{name} could not be read from {place}: {e}"))?;
            only(name, &bytes)
        }
        Wanted::File { name, file } => {
            let bytes = read_most(file, MOST_ROM).map_err(|e| match e.kind() {
                ErrorKind::InvalidData => format!("{name}: not a Mega Drive ROM"),
                _ => format!("{name} could not be read: {e}"),
            })?;
            only(name, &bytes)
        }
    }
}

/// The best cartridge in this file.
fn only(name: &str, bytes: &[u8]) -> Result<Found, String> {
    if bytes.len() as u64 > MOST_ROM {
        return Err(format!("{name}: not a Mega Drive ROM"));
    }
    let mut library = Library::default();
    library.look(&RomFile { path: name.into(), size: bytes.len() as u64 }, bytes, &FACTS);
    let games = library.games();
    let Some(game) = games.first() else {
        let why = library.refused().next().map_or("nothing to play", |(_, why)| why);
        return Err(format!("{name}: {why}"));
    };
    open(&game.copies[0].1, bytes)
}

/// Opens a cartridge that the library already knows, from the bytes of its file.
pub fn open(held: &Held, bytes: &[u8]) -> Result<Found, String> {
    let rom = library::open(held, bytes)?;
    let copy = rom::classify(&FACTS, &rom)?;
    Ok(Found { copy, rom: Arc::new(rom), disc: None })
}
