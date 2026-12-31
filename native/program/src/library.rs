// SPDX-License-Identifier: GPL-3.0-only
//! The player's games, found in the files of the ROM folder. The files are only read, never changed, copied or unpacked
//! to disk. The results are stored, so that only new files are opened.

use crate::packed;
use crate::proof;
use crate::rom::{self, Copy, Facts};
use crate::store::{beside, Brought, Store, Trouble};
use serde::{Deserialize, Serialize};
use std::cmp::Reverse;
use std::collections::{BTreeMap, BTreeSet};
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::PathBuf;

/// The key of the stored library. If it is lost, every file is read again.
pub const FILE: &str = "library.json";

const ENDINGS: [&str; 7] = [".md", ".gen", ".bin", ".smd", ".sgd", ".68k", ".32x"];
const ARCHIVES: [&str; 2] = [".zip", ".7z"];
const A_CHD: &str = "CHD can't be used. For Sega CD, use a .cue and all its tracks, loose or in one ZIP";
const A_LONE_ISO: &str = "an ISO can't be used without a .cue that names it. For Sega CD, use a .cue and all its tracks, loose or in one ZIP";
const A_BIG_7Z: &str = "a .7z over 32 MB can't be used. Unpack it. For Sega CD, keep the .cue and all its tracks together";
/// The sheet that lists the tracks of a disc.
const SHEET: &str = ".cue";
pub const MOST_SHEET: u64 = 1 << 20;
const MOST_FILES: usize = 50_000;
/// Folders found and not yet read.
pub const MOST_FOLDERS: usize = 10_000;
const MOST_DEEP: usize = 8;
const MOST_PATH: usize = 600;
pub const MOST_ROM: u64 = 32 << 20;
/// Limits for one archive: how many ROMs and how many bytes are examined.
const MOST_LOOKED: usize = 32;
const MOST_LOOKED_BYTES: u64 = 128 << 20;

#[derive(Clone, Debug, PartialEq)]
pub struct RomFile {
    /// Relative to the ROM folder, with forward slashes.
    pub path: String,
    pub size: u64,
}

pub trait RomFolder {
    /// Files that may hold a game, and those that `unusable` tells of, by name and size, without opening any.
    fn list(&self) -> io::Result<Vec<RomFile>>;
    fn read(&self, path: &str) -> io::Result<Vec<u8>>;
}

pub fn ends(name: &str, endings: &[&str]) -> bool {
    let name = name.to_ascii_lowercase();
    endings.iter().any(|e| name.ends_with(e))
}

/// Whether a file of this name and size can be a ROM, an archive or a disc.
pub fn may_hold_game(path: &str, size: u64) -> bool {
    let fits = |most, endings: &[&str]| size <= most && ends(path, endings);
    path.len() <= MOST_PATH && size > 0 && (fits(MOST_ROM, &ENDINGS) || fits(MOST_ROM, &ARCHIVES) || may_hold_disc(path, size))
}

/// Whether it can be a disc: the sheet of one, or a ZIP with all its files.
pub fn may_hold_disc(path: &str, size: u64) -> bool {
    is_sheet(path) && size <= MOST_SHEET || ends(path, &[".zip"])
}

pub fn is_sheet(path: &str) -> bool {
    ends(path, &[SHEET]) && !clutter(path)
}

pub fn is_archive(path: &str) -> bool {
    ends(path, &ARCHIVES)
}

/// Why a file that can be a disc cannot be used, and what to use instead. An ISO that a sheet names is a track.
pub fn unusable(path: &str, size: u64) -> Option<&'static str> {
    if size == 0 || path.len() > MOST_PATH || clutter(path) {
        return None;
    }
    let whys = [(".chd", A_CHD, 0), (".iso", A_LONE_ISO, 0), (".7z", A_BIG_7Z, MOST_ROM)];
    whys.into_iter().find(|(ending, _, fits)| size > *fits && ends(path, &[*ending])).map(|(_, why, _)| why)
}

/// A ROM folder reached through the standard library.
pub struct Folder(pub PathBuf);

