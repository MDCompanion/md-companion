// SPDX-License-Identifier: GPL-3.0-only
//! The BIOS that a Sega CD disc needs: the search for it among files and in a folder the player chose, and the words for
//! the player. A BIOS is only read, never written anywhere.

use crate::read_most;
use crate::roms::place_name;
use mdhost::{How, Shell};
use mdprogram::discs::{self, BIOS_SIZE};
use mdprogram::library::{self, RomFile};
use mdprogram::packed;
use mdprogram::rom::Console;
use std::collections::{HashMap, VecDeque};
use std::fs::File;
use std::io;

/// Files of unknown size that may be opened in search of a BIOS, and archives.
const MOST_UNSIZED: usize = 16;
/// The largest archive that is opened in search of a BIOS: those of all regions fit.
const MOST_PACKED: u64 = 4 * BIOS_SIZE as u64;
/// How far a chosen folder is searched: folders in folders, and files and folders in all.
const MOST_DEEP: usize = 3;
const MOST_ENTRIES: usize = 2000;

pub const TITLE: &str = "Sega CD BIOS needed";
pub const CHOOSE: &str = "Choose BIOS folder";
pub const CANCEL: &str = "Cancel";
pub const CHECKING: &str = "Checking BIOS folder...";
pub const NOT_CHOSEN: &str = "No folder selected.";
pub const START_AGAIN: &str = "Start the disc again to choose its BIOS folder.";
pub const ROMS_UNREAD: &str = "Can't read the ROM folder. Restore access in Add games or choose a BIOS folder.";
const KEPT: &str = " Previous folder kept.";

/// Opens a file by its path in the list that is searched.
type Opens<'a> = &'a dyn Fn(&str) -> io::Result<File>;
/// Which of the wanted versions a BIOS is, 0 for the most wanted. None if it is none of them.
type Rank<'a> = &'a dyn Fn(&[u8]) -> Option<usize>;

pub struct Good {
    pub console: Console,
    tried: bool,
    /// Where it lies: its path in the list, or in a chosen folder the system's place for it.
    pub path: String,
    pub rom: Vec<u8>,
}

/// What a search found.
#[derive(Default)]
pub struct Looked {
    /// The best BIOS for each console.
    good: Vec<Good>,
    /// The consoles of those that cannot be used, as far as they name one.
    broken: Vec<Option<Console>>,
    /// The consoles of those in archives.
    packed: Vec<Console>,
    /// The folder could not be read, or a file that is called a BIOS.
    unread: bool,
    unread_file: bool,
    /// The folder holds more than is looked at.
    cut: bool,
}

/// Why a disc cannot start.
pub struct NoBios {
    pub console: Console,
    /// The disc's title.
    pub title: String,
    /// The ROM folder cannot be read, so the BIOS may be in it.
    pub roms_unread: bool,
    pub looked: Looked,
}

impl Looked {
    pub fn consoles(&self) -> Vec<Console> {
        self.good.iter().map(|good| good.console).collect()
    }

    pub fn has(&self, console: Console) -> bool {
        self.consoles().contains(&console)
    }

    pub fn take(&mut self, console: Console) -> Option<Good> {
        let at = self.good.iter().position(|good| good.console == console)?;
        Some(self.good.swap_remove(at))
    }

    /// Adds what another search found.
    pub fn join(&mut self, other: Looked) {
        self.good.extend(other.good);
        self.broken.extend(other.broken);
        self.packed.extend(other.packed);
        self.unread |= other.unread;
        self.unread_file |= other.unread_file;
        self.cut |= other.cut;
    }

    pub fn pack(&mut self, consoles: Vec<Console>) {
        self.packed.extend(consoles);
    }

    /// Why nothing here helps a disc of this console, or any disc. `chosen`: the player has just chosen the folder.
    /// `offered`: the player can choose one.
    pub fn reason(&self, console: Option<Console>, chosen: bool, offered: bool) -> String {
        let wanted = |of: Console| console.is_none_or(|console| console == of);
        let mut others = self.consoles();
        others.retain(|of| !wanted(*of));
        if self.unread {
            "Can't read the BIOS folder. Choose it again.".into()
        } else if self.packed.iter().any(|of| wanted(*of)) {
            String::from(if offered { "Unzip the BIOS, then choose its folder." } else { "Unzip the BIOS." })
        } else if self.broken.iter().any(|of| of.is_none_or(wanted)) {
            "This BIOS file is invalid.".into()
        } else if self.unread_file {
            "Can't read the BIOS file.".into()
        } else if self.cut {
            "Only part of this large folder was checked. Choose the folder the BIOS is in.".into()
        } else if !others.is_empty() {
            format!("Found the {} BIOS instead.", regions(&others))
        } else if chosen {
            "No match found in this folder.".into()
        } else {
            "No matching BIOS found.".into()
        }
    }

