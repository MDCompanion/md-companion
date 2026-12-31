// SPDX-License-Identifier: GPL-3.0-only
//! The player's games: all those in the program's own `roms` folder, and those the player added from the folders they
//! picked. Folders and files are read on background threads, and the results come back as `News`.

use crate::bios::{self, Looked, NoBios};
use crate::carrying::{self, Exported, Taken, Waiting};
use crate::find::{self, Found, Inserted, Stopped, Wanted};
use crate::games::{title, FACTS};
use crate::read_most;
use crate::tree::Tree;
use mdcd::disc::{Disc, Source, SECTOR};
use mdhost::{How, Shell};
use mdmenus::facts::{self, File};
use mdprogram::carry;
use mdprogram::discs;
use mdprogram::gamelist::{self, Entry};
use mdprogram::keeper::Keeper;
use mdprogram::library::{self, Library, RomFile, RomFolder, MOST_ROM};
use mdprogram::rom::{self, Console, Copy, PLAIN_NOTE};
use mdprogram::saves::{disc_copies, disc_copy, OTHER_BIOS};
use mdprogram::settings::Settings;
use mdprogram::shared_folder::{self, Reach, Running, Synced};
use mdprogram::store::Trouble;
use mdprogram::zipped::Zip;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fs::File as Opened;
use std::io::{self, Cursor, Seek, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::Sender;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

/// The prefix for paths in the picked folder. No file in the program's own folder can have such a name.
const PICKED: &str = "picked:";
const FOLDER_GONE: &str = "Can't read ROM folder. Select it again in Add games.";
const A_BIG_ZIP: &str = "a .zip over 32 MB can't be used for cartridge games. Unpack it. For Sega CD, keep the .cue and all its tracks together";
/// Files in a ZIP without a sheet that are looked at to tell whether it has a disc.
const MOST_IMAGES: usize = 32;
/// Names in one line about files that cannot be used.
const MOST_NAMED: usize = 3;
/// A WAV file without a sample.
const SILENCE: &[u8; 44] = b"RIFF\x24\0\0\0WAVEfmt \x10\0\0\0\x01\0\x02\0\x44\xac\0\0\x10\xb1\x02\0\x04\0\x10\0data\0\0\0\0";
/// The prefix for files on a device's second memory card.
const SECOND: &str = "Second card/";
/// The prefix shown for files in the program's own folder when another one is picked.
const OWN: &str = "MD Companion's own folder/";
const MOST_DEEP: usize = 8;
const MOST_FILES: usize = 50_000;
/// How often the list is updated while files are read.
const OFTEN: Duration = Duration::from_millis(700);
/// How long to wait for pending writes of the game before.
const PATIENCE: Duration = Duration::from_secs(10);
const LIST_UNREAD: &str = "Can't read the saved game list. Check storage and restart before adding games.";

pub enum News {
    /// The library may have changed. Holds the line under the list.
    Games(String),
    Files(Vec<File>),
    /// A scan requested by the folder picker has finished, including any error.
    FolderRead(u64),
    /// While files are added: how many are done, of how many, and the name of this one.
    Adding(Option<(usize, usize, String)>),
    /// The result of adding files, line by line, with false for a problem.
    Report(Vec<(String, bool)>),
    /// The answer to a request, with its ticket.
    Found(u32, Result<Found, String>),
    /// The other answer to a request, with its ticket: the disc needs a BIOS, and can be asked for again.
    NoBios(u32, NoBios, Again),
    /// A folder chosen for the BIOS was searched.
    BiosFolder(Checked),
    /// An export or import is done, and how it went.
    Carried(String, Option<Taken>),
    /// An import waits for the player's answer, because some saves here are newer. Holds the names of their games.
    Newer(Waiting, String),
    /// An export waits for the player's answer: it would be incomplete and replace a file. Holds its place and what is
    /// missing.
    Incomplete(String, String),
    /// The result of a sync with the saves folder.
    Synced(Result<Synced, String>),
    /// A line for the player.
    Said(String),
}

/// What to open once more.
pub enum Again {
    /// A copy in the list, by its path.
    Listed(String, library::Held),
    File(Wanted),
}

/// The answer to `Roms::look_for_bios`.
pub struct Checked {
    pub number: u32,
    pub place: String,
    /// The console of the disc that waits.
    pub console: Option<Console>,
    pub looked: Looked,
    /// The consoles whose BIOS is looked for in this folder from now on. None if the folder is of no use.
    pub sets: Vec<Console>,
}

/// The folders that the player chose for a BIOS.
#[derive(Default)]
struct BiosFolders {
    chosen: Vec<(Console, String)>,
    /// The places of the files found there.
    files: Vec<(Console, String)>,
}

#[derive(Default)]
struct Known {
    library: Library,
    /// Only a new scan can establish that all folders are readable again.
    scan_warning: String,
    /// Where the picked folder's files lie, by their paths, as far as they were listed.
    /// None when two files have the same path, as some providers of folders allow.
    places: HashMap<String, Option<String>>,
    /// All files last seen, by their paths in the library.
    files: Vec<RomFile>,
    /// The BIOS files found, by the console they belong to.
    bios: Vec<(Console, String)>,
    /// The names of the tracks in each sheet, with the sheet's size.
    /// shortcut: a sheet changed at the same size is read anew only by the next start of the app, or in a newly picked
    /// folder; compare the time of the file if that is ever noticed.
    sheets: HashMap<String, (u64, Vec<String>)>,
    /// The files that the player was told cannot be used.
    told: BTreeSet<String>,
    /// The copies of each game when the list was last made. The player's choice is an index into these, whatever the
    /// library has learnt since.
    listed: HashMap<String, Vec<(String, library::Held)>>,
}

/// The files that other apps hand over.
#[derive(Default)]
struct Opening {
    asked: Option<(u32, Wanted)>,
    /// Since when a thread reads one, and which thread that is.
    since: Option<Instant>,
    turn: u32,
}

/// How long one of these files may take before another thread reads the next.
const OPENING: Duration = Duration::from_secs(30);

impl Opening {
    fn next(&mut self, turn: u32) -> Option<(u32, Wanted)> {
        if self.turn != turn {
            return None;
        }
        self.since = self.asked.is_some().then(Instant::now);
        self.asked.take()
    }
}

pub struct Roms {
    /// One folder, or two where the device has a second card.
    own: Vec<PathBuf>,
    /// Where an export is prepared.
    prepared: PathBuf,
    shell: Arc<dyn Shell>,
    keeper: Arc<Keeper>,
    version: String,
    tell: Sender<News>,
    picked: Mutex<Vec<String>>,
    held: Mutex<Known>,
    bios: Mutex<BiosFolders>,
    /// Held by the one thread that changes the library.
    scanning: Mutex<()>,
    opening: Mutex<Opening>,
    /// The ticket of the last file asked for.
    newest: AtomicU32,
    stop: AtomicBool,
    /// The saves folder, and whether it was chosen since the last sync.
    shared: Mutex<(Option<String>, bool)>,
    /// Held by the one thread that syncs the saves folder or imports saves.
    syncing: Mutex<()>,
    /// Games that wait to start until their own saves are synced. A sync of all saves makes way for them.
    waiting: AtomicU32,
    /// The time played for the sync of all saves that is to be done: asked for, or one that made way.
    owed: Mutex<Option<Option<String>>>,
    playing: Running,
}

/// A disc, and what is known of it.
struct OnDisc {
    copy: Result<Copy, String>,
    inserted: Inserted,
    /// What the player must know of its file, though the disc can be played.
    note: Option<String>,
    /// Work for another thread: gets a packed disc ready to be read quickly at every place.
    unpacking: Vec<Box<dyn FnOnce() + Send>>,
}

/// A file of the picked folder as the library names it.
pub fn in_picked(path: &str) -> String {
    format!("{PICKED}{path}")
}

// Relative file names never start with a slash. Leave the original tree's
// paths intact, including ones imported from earlier versions.
fn slot(path: &str) -> Option<(usize, &str)> {
    if let Some(rest) = path.strip_prefix('/') {
        let (index, relative) = rest.split_once('/')?;
        return Some((index.parse().ok()?, relative));
    }
    Some((0, path))
}

fn label(index: usize, root: &str) -> String {
    let name = place_name(root);
    format!("{}. {}/", index + 1, name.rsplit('/').next().unwrap_or(&name))
}

// A document reached through a parent and through its own folder has two
// tree URIs but one provider and document ID. Keep the grant in the open URI.
fn document(place: &str) -> String {
    if let Some((provider, tree)) = place.split_once("/tree/") {
        if let Some((_, id)) = tree.split_once("/document/") {
            return format!("{provider}/document/{id}");
        }
    }
    place.to_string()
}

/// The folder of a file in the library, with what ends it, so that a name can follow.
fn folder_of(path: &str) -> &str {
    let least = if path.starts_with(PICKED) { PICKED.len() } else { 0 };
    &path[..path.rfind('/').map_or(least, |at| at + 1)]
}

/// The files that a CUE sheet names, by the same reader that opens a disc.
fn named_in(sheet: &str) -> Vec<String> {
    let mut names = Vec::new();
    // Without the files it is no disc, but each name has come by. The sound file passes for every kind of track.
    let _ = Disc::from_cue(sheet, |name| {
        names.push(name.to_string());
        Ok(Box::new(Cursor::new(SILENCE)) as Box<dyn Source>)
    });
    names
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

impl Roms {
    pub fn new(own: Vec<PathBuf>, prepared: PathBuf, picked: Option<String>, shell: Arc<dyn Shell>, keeper: Arc<Keeper>, version: String, tell: Sender<News>) -> Arc<Roms> {
        // Made at once, so that the player finds the place for them.
        let _ = std::fs::create_dir_all(&own[0]);
        let library = Library::load(&keeper.store());
        Arc::new(Roms {
            own,
            prepared,
            shell,
            keeper,
            version,
            tell,
            picked: Mutex::new(picked.into_iter().collect()),
            held: Mutex::new(Known { library, ..Default::default() }),
            bios: Mutex::default(),
            scanning: Mutex::new(()),
            opening: Mutex::default(),
            newest: AtomicU32::new(0),
            stop: AtomicBool::new(false),
            shared: Mutex::default(),
            syncing: Mutex::default(),
            waiting: AtomicU32::new(0),
            owed: Mutex::default(),
            playing: Running::default(),
        })
    }

    fn tell(&self, news: News) {
        let _ = self.tell.send(news);
        self.shell.wake();
    }

    /// Runs `work` on a background thread that gives way to the one that draws, and then the sync that is owed.
    fn in_background(self: &Arc<Self>, work: impl FnOnce(&Roms) + Send + 'static) {
        let me = self.clone();
        std::thread::spawn(move || {
            me.shell.give_way();
            work(&me);
            me.sync_the_rest();
        });
    }

    pub fn reset_pick(&self) {
        lock(&self.picked).clear();
    }

    /// A lost setting must not let a new folder take over old paths.
    pub fn slot_free(&self, index: usize) -> bool {
        let held = lock(&self.held);
        let mut slots = held.library.paths().filter_map(|path| slot(path.strip_prefix(PICKED)?));
        !held.library.locked() && !slots.any(|(i, _)| i == index)
    }

    pub fn pick(&self, place: String) {
        let mut roots = lock(&self.picked);
        if !roots.contains(&place) {
            roots.push(place);
        }
        drop(roots);
        let mut held = lock(&self.held);
        held.places.clear();
        held.sheets.clear();
        held.told.clear();
    }

    /// Every file of the program's own folders that may hold a game or cannot be used.
    fn list_own(&self) -> io::Result<Vec<RomFile>> {
        let mut own = library::Folder(self.own[0].clone()).list()?;
        // The second card may be out.
        let second = self.own.get(1).and_then(|folder| library::Folder(folder.clone()).list().ok()).unwrap_or_default();
        own.extend(second.into_iter().map(|file| RomFile { path: format!("{SECOND}{}", file.path), ..file }));
        Ok(own)
    }

    /// Every file of the picked folder that may hold a game or cannot be used, and the folders in it that could not be read.
    fn list_picked(&self) -> io::Result<(Vec<RomFile>, Vec<String>)> {
        let roots = lock(&self.picked).clone();
        let (mut files, mut places, mut unread) = (Vec::new(), HashMap::new(), Vec::new());
        let mut folders: Vec<_> = roots
            .into_iter()
            .enumerate()
            .rev()
            .map(|(i, root)| {
                let prefix = if i == 0 { String::new() } else { format!("/{i}/") };
                (root, prefix, 0)
            })
            .collect();
        let mut seen = 0;
        while let Some((place, prefix, deep)) = folders.pop() {
            if files.len() >= MOST_FILES {
                unread.push(in_picked(&prefix));
                break;
            }
            let entries = match self.shell.list(&place) {
                // One folder that cannot be read does not hide the others.
                Err(_) => {
                    unread.push(in_picked(&prefix));
                    continue;
                }
                Ok(entries) => entries,
            };
            for entry in entries {
                if entry.name.is_empty() || entry.name.contains('/') {
                    continue;
                }
                let path = format!("{prefix}{}", entry.name);
                let size = entry.size.unwrap_or(1);
                if entry.folder {
                    if deep < MOST_DEEP && seen < library::MOST_FOLDERS {
                        seen += 1;
                        folders.push((entry.place, format!("{path}/"), deep + 1));
                    }
                    continue;
                }
                let game = files.len() < MOST_FILES && (library::may_hold_game(&path, size) || library::unusable(&path, size).is_some());
                if game {
                    files.push(RomFile { path: in_picked(&path), size });
                }
                // Of the others too: a disc has files beside its sheet.
                if game || places.len() < MOST_FILES {
                    places.entry(path).and_modify(|place| *place = None).or_insert(Some(entry.place));
                }
            }
        }
        // Prefer the already imported path when a nested root is chosen.
        // Retain every open URI for CUE tracks relative to their own sheet.
        let known: BTreeSet<_> = lock(&self.held).library.paths().map(String::from).collect();
        files.sort_by_key(|file| !known.contains(file.path.as_str()));
        let mut seen = BTreeSet::new();
        files.retain(|file| {
            let place = places.get(&file.path[PICKED.len()..]).and_then(Option::as_deref);
            place.is_none_or(|place| seen.insert(document(place)))
        });
        lock(&self.held).places = places;
        Ok((files, unread))
    }

    /// Those of the files that a sheet among them names as its tracks. A sheet is opened only if a file near it can be one,
    /// and once.
    fn tracks(&self, files: &[RomFile]) -> BTreeSet<String> {
        let mut tracks = BTreeSet::new();
        let sheets: Vec<&RomFile> = files.iter().filter(|file| library::is_sheet(&file.path)).collect();
        if sheets.is_empty() {
            return tracks;
        }
        let mut near: HashMap<(&str, String), Vec<&str>> = HashMap::new();
        for file in files.iter().filter(|file| library::ends(&file.path, &[".bin", ".iso"])) {
            let (folder, name) = file.path.split_at(folder_of(&file.path).len());
            near.entry((folder, name.to_lowercase())).or_default().push(name);
        }
        for sheet in sheets {
            let folder = folder_of(&sheet.path);
            if !near.keys().any(|(at, _)| at.starts_with(folder)) {
                continue;
            }
            for name in self.named_by(sheet) {
                let path = format!("{folder}{name}");
                let (folder, name) = path.split_at(folder_of(&path).len());
                let alike = near.get(&(folder, name.to_lowercase())).into_iter().flatten().copied();
                if let Ok(track) = library::the_one(alike, |name| name, name) {
                    tracks.insert(format!("{folder}{track}"));
                }
            }
        }
        tracks
    }

    fn named_by(&self, sheet: &RomFile) -> Vec<String> {
        let known = lock(&self.held).sheets.get(&sheet.path).filter(|(size, _)| *size == sheet.size).map(|(_, names)| names.clone());
        if let Some(names) = known {
            return names;
        }
        let Ok(text) = self.file(&sheet.path).and_then(|file| read_most(file, library::MOST_SHEET)) else { return Vec::new() };
        let names = named_in(&String::from_utf8_lossy(&text));
        lock(&self.held).sheets.insert(sheet.path.clone(), (sheet.size, names.clone()));
        names
    }

    /// What to say of files that cannot be used: nothing unless one of them is new.
    fn unusable(&self, files: &[RomFile]) -> Vec<(String, bool)> {
        let mut whys: BTreeMap<&str, Vec<&str>> = BTreeMap::new();
        for file in files {
            if let Some(why) = library::unusable(&file.path, file.size) {
                whys.entry(why).or_default().push(file_name(&file.path));
            }
        }
        let mut held = lock(&self.held);
        let before = held.told.len();
        held.told.extend(files.iter().map(|file| file.path.clone()));
        if held.told.len() == before {
            return Vec::new();
        }
        let line = |(why, names): (&str, Vec<&str>)| {
            let first = names[..names.len().min(MOST_NAMED)].join(", ");
            let more = if names.len() > MOST_NAMED { format!(" and {} more", names.len() - MOST_NAMED) } else { String::new() };
            (format!("{first}{more}: {why}"), false)
        };
        whys.into_iter().map(line).collect()
    }

    fn read(&self, path: &str) -> io::Result<Vec<u8>> {
        read_most(self.file(path)?, MOST_ROM)
    }

    fn file(&self, path: &str) -> io::Result<Opened> {
        let Some(path) = path.strip_prefix(PICKED) else {
            let second = path.strip_prefix(SECOND).and_then(|path| Some((self.own.get(1)?, path)));
            let (folder, path) = second.unwrap_or((&self.own[0], path));
            return library::Folder(folder.clone()).open(path);
        };
        let known = lock(&self.held).places.get(path).cloned();
        let place = match known {
            Some(place) => place.ok_or_else(|| library::twice(path))?,
            None => self.walk(path)?,
        };
        self.shell.open(&place, How::Read)
    }

    /// Finds a file that was not listed yet, from the picked folder down.
    fn walk(&self, path: &str) -> io::Result<String> {
        let (index, path) = slot(path).ok_or(io::ErrorKind::InvalidInput)?;
        let mut place = lock(&self.picked).get(index).cloned().ok_or(io::ErrorKind::NotFound)?;
        for name in path.split('/') {
            let entries = self.shell.list(&place)?;
            place = library::the_one(entries, |e| &e.name, name)?.place;
        }
        Ok(place)
    }

    /// The files as the page that adds games shows them, those of the picked folder first.
    fn shown_files(&self) -> Vec<File> {
        let roots = lock(&self.picked).clone();
        let held = lock(&self.held);
        let known: BTreeSet<&str> = held.library.paths().collect();
        let labels: Vec<_> = roots.iter().enumerate().map(|(i, root)| label(i, root)).collect();
        let shown = |file: &RomFile| {
            let path = match file.path.strip_prefix(PICKED) {
                Some(path) if roots.len() > 1 => {
                    let (index, relative) = slot(path).unwrap_or((0, path));
                    format!("{}{relative}", labels[index])
                }
                Some(path) => path.to_string(),
                None if !roots.is_empty() => format!("{OWN}{}", file.path),
                None => file.path.clone(),
            };
            File { likely: likely(&path), fresh: !known.contains(file.path.as_str()), path, size: file.size }
        };
        let mut files: Vec<File> = held.files.iter().map(shown).collect();
        files.sort_by_key(|file| file.path.starts_with(OWN));
        files
    }

    /// The path in the library of a file, from its path as `shown_files` gives it.
    fn path_of(&self, shown: &str) -> String {
        let roots = lock(&self.picked);
        if roots.is_empty() {
            return shown.into();
        }
        if let Some(own) = shown.strip_prefix(OWN) {
            return own.into();
        }
        if roots.len() > 1 {
            for (i, root) in roots.iter().enumerate() {
                if let Some(path) = shown.strip_prefix(&label(i, root)) {
                    return if i == 0 { in_picked(path) } else { in_picked(&format!("/{i}/{path}")) };
                }
            }
        }
        in_picked(shown)
    }

    /// Lists the folders again, and reads the files that are new in the program's own one.
    pub fn scan(self: &Arc<Self>, pick: Option<u64>) {
        self.in_background(move |me| {
            let _one = lock(&me.scanning);
            let line = me.scan_now();
            me.tell(News::Files(me.shown_files()));
            if let Some(pick) = pick {
                // Queue the result before its completion and wake the screen once for both.
                let _ = me.tell.send(News::Games(line));
                me.tell(News::FolderRead(pick));
            } else {
                me.tell(News::Games(line));
            }
        });
    }

    fn scan_now(&self) -> String {
        let line = self.scan_folders();
        lock(&self.held).scan_warning.clone_from(&line);
        line
    }

    fn scan_folders(&self) -> String {
        if lock(&self.held).library.locked() {
            self.tell(News::Report(vec![(LIST_UNREAD.into(), false)]));
            return LIST_UNREAD.into();
        }
        let own = match self.list_own() {
            Ok(files) => files,
            Err(e) => return format!("The folder {} could not be read: {e}", self.own[0].display()),
        };
        let Ok((picked, unread)) = self.list_picked() else {
            // Its games stay in the list: a card may only be out for now.
            return FOLDER_GONE.into();
        };
        let mut listing = own;
        listing.extend(picked);
        let tracks = self.tracks(&listing);
        let (discs, mut listing): (Vec<_>, Vec<_>) = listing.into_iter().partition(|file| library::unusable(&file.path, file.size).is_some());
        let discs: Vec<_> = discs.into_iter().filter(|file| !tracks.contains(&file.path)).collect();
        let mut report = self.unusable(&discs);
        let mut held = lock(&self.held);
        // A game that is in the list stays, whatever a sheet says.
        listing.retain(|file| !tracks.contains(&file.path) || held.library.holds(&file.path));
        let known: BTreeSet<String> = held.library.paths().map(String::from).collect();
        listing.sort_by(|a, b| a.path.cmp(&b.path));
        held.files.clone_from(&listing);
        // Of the picked folder only what the player added.
        listing.retain(|file| !file.path.starts_with(PICKED) || known.contains(&file.path));
        // A build with the 32X and one without may share a version name, but not what they make of a file.
        let version = if cfg!(feature = "mars") { self.version.clone() } else { format!("{} no-32x", self.version) };
        let mut unavailable = false;
        let mut gone = false;
        for path in &known {
            if listing.binary_search_by(|f| f.path.cmp(path)).is_err() {
                if path.starts_with(PICKED) {
                    unavailable |= held.library.holds(path);
                } else {
                    gone = true;
                }
            }
        }
        let new = held.library.refresh_keeping(&listing, &version, |path| path.starts_with(PICKED));
        drop(held);
        let mut reported = Instant::now();
        for (n, file) in new.iter().enumerate() {
            // One that cannot be read now is looked at again the next time.
            match self.look(file) {
                Ok(Some(note)) => report.push((format!("{}: {note}", file_name(&file.path)), false)),
                Err(_) if file.path.starts_with(PICKED) => unavailable = true,
                _ => {}
            }
            if reported.elapsed() > OFTEN {
                reported = Instant::now();
                self.tell(News::Games(format!("Reading games: {} of {}", n + 1, new.len())));
            }
        }
        if gone || !new.is_empty() {
            self.keep();
        }
        let line = if !unread.is_empty() {
            FOLDER_GONE
        } else if unavailable {
            "Some game files are unavailable. Reconnect the card or reselect their folder in Add games."
        } else {
            ""
        };
        if !line.is_empty() {
            report.push((line.into(), false));
        }
        if !report.is_empty() {
            self.tell(News::Report(report));
        }
        line.into()
    }

    fn keep(&self) {
        let held = lock(&self.held);
        if !held.library.locked() {
            self.keeper.keep(library::FILE, held.library.to_write(), None);
        }
    }

    /// Reads the files the player ticked, and puts their games in the list.
    pub fn add(self: &Arc<Self>, shown: Vec<String>) {
        self.stop.store(false, Ordering::Relaxed);
        self.in_background(move |me| {
            let _one = lock(&me.scanning);
            if lock(&me.held).library.locked() {
                me.tell(News::Report(vec![(LIST_UNREAD.into(), false)]));
                me.tell(News::Adding(None));
                return;
            }
            // Compare visible copies, independent of which location sorts first.
            let visible = || {
                let games = lock(&me.held).library.games();
                games.into_iter().filter(|game| !game.left_out).flat_map(|game| game.copies)
                    .map(|(_, copy)| (copy.game, copy.mark)).collect::<BTreeSet<_>>()
            };
            let before = visible();
            let mut report = Vec::new();
            for (n, file) in shown.iter().enumerate() {
                if me.stop.load(Ordering::Relaxed) {
                    break;
                }
                me.tell(News::Adding(Some((n, shown.len(), file.clone()))));
                match me.add_one(&me.path_of(file)) {
                    Ok(note) => report.extend(note.map(|note| (format!("{file}: {note}"), false))),
                    Err(why) => report.push(match me.refused_bios(&me.path_of(file)) {
                        Some(true) => (format!("{file}: a Sega CD BIOS: it is used by itself when a disc needs it"), true),
                        Some(false) => (format!("{file}: {}", rom::A_BAD_BIOS), false),
                        None => (format!("{file}: {why}"), false),
                    }),
                }
            }
            // Keeper retries failed writes. Its queued copy is visible to get()
            // even before a write succeeds, so compare against the store itself.
            let list = lock(&me.held).library.to_write();
            me.keeper.keep(library::FILE, list.clone(), None);
            let saved = me.keeper.flush(PATIENCE)
                && matches!(me.keeper.store().get(library::FILE), Ok(Some(file)) if file.bytes == list);
            let games = visible().difference(&before).map(|(id, _)| id).collect::<BTreeSet<_>>().len();
            let words = match games {
                _ if !saved => "Can't confirm the game list was saved. Check storage before closing the app.".into(),
                0 => "No games added.".into(),
                1 => "1 game added.".into(),
                n => format!("{n} games added."),
            };
            report.insert(0, (words, saved && games > 0));
            let warning = lock(&me.held).scan_warning.clone();
            if !warning.is_empty() {
                report.push((warning.clone(), false));
            }
            me.tell(News::Report(report));
            me.tell(News::Adding(None));
            me.tell(News::Files(me.shown_files()));
            me.tell(News::Games(warning));
        });
    }

    /// Finds out what a file holds, and tells the library. Returns what the player must know though there is a game.
    fn look(&self, file: &RomFile) -> io::Result<Option<String>> {
        let preserve = file.path.starts_with(PICKED) && lock(&self.held).library.holds(&file.path);
        if !library::is_sheet(&file.path) && file.size <= MOST_ROM {
            let bytes = self.read(&file.path)?;
            let mut held = lock(&self.held);
            let maybe_disc = library::may_hold_disc(&file.path, file.size);
            if preserve {
                match held.library.recheck(file, &bytes, &FACTS) {
                    Ok(()) => return Ok(None),
                    Err(reason) if !maybe_disc => return Err(io::Error::new(io::ErrorKind::InvalidData, reason)),
                    Err(_) => {}
                }
            } else {
                held.library.look(file, &bytes, &FACTS);
                if held.library.holds(&file.path) || !maybe_disc {
                    return Ok(None);
                }
            }
        }
        let opened = self.file(&file.path);
        let there = opened.is_ok();
        let mut note = None;
        let found = match opened.and_then(|opened| self.disc(&file.path, opened)) {
            Ok(Some(found)) => {
                note = found.note;
                found.copy.map(|copy| discs::held(copy, found.inserted.mark))
            }
            // What the library found is all there is to say, if it had a look.
            Ok(None) if file.size <= MOST_ROM && !preserve => return Ok(None),
            // Over the limit no ZIP is searched for cartridges.
            Ok(None) if file.path.to_ascii_lowercase().ends_with(".zip") => Err(A_BIG_ZIP.into()),
            Ok(None) => Err("no Sega CD game inside".into()),
            // A track is not beside its sheet. It may come back while the sheet stays as it is, which a ZIP does not.
            Err(e) if there && library::is_sheet(&file.path) && e.kind() == io::ErrorKind::NotFound => {
                lock(&self.held).library.look_again(&file.path);
                return Err(e);
            }
            // That stays so until the file changes.
            Err(e) if [io::ErrorKind::InvalidData, io::ErrorKind::NotFound, io::ErrorKind::Unsupported].contains(&e.kind()) => {
                Err(format!("the disc could not be read: {e}"))
            }
            Err(e) => return Err(e),
        };
        if preserve {
            if let Err(why) = &found {
                return Err(io::Error::new(io::ErrorKind::InvalidData, why.clone()));
            }
        }
        lock(&self.held).library.look_at_disc(file, found);
        Ok(note)
    }

    /// The disc in a file: a CUE sheet, or a ZIP with one inside. None when a ZIP has none. The error is `NotFound` when a
    /// track is missing.
    fn disc(&self, path: &str, file: Opened) -> io::Result<Option<OnDisc>> {
        let mut unpacking: Vec<Box<dyn FnOnce() + Send>> = Vec::new();
        let mut note = None;
        let named = |name: &str, e: io::Error, missing: &str| {
            let why = if e.kind() == io::ErrorKind::NotFound { format!("\"{name}\" is missing{missing}") } else { format!("{name}: {e}") };
            io::Error::new(e.kind(), why)
        };
        let mut disc = if library::is_sheet(path) {
            let sheet = read_most(file, library::MOST_SHEET)?;
            Disc::from_cue(&String::from_utf8_lossy(&sheet), |name| {
                let file = self.file(&format!("{}{name}", folder_of(path)));
                Ok(Box::new(file.map_err(|e| named(name, e, ". Put it beside the .cue under this name"))?) as Box<dyn Source>)
            })?
        } else {
            let zip = Zip::open(file)?;
            let sheets: Vec<&str> = zip.entries().map(|e| e.name.as_str()).filter(|name| library::is_sheet(name)).collect();
            let Some(sheet) = sheets.iter().copied().min() else {
                let image = |name: &str| {
                    let mut disc = Disc::from_image(Box::new(zip.file(name)?))?;
                    let mut sector = [0; SECTOR];
                    disc.read(disc.tracks()[0].start, &mut sector)?;
                    Ok::<_, io::Error>(sector[16..].starts_with(b"SEGADISCSYSTEM"))
                };
                let mut names = zip.entries().map(|e| e.name.as_str()).filter(|name| library::ends(name, &[".bin", ".iso"])).take(MOST_IMAGES);
                if names.any(|name| image(name).unwrap_or(false)) {
                    return Err(io::Error::new(io::ErrorKind::InvalidData, "the .cue is missing. Put it into the ZIP beside the tracks"));
                }
                return Ok(None);
            };
            if sheets.len() > 1 {
                note = Some(format!("{} .cue files inside, and only \"{sheet}\" is used. One ZIP holds one disc: put each in its own", sheets.len()));
            }
            let text = read_most(zip.file(sheet)?, library::MOST_SHEET)?;
            Disc::from_cue(&String::from_utf8_lossy(&text), |name| {
                let file = zip.file(&format!("{}{name}", folder_of(sheet))).map_err(|e| named(name, e, " from the ZIP"))?;
                unpacking.push(Box::new(file.prepare()));
                Ok(Box::new(file) as Box<dyn Source>)
            })?
        };
        let (mut head, mut sector) = (Vec::new(), [0; SECTOR]);
        while head.len() < discs::HEAD {
            disc.read(disc.tracks()[0].start + (head.len() / 2048) as i32, &mut sector)?;
            head.extend(&sector[16..16 + 2048]);
        }
        let mark = discs::mark(&head, disc.tracks().iter().map(|track| track.start));
        let mut copy = discs::classify(&head, file_name(path));
        if let Ok(copy) = &mut copy {
            crate::games::recognise_disc(copy, &mark);
        }
        Ok(Some(OnDisc { copy, inserted: Inserted { disc, mark }, note, unpacking }))
    }

    /// The best BIOS for this console among all files, also those the player did not add, and only then in the folders
    /// chosen for one. The error says whether the ROM folder cannot be read, and what was found instead.
    fn bios(&self, console: Console) -> Result<Vec<u8>, (bool, Looked)> {
        let open = |path: &str| self.file(path);
        let known = lock(&self.held).bios.iter().find(|(of, _)| *of == console).map(|(_, path)| path.clone());
        if let Some(rom) = known.and_then(|path| bios::read(&open, &path, console)) {
            return Ok(rom);
        }
        let files = self.bios_files();
        let mut looked = bios::search(&files, &open, Some(console));
        if let Some(good) = looked.take(console) {
            let mut held = lock(&self.held);
            held.bios.retain(|(of, _)| *of != console);
            held.bios.push((console, good.path));
            return Ok(good.rom);
        }
        match self.bios_in_folders(console) {
            Ok(rom) => return Ok(rom),
            Err(other) => looked.join(other),
        }
        looked.pack(bios::in_archives(&files, &open));
        let roots = lock(&self.picked).clone();
        Err((roots.iter().any(|root| self.shell.list(root).is_err()), looked))
    }

    /// The files of the ROM folder among which a BIOS is looked for, by their paths.
    fn bios_files(&self) -> Vec<RomFile> {
        let mut files = lock(&self.held).files.clone();
        if files.is_empty() {
            // Another app opened the disc, and the folders were not looked at yet.
            files = self.list_own().unwrap_or_default();
            files.extend(self.list_picked().unwrap_or_default().0);
            files.retain(|file| library::may_hold_game(&file.path, file.size));
            files.sort_by(|a, b| a.path.cmp(&b.path));
        }
        files
    }

    /// Gives a disc the BIOS that its latest state was made with, wherever that lies, or else the one of the state before.
    /// Without any of them it keeps the one it has. Returns what the player must know.
    fn go_on_with_bios(&self, found: &mut Found) -> Option<News> {
        let disc = &found.disc.as_ref()?.mark;
        let copies = disc_copies(&self.keeper, &found.copy.id, disc);
        let rank = |rom: &[u8]| {
            let made = disc_copy(disc, rom);
            copies.iter().position(|copy| *copy == made)
        };
        // Nearly always the first one, and then nothing is searched.
        if copies.is_empty() || rank(&found.rom) == Some(0) {
            return None;
        }
        let console = found.copy.console.unwrap_or(Console::Overseas);
        let mut best = bios::ranked(&self.bios_files(), &|path| self.file(path), console, &rank);
        for folder in self.chosen_for(console) {
            if matches!(best, Some((0, _))) {
                break;
            }
            let other = bios::ranked_in_folder(&*self.shell, &folder, console, &rank);
            best = best.into_iter().chain(other).min_by_key(|(at, _)| *at);
        }
        let newest = matches!(best, Some((0, _)));
        if let Some((_, rom)) = best {
            found.rom = Arc::new(rom);
        }
        (!newest).then(|| News::Said(OTHER_BIOS.into()))
    }

    /// The folders chosen for a BIOS, each once: the one for this console first.
    fn chosen_for(&self, console: Console) -> Vec<String> {
        let mut chosen = lock(&self.bios).chosen.clone();
        chosen.sort_by_key(|(of, _)| *of != console);
        let mut folders = Vec::new();
        for (_, folder) in chosen {
            if !folders.contains(&folder) {
                folders.push(folder);
            }
        }
        folders
    }

    /// The BIOS for this console in the folders chosen for one: in its own first, then in the others.
    fn bios_in_folders(&self, console: Console) -> Result<Vec<u8>, Looked> {
        let open = |place: &str| self.shell.open(place, How::Read);
        let known = lock(&self.bios).files.iter().find(|(of, _)| *of == console).map(|(_, place)| place.clone());
        if let Some(rom) = known.and_then(|place| bios::read(&open, &place, console)) {
            return Ok(rom);
        }
        let mut all = Looked::default();
        for folder in self.chosen_for(console) {
            let mut looked = bios::in_folder(&*self.shell, &folder, Some(console));
            if let Some(good) = looked.take(console) {
                let mut kept = lock(&self.bios);
                // The player may have chosen another one meanwhile.
                if kept.chosen.iter().any(|(_, chosen)| *chosen == folder) {
                    kept.files.retain(|(of, _)| *of != console);
                    kept.files.push((console, good.path));
                }
                return Ok(good.rom);
            }
            all.join(looked);
        }
        Err(all)
    }

    /// Sets the folders chosen for a BIOS, each with its console.
    pub fn set_bios_folders(&self, chosen: Vec<(Console, String)>) {
        *lock(&self.bios) = BiosFolders { chosen, files: Vec::new() };
    }

    /// Searches a folder the player has just chosen. `console`: a disc of it waits, and only its BIOS will do.
    pub fn look_for_bios(self: &Arc<Self>, number: u32, place: String, console: Option<Console>) {
        self.in_background(move |me| {
            let looked = bios::in_folder(&*me.shell, &place, None);
            let mut sets = looked.consoles();
            if let Some(needed) = console {
                let fits = looked.has(needed);
                // The folder of another console stays while it is of use.
                sets.retain(|of| fits && (*of == needed || me.bios_in_folders(*of).is_err()));
            }
            me.tell(News::BiosFolder(Checked { number, place, console, looked, sets }));
        });
    }

    /// For a file that was not taken: whether it is a Sega CD BIOS that can be used. None if it is no BIOS.
    fn refused_bios(&self, path: &str) -> Option<bool> {
        let rom = self.file(path).and_then(|file| read_most(file, discs::BIOS_SIZE as u64)).ok()?;
        discs::is_bios(&rom).then(|| discs::bios(&rom).is_some())
    }

    /// Import one file and return any note to show the player.
    fn add_one(&self, path: &str) -> Result<Option<String>, String> {
        let failed = |e: io::Error| format!("could not be read: {e}");
        let size = lock(&self.held).files.iter().find(|f| f.path == path).map(|f| f.size);
        let size = size.map_or_else(|| Ok(self.file(path)?.metadata()?.len()), Ok).map_err(failed)?;
        let note = self.look(&RomFile { path: path.into(), size }).map_err(failed)?;
        let mut held = lock(&self.held);
        let refused = held.library.refused().find(|(file, _)| *file == path).map(|(_, why)| why.to_string());
        if let Some(why) = refused {
            return Err(why);
        }
        let games = held.library.games_of(path);
        // A game that was taken out of the list comes back, with its saves, those in the shared folder too.
        for game in &games {
            self.returned(game);
            held.library.leave_out(game, false);
        }
        Ok(note)
    }

    pub fn stop_adding(&self) {
        self.stop.store(true, Ordering::Relaxed);
    }

    /// Takes a game out of the list. Its files stay in any case, its saves unless the player said otherwise.
    pub fn remove(self: &Arc<Self>, game: String, saves_too: bool) {
        lock(&self.held).library.leave_out(&game, true);
        self.in_background(move |me| {
            let _one = lock(&me.scanning);
            me.keep();
            let failed = saves_too && me.remove_saves(&game).is_err();
            let line = if failed { "Some saves couldn't be removed.".into() } else { lock(&me.held).scan_warning.clone() };
            me.tell(News::Games(line));
        });
    }

    fn returned(&self, game: &str) {
        // If this fails, the record cannot be read, and the sync that follows says so.
        let _ = shared_folder::returned(&self.keeper, game);
    }

    fn remove_saves(&self, game: &str) -> Result<(), Trouble> {
        // A sync that runs now could take them again.
        let _one = lock(&self.syncing);
        let old = library::old_names(&self.keeper.store(), game);
        for name in old.iter().map(String::as_str).chain([game]) {
            shared_folder::removed(&self.keeper, name)?;
        }
        let mut store = self.keeper.store();
        library::put_old_names_by(&mut store, game)?;
        for part in ["save", "companion"] {
            for key in store.keys(&format!("{part}/{game}/"))? {
                store.delete(&key)?;
            }
        }
        Ok(())
    }

    /// The games as the list shows them.
    pub fn list(&self, settings: &Settings) -> facts::List {
        let played = settings.time_played();
        let mut held = lock(&self.held);
        let games = held.library.games();
        held.listed = games.iter().map(|game| (game.id.clone(), game.copies.clone())).collect();
        drop(held);
        let mut list = facts::List::default();
        for game in games.iter().filter(|game| !game.left_out) {
            let (path, best) = &game.copies[0];
            let known = FACTS.iter().find(|f| f.game.id == game.id);
            // For a game without a module this note says nothing.
            let idle = best.plain && best.note == PLAIN_NOTE && !likely(&game.title) && !likely(path);
            // With what was played before the program knew the game.
            let ids: BTreeSet<&str> = game.copies.iter().map(|(_, copy)| copy.unknown.as_str()).chain([game.id.as_str()]).collect();
            list.games.push(Entry {
                id: game.id.clone(),
                disc: game.copies.iter().any(|(_, copy)| copy.disc),
                title: game.title.clone(),
                tag: known.map_or(String::new(), |f| gamelist::tag(&f.features(best.extras, &best.version))),
                note: if idle { String::new() } else { best.note.clone() },
                level: known.filter(|_| best.extras).map_or("", |f| f.level()).into(),
                time: gamelist::time_text(ids.iter().filter_map(|id| played.get(*id)).sum()),
                left_out: false,
                was: game.copies.iter().map(|(_, copy)| copy.unknown.clone()).collect(),
            });
            if game.copies.len() > 1 {
                let words = |(path, copy): &(String, library::Held)| {
                    let file = file_name(path);
                    if copy.version.is_empty() { file.into() } else { format!("{}: {file}", copy.version) }
                };
                list.copies.push((game.id.clone(), game.copies.iter().map(words).collect()));
            }
        }
        list
    }

    /// Opens the copy with this index in the list as last shown, and never another one in its place. The answer carries
    /// `ticket`.
    pub fn open(self: &Arc<Self>, ticket: u32, game: &str, copy: usize) {
        let chosen = lock(&self.held).listed.get(game).and_then(|copies| copies.get(copy)).cloned();
        match chosen {
            Some((path, held)) => self.again(ticket, Again::Listed(path, held)),
            None => self.tell(News::Found(ticket, Err("Game no longer listed. Choose again.".into()))),
        }
    }

    /// Opens what a disc without its BIOS was asked for by, from the start.
    pub fn again(self: &Arc<Self>, ticket: u32, again: Again) {
        match again {
            Again::Listed(path, held) => self.in_background(move |me| {
                let found = me.open_chosen(&path, &held);
                me.opened(ticket, found, Again::Listed(path, held));
            }),
            Again::File(wanted) => self.open_file(ticket, wanted),
        }
    }

    /// Returns a game that is about to start, with the newest saves of the saves folder. `again` finds it once more.
    fn opened(&self, ticket: u32, found: Result<Found, Stopped>, again: Again) {
        let mut found = match found {
            Err(Stopped::NoBios(none)) => return self.tell(News::NoBios(ticket, none, again)),
            Err(Stopped::Said(why)) => Err(why),
            Ok(found) => Ok(found),
        };
        let (mut wrong, mut other) = (None, None);
        if let Ok(found) = &mut found {
            self.returned(&found.copy.id);
            // It may have been played before the program knew it, on this device or another one.
            wrong = self.sync_game(&[&found.copy.id, &rom::unknown_id(&found.rom)]);
            // After the sync, which may have brought a later state.
            other = self.go_on_with_bios(found);
        }
        self.tell(News::Found(ticket, found));
        // After it, so that the player reads it in the game: it may have started without a newer save.
        other.into_iter().chain(wrong).for_each(|news| self.tell(news));
    }

    /// Waits until no saves are synced, exported or imported. A sync of all makes way for this.
    fn ahead(&self) -> MutexGuard<'_, ()> {
        self.waiting.fetch_add(1, Ordering::SeqCst);
        let one = lock(&self.syncing);
        self.waiting.fetch_sub(1, Ordering::SeqCst);
        one
    }

    /// Syncs the saves of one game. Returns what the player must know.
    fn sync_game(&self, ids: &[&str]) -> Option<News> {
        if lock(&self.shared).0.is_none() {
            // Nothing to wait for, for example while a backup is written.
            return None;
        }
        let _one = self.ahead();
        let (folder, new) = lock(&self.shared).clone();
        match self.sync_with(&folder?, new, Reach::Game(ids), None) {
            Err(why) => Some(News::Said(why)),
            Ok(done) => (done.failed + done.differ > 0 || done.sizes).then_some(News::Synced(Ok(done))),
        }
    }

    fn open_chosen(&self, path: &str, held: &library::Held) -> Result<Found, Stopped> {
        let why = match self.open_now(path, held) {
            Err(Stopped::Said(why)) => why,
            Err(Stopped::NoBios(_)) => {
                // It may have come into the ROM folder since the last scan.
                let _one = lock(&self.scanning);
                let line = self.scan_now();
                self.tell(News::Files(self.shown_files()));
                self.tell(News::Games(line));
                return self.open_now(path, held);
            }
            opened => return opened,
        };
        // The file may be gone, hold something else, or have another name now: the folders are read again, and the same
        // cartridge is opened wherever it lies.
        let _one = lock(&self.scanning);
        lock(&self.held).library.doubt(&held.mark);
        let line = self.scan_now();
        self.tell(News::Files(self.shown_files()));
        self.tell(News::Games(line.clone()));
        let places = lock(&self.held).library.with_mark(&held.mark);
        let again = places.iter().find_map(|(path, held)| self.open_now(path, held).ok());
        again.ok_or_else(|| {
            // A card that is out, say: choosing the file again cannot help.
            if line == FOLDER_GONE && path.starts_with(PICKED) {
                return line.into();
            }
            let version = if held.version.is_empty() { String::new() } else { format!(" ({})", held.version) };
            format!("{}{version} was not started. {}: {why}. Choose again.", held.title, file_name(path)).into()
        })
    }

    fn open_now(&self, path: &str, held: &library::Held) -> Result<Found, Stopped> {
        let unreadable = |e: io::Error| match e.kind() {
            io::ErrorKind::NotFound => "the file is gone from your ROM folder".into(),
            _ => format!("the file could not be read ({e})"),
        };
        if held.disc {
            return self.open_disc(path, held, unreadable);
        }
        let bytes = self.read(path).map_err(unreadable)?;
        Ok(find::open(held, &bytes)?)
    }

    fn open_disc(&self, path: &str, held: &library::Held, unreadable: impl Fn(io::Error) -> String) -> Result<Found, Stopped> {
        let file = self.file(path).map_err(&unreadable)?;
        // The sheet is there, so what is not found is a track, and the error names it.
        let found = self.disc(path, file).map_err(|e| if e.kind() == io::ErrorKind::NotFound { e.to_string() } else { unreadable(e) })?;
        let found = found.filter(|found| found.inserted.mark == held.mark);
        self.inserted(found.ok_or_else(|| "it holds another disc now".to_string())?)
    }

    /// Adds the BIOS to a disc.
    fn inserted(&self, found: OnDisc) -> Result<Found, Stopped> {
        let OnDisc { copy, inserted, unpacking, .. } = found;
        let copy = copy?;
        let console = copy.console.unwrap_or(Console::Overseas);
        let rom = self.bios(console).map_err(|(roms_unread, looked)| {
            Stopped::NoBios(NoBios { console, title: copy.title.clone(), roms_unread, looked })
        })?;
        // The game is not kept waiting: until this has come to a place, the game's own reading gets there by itself.
        let shell = self.shell.clone();
        std::thread::spawn(move || {
            shell.give_way();
            unpacking.into_iter().for_each(|unpack| unpack());
        });
        Ok(Found { copy, rom: Arc::new(rom), disc: Some(inserted) })
    }

    /// A file that is not in the list.
    pub fn open_file(self: &Arc<Self>, ticket: u32, wanted: Wanted) {
        self.newest.store(ticket, Ordering::Relaxed);
        let turn = {
            let mut opening = lock(&self.opening);
            opening.asked = Some((ticket, wanted));
            // One at a time, and only the last one asked for waits: another app may send any number of files. One that never
            // ends its file is waited for no longer than this.
            if opening.since.is_some_and(|since| since.elapsed() < OPENING) {
                return;
            }
            opening.since = Some(Instant::now());
            opening.turn += 1;
            opening.turn
        };
        self.in_background(move |me| {
            loop {
                // Not in the head of the loop, where the lock would be held while the file is read.
                let next = lock(&me.opening).next(turn);
                let Some((ticket, wanted)) = next else { return };
                if me.newest.load(Ordering::Relaxed) == ticket {
                    let found = me.find(&wanted);
                    me.opened(ticket, found, Again::File(wanted));
                }
            }
        });
    }

    /// Leaves an open file at its start if only the BIOS is missing.
    fn find(&self, wanted: &Wanted) -> Result<Found, Stopped> {
        let (Wanted::Name(name) | Wanted::File { name, .. }) = wanted;
        let mut why = None;
        if library::may_hold_disc(name, 1) {
            let disc = || match wanted {
                Wanted::Name(name) => self.disc(name, self.file(name)?),
                // The files beside a sheet are out of reach.
                Wanted::File { file, name } if !library::is_sheet(name) => {
                    let found = self.disc(name, file.try_clone()?);
                    (&*file).rewind()?;
                    found
                }
                Wanted::File { .. } => Err(io::Error::new(io::ErrorKind::Unsupported, "add its folder to your ROM folder, then open it from the list")),
            };
            match disc() {
                Ok(Some(found)) => {
                    return self.inserted(found).map_err(|stopped| match stopped {
                        Stopped::Said(why) => format!("{name}: {why}.").into(),
                        no_bios => no_bios,
                    })
                }
                Err(e) if library::is_sheet(name) => return Err(format!("{name}: {e}").into()),
                // It may be a ZIP with a cartridge.
                Err(e) if e.kind() == io::ErrorKind::InvalidData => why = Some(format!("{name}: {e}")),
                _ => {}
            }
        }
        find::find(wanted, self.own[0].clone()).map_err(|other| why.unwrap_or(other).into())
    }

    /// Opens a file chosen in the system's picker.
    pub fn open_place(self: &Arc<Self>, ticket: u32, place: String) {
        self.in_background(move |me| {
            let name = place_name(&place);
            match me.shell.open(&place, How::Read) {
                Ok(file) => {
                    let wanted = Wanted::File { name, file };
                    let found = me.find(&wanted);
                    me.opened(ticket, found, Again::File(wanted));
                }
                Err(e) => me.tell(News::Found(ticket, Err(format!("{name} could not be read: {e}")))),
            }
        });
    }

    fn title(&self, id: &str) -> String {
        let games = lock(&self.held).library.games();
        games.into_iter().find(|game| game.id == id).map_or_else(|| title(id).into(), |game| game.title)
    }

    /// `anyway`: also when the backup is incomplete and replaces another file.
    pub fn export(self: &Arc<Self>, place: String, settings: &Settings, anyway: bool) {
        let mut all = Settings::default();
        // `take_in` leaves out the settings that belong to this device alone.
        all.take_in(settings.all());
        self.in_background(move |me| {
            let ready = {
                // Without a sync or an import in between. Neither waits for the copying.
                let _one = me.ahead();
                carrying::prepare(&me.keeper, &all, me.prepared.clone(), &|id| me.title(id))
            };
            let done = match ready {
                Ok(ready) => carrying::export(&*me.shell, &ready, &place, anyway),
                Err(why) => Exported::Done(carrying::export_unprepared(&*me.shell, &me.keeper, &all, &place, &|id| me.title(id), why)),
            };
            me.tell(match done {
                Exported::Done(said) => News::Carried(said, None),
                Exported::Ask(missing) => News::Incomplete(place, missing),
            });
        });
    }

    /// The test report, in the file the player chose.
    pub fn write_text(self: &Arc<Self>, place: String, text: String) {
        self.in_background(move |me| {
            let written = me.shell.open(&place, How::Write).and_then(|mut file| file.write_all(text.as_bytes()));
            me.tell(News::Said(match written {
                Ok(()) => "Report saved.".into(),
                Err(why) => format!("Could not save the report: {why}"),
            }));
        });
    }

    pub fn import(self: &Arc<Self>, place: String) {
        self.in_background(move |me| {
            let _one = me.ahead();
            match carrying::read(&*me.shell, &me.keeper, &place) {
                Ok(waiting) => match waiting.newer(&|id| me.title(id)) {
                    Some(games) => me.tell(News::Newer(waiting, games)),
                    None => me.take_in_now(waiting, false),
                },
                Err(why) => me.tell(News::Carried(why, None)),
            }
        });
    }

    /// The player answered the question with no: what was read of the file is removed.
    pub fn drop_import(self: &Arc<Self>) {
        self.in_background(|me| {
            let _one = me.ahead();
            // Else it is removed at the next start.
            let _ = carry::recover(&mut me.keeper.store());
        });
    }

    /// Goes on with an import after the question. `replace`: also over the newer saves here.
    pub fn take_in(self: &Arc<Self>, waiting: Waiting, replace: bool) {
        self.in_background(move |me| {
            let _one = me.ahead();
            me.take_in_now(waiting, replace);
        });
    }

    fn take_in_now(&self, waiting: Waiting, replace: bool) {
        self.tell(match carrying::take_in(&self.keeper, waiting, &|id| self.title(id), replace) {
            Ok(taken) => News::Carried(taken.said(), Some(taken)),
            Err(why) => News::Carried(why, None),
        });
    }

    pub fn undo_import(self: &Arc<Self>) {
        self.in_background(|me| {
            let _one = me.ahead();
            me.tell(News::Carried(carrying::undo(&me.keeper, &|id| me.title(id)), None));
        });
    }
}

impl Roms {
    /// `new`: the folder was just chosen, so nothing is known of its files yet.
    pub fn share(&self, folder: Option<String>, new: bool) {
        *lock(&self.shared) = (folder, new);
    }

    /// Sets the running game. None of its saves is taken from the folder meanwhile.
    pub fn plays(&self, game: Option<&str>) {
        *lock(&self.playing) = game.map(String::from);
    }

    /// Syncs the saves with the saves folder. `played` is the time played as the settings keep it.
    pub fn sync(self: &Arc<Self>, played: Option<String>) {
        if lock(&self.shared).0.is_some() {
            *lock(&self.owed) = Some(played);
            self.in_background(|_| ());
        }
    }

    /// Does the sync of all saves that is owed, once however often it was asked for.
    fn sync_the_rest(&self) {
        if lock(&self.owed).is_none() {
            return;
        }
        let _one = lock(&self.syncing);
        let Some(played) = lock(&self.owed).take() else { return };
        let (folder, new) = lock(&self.shared).clone();
        let Some(folder) = folder else { return };
        let make_way = || self.waiting.load(Ordering::SeqCst) > 0;
        let done = self.sync_with(&folder, new, Reach::All(&make_way), played.as_deref());
        if done.as_ref().is_ok_and(|done| done.cut) {
            lock(&self.owed).get_or_insert(played);
            return;
        }
        self.tell(News::Synced(done));
    }

    /// An error is a message for the player. Whatever was put off is done by the next sync.
    fn sync_with(&self, folder: &str, new: bool, reach: Reach, played: Option<&str>) -> Result<Synced, String> {
        // A save that waits to be written is in neither side's list of files.
        if !self.keeper.flush(PATIENCE) {
            return Err("Sync paused. A local save is pending. Check free space.".into());
        }
        let told = |why| format!("Sync failed. The folder record {why}.");
        shared_folder::at(&self.keeper, folder).map_err(told)?;
        if new {
            shared_folder::change_folder(&self.keeper).map_err(told)?;
            let mut shared = lock(&self.shared);
            shared.1 &= shared.0.as_deref() != Some(folder);
        }
        let gone = "Can't read sync folder. Saves stay on this device. Select the folder again if this continues.";
        let stop = || matches!(reach, Reach::All(stop) if stop());
        let tree = Tree::open(&*self.shell, folder, &stop).map_err(|_| gone)?;
        match shared_folder::sync(&self.keeper, &tree, reach, played, &self.playing) {
            // Without a game that waits this comes from the folder itself.
            Err(Trouble::Unreadable(why)) if why.kind() == io::ErrorKind::Interrupted && stop() => Ok(Synced { cut: true, ..Synced::default() }),
            Err(Trouble::Unreadable(_)) => Err(gone.into()),
            done => done.map_err(|why| format!("Sync failed: {why}")),
        }
    }
}

/// The last part of a file's path in the library.
fn file_name(path: &str) -> &str {
    path.rsplit_once('/').map_or_else(|| path.strip_prefix(PICKED).unwrap_or(path), |(_, name)| name)
}

/// The name of a picked folder or file, from the URI the system has for it.
pub fn place_name(place: &str) -> String {
    let last = place.rsplit('/').next().unwrap_or(place);
    let mut bytes = Vec::new();
    let mut rest = last.as_bytes();
    while let [first, after @ ..] = rest {
        let coded = after.get(..2).filter(|_| *first == b'%').and_then(|two| std::str::from_utf8(two).ok());
        let coded = coded.and_then(|two| u8::from_str_radix(two, 16).ok());
        bytes.push(coded.unwrap_or(*first));
        rest = if coded.is_some() { &after[2..] } else { after };
    }
    let name = String::from_utf8_lossy(&bytes).into_owned();
    // "primary:Games/ROMs": the part before is the device's word for a card.
    let name = name.rsplit_once(':').map_or(name.as_str(), |(_, name)| name).trim_matches('/');
    if name.is_empty() { "The whole card".into() } else { name.into() }
}

/// A name as players write it, down to its letters and digits: "Addams Family, The" and "The Addams Family" are one.
fn plain_name(name: &str) -> String {
    let name = name.to_lowercase().replace('&', " and ").replace(", the", "");
    let name = name.strip_prefix("the ").unwrap_or(&name);
    name.chars().filter(char::is_ascii_alphanumeric).collect()
}

/// Whether a file is named like a game that has a module. Only a hint in a long list of files: what a file is, its
/// contents tell.
fn likely(path: &str) -> bool {
    let file = path.rsplit('/').next().unwrap_or(path);
    let file = file.rsplit_once('.').filter(|(_, end)| (1..=4).contains(&end.len())).map_or(file, |(stem, _)| stem);
    let title = file.split(['(', '[']).next().unwrap_or(file).trim();
    let (whole, first) = (plain_name(title), plain_name(title.split(" - ").next().unwrap_or(title)));
    FACTS.iter().flat_map(|f| f.game.title.split(" / ")).any(|known| {
        let full = plain_name(known);
        whole == full || first == full || whole == plain_name(known.split(':').next().unwrap_or(known))
    })
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use mdhost::Ask;
    use mdprogram::{disk::Folder, store::Store};
    use std::fs;
    use std::sync::mpsc::{channel, Receiver};

    struct Host;

    impl Shell for Host {
        fn ask(&self, _: Ask) {}
        fn wake(&self) {}
        fn give_way(&self) {}
    }

    /// A folder picked in a system that tells no sizes.
    struct Picked;
    impl Shell for Picked {
        fn ask(&self, _: Ask) {}
        fn wake(&self) {}
        fn give_way(&self) {}
        fn list(&self, place: &str) -> io::Result<Vec<mdhost::Entry>> {
            let all = crate::tree::folder::list(place)?;
            Ok(all.into_iter().map(|entry| mdhost::Entry { size: None, ..entry }).collect())
        }
        fn open(&self, place: &str, how: How) -> io::Result<Opened> {
            crate::tree::folder::open(place, how)
        }
    }

    /// A made-up copy with the number and the size of a game known here, filled with `fill`.
    fn copy(fill: u8) -> Vec<u8> {
        let of = FACTS.iter().flat_map(|facts| facts.cartridges).find(|c| c.runs != "no" && c.layout_samples.is_empty() && !c.codes.is_empty()).unwrap();
        let mut rom = vec![fill; of.size as usize];
        rom[0x100..0x200].fill(b' ');
        rom[0x100..0x110].copy_from_slice(b"SEGA MEGA DRIVE ");
        rom[0x180..0x180 + of.codes[0].len()].copy_from_slice(of.codes[0].as_bytes());
        let sum = rom[0x200..].chunks(2).fold(0u16, |sum, w| sum.wrapping_add(u16::from_be_bytes([w[0], w[1]])));
        rom[0x18e..0x190].copy_from_slice(&sum.to_be_bytes());
        rom
    }

    fn why(none: &NoBios) -> String {
        format!("{} {}", bios::needs(none.console), none.looked.reason(Some(none.console), false, true))
    }

    fn found(news: &Receiver<News>) -> Result<Found, String> {
        loop {
            match news.recv_timeout(Duration::from_secs(30)).expect("no answer") {
                News::Found(_, found) => return found,
                News::NoBios(_, none, _) => return Err(why(&none)),
                _ => {}
            }
        }
    }

    fn roms(folder: &std::path::Path, own: Vec<PathBuf>) -> (Arc<Roms>, Receiver<News>) {
        let disk = |name: &str| Box::new(Folder::new(folder.join(name)));
        let keeper = Arc::new(Keeper::new(Store::new(disk("saves"), disk("own")), || {}));
        let (tell, news) = channel();
        (Roms::new(own, folder.join("export"), None, Arc::new(Host), keeper, "0".into(), tell), news)
    }

    #[test]
    fn a_second_card_is_read_and_may_be_out() {
        let folder = std::env::temp_dir().join(format!("mdcompanion-cards-{}", std::process::id()));
        let second = folder.join("second");
        fs::create_dir_all(&second).unwrap();
        fs::write(second.join("a.md"), copy(1)).unwrap();
        let (roms, news) = roms(&folder, vec![folder.join("roms"), second.clone()]);
        assert_eq!(roms.scan_now(), "");
        let game = &roms.list(&Settings::default()).games[0].id;
        roms.open(1, game, 0);
        assert!(*found(&news).ok().unwrap().rom == copy(1));

        fs::rename(second, folder.join("away")).unwrap();
        assert_eq!(roms.scan_now(), "");
        assert!(roms.list(&Settings::default()).games.is_empty());
    }

    #[test]
    fn picked_titles_use_only_the_basename() {
        assert_eq!(library::title_of(file_name("picked:Terminator, The (Europe).cue")), "The Terminator");
        assert_eq!(library::title_of(file_name("picked:/1/Quest! (Europe).zip")), "Quest!");
    }

    #[test]
    fn picked_folders_survive_restart_and_an_unavailable_root() {
        let folder = std::env::temp_dir().join(format!("mdcompanion-roots-{}", std::process::id()));
        let parent = folder.join("card");
        let (a, b) = (parent.join("a"), parent.join("b"));
        for (root, fill) in [(&a, 1), (&b, 2)] {
            fs::create_dir_all(root).unwrap();
            fs::write(root.join("same.md"), copy(fill)).unwrap();
        }
        let start = || {
            let (mut readers, _) = roms(&folder, vec![folder.join("roms")]);
            Arc::get_mut(&mut readers).unwrap().shell = Arc::new(Picked);
            readers
        };
        let first = start();
        first.pick(a.to_string_lossy().into_owned());
        assert_eq!(first.scan_now(), "");
        first.add_one(&in_picked("same.md")).unwrap();
        for root in [&b, &a, &parent] {
            first.pick(root.to_string_lossy().into_owned());
        }
        assert_eq!(first.scan_now(), "");
        let shown = first.shown_files();
        assert_eq!(shown.len(), 2);
        let other = first.path_of(&shown.iter().find(|file| file.fresh).unwrap().path);
        first.add_one(&other).unwrap();
        first.keep();
        assert!(first.keeper.flush(PATIENCE));
        drop(first);

        let restarted = start();
        restarted.pick(folder.join("offline").to_string_lossy().into_owned());
        restarted.pick(b.to_string_lossy().into_owned());
        assert_eq!(restarted.scan_now(), FOLDER_GONE);
        assert_eq!(restarted.list(&Settings::default()).copies[0].1.len(), 2);
        assert_eq!(restarted.read(&other).unwrap(), copy(2));
        assert_eq!(document("content://p/tree/root/document/id"), document("content://p/tree/sub/document/id"));
    }

    #[test]
    fn a_folder_that_is_out_is_told_of_as_at_the_rescan() {
        let folder = std::env::temp_dir().join(format!("mdcompanion-out-{}", std::process::id()));
        let picked = folder.join("picked");
        fs::create_dir_all(&picked).unwrap();
        fs::write(picked.join("a.md"), copy(1)).unwrap();
        let (mut roms, news) = roms(&folder, vec![folder.join("roms")]);
        Arc::get_mut(&mut roms).unwrap().shell = Arc::new(Picked);
        roms.pick(picked.to_string_lossy().into_owned());
        roms.scan_now();
        added(&roms, &news, &["a.md"]);
        let game = roms.list(&Settings::default()).games[0].id.clone();
        let told = || {
            roms.open(1, &game, 0);
            found(&news).err().expect("a game started without its file")
        };
        // A file that is gone from a folder that answers keeps its own line.
        fs::rename(picked.join("a.md"), folder.join("a.md")).unwrap();
        assert!(told().contains("gone from your ROM folder"));
        fs::rename(picked, folder.join("away")).unwrap();
        assert_eq!(told(), FOLDER_GONE);
    }

    #[test]
    fn a_big_zip_without_a_disc_says_to_unpack_it() {
        let folder = std::env::temp_dir().join(format!("mdcompanion-big-zip-{}", std::process::id()));
        let own = folder.join("roms");
        fs::create_dir_all(&own).unwrap();
        fs::write(own.join("Set.ZIP"), zip(&[("a.md", &vec![0; MOST_ROM as usize + 1])])).unwrap();
        let (roms, news) = roms(&folder, vec![own]);
        assert_eq!(added(&roms, &news, &["Set.ZIP"])[1], (format!("Set.ZIP: {A_BIG_ZIP}"), false));
    }

    #[test]
    fn the_time_played_before_the_game_was_known() {
        let folder = std::env::temp_dir().join(format!("mdcompanion-time-{}", std::process::id()));
        fs::create_dir_all(folder.join("roms")).unwrap();
        fs::write(folder.join("roms/a.md"), copy(1)).unwrap();
        let (roms, _news) = roms(&folder, vec![folder.join("roms")]);
        roms.scan_now();
        let mut settings = Settings::default();
        let game = roms.list(&settings).games[0].id.clone();
        settings.add_played(&rom::unknown_id(&copy(1)), 3600.0);
        settings.add_played(&game, 1800.0);
        let listed = &roms.list(&settings).games[0];
        assert_eq!((listed.time.clone(), &listed.was[..]), (gamelist::time_text(5400.0), &[rom::unknown_id(&copy(1))][..]));
    }

    #[test]
    fn the_copy_chosen_opens_and_no_other() {
        let folder = std::env::temp_dir().join(format!("mdcompanion-chosen-{}", std::process::id()));
        let own = folder.join("roms");
        fs::create_dir_all(&own).unwrap();
        let (first, second, third) = (copy(1), copy(2), copy(3));
        fs::write(own.join("a.md"), &first).unwrap();
        fs::write(own.join("b.md"), &second).unwrap();
        let (roms, news) = roms(&folder, vec![own.clone()]);
        roms.scan_now();

        let list = roms.list(&Settings::default());
        let (game, lines) = &list.copies[0];
        assert_eq!((list.games.len(), lines.len()), (1, 2));
        let at = |name: &str| lines.iter().position(|line| line.ends_with(name)).unwrap();
        let open = |copy: usize| {
            roms.open(1, game, copy);
            found(&news)
        };
        assert!(*open(at("a.md")).ok().unwrap().rom == first && *open(at("b.md")).ok().unwrap().rom == second);

        // Under another name it is still the same cartridge.
        fs::rename(own.join("b.md"), own.join("c.md")).unwrap();
        assert!(*open(at("b.md")).ok().unwrap().rom == second);

        // Another cartridge of the same size in its place is noticed and reported, and is in the list from then on.
        fs::write(own.join("c.md"), &third).unwrap();
        let told = open(at("b.md")).err().expect("another copy was opened");
        assert!(told.contains("was not started") && told.ends_with("Choose again."), "{told}");
        roms.list(&Settings::default());
        assert!([0, 1].iter().any(|n| *open(*n).ok().unwrap().rom == third));

        // One that is gone is not replaced by the one that is left.
        fs::rename(own.join("c.md"), folder.join("c.md")).unwrap();
        let gone = [0, 1].into_iter().filter_map(|n| open(n).err()).collect::<Vec<_>>();
        assert!(matches!(&gone[..], [told] if told.contains("gone from your ROM folder")), "{gone:?}");
    }

    /// A disc gets the BIOS of its region, and what a game saves on the console is there the next time.
    pub fn bios(region: u8) -> Vec<u8> {
        let mut rom = vec![0; discs::BIOS_SIZE];
        rom[..8].copy_from_slice(&[0, 0xff, 0, 0, 0, 0, 2, 0]);
        rom[0x100..0x10f].copy_from_slice(b"SEGA MEGA DRIVE");
        rom[0x180..0x18e].copy_from_slice(b"BR 000099-1.00");
        rom[0x1f0] = region;
        // bra to itself
        rom[0x200..0x202].copy_from_slice(&[0x60, 0xfe]);
        rom[0x18e..0x190].copy_from_slice(&[0x60, 0xfe]);
        rom
    }

    /// A ZIP with these files, not compressed.
    pub fn zip(files: &[(&str, &[u8])]) -> Vec<u8> {
        let (mut out, mut table) = (Vec::new(), Vec::new());
        for (name, bytes) in files {
            let mut fields = vec![20, 0, 0, 0, 0, 0, 0, 0, 0, 0];
            let bit = |sum: u32, _| sum >> 1 ^ (0xedb8_8320 & (sum & 1).wrapping_neg());
            let sum = !bytes.iter().fold(!0, |sum, byte| (0..8).fold(sum ^ u32::from(*byte), bit));
            for n in [sum, bytes.len() as u32, bytes.len() as u32, name.len() as u32] {
                fields.extend(n.to_le_bytes());
            }
            let at = (out.len() as u32).to_le_bytes();
            table.extend([&b"PK\x01\x02\x14\x00"[..], &fields[..], &[0; 10][..], &at[..], name.as_bytes()].concat());
            out.extend([&b"PK\x03\x04"[..], &fields[..], name.as_bytes(), *bytes].concat());
        }
        let (at, count) = (out.len() as u32, files.len() as u8);
        out.extend(&table);
        out.extend([&b"PK\x05\x06\0\0\0\0"[..], &[count, 0, count, 0][..]].concat());
        out.extend([table.len() as u32, at].iter().flat_map(|n| n.to_le_bytes()));
        out.extend([0, 0]);
        out
    }

    /// Adds the files and gives what is reported.
    fn added(roms: &Arc<Roms>, news: &Receiver<News>, files: &[&str]) -> Vec<(String, bool)> {
        roms.add(files.iter().map(|file| file.to_string()).collect());
        loop {
            if let News::Report(report) = news.recv_timeout(Duration::from_secs(30)).expect("no answer") {
                return report;
            }
        }
    }

    #[test]
    fn a_bios_that_is_added_is_an_error_only_if_it_cannot_be_used() {
        let folder = std::env::temp_dir().join(format!("mdcompanion-add-bios-{}", std::process::id()));
        let own = folder.join("roms");
        fs::create_dir_all(&own).unwrap();
        let mut broken = bios(b'U');
        broken[0x300] = 1;
        fs::write(own.join("bios.bin"), bios(b'U')).unwrap();
        fs::write(own.join("broken.bin"), broken).unwrap();
        fs::write(own.join("packed.zip"), zip(&[("bios.bin", &bios(b'U'))])).unwrap();
        fs::write(own.join("a.md"), copy(1)).unwrap();
        let (roms, news) = roms(&folder, vec![own]);
        let good = ("bios.bin: a Sega CD BIOS: it is used by itself when a disc needs it".to_string(), true);

        assert_eq!(added(&roms, &news, &["bios.bin"]), [("No games added.".to_string(), false), good.clone()]);
        assert!(roms.list(&Settings::default()).games.is_empty());
        assert_eq!(added(&roms, &news, &["a.md", "bios.bin"]), [("1 game added.".to_string(), true), good]);
        assert_eq!(roms.list(&Settings::default()).games.len(), 1);
        let told = added(&roms, &news, &["broken.bin"]);
        assert_eq!(told[1], ("broken.bin: a Sega CD BIOS that can't be used: its checksum or region letter is wrong".to_string(), false));
        let told = added(&roms, &news, &["packed.zip"]);
        assert_eq!(told[1], ("packed.zip: a Sega CD BIOS in an archive: unzip it, so that a disc can use it".to_string(), false));
    }

    pub fn image() -> Vec<u8> {
        let mut image = vec![0; 40 * 2048];
        image[..14].copy_from_slice(b"SEGADISCSYSTEM");
        image[0x100..0x10c].copy_from_slice(b"SEGA GENESIS");
        image[0x1f0] = b'U';
        image
    }

    pub const SHEET: &str = "FILE \"game.iso\" BINARY\n  TRACK 01 MODE1/2048\n    INDEX 01 00:00:00\n";

    /// Every line of a report since the last look.
    fn reported(news: &Receiver<News>) -> Vec<String> {
        let reports = news.try_iter().filter_map(|news| if let News::Report(report) = news { Some(report) } else { None });
        reports.flatten().map(|(line, _)| line).collect()
    }

    #[test]
    fn a_disc_whose_track_is_missing_stays_and_comes_back() {
        let folder = std::env::temp_dir().join(format!("mdcompanion-missing-{}", std::process::id()));
        let own = folder.join("roms");
        fs::create_dir_all(&own).unwrap();
        fs::write(own.join("game.iso"), image()).unwrap();
        fs::write(own.join("Disc (1993).cue"), SHEET).unwrap();
        fs::write(own.join("u.bin"), bios(b'U')).unwrap();
        let (roms, news) = roms(&folder, vec![own.clone()]);
        let titles = || roms.list(&Settings::default()).games.into_iter().map(|game| (game.id, game.title)).collect::<Vec<_>>();
        roms.scan_now();
        let before = titles();
        assert_eq!(before.len(), 1);

        fs::rename(own.join("game.iso"), own.join("other.iso")).unwrap();
        roms.open(1, &before[0].0, 0);
        let told = found(&news).err().expect("a disc started without its track");
        assert!(told.contains("\"game.iso\" is missing. Put it beside the .cue"), "{told}");
        assert_eq!(titles(), before);
        fs::rename(own.join("other.iso"), own.join("game.iso")).unwrap();
        roms.scan_now();
        titles();
        roms.open(1, &before[0].0, 0);
        assert!(found(&news).is_ok());

        // One that was incomplete from the start.
        fs::write(own.join("Two (1994).cue"), SHEET.replace("game", "two")).unwrap();
        let told = added(&roms, &news, &["Two (1994).cue"]);
        assert!(told[1].0.contains("\"two.iso\" is missing"), "{told:?}");
        assert_eq!(titles(), before);
        let mut two = image();
        two[0x150] = b'2';
        fs::write(own.join("two.iso"), two).unwrap();
        roms.scan_now();
        assert_eq!(titles().len(), 2);

        // Without its sheet a disc is gone, as any other file.
        fs::rename(own.join("Two (1994).cue"), folder.join("Two.cue")).unwrap();
        roms.scan_now();
        assert_eq!(titles(), before);
    }

    #[test]
    fn tracks_are_not_offered_and_discs_of_other_kinds_are_told_of_once() {
        let folder = std::env::temp_dir().join(format!("mdcompanion-tracks-{}", std::process::id()));
        let own = folder.join("roms");
        fs::create_dir_all(own.join("Discs")).unwrap();
        let sheet = SHEET.replace("game.iso", "game (track 1).bin") + "FILE \"sound.wav\" WAVE\n  TRACK 02 AUDIO\n    INDEX 01 00:00:00\nFILE \"last.iso\" BINARY\n";
        fs::write(own.join("Discs/Disc.cue"), sheet).unwrap();
        // The cartridge has the name of a sheet, which names another file, and that of a track in another folder.
        fs::write(own.join("Cart.cue"), SHEET.replace("game.iso", "Cart (disc).bin")).unwrap();
        for (name, bytes) in [("Discs/Game (Track 1).bin", image()), ("Discs/last.iso", image()), ("Cart.bin", copy(1)), ("game (track 1).bin", copy(2))] {
            fs::write(own.join(name), bytes).unwrap();
        }
        let (roms, news) = roms(&folder, vec![own.clone()]);
        roms.scan_now();
        let shown = || roms.shown_files().into_iter().map(|file| file.path).collect::<Vec<_>>();
        let files = ["Cart.bin", "Cart.cue", "Discs/Disc.cue", "game (track 1).bin"];
        assert_eq!(shown(), files);
        assert_eq!(roms.list(&Settings::default()).copies[0].1.len(), 2);
        assert_eq!(reported(&news), [""; 0]);

        for name in ["a.chd", "b.CHD", "c.chd", "d.chd", "Discs/lone.iso"] {
            fs::write(own.join(name), b"not read").unwrap();
        }
        roms.scan_now();
        assert_eq!(shown(), files);
        let told = reported(&news);
        assert!(told.len() == 2 && told[0].contains(" and 1 more: CHD can't be used.") && told[1].starts_with("lone.iso: an ISO"), "{told:?}");
        roms.scan_now();
        assert_eq!(reported(&news), [""; 0]);
    }

    #[test]
    fn a_disc_says_what_is_wrong_with_the_bios_that_is_there() {
        let folder = std::env::temp_dir().join(format!("mdcompanion-wrong-bios-{}", std::process::id()));
        let own = folder.join("roms");
        fs::create_dir_all(&own).unwrap();
        fs::write(own.join("game.iso"), image()).unwrap();
        fs::write(own.join("Disc.cue"), SHEET).unwrap();
        let (roms, _news) = roms(&folder, vec![own.clone()]);
        let told = |name: &str, bytes: Vec<u8>| {
            fs::write(own.join(name), bytes).unwrap();
            roms.scan_now();
            let Err(Stopped::NoBios(none)) = roms.find(&Wanted::Name("Disc.cue".into())) else { panic!("not told of its BIOS") };
            assert!(!none.roms_unread);
            why(&none)
        };
        let general = "This disc needs the US BIOS (128 KB .bin, unzipped). No matching BIOS found.";
        assert_eq!(told("e.zip", zip(&[("e.bin", &bios(b'E'))])), general);
        let mut broken = bios(b'E');
        broken[0x300] = 1;
        assert_eq!(told("broken-e.bin", broken.clone()), general);
        broken[0x1f0] = b'U';
        let why = told("broken.bin", broken);
        assert!(why.ends_with("This BIOS file is invalid."), "{why}");
        let why = told("packed.zip", zip(&[("u.bin", &bios(b'U'))]));
        assert!(why.ends_with("Unzip the BIOS, then choose its folder."), "{why}");
    }

    #[test]
    fn a_zip_without_a_sheet_and_one_with_two() {
        let folder = std::env::temp_dir().join(format!("mdcompanion-sheets-{}", std::process::id()));
        let own = folder.join("roms");
        fs::create_dir_all(&own).unwrap();
        fs::write(own.join("none.zip"), zip(&[("game.iso", &image())])).unwrap();
        fs::write(own.join("two.zip"), zip(&[("B.cue", SHEET.as_bytes()), ("A.cue", SHEET.as_bytes()), ("game.iso", &image())])).unwrap();
        let (roms, news) = roms(&folder, vec![own]);
        let told = added(&roms, &news, &["none.zip"]);
        assert!(told[1].0.contains("the .cue is missing"), "{told:?}");
        let told = added(&roms, &news, &["two.zip"]);
        assert_eq!(told[0], ("1 game added.".to_string(), true));
        assert!(told[1].0.starts_with("two.zip: 2 .cue files inside, and only \"A.cue\" is used"), "{told:?}");
    }

    /// The sheet lies directly in it and writes its file's name in other letters than the folder does.
    #[test]
    fn a_disc_opens_from_a_picked_folder() {
        let folder = std::env::temp_dir().join(format!("mdcompanion-picked-{}", std::process::id()));
        let picked = folder.join("picked");
        fs::create_dir_all(&picked).unwrap();
        fs::write(picked.join("GAME.ISO"), image()).unwrap();
        fs::write(picked.join("Disc (1993).cue"), SHEET).unwrap();
        fs::write(picked.join("bios.bin"), bios(b'U')).unwrap();
        let (mut roms, _news) = roms(&folder, vec![folder.join("roms")]);
        Arc::get_mut(&mut roms).unwrap().shell = Arc::new(Picked);
        roms.pick(picked.to_string_lossy().into_owned());
        let listed = roms.list_picked().unwrap().0;
        assert_eq!(listed.iter().filter(|file| file.path.ends_with(".cue")).count(), 1);
        lock(&roms.held).files = listed;
        let Ok(found) = roms.find(&Wanted::Name(in_picked("Disc (1993).cue"))) else { panic!("the disc does not open") };
        assert!(found.disc.is_some() && *found.rom == bios(b'U'));
    }

    #[test]
    fn the_bios_folder_helps_only_when_the_rom_folder_has_none() {
        let folder = std::env::temp_dir().join(format!("mdcompanion-bios-folder-{}", std::process::id()));
        let (own, chosen) = (folder.join("roms"), folder.join("chosen"));
        fs::create_dir_all(&own).unwrap();
        fs::create_dir_all(chosen.join("1/2/3/4")).unwrap();
        fs::write(own.join("game.iso"), image()).unwrap();
        fs::write(own.join("Disc (1993).cue"), SHEET).unwrap();
        // Another whole BIOS of the same console.
        let mut other = bios(b'U');
        (other[0x301], other[0x18f]) = (1, 0xff);
        fs::write(chosen.join("1/2/3/4/u.bin"), &other).unwrap();
        let (mut roms, news) = roms(&folder, vec![own.clone()]);
        Arc::get_mut(&mut roms).unwrap().shell = Arc::new(Picked);
        roms.scan_now();
        let game = roms.list(&Settings::default()).games[0].id.clone();
        let open = || {
            roms.open(1, &game, 0);
            found(&news).map(|found| found.rom.to_vec())
        };
        let choose = || roms.set_bios_folders(vec![(Console::Japan, chosen.to_string_lossy().into_owned())]);
        choose();
        assert!(open().is_err_and(|why| why.ends_with("No matching BIOS found.")));
        // Three folders deep it is found, though the folder was chosen for another console.
        fs::rename(chosen.join("1/2/3/4/u.bin"), chosen.join("1/2/3/u.bin")).unwrap();
        assert!(open().is_ok_and(|rom| rom == other));
        // Found again without a search, and searched for once it is gone from there.
        fs::rename(chosen.join("1/2/3/u.bin"), chosen.join("u.bin")).unwrap();
        assert!(open().is_ok_and(|rom| rom == other));

        fs::write(own.join("us.bin"), bios(b'U')).unwrap();
        roms.scan_now();
        assert!(open().is_ok_and(|rom| rom == bios(b'U')));
        assert!(roms.shown_files().iter().all(|file| file.path != "u.bin"));

        fs::rename(own.join("us.bin"), folder.join("us.bin")).unwrap();
        fs::rename(&chosen, folder.join("away")).unwrap();
        roms.scan_now();
        assert!(open().is_err_and(|why| why.ends_with("Can't read the BIOS folder. Choose it again.")));
        fs::rename(folder.join("away"), &chosen).unwrap();
        assert!(open().is_ok_and(|rom| rom == other));
    }

    /// Two whole versions of the US BIOS in a chosen folder, which the system lists from A to Z or from Z to A, and a third
    /// in the ROM folder later on.
    #[test]
    fn a_disc_goes_on_with_the_bios_that_its_states_name() {
        use mdprogram::saves::{Moment, Place};
        struct Listing {
            backwards: bool,
        }
        impl Shell for Listing {
            fn ask(&self, _: Ask) {}
            fn wake(&self) {}
            fn give_way(&self) {}
            fn list(&self, place: &str) -> io::Result<Vec<mdhost::Entry>> {
                let mut all = crate::tree::folder::list(place)?;
                all.sort_by(|a, b| a.name.cmp(&b.name));
                if self.backwards {
                    all.reverse();
                }
                Ok(all)
            }
            fn open(&self, place: &str, how: How) -> io::Result<Opened> {
                crate::tree::folder::open(place, how)
            }
        }
        let version = |n: u8| {
            let mut rom = bios(b'U');
            rom[0x301] = n;
            rom[0x18e..0x190].copy_from_slice(&(0x60fe + u16::from(n)).to_be_bytes());
            rom
        };
        for backwards in [false, true] {
            let folder = std::env::temp_dir().join(format!("mdcompanion-bios-named-{backwards}-{}", std::process::id()));
            let (own, chosen) = (folder.join("roms"), folder.join("chosen"));
            fs::create_dir_all(&own).unwrap();
            fs::create_dir_all(&chosen).unwrap();
            fs::write(own.join("game.iso"), image()).unwrap();
            fs::write(own.join("Disc.cue"), SHEET).unwrap();
            fs::write(chosen.join("a.bin"), version(0)).unwrap();
            fs::write(chosen.join("b.bin"), version(1)).unwrap();
            let (mut roms, news) = roms(&folder, vec![own.clone()]);
            Arc::get_mut(&mut roms).unwrap().shell = Arc::new(Listing { backwards });
            roms.scan_now();
            roms.set_bios_folders(vec![(Console::Overseas, chosen.to_string_lossy().into_owned())]);
            let game = roms.list(&Settings::default()).games[0].id.clone();
            let open = || {
                roms.open(1, &game, 0);
                found(&news).unwrap_or_else(|why| panic!("{why}"))
            };
            // Without states the first by its path.
            let first = open();
            assert!(*first.rom == version(0));

            let disc = first.disc.unwrap().mark;
            let state = |place: Place, n: u8, time: u64| {
                let bytes = Moment { copy: disc_copy(&disc, &version(n)), ..Default::default() }.pack("0");
                roms.keeper.store().set_proved(&format!("save/{game}/{}", place.name()), &bytes, None, Some(time)).unwrap();
            };
            state(Place::Auto(0), 1, 2000);
            assert!(*open().rom == version(1));
            // Also when the ROM folder has another one, and an earlier state comes in later.
            fs::write(own.join("u.bin"), version(2)).unwrap();
            roms.scan_now();
            state(Place::Slot(0), 0, 1000);
            assert!(*open().rom == version(1));

            // While it is gone, the one of the earlier state, and the player is told.
            fs::rename(chosen.join("b.bin"), folder.join("b.bin")).unwrap();
            assert!(*open().rom == version(0));
            let told = loop {
                if let News::Said(line) = news.recv_timeout(Duration::from_secs(30)).expect("not told") {
                    break line;
                }
            };
            assert_eq!(told, OTHER_BIOS);
            fs::rename(folder.join("b.bin"), chosen.join("b.bin")).unwrap();
            assert!(*open().rom == version(1));
        }
    }

    #[test]
    fn a_chosen_folder_says_what_is_wrong_with_it() {
        let folder = std::env::temp_dir().join(format!("mdcompanion-bios-reasons-{}", std::process::id()));
        let mut broken = bios(b'U');
        broken[0x300] = 1;
        let cases = [
            ("empty", None, "No match found in this folder."),
            ("wrong", Some(("e.bin", bios(b'E'))), "Found the European BIOS instead."),
            ("broken", Some(("u.bin", broken)), "This BIOS file is invalid."),
            ("packed", Some(("u.zip", zip(&[("u.bin", &bios(b'U'))]))), "Unzip the BIOS, then choose its folder."),
        ];
        for (name, file, reason) in cases {
            let at = folder.join(name);
            fs::create_dir_all(&at).unwrap();
            file.into_iter().for_each(|(name, bytes)| fs::write(at.join(name), bytes).unwrap());
            let looked = bios::in_folder(&Picked, &at.to_string_lossy(), None);
            assert_eq!(looked.reason(Some(Console::Overseas), true, true), reason);
            assert!(!looked.has(Console::Overseas));
        }
        let looked = bios::in_folder(&Picked, &folder.join("gone").to_string_lossy(), None);
        assert_eq!(looked.refusal(None, true), "Can't read the BIOS folder. Choose it again. Previous folder kept.");

        /// A folder with more files than are looked at.
        struct Large;
        impl Shell for Large {
            fn ask(&self, _: Ask) {}
            fn wake(&self) {}
            fn give_way(&self) {}
            fn list(&self, _: &str) -> io::Result<Vec<mdhost::Entry>> {
                let entry = |n: usize| mdhost::Entry { place: n.to_string(), name: n.to_string(), folder: false, size: Some(9), modified: None };
                Ok((0..2001).map(entry).collect())
            }
        }
        let looked = bios::in_folder(&Large, "large", None);
        assert!(looked.reason(None, true, true).starts_with("Only part of this large folder was checked."));
    }

    /// Another app opens the disc, and the card with the ROM folder is out.
    #[test]
    fn an_unread_rom_folder_is_told_of_and_the_open_file_is_read_once_more() {
        let folder = std::env::temp_dir().join(format!("mdcompanion-roms-unread-{}", std::process::id()));
        fs::create_dir_all(folder.join("chosen")).unwrap();
        fs::write(folder.join("chosen/u.bin"), bios(b'U')).unwrap();
        fs::write(folder.join("disc.zip"), zip(&[("game.cue", SHEET.as_bytes()), ("game.iso", &image())])).unwrap();
        let (mut roms, _news) = roms(&folder, vec![folder.join("roms")]);
        Arc::get_mut(&mut roms).unwrap().shell = Arc::new(Picked);
        roms.pick(folder.join("out").to_string_lossy().into_owned());
        let wanted = Wanted::File { name: "disc.zip".into(), file: Opened::open(folder.join("disc.zip")).unwrap() };
        assert!(matches!(roms.find(&wanted), Err(Stopped::NoBios(none)) if none.roms_unread));
        roms.set_bios_folders(vec![(Console::Overseas, folder.join("chosen").to_string_lossy().into_owned())]);
        let Ok(found) = roms.find(&wanted) else { panic!("the disc does not open again") };
        assert!(found.disc.is_some() && *found.rom == bios(b'U'));
    }

    #[test]
    fn a_disc_opens_with_its_bios_and_keeps_its_save() {
        use crate::play::{Begin, Play, Start};
        use mdprogram::settings::Device;
        let folder = std::env::temp_dir().join(format!("mdcompanion-disc-{}", std::process::id()));
        let own = folder.join("roms");
        fs::create_dir_all(own.join("Made Up")).unwrap();
        fs::write(own.join("Made Up/game.iso"), image()).unwrap();
        fs::write(own.join("Made Up/Disc, The (1993).cue"), SHEET).unwrap();
        fs::write(own.join("e.bin"), bios(b'E')).unwrap();
        let (roms, news) = roms(&folder, vec![own.clone()]);
        assert_eq!(roms.scan_now(), "");
        let list = roms.list(&Settings::default()).games;
        assert_eq!(list.iter().map(|game| (&game.title[..], &game.note[..])).collect::<Vec<_>>(), [("The Disc", "Sega CD")]);

        let open = || {
            roms.open(1, &list[0].id, 0);
            found(&news)
        };
        let told = open().err().expect("a disc started with the BIOS of another region");
        assert!(told.contains("needs the US BIOS") && told.ends_with("Found the European BIOS instead."), "{told}");
        fs::write(own.join("u.bin"), bios(b'U')).unwrap();
        let play = || {
            let found = open().unwrap_or_else(|why| panic!("{why}"));
            assert!(*found.rom == bios(b'U'));
            let start = Start {
                copy: &found.copy,
                rom: &found.rom,
                disc: found.disc.as_ref(),
                keeper: &roms.keeper,
                settings: &Settings::default(),
                device: Device::default(),
                version: "0",
                begin: Begin::Usual,
            };
            Play::start(start).unwrap_or_else(|_| panic!("its save cannot be read"))
        };
        fn unit(play: &mut Play) -> &mut mdcd::Cd {
            let addon: &mut dyn std::any::Any = play.console.board.mem.addon_mut().unwrap();
            addon.downcast_mut().unwrap()
        }
        let mut first = play();
        assert!(unit(&mut first).unit.drive.disc.is_some());
        (unit(&mut first).unit.save[5], unit(&mut first).unit.saved) = (7, true);
        for n in 1..200 {
            first.frame(&[], Default::default(), false, n * 17, &mut Vec::new());
        }
        first.console.power_cycle();
        assert!(unit(&mut first).unit.drive.disc.is_some());
        assert!(roms.keeper.flush(Duration::from_secs(10)));
        assert_eq!(unit(&mut play()).unit.save[5], 7);
    }

    /// A library that a build with the 32X stored, opened by one without: its Mega Drive and Sega CD games go on with their
    /// saves, and its 32X game is refused with its saves untouched. With the 32X that game starts, so there is no such case.
    #[cfg(not(feature = "mars"))]
    #[test]
    fn a_library_with_a_32x_game_keeps_everything_without_the_32x() {
        use crate::play::{Begin, Play, Start};
        use mdprogram::settings::Device;
        // A fresh folder of its own, which stays: nothing is removed.
        let tag = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let folder = std::env::temp_dir().join(format!("mdcompanion-mixed-{}-{tag}", std::process::id()));
        let own = folder.join("roms");
        fs::create_dir_all(&own).unwrap();
        // A cartridge with 8 KB of save memory on the odd addresses.
        let mut cartridge = vec![0; 0x400];
        cartridge[..8].copy_from_slice(&[0, 0xff, 0xff, 0, 0, 0, 2, 0]);
        cartridge[0x100..0x110].copy_from_slice(b"SEGA MEGA DRIVE ");
        cartridge[0x1b0..0x1bc].copy_from_slice(&[b'R', b'A', 0xf8, 0x20, 0, 0x20, 0, 1, 0, 0x20, 0x3f, 0xff]);
        cartridge[0x200..0x202].copy_from_slice(&[0x60, 0xfe]);
        let mut mars = cartridge.clone();
        mars[0x100..0x110].copy_from_slice(b"SEGA 32X        ");
        fs::write(own.join("a.md"), &cartridge).unwrap();
        fs::write(own.join("game.iso"), image()).unwrap();
        fs::write(own.join("Disc (1993).cue"), SHEET).unwrap();
        fs::write(own.join("u.bin"), bios(b'U')).unwrap();

        fn play(roms: &Arc<Roms>, news: &Receiver<News>, game: &str) -> Play {
            roms.list(&Settings::default());
            roms.open(1, game, 0);
            let found = found(news).unwrap_or_else(|why| panic!("{why}"));
            let start = Start {
                copy: &found.copy,
                rom: &found.rom,
                disc: found.disc.as_ref(),
                keeper: &roms.keeper,
                settings: &Settings::default(),
                device: Device::default(),
                version: "0",
                begin: Begin::Usual,
            };
            Play::start(start).unwrap_or_else(|_| panic!("its save cannot be read"))
        }
        fn unit(play: &mut Play) -> &mut mdcd::Cd {
            let addon: &mut dyn std::any::Any = play.console.board.mem.addon_mut().unwrap();
            addon.downcast_mut().unwrap()
        }
        fn ids(roms: &Roms) -> BTreeSet<String> {
            roms.list(&Settings::default()).games.into_iter().map(|game| game.id).collect()
        }
        fn saved(at: &std::path::Path, into: &mut BTreeMap<PathBuf, Vec<u8>>) {
            for entry in fs::read_dir(at).unwrap() {
                let path = entry.unwrap().path();
                if path.is_dir() {
                    saved(&path, into);
                } else if path.to_string_lossy().contains("kolibri") {
                    into.insert(path.clone(), fs::read(path).unwrap());
                }
            }
        }

        // Progress in the two games that stay.
        let md = rom::classify(&FACTS, &cartridge).unwrap().id;
        let battery: Vec<u8> = (0..8192u32).map(|n| (n * 3) as u8).collect();
        let (first, news) = roms(&folder, vec![own.clone()]);
        first.scan_now();
        let supported = ids(&first);
        assert!(supported.len() == 2 && supported.contains(&md), "{supported:?}");
        let cd = supported.iter().find(|id| **id != md).unwrap().clone();
        first.keeper.store().set(&format!("save/{md}/battery.bin"), &battery).unwrap();
        let mut disc = play(&first, &news, &cd);
        (unit(&mut disc).unit.save[5], unit(&mut disc).unit.saved) = (7, true);
        for n in 1..200 {
            disc.frame(&[], Default::default(), false, n * 17, &mut Vec::new());
        }
        disc.console.power_cycle();

        // The 32X game, its saves, and the library as a build with the 32X stored it.
        fs::write(own.join("c.32x"), &mars).unwrap();
        for name in ["battery.bin", "state0.bin"] {
            first.keeper.store().set(&format!("save/kolibri/{name}"), name.as_bytes()).unwrap();
        }
        assert!(first.keeper.flush(Duration::from_secs(10)));
        let mut listing = first.list_own().unwrap();
        listing.sort_by(|a, b| a.path.cmp(&b.path));
        let mut old = Library::load(&first.keeper.store());
        let mut held: Vec<(String, library::Held)> = old.games().into_iter().flat_map(|game| game.copies).collect();
        let kolibri = library::Held {
            game: "kolibri".into(),
            plain: false,
            title: "Kolibri".into(),
            version: String::new(),
            note: String::new(),
            extras: true,
            rank: 0.0,
            mark: rom::sha1(&mars),
            disc: false,
            unknown: rom::unknown_id(&mars),
            inside: None,
        };
        held.push(("c.32x".into(), kolibri));
        old.refresh(&listing, "0");
        for (path, held) in held {
            let file = listing.iter().find(|file| file.path == path).unwrap();
            old.look_at_disc(file, Ok(held));
        }
        first.keeper.store().set(library::FILE, &old.to_write()).unwrap();
        let mut before = BTreeMap::new();
        saved(&folder, &mut before);
        assert!(before.len() >= 2, "{before:?}");

        // Opened before anything was read again, the stored entry does not start either.
        let (roms, news) = roms(&folder, vec![own.clone()]);
        assert!(ids(&roms).contains("kolibri"));
        roms.open(1, "kolibri", 0);
        let told = found(&news).err().expect("a 32X game started without the 32X");
        assert_eq!(told, format!("Kolibri was not started. c.32x: {}. Choose again.", rom::A_32X_GAME));
        roms.scan_now();
        assert_eq!(ids(&roms), supported);
        assert!(lock(&roms.held).library.refused().any(|refused| refused == ("c.32x", rom::A_32X_GAME)));

        assert!(play(&roms, &news, &md).console.board.mem.battery[..] == battery[..]);
        assert_eq!(unit(&mut play(&roms, &news, &cd)).unit.save[5], 7);
        assert!(roms.keeper.flush(Duration::from_secs(10)));
        let mut after = BTreeMap::new();
        saved(&folder, &mut after);
        assert!(after == before, "the 32X game's saves changed");
        assert!(fs::read(own.join("c.32x")).unwrap() == mars);
    }

    #[test]
    fn a_sync_waits_for_a_save_that_is_not_written_yet() {
        let at = std::env::temp_dir().join(format!("mdcompanion-waits-{}", std::process::id()));
        let full = Arc::new(AtomicBool::new(false));
        let keeper = Arc::new(crate::carrying::tests::keeper(&at, &full));
        let (tell, news) = channel();
        let roms = Roms::new(vec![at.join("roms")], at.join("export"), None, Arc::new(Host), keeper.clone(), "0".into(), tell);
        roms.share(Some("folder".into()), true);
        let synced = || {
            *lock(&roms.owed) = Some(None);
            roms.sync_the_rest();
            let Ok(News::Synced(Err(why))) = news.try_recv() else { panic!("not told") };
            (why, lock(&roms.shared).1)
        };
        keeper.store().set(shared_folder::SEEN, b"{}").unwrap();
        full.store(true, Ordering::SeqCst);
        // Without room the folder's record cannot be changed, so it stays to be done.
        let (why, new) = synced();
        assert!(why.contains("The folder record") && new, "{why}");
        keeper.keep("save/dune/state0.bin", vec![1; 64], None);
        let (why, new) = synced();
        assert!(why.contains("A local save is pending") && new, "{why}");
        full.store(false, Ordering::SeqCst);
        // Now it gets as far as the folder, which this host does not have.
        let (why, new) = synced();
        assert!(why.contains("Can't read sync folder") && !new, "{why}");
    }

    #[test]
    fn names_of_folders_and_games() {
        assert_eq!(place_name("content://x/tree/primary%3AGames%2FMega%20Drive"), "Games/Mega Drive");
        assert_eq!(place_name("content://x/tree/1234-5678%3A"), "The whole card");
        assert!(likely("RPG/Phantasy Star IV (USA).md") && !likely("Read me first.md"));
    }
}