impl RomFolder for Folder {
    fn list(&self) -> io::Result<Vec<RomFile>> {
        let mut out = Vec::new();
        let (mut folders, mut seen) = (vec![(self.0.clone(), String::new(), 0)], 0);
        while let Some((at, prefix, deep)) = folders.pop().filter(|_| out.len() < MOST_FILES) {
            let entries = match fs::read_dir(&at) {
                // An unreadable subfolder does not hide the others.
                Err(_) if deep > 0 => continue,
                entries => entries?,
            };
            for entry in entries.flatten() {
                let (Ok(kind), Ok(name)) = (entry.file_type(), entry.file_name().into_string()) else { continue };
                let path = format!("{prefix}{name}");
                if kind.is_dir() && deep < MOST_DEEP && seen < MOST_FOLDERS {
                    seen += 1;
                    folders.push((entry.path(), format!("{path}/"), deep + 1));
                } else if kind.is_file() && out.len() < MOST_FILES {
                    let size = entry.metadata().map_or(0, |m| m.len());
                    if may_hold_game(&path, size) || unusable(&path, size).is_some() {
                        out.push(RomFile { path, size });
                    }
                }
            }
        }
        out.sort_by(|a, b| a.path.cmp(&b.path));
        Ok(out)
    }

    fn read(&self, path: &str) -> io::Result<Vec<u8>> {
        let mut bytes = Vec::new();
        self.open(path)?.take(MOST_ROM + 1).read_to_end(&mut bytes)?;
        if bytes.len() as u64 > MOST_ROM {
            return Err(io::ErrorKind::FileTooLarge.into());
        }
        Ok(bytes)
    }
}

/// The one that is called `wanted`: exactly so, or else the only one that is when capitals do not count. A disc's sheet may
/// have been written where they do not.
pub fn the_one<T>(all: impl IntoIterator<Item = T>, name: impl Fn(&T) -> &str, wanted: &str) -> io::Result<T> {
    let low = wanted.to_lowercase();
    let alike: Vec<T> = all.into_iter().filter(|one| name(one).to_lowercase() == low).collect();
    let exact = alike.iter().filter(|one| name(one) == wanted).count();
    let mut left = alike.into_iter().filter(|one| exact == 0 || name(one) == wanted);
    match (left.next(), left.next()) {
        (Some(one), None) => Ok(one),
        (None, _) => Err(io::ErrorKind::NotFound.into()),
        _ => Err(twice(wanted)),
    }
}

pub fn twice(name: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, format!("two files are called \"{name}\""))
}