    /// What became of a choice that does not help, with a word on the folder of before.
    pub fn refusal(&self, console: Option<Console>, kept: bool) -> String {
        self.reason(console, true, true) + if kept { KEPT } else { "" }
    }
}

/// The consoles as players call them: "US and European".
pub fn regions(consoles: &[Console]) -> String {
    let mut names = Vec::new();
    for console in consoles {
        let name = match console {
            Console::Overseas => "US",
            Console::Europe => "European",
            Console::Japan => "Japanese",
        };
        if !names.contains(&name) {
            names.push(name);
        }
    }
    names.join(" and ")
}

pub fn needs(console: Console) -> String {
    format!("This disc needs the {} BIOS (128 KB .bin, unzipped).", regions(&[console]))
}

/// The end of the question where the player cannot choose a folder.
pub fn put_it_in(folder: &str) -> String {
    format!("Put it in {folder}, then start the game again.")
}

/// The chosen folders, for the row in Add games.
pub fn row(folders: &[(Console, String)]) -> String {
    let mut places: Vec<&str> = Vec::new();
    for (_, place) in folders {
        if !places.contains(&&**place) {
            places.push(place);
        }
    }
    if places.is_empty() {
        return "For Sega CD. The ROM folder is checked first.".into();
    }
    format!("{} · Choose again", places.into_iter().map(short_name).collect::<Vec<_>>().join(", "))
}

/// The last part of a folder's name. Some systems write folders with a backslash.
fn short_name(place: &str) -> String {
    let name = place_name(place);
    let last = name.trim_end_matches('\\').rsplit(['/', '\\']).next().unwrap_or("");
    if last.is_empty() { place.into() } else { last.into() }
}

/// The BIOS in this file, if it is a usable one of this console.
pub fn read(open: Opens, path: &str, console: Console) -> Option<Vec<u8>> {
    let rom = whole(open, path).ok()?;
    discs::bios(&rom).is_some_and(|(of, _)| of == console).then_some(rom)
}

fn whole(open: Opens, path: &str) -> io::Result<Vec<u8>> {
    read_most(open(path)?, BIOS_SIZE as u64)
}

fn named_last(file: &&RomFile) -> bool {
    !file.path.to_ascii_lowercase().contains("bios")
}

/// The files that can be a BIOS. One whose size the system does not tell has a size of 1 here; those come last, and only some.
fn candidates(files: &[RomFile]) -> impl Iterator<Item = &RomFile> {
    let sized = files.iter().filter(|file| file.size == BIOS_SIZE as u64);
    let mut others: Vec<_> = files.iter().filter(|file| file.size == 1).collect();
    others.sort_by_key(named_last);
    sized.chain(others.into_iter().take(MOST_UNSIZED))
}

/// Of the BIOS files for this console that `rank` gives a number, the one with the lowest.
pub fn ranked(files: &[RomFile], open: Opens, console: Console, rank: Rank) -> Option<(usize, Vec<u8>)> {
    let mut best: Option<(usize, Vec<u8>)> = None;
    for file in candidates(files) {
        let Some(rom) = read(open, &file.path, console) else { continue };
        let Some(at) = rank(&rom) else { continue };
        if best.as_ref().is_none_or(|(before, _)| at < *before) {
            best = Some((at, rom));
        }
        if at == 0 {
            break;
        }
    }
    best
}

/// The same in a folder the player chose.
pub fn ranked_in_folder(shell: &dyn Shell, root: &str, console: Console, rank: Rank) -> Option<(usize, Vec<u8>)> {
    let Listed { files, places, .. } = list(shell, root)?;
    ranked(&files, &|path| open_listed(shell, &places, path), console, rank)
}

/// Searches these files. Ends at a tried version for the console `until`.
pub fn search(files: &[RomFile], open: Opens, until: Option<Console>) -> Looked {
    let mut looked = Looked::default();
    for file in candidates(files) {
        let Ok(rom) = whole(open, &file.path) else {
            looked.unread_file |= file.size == BIOS_SIZE as u64 && !named_last(&file);
            continue;
        };
        let Some((console, tried)) = discs::bios(&rom) else {
            if discs::is_bios(&rom) {
                looked.broken.push(discs::region(&rom));
            }
            continue;
        };
        let good = Good { console, tried, path: file.path.clone(), rom };
        match looked.good.iter_mut().find(|good| good.console == console) {
            Some(before) if tried && !before.tried => *before = good,
            Some(_) => {}
            None => looked.good.push(good),
        }
        if tried && until == Some(console) {
            break;
        }
    }
    looked
}

/// The consoles of the BIOS files in the small archives among these.
pub fn in_archives(files: &[RomFile], open: Opens) -> Vec<Console> {
    let mut packs: Vec<_> = files.iter().filter(|file| library::is_archive(&file.path) && file.size <= MOST_PACKED).collect();
    packs.sort_by_key(named_last);
    let mut found = Vec::new();
    for file in packs.into_iter().take(MOST_UNSIZED) {
        let Ok(bytes) = open(&file.path).and_then(|file| read_most(file, MOST_PACKED)) else { continue };
        let inside = packed::list(&bytes).unwrap_or_default();
        for entry in inside.iter().filter(|entry| entry.size == BIOS_SIZE as u64).take(MOST_UNSIZED) {
            let rom = packed::read(&bytes, &entry.name).ok();
            found.extend(rom.and_then(|rom| discs::bios(&rom)).map(|(console, _)| console));
        }
    }
    found
}

/// The files of a chosen folder that can be a BIOS or hold one.
struct Listed {
    files: Vec<RomFile>,
    /// The system's places for them.
    places: HashMap<String, String>,
    /// The folder holds more than is looked at.
    cut: bool,
}

/// Lists a folder the player chose, the files at its top first, and always in the same order. None if it cannot be read.
fn list(shell: &dyn Shell, root: &str) -> Option<Listed> {
    let (mut files, mut places) = (Vec::new(), HashMap::<String, String>::new());
    let mut folders = VecDeque::from([(root.to_string(), String::new(), 0)]);
    let (mut left, mut cut) = (MOST_ENTRIES, false);
    while let Some((place, prefix, deep)) = folders.pop_front() {
        if left == 0 {
            cut = true;
            break;
        }
        let mut entries = match shell.list(&place) {
            Ok(entries) => entries,
            Err(_) if deep == 0 => return None,
            // One folder that cannot be read does not hide the others.
            Err(_) => continue,
        };
        entries.sort_by(|a, b| (&a.name, &a.place).cmp(&(&b.name, &b.place)));
        cut |= entries.len() > left;
        for entry in entries.into_iter().take(left) {
            left -= 1;
            let path = format!("{prefix}{}", entry.name);
            let size = entry.size.unwrap_or(1);
            if entry.folder {
                if deep < MOST_DEEP {
                    folders.push_back((entry.place, format!("{path}/"), deep + 1));
                }
            } else if [BIOS_SIZE as u64, 1].contains(&size) || library::is_archive(&path) && size <= MOST_PACKED {
                places.insert(path.clone(), entry.place);
                files.push(RomFile { path, size });
            }
        }
    }
    Some(Listed { files, places, cut })
}

fn open_listed(shell: &dyn Shell, places: &HashMap<String, String>, path: &str) -> io::Result<File> {
    shell.open(places.get(path).ok_or(io::ErrorKind::NotFound)?, How::Read)
}

/// Searches a folder the player chose.
pub fn in_folder(shell: &dyn Shell, root: &str, until: Option<Console>) -> Looked {
    let Some(Listed { files, places, cut }) = list(shell, root) else { return Looked { unread: true, ..Looked::default() } };
    let open = |path: &str| open_listed(shell, &places, path);
    let mut looked = search(&files, &open, until);
    looked.cut = cut;
    if until.is_none_or(|console| !looked.has(console)) {
        looked.packed = in_archives(&files, &open);
    }
    for good in &mut looked.good {
        if let Some(place) = places.get(&good.path) {
            good.path.clone_from(place);
        }
    }
    looked
}