impl Folder {
    pub fn open(&self, path: &str) -> io::Result<File> {
        if path.split('/').any(|part| part.is_empty() || part.starts_with("..") || part.contains(['\\', ':', '\0'])) {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        let mut path = self.0.join(path);
        let mut found = fs::symlink_metadata(&path);
        if let (Err(e), Some(folder), Some(name)) = (&found, path.parent(), path.file_name().and_then(|name| name.to_str())) {
            if e.kind() == io::ErrorKind::NotFound {
                let names = fs::read_dir(folder)?.flatten().filter_map(|entry| entry.file_name().into_string().ok());
                path = folder.join(the_one(names, |name| name, name)?);
                found = fs::symlink_metadata(&path);
            }
        }
        if !found?.is_file() {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        File::open(path)
    }
}

/// One copy of a game in one file.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Held {
    pub game: String,
    pub plain: bool,
    pub title: String,
    pub version: String,
    pub note: String,
    pub extras: bool,
    pub rank: f64,
    /// SHA-1 of the ROM.
    pub mark: String,
    /// It is a disc for the Sega CD, and `mark` is that of `discs::mark`.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub disc: bool,
    /// The id it had, or would have had, while the program did not know the game.
    #[serde(default)]
    pub unknown: String,
    /// Its name within the archive.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inside: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
struct Looked {
    size: u64,
    held: Vec<Held>,
    /// Why the file holds no game, for the player.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    reason: String,
    /// Removed from the list by the player.
    #[serde(default)]
    left_out: bool,
}

/// Raised when files are recognised differently within one version of the app.
const RULES: u32 = 2;

#[derive(Default, Serialize, Deserialize)]
pub struct Library {
    /// An unreadable list must never be replaced by a scan of an empty one.
    #[serde(skip)]
    locked: bool,
    /// The version of the app that examined the files, and `RULES`. Another version may know more games.
    looked_by: String,
    files: BTreeMap<String, Looked>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Game {
    pub id: String,
    pub title: String,
    pub plain: bool,
    /// The file's path and what it holds, best copy first. The first is played unless the player picks another.
    pub copies: Vec<(String, Held)>,
    pub left_out: bool,
}

impl Library {
    pub fn load(store: &Store) -> Library {
        let mut library: Library = match store.get(FILE) {
            Ok(None) => return Self::default(),
            Ok(Some(kept)) => serde_json::from_slice(&kept.bytes).ok(),
            Err(_) => None,
        }.unwrap_or_else(|| Self { locked: true, ..Default::default() });
        // Earlier versions included the storage prefix in titles derived
        // from root-level filenames. Repair even an offline disc in place.
        for (path, looked) in &mut library.files {
            let Some(name) = path.strip_prefix("picked:").filter(|name| !name.contains('/')) else { continue };
            for copy in looked.held.iter_mut().filter(|copy| copy.disc) {
                if copy.title == title_of(path) && !title_of(name).is_empty() {
                    copy.title = title_of(name);
                }
            }
        }
        library
    }

    pub fn locked(&self) -> bool {
        self.locked
    }

    /// A library of these files, none examined yet: `refresh` returns all that exist.
    pub fn of(paths: impl IntoIterator<Item = String>) -> Library {
        Library { files: paths.into_iter().map(|path| (path, Looked::default())).collect(), ..Default::default() }
    }

    pub fn to_write(&self) -> Vec<u8> {
        serde_json::to_vec(self).unwrap_or_default()
    }

    /// Takes the folder's listing, sorted by path, and returns the files to open: new and changed ones, or all of them after
    /// an update of the app. The list keeps its old entries until then.
    pub fn refresh(&mut self, listing: &[RomFile], version: &str) -> Vec<RomFile> {
        self.refresh_keeping(listing, version, |_| false)
    }

    /// Explicitly imported locations can outlive a listing, e.g. a card is offline.
    pub fn refresh_keeping(&mut self, listing: &[RomFile], version: &str, keep: impl Fn(&str) -> bool) -> Vec<RomFile> {
        let version = format!("{version} {RULES}");
        if self.looked_by != version {
            self.looked_by = version;
            // No file in a listing has size 0, so one that cannot be read now is returned again the next time.
            self.files.values_mut().for_each(|looked| looked.size = 0);
        }
        self.files.retain(|path, _| keep(path) || listing.binary_search_by(|f| f.path.as_str().cmp(path)).is_ok());
        listing.iter().filter(|f| self.files.get(&f.path).is_none_or(|l| l.size != f.size)).cloned().collect()
    }

    /// Marks the files that hold this ROM as unchecked, so that `refresh` returns them even at the same size.
    pub fn doubt(&mut self, mark: &str) {
        for looked in self.files.values_mut().filter(|l| l.held.iter().any(|h| h.mark == mark)) {
            looked.size = 0;
        }
    }

    /// Has `refresh` return this file every time until it was read. What was known of it stays.
    pub fn look_again(&mut self, path: &str) {
        self.files.entry(path.into()).or_default().size = 0;
    }

    /// Whether a game was found in this file.
    pub fn holds(&self, path: &str) -> bool {
        self.files.get(path).is_some_and(|looked| !looked.held.is_empty())
    }

    /// Every file that holds this ROM.
    pub fn with_mark(&self, mark: &str) -> Vec<(String, Held)> {
        let of = |(path, looked): (&String, &Looked)| {
            let held = looked.held.iter().find(|held| held.mark == mark)?;
            Some((path.clone(), held.clone()))
        };
        self.files.iter().filter_map(of).collect()
    }

    /// Identifies the games in one file and stores the result.
    pub fn look(&mut self, file: &RomFile, bytes: &[u8], games: &[Facts]) {
        self.put(file, look(file, bytes, games));
    }

    /// Keep the previous copy on a failed read or a preliminary cartridge
    /// search in an archive that may actually contain a disc.
    pub fn recheck(&mut self, file: &RomFile, bytes: &[u8], games: &[Facts]) -> Result<(), String> {
        let looked = look(file, bytes, games);
        if looked.held.is_empty() {
            return Err(looked.reason);
        }
        self.put(file, looked);
        Ok(())
    }

    /// Stores what a disc is, or why it cannot be played.
    pub fn look_at_disc(&mut self, file: &RomFile, found: Result<Held, String>) {
        let looked = match found {
            Ok(held) => Looked { size: file.size, held: vec![held], ..Default::default() },
            Err(reason) => Looked { size: file.size, reason, ..Default::default() },
        };
        self.put(file, looked);
    }

    fn put(&mut self, file: &RomFile, looked: Looked) {
        let left_out = self.files.get(&file.path).is_some_and(|l| l.left_out);
        self.files.insert(file.path.clone(), Looked { left_out, ..looked });
    }

    /// The files whose paths begin with this, as they were last listed.
    pub fn under(&self, folder: &str) -> Vec<RomFile> {
        let below = self.files.iter().filter(|(path, _)| path.starts_with(folder));
        below.map(|(path, looked)| RomFile { path: path.clone(), size: looked.size }).collect()
    }

    /// Every file in the library.
    pub fn paths(&self) -> impl Iterator<Item = &str> {
        self.files.keys().map(String::as_str)
    }

    /// Files with nothing to play, and the reason.
    pub fn refused(&self) -> impl Iterator<Item = (&str, &str)> {
        self.files.iter().filter(|(_, l)| l.held.is_empty()).map(|(path, l)| (path.as_str(), l.reason.as_str()))
    }

    /// The games sorted by title, the best copy of each first.
    pub fn games(&self) -> Vec<Game> {
        let mut games: BTreeMap<&str, Game> = BTreeMap::new();
        for (path, looked) in &self.files {
            for held in &looked.held {
                let game = games.entry(&held.game).or_insert_with(|| Game {
                    id: held.game.clone(),
                    title: if held.plain { title_case(&held.title) } else { held.title.clone() },
                    plain: held.plain,
                    copies: Vec::new(),
                    left_out: true,
                });
                game.left_out &= looked.left_out;
                if !game.copies.iter().any(|(_, other)| other.mark == held.mark) {
                    game.copies.push((path.clone(), held.clone()));
                }
            }
        }
        let mut games: Vec<Game> = games.into_values().collect();
        for game in &mut games {
            game.copies.sort_by(|a, b| b.1.rank.total_cmp(&a.1.rank).then_with(|| dump_score(&b.0).cmp(&dump_score(&a.0))));
        }
        games.sort_by(|a, b| natural(title_key(&a.title), title_key(&b.title)));
        games
    }

    /// All games to restore when the player imports this file, including duplicates.
    pub fn games_of(&self, path: &str) -> Vec<String> {
        let Some(looked) = self.files.get(path) else { return Vec::new() };
        let games: BTreeSet<&String> = looked.held.iter().map(|held| &held.game).collect();
        games.into_iter().cloned().collect()
    }

    /// Removes a game from the list, or puts it back. Its files and its saves stay.
    pub fn leave_out(&mut self, game: &str, out: bool) {
        for looked in self.files.values_mut().filter(|l| l.held.iter().any(|h| h.game == game)) {
            looked.left_out = out;
        }
    }
}

/// Reads a copy's ROM from its file. An error if the file no longer holds exactly that ROM.
pub fn open(held: &Held, file: &[u8]) -> Result<Vec<u8>, String> {
    let unpacked = held.inside.as_ref().map(|name| packed::read(file, name)).transpose()?;
    let rom = rom::cartridge(unpacked.as_deref().unwrap_or(file));
    if rom::sha1(&rom) != held.mark {
        return Err("it holds another cartridge now".into());
    }
    Ok(rom.into_owned())
}

impl Held {
    pub(crate) fn of(copy: Copy, mark: String, inside: Option<String>) -> Held {
        Held {
            // A disc with a module of its own has no `known`, and a game known by its name alone has no module.
            plain: copy.game.is_none() && copy.known.is_none(),
            // A disc has one id, whether the program knows it or not.
            unknown: copy.id.clone(),
            game: copy.id,
            title: copy.title,
            version: copy.version,
            note: copy.note,
            extras: copy.extras,
            rank: copy.rank,
            mark,
            disc: false,
            inside,
        }
    }
}

fn held(copy: Copy, rom: &[u8], inside: Option<String>) -> Held {
    Held { unknown: rom::unknown_id(rom), ..Held::of(copy, rom::sha1(rom), inside) }
}

fn look(file: &RomFile, bytes: &[u8], games: &[Facts]) -> Looked {
    let mut looked = Looked { size: file.size, ..Default::default() };
    if !packed::is_archive(bytes) {
        let rom = rom::cartridge(bytes);
        match rom::classify(games, &rom) {
            Ok(copy) => looked.held.push(held(copy, &rom, None)),
            Err(reason) => looked.reason = reason,
        }
        return looked;
    }
    let mut entries = match packed::list(bytes) {
        Ok(entries) => entries,
        Err(reason) => return Looked { reason, ..looked },
    };
    entries.retain(|e| ends(&e.name, &ENDINGS) && !clutter(&e.name) && e.size <= MOST_ROM);
    entries.sort_by_key(|e| Reverse(dump_score(&e.name)));
    let mut work = 0;
    let fits = entries.iter().take(MOST_LOOKED).take_while(|entry| {
        work += entry.size;
        work <= MOST_LOOKED_BYTES
    });
    entries.truncate(fits.count());
    packed::read_each(bytes, &entries, &mut |entry, data| match data {
        Ok(data) => {
            let rom = rom::cartridge(&data);
            match rom::classify(games, &rom) {
                Ok(copy) => looked.held.push(held(copy, &rom, Some(entry.name.clone()))),
                Err(reason) if reason == rom::A_32X_GAME => looked.reason = reason,
                // A disc finds its BIOS only as a file of its own.
                Err(reason) if reason == rom::A_BIOS => looked.reason = "a Sega CD BIOS in an archive: unzip it, so that a disc can use it".into(),
                Err(_) => {}
            }
        }
        Err(reason) => looked.reason = reason,
    });
    looked.held = best_of_each(std::mem::take(&mut looked.held), &file.path);
    if looked.held.is_empty() && looked.reason.is_empty() {
        looked.reason = "no Mega Drive ROM inside".into();
    }
    looked
}

/// True for files that macOS or a download tool leaves in archives.
fn clutter(name: &str) -> bool {
    name.split('/').any(|part| part.starts_with('.') || part == "__MACOSX")
}

/// The best copy of each known game among an archive's ROMs. Without a known game, the best-named ROM of each title,
/// limited to titles that match the archive's name if there are any, which leaves out hacks packed beside them.
fn best_of_each(mut all: Vec<Held>, archive: &str) -> Vec<Held> {
    let name = |h: &Held| h.inside.clone().unwrap_or_default();
    if all.iter().any(|h| !h.plain) {
        all.retain(|h| !h.plain);
    } else if all.iter().any(|h| title_part(&name(h)) == title_part(archive)) {
        all.retain(|h| title_part(&name(h)) == title_part(archive));
    }
    all.sort_by(|a, b| b.rank.total_cmp(&a.rank).then_with(|| dump_score(&name(b)).cmp(&dump_score(&name(a)))));
    let mut out: Vec<Held> = Vec::new();
    for held in all {
        let same = |o: &Held| if held.plain { title_part(&name(o)) == title_part(&name(&held)) } else { o.game == held.game };
        if !out.iter().any(same) {
            out.push(held);
        }
    }
    out
}

/// The title in a file name, without folder, extension and bracketed tags. All versions of a game share it.
fn title_part(name: &str) -> String {
    let file = name.rsplit('/').next().unwrap_or(name);
    let file = file.rsplit_once('.').filter(|(_, e)| (1..=4).contains(&e.len())).map_or(file, |(stem, _)| stem);
    file.split(['(', '[']).next().unwrap_or(file).trim().to_lowercase()
}

/// The title in the name of a file, as it is written there: "Terminator, The (1994).zip" is "The Terminator". Empty when the
/// name is not one of a collection, which has more in brackets.
pub fn title_of(name: &str) -> String {
    let file = name.rsplit('/').next().unwrap_or(name);
    let Some((title, _)) = file.split_once(['(', '[']) else { return String::new() };
    let title = title.trim();
    // "Smurfs, The", also ahead of a second title: "Space Adventure, The - Cobra".
    let (first, second) = title.split_once(" - ").map_or((title, None), |(first, second)| (first, Some(second)));
    let first = first.strip_suffix(", The").map_or(first.to_string(), |first| format!("The {first}"));
    second.map_or(first.clone(), |second| format!("{first}: {second}"))
}

/// Scores a dump by the tags that ROM collections put in names: "[!]" is a good dump, "[b]" a bad one.
fn dump_score(name: &str) -> i32 {
    let file = name.rsplit('/').next().unwrap_or(name);
    let marks = |open: char, close: char| {
        let mut out = Vec::new();
        for part in file.split(open).skip(1) {
            out.extend(part.split_once(close).map(|(mark, _)| mark));
        }
        out
    };
    let mut score = 0;
    let (mut bad, mut translated, mut other) = (false, false, false);
    for mark in marks('[', ']') {
        let after = mark.get(1..).unwrap_or("");
        match mark.chars().next().map(|c| c.to_ascii_lowercase()) {
            Some('!') if mark.len() == 1 => score += 100,
            Some('t') if after.starts_with(['+', '-']) => translated = true,
            Some('b' | 'h' | 't' | 'f' | 'p' | 'o') => bad = true,
            Some('a') if after.bytes().all(|b| b.is_ascii_digit()) => other = true,
            _ => {}
        }
    }
    score -= if bad || translated { 200 } else { 0 };
    score -= if other { 20 } else { 0 };
    let round = marks('(', ')');
    let unfinished = ["beta", "proto", "demo", "sample"];
    if round.iter().any(|m| unfinished.iter().any(|u| m.to_ascii_lowercase().starts_with(u))) {
        score -= 120;
    }
    score + match round.first().copied().unwrap_or("") {
        "U" | "UE" | "JU" | "JUE" | "W" | "UEB" | "4" | "F" => 30,
        r if r.contains("USA") || r.contains("World") => 30,
        r if r == "E" || r.contains("Europe") => 20,
        r if r == "J" || r.contains("Japan") => 10,
        _ => 0,
    }
}

/// The title without a leading "The", for sorting.
pub fn title_key(title: &str) -> &str {
    title.get(..4).filter(|t| t.eq_ignore_ascii_case("the ")).map_or(title, |_| title[4..].trim_start())
}

/// Compares titles: numbers by value, letters ignoring case.
pub fn natural(a: &str, b: &str) -> std::cmp::Ordering {
    let parts = |s: &str| {
        let mut out: Vec<(u64, String)> = Vec::new();
        let mut in_number = false;
        for c in s.chars() {
            if let Some(digit) = c.to_digit(10) {
                if !in_number {
                    out.push((0, String::new()));
                }
                let last = out.last_mut().unwrap();
                last.0 = last.0.saturating_mul(10).saturating_add(digit as u64);
                in_number = true;
            } else {
                if in_number || out.is_empty() {
                    out.push((u64::MAX, String::new()));
                }
                out.last_mut().unwrap().1.extend(c.to_lowercase());
                in_number = false;
            }
        }
        out
    };
    parts(a).cmp(&parts(b)).then_with(|| a.cmp(b))
}

const SMALL: [&str; 17] = ["a", "an", "and", "at", "by", "for", "from", "in", "of", "on", "or", "the", "to", "vs", "with", "&", ""];
const LETTERS: [&str; 28] = [
    "ATP", "BC", "DJ", "EA", "F1", "FIFA", "GP", "IMG", "MLB", "MLBPA", "MTV", "NBA", "NCAA", "NFL", "NHL", "PGA", "RBI", "TV", "TNT",
    "UFO", "UK", "US", "USA", "WCW", "WWF", "II", "III", "IV",
];

/// Converts a ROM header's title from capitals: "ECCO JUNIOR" becomes "Ecco Junior".
pub fn title_case(title: &str) -> String {
    if title.chars().any(char::is_lowercase) {
        return title.into();
    }
    let words: Vec<&str> = title.split(' ').collect();
    let roman = |w: &str| !w.is_empty() && w.chars().all(|c| "IVX".contains(c));
    let mut out = Vec::new();
    for (n, word) in words.iter().enumerate() {
        let small = word.to_lowercase();
        let after_break = n == 0 || words[n - 1].ends_with([':', '.', '-', '/']);
        let bare = word.trim_matches(|c: char| !c.is_alphanumeric());
        out.push(if LETTERS.contains(&bare) || roman(bare) {
            word.to_string()
        } else if SMALL.contains(&small.as_str()) && !after_break && n + 1 < words.len() {
            small
        } else {
            let mut capital = true;
            let written = word.chars().map(|c| {
                let shown = if capital { c.to_string() } else { c.to_lowercase().to_string() };
                capital = !(c.is_alphanumeric() || c == '\'' || c == '’');
                shown
            });
            written.collect()
        });
    }
    out.join(" ")
}

/// Result of `become_known`.
#[derive(Debug, Default, PartialEq)]
pub struct Moved {
    pub any: bool,
    /// Some of the saves are damaged or of a newer version, and stay where they are.
    pub unread: bool,
}

fn old_names_key(game: &str) -> String {
    format!("meta/old-names/{game}")
}

/// The ids under which a game's saves were kept before the program knew it (`become_known`).
pub fn old_names(store: &Store, game: &str) -> Vec<String> {
    let kept = store.get(&old_names_key(game)).ok().flatten();
    kept.map_or(Vec::new(), |kept| String::from_utf8_lossy(&kept.bytes).lines().map(str::to_string).collect())
}

/// Remember the name for removal. Report a second copy only on its first encounter.
fn note_old_name(store: &mut Store, old: &str, game: &str) -> bool {
    let mut names = old_names(store, game);
    if !names.iter().any(|name| name == old) {
        let another = names.iter().any(|name| name.starts_with("rom-"));
        names.push(old.into());
        let _ = store.set(&old_names_key(game), names.join("\n").as_bytes());
        return another;
    }
    false
}

/// Puts the saves under a game's old names aside when the player removes the game with its saves: they are no longer read,
/// synced or exported, and do not come back with the game.
pub fn put_old_names_by(store: &mut Store, game: &str) -> Result<(), Trouble> {
    for old in old_names(store, game).iter().filter(|old| old.starts_with("rom-")) {
        for kind in ["save", "companion"] {
            for key in store.keys(&format!("{kind}/{old}/"))? {
                store.put_by(&key)?;
            }
        }
    }
    Ok(())
}

/// A device that did not know the game yet may have played on under its checksum id. What it saved after the game's newest
/// save here is laid beside that game's saves, and waits for a free slot (`Saves::place_earlier`).
fn lay_beside(store: &mut Store, old: &str, game: &str, another: bool) -> Result<(Moved, bool), Trouble> {
    let (from, to) = (format!("save/{old}/"), format!("save/{game}/"));
    let mut separate = false;
    let mut newest = 0;
    for key in store.keys(&to)? {
        if let Ok(Some(kept)) = store.get(&key) {
            newest = newest.max(kept.time);
        }
    }
    for key in store.keys(&from)? {
        let name = &key[from.len()..];
        let own = proof::is_cartridge(&key) && !name.contains('/');
        if !(own || name.starts_with("exit") || name.starts_with("state")) {
            continue;
        }
        let Some(kept) = store.get(&key).ok().flatten() else { continue };
        let there = format!("{to}{name}");
        let place = store.place_of(&there, kept.bytes.len()).unwrap_or(there.clone());
        // The game's save is another edition's, of another size: this one has a place of its own, however old it is.
        if place != there && matches!(store.bring(&place, &kept.bytes, Some(kept.time)), Ok(Brought::Laid | Brought::Same)) {
            continue;
        }
        if kept.time > newest {
            // If there is no room, the originals are still there for the next start.
            let _ = store.bring(&beside(&place), &kept.bytes, Some(kept.time));
        } else if another && !separate && place == there && (own || crate::saves::Place::all().any(|p| p.name() == name)) {
            // An identical save is already available. Ignore unreadable destinations and preview pictures.
            separate = match store.get(&there) {
                Ok(Some(here)) => here.bytes != kept.bytes,
                Ok(None) => true,
                Err(_) => false,
            };
        }
    }
    Ok((Moved::default(), separate))
}

/// True if the game has a state in a slot that is not the one under the checksum id `old`: another copy made it.
pub fn has_other_states(store: &Store, old: &str, game: &str) -> bool {
    let folder = format!("save/{game}/");
    let bytes = |key: &str| store.get(key).ok().flatten().map(|kept| kept.bytes);
    // If the folder cannot be read, nobody knows.
    store.keys(&format!("{folder}state")).map_or(true, |keys| {
        keys.iter().filter(|key| key.ends_with(".bin")).any(|key| {
            let state = bytes(key);
            state.is_none() || state != bytes(&format!("save/{old}/{}", &key[folder.len()..]))
        })
    })
}

/// When a later version of the app recognises a ROM, copies the saves made under its checksum id to the game's id. The
/// originals stay. If the game already has other saves, these stay too (`lay_beside`). An interrupted copy is completed the
/// next time.
pub fn become_known(store: &mut Store, rom: &[u8], game: &str) -> Result<Moved, Trouble> {
    become_known_with_notice(store, rom, game).map(|(moved, _)| moved)
}

/// Also report when older saves of another copy stay under its original name.
pub fn become_known_with_notice(store: &mut Store, rom: &[u8], game: &str) -> Result<(Moved, bool), Trouble> {
    let old = rom::unknown_id(rom);
    let another = !store.keys(&format!("save/{old}/"))?.is_empty() && note_old_name(store, &old, game);
    let mut moves = Vec::new();
    let (mut unread, mut done) = (false, false);
    for kind in ["save", "companion"] {
        let (from, to) = (format!("{kind}/{old}/"), format!("{kind}/{game}/"));
        let mut there = store.keys(&to)?;
        for key in store.keys(&from)? {
            let kept = match store.get(&key) {
                Err(Trouble::Damaged | Trouble::Newer) => {
                    unread = true;
                    continue;
                }
                kept => kept?,
            };
            let Some(kept) = kept else { continue };
            let to = format!("{to}{}", &key[from.len()..]);
            if let Some(at) = there.iter().position(|k| *k == to) {
                there.remove(at);
                done = true;
                let same = match store.get(&to) {
                    Err(Trouble::Damaged | Trouble::Newer) => false,
                    here => here?.is_some_and(|here| here.bytes == kept.bytes),
                };
                if !same {
                    return lay_beside(store, &old, game, another);
                }
            } else {
                moves.push((to, kept));
            }
        }
        if !there.is_empty() {
            return lay_beside(store, &old, game, another);
        }
    }
    // In the order they were made, so that the newest also gets the highest number.
    moves.sort_by_key(|(_, kept)| (kept.number, kept.time));
    for (to, kept) in &moves {
        store.set_proved(to, &kept.bytes, None, Some(kept.time))?;
    }
    let any = !moves.is_empty();
    // Reported once: not again when everything readable has been copied already.
    Ok((Moved { any, unread: unread && (any || !done) }, false))
}
