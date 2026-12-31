// SPDX-License-Identifier: GPL-3.0-only
//! Looks over the saves of the desktop program before this one (versions up to 0.71) and plans what could be brought
//! along. It only reads: nothing here creates, writes, renames or removes a file, and what it finds is not brought.
//!
//! That program kept `mdcompanion.cfg` beside itself, which names the folder of the saves. In that folder each key of
//! this program's `Store` is a plain file: `save/<game>/state0.bin`, `companion/<game>/...`.
//!
//! What a plan cannot know:
//! - Whether a state loads. That takes the console, with the same cartridge. The format has no checksum either: a byte
//!   changed inside the console's memory goes unnoticed.
//! - Whether a state belongs to its game. It holds the mark of the copy it was made with, but no game id: the id is only
//!   the name of its folder.
//! - Whether a cartridge's save has the size its cartridge needs, and whether a game's pages understand their records.
//! - Whether the older program is open, and writes, meanwhile.

use crate::carry::PARTS;
use crate::disk::{millis, safe};
use crate::portable;
use crate::proof;
use crate::saves::{Moment, Place};
use crate::settings::RECORDS;
use mdstate::Refusal;
use serde::de::IgnoredAny;
use std::collections::{BTreeMap, HashMap};
use std::fs::{self, File, Metadata};
use std::io::{self, Cursor, ErrorKind, Read};
use std::path::{Component, Path, PathBuf};

#[cfg(windows)]
pub mod windows;

/// The older program stored no larger file.
const LARGEST: u64 = 8 << 20;
/// Far above any real `mdcompanion.cfg`.
const LARGEST_CFG: u64 = 1 << 20;
/// Pixels of a picture. Those kept with states are 192 wide.
const LARGEST_PICTURE: u64 = 4 << 20;
/// The older program put this into a folder while it copied the saves there, and renamed it at the end.
const COPYING: &str = ".mdcompanion-copying";
/// A separate migration moves entries to the installation one by one, then moves its cfg last.
const STAGED: &str = ".mdcompanion-older-copy";
/// Endings of files that are no saves: unfinished writes of the older program, and this program's own files.
const NOT_SAVES: [&str; 6] = [".partial", ".kept1", ".kept2", ".before", ".damaged", ".tmp"];

/// Reads a state of an older version, whole, with all its arrays. The crate that can is not known here.
pub type Reader = fn(&[u8]) -> Result<Moment, Unread>;

/// Why a file of a known kind cannot be used.
#[derive(Clone, Debug, PartialEq)]
pub enum Unread {
    /// In words for the log.
    Damaged(String),
    CutShort,
    /// The number of its version.
    OtherVersion(u64),
    /// Larger than the older program made any of its kind. It was not opened.
    TooLarge,
    /// The device did not give it. That may pass.
    Failed(String),
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    /// The cartridge's memory, `battery.bin` or, for an edition with memory of another size, `battery-<size>.bin`. It has no
    /// format of its own.
    Battery,
    State(Place),
    Picture(Place),
    /// The explored map that goes with the cartridge's own saves, `view-cartridge.json`.
    CartridgeMap,
    /// The playthrough of each of the cartridge's own saves, `slot-tags.json`. This program does not use it.
    SlotTags,
    /// The explored map of one playthrough, `view-<playthrough>.json`, in the game's own form. This program does not use it.
    Map,
    /// Notes, maps and logs of a game's pages. Only that game knows their form, so their contents are not checked.
    Record,
    /// `records.json`: how long each game was played.
    PlayTime,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Verdict {
    /// Whole, as far as its kind can be checked, and in a form this program knows or keeps as it is.
    Fits,
    Unread(Unread),
    /// Whole, but the store already holds this key, which can differ in upper and lower case.
    Conflict(String),
    /// Not a file the older program kept for the player. Left out.
    Unknown,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Found {
    /// Its key in both programs. A folder that was not entered ends in "/".
    pub key: String,
    /// `root.join(path)` is the file: relative to the root, or whole if the settings file names the folder that way.
    pub path: PathBuf,
    /// None for `Verdict::Unknown`.
    pub kind: Option<Kind>,
    pub size: u64,
    /// When it was written, in milliseconds since 1970; 0 if unknown. It has to be kept: states are ordered by it.
    pub time: u64,
    /// `Moment::copy` and `Moment::tag` of a state that was read.
    pub copy: String,
    pub tag: String,
    pub verdict: Verdict,
}

/// Something about the older folder that the player or the import has to know. Paths as in `Found::path`.
#[derive(Clone, Debug, PartialEq)]
pub enum Trouble {
    /// A link, a junction or a special file. Not followed: what it leads to is not in the plan.
    Link(PathBuf),
    /// The settings file names this folder by a path that climbs out of the root, or without saying on which drive.
    /// The older program did use it. It is refused here; one named by its whole path is not.
    Leaves(PathBuf),
    /// The folder is not there. Its drive may not be connected.
    Missing(PathBuf),
    NotRead(PathBuf, String),
    /// Two names that are one on Windows: both are there, or the second is what the programs look for.
    SameButCase(String, String),
    /// The older saves lie in this program's own saves folder. The plan then compares nothing with the store: each file
    /// is there already, under its key.
    SameFolder,
    /// This program's saves folder lies in an older folder (of saves, of the named settings or of the default
    /// `Settings`, which may be left behind), or one of those lies in it: a copy would copy into itself, or new saves
    /// would show as old ones. The plan then has no files.
    Nested,
    /// The folder is a copy that was never finished. The older program still had the whole one.
    UnfinishedCopy,
    /// Let 0.71 finish moving the older folder, then close it before looking again.
    PendingMigration,
    /// The older program was stopped during an import of saves: some of these are the imported ones, and those they
    /// replaced lie in its settings folder. It puts them back when it is started once more.
    StoppedImport,
}

#[derive(Debug, Default, PartialEq)]
pub struct Plan {
    /// The folder of the saves. Path as in `Found::path`.
    pub saves: PathBuf,
    /// By game id, sorted by key.
    pub games: BTreeMap<String, Vec<Found>>,
    /// What belongs to no single game.
    pub others: Vec<Found>,
    pub troubles: Vec<Trouble>,
}

/// Looks over `root`, the folder of the older program (with `mdcompanion.cfg` or `Saves`) or its saves folder itself.
/// `target` is this program's saves folder, which need not exist, and `there` the keys its `Store` holds. None if `root`
/// is no such folder. A plan without files says in `troubles` why.
///
/// Two looks at an unchanged folder are equal (a `Plan` is compared whole, and the walk is sorted), so a caller looks
/// again before and after copying. A file rewritten with the same size and time may go unnoticed.
pub fn look(root: &Path, target: &Path, there: &[String], read: Reader) -> Option<Plan> {
    let mut plan = Plan::default();
    let (saves, settings) = match eligible(root).and_then(|()| named_folders(root)) {
        Ok(found) => found?,
        Err(why) => {
            plan.troubles.push(why);
            return Some(plan);
        }
    };
    match settings.as_ref().map(|settings| folder(root, settings)) {
        // Without one there was no import.
        None | Some(Err(Trouble::Missing(_))) => {}
        Some(Err(why)) => plan.troubles.push(why),
        Some(Ok(settings)) if import_stopped(&root.join(&settings)) => plan.troubles.push(Trouble::StoppedImport),
        Some(Ok(_)) => {}
    }
    match folder(root, &saves) {
        Ok(saves) => plan.saves = saves,
        Err(why) => {
            plan.troubles.push(why);
            return Some(plan);
        }
    }
    let from = match eligible_source(&root.join(&plan.saves)) {
        Ok(path) => path,
        Err(why) => {
            plan.troubles.push(why);
            return Some(plan);
        }
    };
    let mut looking = Looking { root, there: HashMap::new(), read, plan };
    // The older settings folders, also for a saves folder selected by itself. After a change of the folder the default
    // one can stay behind with what it held.
    let settings = match settings {
        Some(named) => Some((root.to_path_buf(), named)),
        None => match around(root) {
            Ok(found) => found,
            Err(why) => {
                looking.plan.troubles.push(why);
                return Some(looking.plan);
            }
        },
    };
    let settings: Vec<PathBuf> = settings
        .into_iter()
        .flat_map(|(at, named)| {
            let named = folder(&at, &named).unwrap_or(named);
            [at.join(named), at.join(portable::FOLDERS[2].1)]
        })
        .collect();
    match overlap(&from, &settings, target) {
        Ok(None) => looking.there = there.iter().map(|key| (key.to_lowercase(), key.clone())).collect(),
        Ok(Some(Trouble::SameFolder)) => looking.plan.troubles.push(Trouble::SameFolder),
        Ok(Some(why)) => {
            looking.plan.troubles.push(why);
            return Some(looking.plan);
        }
        Err(why) => {
            looking.not_read(target.into(), why);
            return Some(looking.plan);
        }
    }
    looking.walk("");
    Some(looking.plan)
}

/// How this program's saves folder, `target`, lies to the older folders: `SameFolder`, `Nested` or apart from them. An
/// error if that cannot be told, also of a settings folder: only one that is plainly not there is passed over. The
/// system's own full paths are compared, part by part: on Windows "Saves" and "saves" are one folder, and a link counts
/// as what it leads to.
fn overlap(saves: &Path, settings: &[PathBuf], target: &Path) -> io::Result<Option<Trouble>> {
    // Nowhere to put it: not even a folder above it is there.
    let (to, there) = nearest(target)?.ok_or(ErrorKind::NotFound)?;
    if there && to == saves {
        return Ok(Some(Trouble::SameFolder));
    }
    let mut older = vec![saves.to_path_buf()];
    for settings in settings {
        // Nothing lies in a folder that is not there.
        if let Some((path, true)) = nearest(settings)? {
            older.push(path);
        }
    }
    let nested = older.iter().any(|older| to.starts_with(older) || there && older.starts_with(&to));
    Ok(nested.then_some(Trouble::Nested))
}

/// The full path of `path`, or of its nearest folder that is there, and whether that is all of it. None if nothing of
/// it is there, as with a drive that is not connected.
fn nearest(path: &Path) -> io::Result<Option<(PathBuf, bool)>> {
    for at in path.ancestors() {
        let asked = if at.as_os_str().is_empty() { Path::new(".") } else { at };
        match fs::canonicalize(asked) {
            Ok(full) => {
                if path.components().skip(at.components().count()).any(|part| part == Component::ParentDir) {
                    return Err(io::Error::new(ErrorKind::InvalidInput, "\"..\" after a folder that is not there"));
                }
                return Ok(Some((full, at == path)));
            }
            Err(why) => absent(why, fs::symlink_metadata(asked))?,
        }
    }
    Ok(None)
}

/// Whether what `canonicalize` failed on with `why` is plainly not there, by what `symlink_metadata` answers for it. An
/// entry that is there is a link that leads nowhere: it may be meant to lead into an older folder.
fn absent<T>(why: io::Error, entry: io::Result<T>) -> io::Result<()> {
    match entry {
        _ if why.kind() != ErrorKind::NotFound => Err(why),
        Ok(_) => Err(why),
        Err(other) if other.kind() != ErrorKind::NotFound => Err(other),
        Err(_) => Ok(()),
    }
}

/// Whether the older program is open.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Running {
    Open,
    Closed,
    /// It cannot be told.
    Unknown,
}

/// Whether the older program has `root` open, `root` as `look` takes it. It only asks whether the file that program
/// keeps while it is open is there, in the settings folder the cfg names and in the default one. Nothing is written,
/// renamed or removed, and the file is never read.
///
/// `Closed` cannot see the older program on another PC with the same folder, a second one with other settings but the
/// same saves, or the first moments of its start. Nor one that started with a settings folder other than the default
/// and had it changed since: the file stays in the folder it started with. `Open` can be wrong too: a power cut can
/// leave the file behind.
pub fn running(root: &Path) -> Running {
    if eligible(root).is_err() {
        return Running::Unknown;
    }
    match named_folders(root) {
        Ok(Some((_, Some(settings)))) => locked(root, &settings),
        // The folder of the saves by itself: the settings are with the installation around it.
        Ok(Some((_, None))) => match around(root) {
            Ok(Some((root, settings))) => locked(&root, &settings),
            _ => Running::Unknown,
        },
        _ => Running::Unknown,
    }
}

/// The installation around a saves folder and the settings folder it names, if its saves are this folder. None if there
/// is none, an error if there is something that cannot be read and so may be one.
fn around(root: &Path) -> Result<Option<(PathBuf, PathBuf)>, Trouble> {
    let saves = eligible_source(root)?;
    let Some(parent) = saves.parent() else { return Ok(None) };
    let unread = |why: String| Trouble::NotRead(parent.into(), why);
    let folders = eligible(parent).and_then(|()| named_folders(parent)).map_err(|why| unread(format!("{why:?}")))?;
    let Some((named, settings)) = folders else { return Ok(None) };
    let named = match folder(parent, &named) {
        Ok(named) => named,
        Err(Trouble::NotRead(_, why)) => return Err(unread(why)),
        Err(_) => return Ok(None),
    };
    match fs::canonicalize(parent.join(named)) {
        Ok(named) => Ok(settings.filter(|_| named == saves).map(|settings| (parent.to_path_buf(), settings))),
        Err(why) if why.kind() == ErrorKind::NotFound => Ok(None),
        Err(why) => Err(unread(why.to_string())),
    }
}

/// Asks in the named settings folder and in the default one: after a change of the folder the older program keeps its
/// file in the old one until it is started again.
fn locked(root: &Path, named: &Path) -> Running {
    let mut answer = Running::Closed;
    let mut folders = Vec::new();
    match folder(root, named) {
        Ok(to) => folders.push(to),
        // Also when it is not there: its drive may be off.
        Err(_) => answer = Running::Unknown,
    }
    match folder(root, Path::new(portable::FOLDERS[2].1)) {
        Ok(to) => {
            if !folders.contains(&to) {
                folders.push(to);
            }
        }
        // As the named one it has been counted above; beside another it says nothing.
        Err(Trouble::Missing(_)) => {}
        Err(_) => answer = Running::Unknown,
    }
    for settings in folders {
        match lock_in(&root.join(settings)) {
            Running::Open => return Running::Open,
            Running::Unknown => answer = Running::Unknown,
            Running::Closed => {}
        }
    }
    answer
}

fn lock_in(settings: &Path) -> Running {
    // A folder that cannot be listed has not been looked into.
    if fs::read_dir(settings).is_err() {
        return Running::Unknown;
    }
    // Asked first: below a file, Windows answers "not found".
    let chromium = settings.join("Chromium");
    match fs::symlink_metadata(&chromium) {
        Ok(about) if about.is_dir() => {}
        Err(why) if why.kind() == ErrorKind::NotFound => return Running::Closed,
        _ => return Running::Unknown,
    }
    let mut answer = Running::Closed;
    // Windows, then Linux, where it is a link that leads nowhere.
    for name in ["lockfile", "SingletonLock"] {
        match fs::symlink_metadata(chromium.join(name)) {
            Ok(_) => return Running::Open,
            Err(why) if why.kind() == ErrorKind::NotFound => {}
            Err(_) => answer = Running::Unknown,
        }
    }
    answer
}

fn outside_staging(path: &Path) -> Result<(), Trouble> {
    if path.iter().any(|part| part.eq_ignore_ascii_case(STAGED)) {
        return Err(Trouble::PendingMigration);
    }
    Ok(())
}

fn eligible(root: &Path) -> Result<(), Trouble> {
    outside_staging(root)?;
    match fs::canonicalize(root) {
        Ok(path) => {
            outside_staging(&path)?;
            // Even an empty Saves may be waiting for the first slot to move into it.
            if path.file_name().is_some_and(|name| name.eq_ignore_ascii_case(portable::FOLDERS[1].1)) {
                if let Some(parent) = path.parent() {
                    migration_finished(parent)?;
                }
            }
        }
        Err(why) if why.kind() == ErrorKind::NotFound => return Ok(()),
        Err(why) => return Err(Trouble::NotRead(root.into(), why.to_string())),
    }
    migration_finished(root)
}

/// A direct selection bypasses the installation's cfg. A cfg can also name another installation's Saves.
fn eligible_source(source: &Path) -> Result<PathBuf, Trouble> {
    outside_staging(source)?;
    let path = fs::canonicalize(source).map_err(|why| Trouble::NotRead(source.into(), why.to_string()))?;
    outside_staging(&path)?;
    if let Some(parent) = path.parent() {
        migration_finished(parent)?;
    }
    Ok(path)
}

/// An empty staging folder can remain after success. Only a missing marker clears the installation.
fn migration_finished(root: &Path) -> Result<(), Trouble> {
    let staged = root.join(STAGED);
    match fs::symlink_metadata(&staged) {
        Ok(about) if about.is_dir() => {}
        Ok(_) => return Err(Trouble::Link(staged)),
        Err(why) if why.kind() == ErrorKind::NotFound => return Ok(()),
        Err(why) => return Err(Trouble::NotRead(staged, why.to_string())),
    }
    let marker = staged.join(portable::NAME);
    match fs::symlink_metadata(&marker) {
        Ok(_) => Err(Trouble::PendingMigration),
        Err(why) if why.kind() == ErrorKind::NotFound => Ok(()),
        Err(why) => Err(Trouble::NotRead(marker, why.to_string())),
    }
}

/// The folders of the saves and the settings, as they are named. None if this is not a folder of the older program.
fn named_folders(root: &Path) -> Result<Option<(PathBuf, Option<PathBuf>)>, Trouble> {
    let cfg = || PathBuf::from(portable::NAME);
    match fs::symlink_metadata(root.join(cfg())) {
        Ok(about) if about.is_file() => {
            let text = whole(&root.join(cfg()), about.len(), LARGEST_CFG);
            let text = text.map_err(|why| Trouble::NotRead(cfg(), format!("{why:?}")))?;
            let text = String::from_utf8_lossy(&text);
            // The older program passed over the mark that some editors put before the first line.
            let [_, saves, settings] = portable::read(text.trim_start_matches('\u{feff}'), Path::new("")).folders;
            Ok(Some((saves, Some(settings))))
        }
        Ok(_) => Err(Trouble::Link(cfg())),
        Err(why) if why.kind() != ErrorKind::NotFound => Err(Trouble::NotRead(cfg(), why.to_string())),
        Err(_) => {
            let has = |name: &str| fs::symlink_metadata(root.join(name)).is_ok();
            let [_, saves, settings] = portable::FOLDERS.map(|(_, folder)| folder);
            Ok(if has(saves) {
                Some((saves.into(), Some(settings.into())))
            } else if ["save", "companion", RECORDS].into_iter().any(has) {
                Some((PathBuf::new(), None))
            } else {
                None
            })
        }
    }
}

/// The path of a folder from the settings file, tidied, once it is certain that it is one and that no link leads there.
/// Of a whole path only the last folder is looked at: the rest is how the player's device is arranged.
fn folder(root: &Path, named: &Path) -> Result<PathBuf, Trouble> {
    let mut to = PathBuf::new();
    for part in named.components() {
        let stays = match part {
            // Also drops a slash at the end, behind which a link would be followed.
            _ if named.is_absolute() => {
                to.push(part);
                true
            }
            Component::CurDir => true,
            Component::ParentDir => to.pop(),
            Component::Normal(name) => {
                to.push(name);
                true
            }
            Component::Prefix(_) | Component::RootDir => false,
        };
        if !stays {
            return Err(Trouble::Leaves(named.into()));
        }
    }
    for at in to.ancestors().take(if named.is_absolute() { 1 } else { usize::MAX }) {
        match fs::symlink_metadata(root.join(at)) {
            Ok(about) if about.is_dir() => {}
            Ok(_) => return Err(Trouble::Link(at.into())),
            Err(why) if why.kind() == ErrorKind::NotFound => return Err(Trouble::Missing(at.into())),
            Err(why) => return Err(Trouble::NotRead(at.into(), why.to_string())),
        }
    }
    Ok(to)
}

/// Whether an import has replaced some saves and not the others. A list that cannot be read counts as one that says so.
fn import_stopped(settings: &Path) -> bool {
    let (folder, list) = (settings.join("import"), settings.join("import/list"));
    let is_missing = |path: &Path| fs::symlink_metadata(path).is_err_and(|why| why.kind() == ErrorKind::NotFound);
    if is_missing(&folder) || is_missing(&list) {
        return false;
    }
    let read = || {
        fs::symlink_metadata(&folder).ok().filter(Metadata::is_dir)?;
        let about = fs::symlink_metadata(&list).ok().filter(Metadata::is_file)?;
        serde_json::from_slice::<serde_json::Value>(&whole(&list, about.len(), LARGEST).ok()?).ok()
    };
    // "done": all saves were written. "kept": it was undone, but for saves that were newer.
    !read().is_some_and(|list| matches!(list["state"].as_str(), Some("done" | "kept")))
}

/// Reads a file of this size, unless it is larger than `most`.
fn whole(path: &Path, size: u64, most: u64) -> Result<Vec<u8>, Unread> {
    if size > most {
        return Err(Unread::TooLarge);
    }
    let mut bytes = Vec::new();
    let read = File::open(path).and_then(|file| file.take(most + 1).read_to_end(&mut bytes));
    match read {
        Err(why) => Err(Unread::Failed(why.to_string())),
        Ok(read) if read as u64 != size => Err(Unread::Failed("it changed while it was read".into())),
        Ok(_) => Ok(bytes),
    }
}

/// What a key names, and the largest file the older program made of it. None if it is not a save.
fn named(key: &str) -> Option<(Kind, u64)> {
    if !safe(key) || NOT_SAVES.iter().any(|end| key.ends_with(end)) {
        return None;
    }
    if key == RECORDS {
        return Some((Kind::PlayTime, LARGEST));
    }
    let (part, rest) = key.split_once('/')?;
    if part == "log" {
        return Some((Kind::Record, LARGEST));
    }
    let (_game, name) = rest.split_once('/')?;
    match part {
        "companion" => return Some((Kind::Record, LARGEST)),
        "save" => {}
        _ => return None,
    }
    match name {
        "battery.bin" => return Some((Kind::Battery, LARGEST)),
        "view-cartridge.json" => return Some((Kind::CartridgeMap, 4 << 20)),
        "slot-tags.json" => return Some((Kind::SlotTags, 64 << 10)),
        _ if proof::size_in(name).is_some() => return Some((Kind::Battery, LARGEST)),
        _ => {}
    }
    for place in Place::all() {
        if name == place.name() {
            return Some((Kind::State(place), LARGEST));
        }
        if name == place.picture() {
            return Some((Kind::Picture(place), LARGEST));
        }
    }
    let tag = name.strip_prefix("view-")?.strip_suffix(".json")?;
    let is_tag = (1..=64).contains(&tag.len()) && tag.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
    is_tag.then_some((Kind::Map, 256 << 10))
}

/// Reads a file as far as its kind can be checked, and notes what a state says of itself.
fn check(path: &Path, kind: Kind, most: u64, read: Reader, found: &mut Found) -> Result<(), Unread> {
    let bytes = whole(path, found.size, most)?;
    let damaged = |why: &str| Err(Unread::Damaged(why.into()));
    if bytes.is_empty() {
        // `Store` refuses it too: the device was full.
        return damaged("it is empty");
    }
    let json = |why: serde_json::Error| Unread::Damaged(why.to_string());
    match kind {
        Kind::State(_) => {
            let moment = state(&bytes, read)?;
            (found.copy, found.tag) = (moment.copy, moment.tag);
        }
        Kind::Battery => {
            if proof::size_in(&found.key).is_some_and(|size| size != bytes.len()) {
                return damaged("its name says another size");
            }
            // Memory of one value throughout is that of a new cartridge.
            let blank = bytes.windows(2).all(|two| two[0] == two[1]);
            if !blank && proof::of_key(&found.key).is_some_and(|proof| !proof(&bytes)) {
                return damaged("the game would not accept it");
            }
        }
        Kind::Picture(_) if !is_picture(&bytes) => return damaged("it is no whole PNG"),
        Kind::CartridgeMap | Kind::SlotTags => {
            serde_json::from_slice::<IgnoredAny>(&bytes).map_err(json)?;
        }
        Kind::PlayTime => {
            serde_json::from_slice::<BTreeMap<String, String>>(&bytes).map_err(json)?;
        }
        Kind::Picture(_) | Kind::Map | Kind::Record => {}
    }
    Ok(())
}

/// A state of the older program, or of this one, as `Saves` would read it. The second can lie in a folder that is synced
/// with another device.
fn state(bytes: &[u8], read: Reader) -> Result<Moment, Unread> {
    if let Some(moment) = Moment::unpack(bytes) {
        return Ok(moment);
    }
    match mdstate::read(bytes) {
        Err(Refusal::NotThis) => read(bytes),
        Err(Refusal::Newer) => {
            let version = u32::from_le_bytes([bytes[8], bytes[9], bytes[10], bytes[11]]);
            Err(Unread::OtherVersion(version.into()))
        }
        _ => Err(Unread::Damaged("it is cut short, or something in it has changed".into())),
    }
}

fn is_picture(bytes: &[u8]) -> bool {
    let read = || {
        let mut reader = png::Decoder::new(Cursor::new(bytes)).read_info().ok()?;
        let (width, height) = reader.info().size();
        if u64::from(width) * u64::from(height) > LARGEST_PICTURE {
            return None;
        }
        let mut pixels = vec![0; reader.output_buffer_size()?];
        reader.next_frame(&mut pixels).ok()
    };
    read().is_some()
}

struct Looking<'a> {
    root: &'a Path,
    /// The keys of the store, by their names in lower case.
    there: HashMap<String, String>,
    read: Reader,
    plan: Plan,
}

impl Looking<'_> {
    fn not_read(&mut self, path: PathBuf, why: io::Error) {
        self.plan.troubles.push(Trouble::NotRead(path, why.to_string()));
    }

    /// `folder` is a key, or "" for the folder of the saves. Of that one only the parts with saves are entered: a player
    /// can have named any folder.
    fn walk(&mut self, folder: &str) {
        let at = self.plan.saves.join(folder);
        let entries = match fs::read_dir(self.root.join(&at)) {
            Ok(entries) => entries,
            Err(why) => return self.not_read(at, why),
        };
        let mut names = Vec::new();
        for entry in entries {
            match entry.map(|entry| entry.file_name().into_string()) {
                Ok(Ok(name)) => names.push(name),
                Ok(Err(name)) => self.not_read(at.join(name), io::Error::other("its name is not valid Unicode")),
                Err(why) => self.not_read(at.clone(), why),
            }
        }
        names.sort();
        let is_part = |name: &str| PARTS.iter().any(|part| part.strip_suffix('/') == Some(name));
        let mut seen = HashMap::new();
        for name in names {
            let key = if folder.is_empty() { name } else { format!("{folder}/{name}") };
            if let Some(other) = seen.insert(key.to_lowercase(), key.clone()) {
                self.plan.troubles.push(Trouble::SameButCase(other, key.clone()));
            }
            let at = self.plan.saves.join(&key);
            match fs::symlink_metadata(self.root.join(&at)) {
                #[cfg(windows)]
                Ok(about) if windows::linked(&about) => self.plan.troubles.push(Trouble::Link(at)),
                Ok(about) if about.is_file() => self.file(key, at, &about),
                Ok(about) if about.is_dir() => {
                    if !folder.is_empty() || is_part(&key) {
                        self.walk(&key);
                        continue;
                    }
                    if key == COPYING {
                        self.plan.troubles.push(Trouble::UnfinishedCopy);
                    }
                    if is_part(&key.to_lowercase()) {
                        self.plan.troubles.push(Trouble::SameButCase(key.clone(), key.to_lowercase()));
                    }
                    self.file(format!("{key}/"), at, &about);
                }
                Ok(_) => self.plan.troubles.push(Trouble::Link(at)),
                Err(why) => self.not_read(at, why),
            }
        }
    }

    fn file(&mut self, key: String, path: PathBuf, about: &Metadata) {
        let kind = named(&key);
        let mut found = Found {
            path,
            kind: kind.map(|(kind, _)| kind),
            size: if about.is_file() { about.len() } else { 0 },
            time: about.modified().map_or(0, millis),
            copy: String::new(),
            tag: String::new(),
            verdict: Verdict::Unknown,
            key,
        };
        if let Some((kind, most)) = kind {
            let checked = check(&self.root.join(&found.path), kind, most, self.read, &mut found);
            found.verdict = match (checked, self.there.get(&found.key.to_lowercase())) {
                (Err(why), _) => Verdict::Unread(why),
                (Ok(()), Some(there)) => Verdict::Conflict(there.clone()),
                (Ok(()), None) => Verdict::Fits,
            };
        } else if named(&found.key.to_lowercase()).is_some() {
            // On Windows the older program did find it.
            self.plan.troubles.push(Trouble::SameButCase(found.key.clone(), found.key.to_lowercase()));
        }
        let mut parts = found.key.split('/');
        let game = match (parts.next(), parts.next(), parts.next()) {
            (Some("save" | "companion"), Some(game), Some(_)) => Some(game.to_string()),
            _ => None,
        };
        match game {
            Some(game) => self.plan.games.entry(game).or_default().push(found),
            None => self.plan.others.push(found),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::picture::small_png;
    use std::io::Write;
    use std::time::{Duration, SystemTime, UNIX_EPOCH};

    const TIME: u64 = 1_766_620_800_000;

    /// A folder of its own for each test, below the system's temporary one.
    fn folder_for(name: &str) -> PathBuf {
        let since = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let root = std::env::temp_dir().join(format!("mdcompanion-legacy-{name}-{}-{since}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        root
    }

    fn put(root: &Path, path: &str, bytes: &[u8]) {
        let at = root.join(path);
        fs::create_dir_all(at.parent().unwrap()).unwrap();
        let mut file = File::create(at).unwrap();
        file.write_all(bytes).unwrap();
        file.set_modified(UNIX_EPOCH + Duration::from_millis(TIME)).unwrap();
    }

    fn everything(folder: &Path) -> BTreeMap<PathBuf, (Vec<u8>, SystemTime)> {
        let mut out = BTreeMap::new();
        for at in fs::read_dir(folder).unwrap().map(|entry| entry.unwrap().path()) {
            if at.is_dir() {
                out.extend(everything(&at));
            } else {
                let time = fs::metadata(&at).unwrap().modified().unwrap();
                out.insert(at.clone(), (fs::read(&at).unwrap(), time));
            }
        }
        out
    }

    fn state_file(version: u32, header: &str) -> Vec<u8> {
        [&b"SFRS"[..], &version.to_le_bytes(), &(header.len() as u32).to_le_bytes(), header.as_bytes()].concat()
    }

    /// Stands in for the reader of old states, for states without arrays.
    fn reader(bytes: &[u8]) -> Result<Moment, Unread> {
        let word = |at: usize| match bytes.get(at..at + 4) {
            Some(word) => Ok(u32::from_le_bytes(word.try_into().unwrap())),
            None => Err(Unread::CutShort),
        };
        if !bytes.starts_with(b"SFRS") {
            return Err(Unread::Damaged("not a saved state".into()));
        }
        if word(4)? != 2 {
            return Err(Unread::OtherVersion(word(4)?.into()));
        }
        let header = bytes.get(12..12 + word(8)? as usize).ok_or(Unread::CutShort)?;
        let header: serde_json::Value = serde_json::from_slice(header).map_err(|why| Unread::Damaged(why.to_string()))?;
        let text = |name: &str| header[name].as_str().unwrap_or_default().to_string();
        Ok(Moment { copy: text("copy"), tag: text("tag"), ..Default::default() })
    }

    /// The plan of `root`, for a store in a folder that is not there. Nothing below `all` may change.
    fn seen(all: &Path, root: &Path, there: &[&str]) -> Plan {
        let before = everything(all);
        let there: Vec<String> = there.iter().map(|key| key.to_string()).collect();
        let plan = look(root, &all.join("not there"), &there, reader).unwrap();
        assert!(!before.is_empty());
        assert_eq!(everything(all), before);
        plan
    }

    #[test]
    fn folders_that_lie_in_one_another() {
        let all = folder_for("nested");
        let root = all.join("program");
        put(&root, portable::NAME, b"[folders]\nsaves = Saves\nsettings = Nest/Settings\n");
        put(&root, "Saves/save/game/battery.bin", &[1, 2]);
        put(&root, "Nest/Settings/settings.json", b"{}");
        put(&root, "Saves 2/note", b"note");
        let before = everything(&all);
        // The installation, and its saves folder selected by itself.
        for selected in [root.clone(), root.join("Saves")] {
            let plan = |target: &str| look(&selected, &root.join(target), &[], reader).unwrap();
            // "" is the installation: the older folders lie in it.
            let nested = ["Saves/new/deeper", "Saves/save", "", "Nest", "Nest/Settings", "Nest/Settings/new"];
            for target in nested {
                let plan = plan(target);
                assert_eq!(plan.troubles, [Trouble::Nested], "{target}");
                assert!(plan.games.is_empty() && plan.others.is_empty(), "{target}");
            }
            assert_eq!(plan("Saves").troubles, [Trouble::SameFolder]);
            for target in ["Saves 2", "Saves 3", "new/deeper", "Nest/beside", "../beside"] {
                let plan = plan(target);
                assert!(plan.troubles.is_empty(), "{target}: {:?}", plan.troubles);
                assert_eq!(found(&plan, "save/game/battery.bin").verdict, Verdict::Fits, "{target}");
            }
        }
        assert_eq!(everything(&all), before);
    }

    #[test]
    fn the_default_settings_folder_left_behind() {
        let all = folder_for("left-behind");
        let root = all.join("program");
        put(&root, "Saves/save/game/battery.bin", &[1, 2]);
        put(&root, "Nest/Mine/settings.json", b"{}");
        put(&root, "Settings 2/note", b"note");
        put(&all, "mine/settings.json", b"{}");
        let mine = all.join("mine");
        // Without the default folder first, then with it.
        for left in [false, true] {
            if left {
                put(&root, "Settings/there/note", b"note");
            }
            for named in ["Nest/Mine", mine.to_str().unwrap()] {
                put(&root, portable::NAME, format!("[folders]\nsaves = Saves\nsettings = {named}\n").as_bytes());
                let before = everything(&all);
                // The installation, and its saves folder selected by itself.
                for selected in [root.clone(), root.join("Saves")] {
                    let plan = |target: &str| look(&selected, &root.join(target), &[], reader).unwrap();
                    let whole = |target: &str| {
                        let plan = plan(target);
                        assert!(plan.troubles.is_empty(), "{named} {target}: {:?}", plan.troubles);
                        assert_eq!(found(&plan, "save/game/battery.bin").verdict, Verdict::Fits, "{named} {target}");
                    };
                    for target in ["Settings", "Settings/there", "Settings/new"] {
                        if left {
                            let plan = plan(target);
                            assert_eq!(plan.troubles, [Trouble::Nested], "{named} {target}");
                            assert!(plan.games.is_empty() && plan.others.is_empty(), "{named} {target}");
                        } else {
                            whole(target);
                        }
                    }
                    // Around it, as around the saves.
                    assert_eq!(plan("").troubles, [Trouble::Nested], "{named}");
                    whole("Settings 2");
                    whole("new");
                }
                assert_eq!(everything(&all), before);
            }
        }
    }

    /// With made-up answers: a test may not create a link.
    #[test]
    fn only_what_is_plainly_not_there_is_passed_over() {
        let not_found = || io::Error::from(ErrorKind::NotFound);
        let denied = || io::Error::from(ErrorKind::PermissionDenied);
        assert!(absent::<()>(not_found(), Err(not_found())).is_ok());
        // A link that leads nowhere.
        assert!(absent(not_found(), Ok(())).is_err());
        assert_eq!(absent::<()>(not_found(), Err(denied())).unwrap_err().kind(), ErrorKind::PermissionDenied);
        assert_eq!(absent::<()>(denied(), Err(not_found())).unwrap_err().kind(), ErrorKind::PermissionDenied);
    }

    #[test]
    fn a_saves_folder_by_itself_beside_what_cannot_be_read() {
        let all = folder_for("beside");
        put(&all, "copy/save/game/battery.bin", &[1, 2]);
        let plan = seen(&all, &all.join("copy"), &[]);
        assert!(plan.troubles.is_empty(), "{:?}", plan.troubles);
        assert_eq!(found(&plan, "save/game/battery.bin").verdict, Verdict::Fits);
        // A folder where the settings file belongs.
        put(&all, &format!("{}/note", portable::NAME), b"note");
        let plan = seen(&all, &all.join("copy"), &[]);
        assert!(matches!(plan.troubles.as_slice(), [Trouble::NotRead(..)]), "{:?}", plan.troubles);
        assert!(plan.games.is_empty() && plan.others.is_empty());
    }

    fn found<'a>(plan: &'a Plan, key: &str) -> &'a Found {
        plan.games.values().flatten().chain(&plan.others).find(|found| found.key == key).unwrap()
    }

    fn cfg(root: &Path, saves: &str) {
        put(root, portable::NAME, format!("[folders]\r\nsaves = {saves}\r\nsettings = Settings\r\n").as_bytes());
    }

    #[test]
    fn a_good_set() {
        let root = folder_for("good");
        cfg(&root, "Saves");
        let picture = small_png(&[9; 32 * 32 * 4], 32, 32).unwrap();
        let state = state_file(2, r#"{"tag":"play1","copy":"0011AABB-1f00"}"#);
        let good: [(&str, Kind, &[u8]); 11] = [
            ("save/game/battery.bin", Kind::Battery, &[1, 2, 3]),
            ("save/game/state11.bin", Kind::State(Place::Slot(11)), &state),
            ("save/game/auto2.bin", Kind::State(Place::Auto(2)), &state),
            ("save/game/exit.bin", Kind::State(Place::Exit), &state),
            ("save/game/thumb11.png", Kind::Picture(Place::Slot(11)), &picture),
            ("save/game/slot-tags.json", Kind::SlotTags, br#"["play1",null]"#),
            ("save/game/view-play1.json", Kind::Map, b"1;16:4:4:3,2"),
            ("save/game/view-cartridge.json", Kind::CartridgeMap, br#"{"version":1,"snapshots":[]}"#),
            ("companion/other/log/play1/events/000001", Kind::Record, b"{}\n"),
            ("log/play1/meta", Kind::Record, b"{}"),
            ("records.json", Kind::PlayTime, br#"{"psc.timePlayed":"{}"}"#),
        ];
        for (key, _, bytes) in good {
            put(&root, &format!("Saves/{key}"), bytes);
        }
        for key in ["save/game/state12.bin", "save/game/state1.bin.partial", "companion/other/map.kept1", "meta/rom-sources"] {
            put(&root, &format!("Saves/{key}"), b"?");
        }
        let plan = seen(&root, &root, &["save/another/battery.bin"]);
        assert!(plan.troubles.is_empty(), "{:?}", plan.troubles);
        for (key, kind, bytes) in good {
            let found = found(&plan, key);
            assert_eq!((found.kind, &found.verdict), (Some(kind), &Verdict::Fits), "{key}");
            assert_eq!((found.size, found.time), (bytes.len() as u64, TIME), "{key}");
            assert_eq!(found.path, Path::new("Saves").join(key));
        }
        assert_eq!(found(&plan, "save/game/exit.bin").copy, "0011AABB-1f00");
        assert_eq!(found(&plan, "save/game/exit.bin").tag, "play1");
        for key in ["save/game/state12.bin", "save/game/state1.bin.partial", "companion/other/map.kept1", "meta/"] {
            assert_eq!(found(&plan, key).verdict, Verdict::Unknown, "{key}");
        }
        assert_eq!(plan.games.keys().collect::<Vec<_>>(), ["game", "other"]);

        // The folder of the saves by itself.
        let alone = seen(&root, &root.join("Saves"), &[]);
        assert_eq!(found(&alone, "save/game/battery.bin").path, Path::new("save/game/battery.bin"));
        assert!(look(&root.join("Saves/meta"), &root, &[], reader).is_none());
    }

    #[test]
    fn what_cannot_be_read() {
        let root = folder_for("unread");
        cfg(&root, "Saves");
        let state = state_file(2, r#"{"tag":"play1"}"#);
        put(&root, "Saves/save/game/state0.bin", &state[..state.len() - 1]);
        put(&root, "Saves/save/game/state1.bin", &state_file(1, "{}"));
        put(&root, "Saves/save/game/state2.bin", b"something else");
        put(&root, "Saves/save/game/state3.bin", &vec![0; LARGEST as usize + 1]);
        put(&root, "Saves/save/game/state4.bin", b"MDSTATE\0\x09\0\0\0");
        put(&root, "Saves/save/game/state5.bin", &state);
        put(&root, "Saves/save/game/battery.bin", b"");
        put(&root, "Saves/save/game/thumb0.png", b"\x89PNG");
        put(&root, "Saves/save/phantasy-star-4/battery.bin", &[1, 2, 3]);
        let plan = seen(&root, &root, &["save/game/state0.bin"]);
        let unread = |key: &str| match &found(&plan, key).verdict {
            Verdict::Unread(why) => why.clone(),
            other => panic!("{key}: {other:?}"),
        };
        assert_eq!(unread("save/game/state0.bin"), Unread::CutShort);
        assert_eq!(unread("save/game/state1.bin"), Unread::OtherVersion(1));
        assert_eq!(unread("save/game/state3.bin"), Unread::TooLarge);
        assert_eq!(unread("save/game/state4.bin"), Unread::OtherVersion(9));
        let damaged = ["game/state2.bin", "game/battery.bin", "game/thumb0.png", "phantasy-star-4/battery.bin"];
        for key in damaged {
            assert!(matches!(unread(&format!("save/{key}")), Unread::Damaged(_)), "{key}");
        }
        assert_eq!(found(&plan, "save/game/state5.bin").verdict, Verdict::Fits);
    }

    #[test]
    fn what_the_store_holds_already() {
        let root = folder_for("conflict");
        cfg(&root, "Saves");
        for name in ["state0.bin", "state1.bin", "state2.bin"] {
            put(&root, &format!("Saves/save/game/{name}"), &state_file(2, "{}"));
        }
        let plan = seen(&root, &root, &["save/game/state0.bin", "save/Game/STATE1.BIN"]);
        let verdict = |n: u8| &found(&plan, &format!("save/game/state{n}.bin")).verdict;
        assert_eq!(verdict(0), &Verdict::Conflict("save/game/state0.bin".into()));
        assert_eq!(verdict(1), &Verdict::Conflict("save/Game/STATE1.BIN".into()));
        assert_eq!(verdict(2), &Verdict::Fits);
    }

    #[test]
    fn names_that_differ_only_in_case() {
        let root = folder_for("case");
        cfg(&root, "Saves");
        put(&root, "Saves/save/game/State0.bin", &state_file(2, "{}"));
        let plan = seen(&root, &root, &[]);
        let names = Trouble::SameButCase("save/game/State0.bin".into(), "save/game/state0.bin".into());
        assert_eq!(plan.troubles, [names]);
        assert_eq!(found(&plan, "save/game/State0.bin").verdict, Verdict::Unknown);

        // This program's "saves" is the older "Saves" where the system does not tell them apart.
        let there = ["save/game/state0.bin".to_string()];
        let before = everything(&root);
        for name in ["Saves", "saves"] {
            let target = root.join(name);
            let is_same = target.exists();
            let plan = look(&root, &target, &there, reader).unwrap();
            assert_eq!(plan.troubles.contains(&Trouble::SameFolder), is_same, "{name}");
        }
        assert_eq!(everything(&root), before);
    }

    #[test]
    fn folders_the_settings_file_names() {
        let all = folder_for("folders");
        let root = all.join("program");
        put(&all, "elsewhere/save/game/battery.bin", &[1, 2]);
        put(&root, "My saves/save/game/battery.bin", &[3, 4]);

        cfg(&root, "../elsewhere");
        let plan = seen(&all, &root, &[]);
        assert_eq!(plan.troubles, [Trouble::Leaves("../elsewhere".into())]);
        assert!(plan.games.is_empty() && plan.others.is_empty());

        // By its whole path, as the older program wrote it for a folder outside its own.
        let elsewhere = all.join("elsewhere");
        cfg(&root, elsewhere.to_str().unwrap());
        let plan = seen(&all, &root, &[]);
        assert!(plan.troubles.is_empty(), "{:?}", plan.troubles);
        assert_eq!(plan.saves, elsewhere);
        let battery = found(&plan, "save/game/battery.bin");
        assert_eq!(fs::read(root.join(&battery.path)).unwrap(), [1, 2]);

        // With the mark some editors put first, and a detour that stays inside.
        put(&root, portable::NAME, "\u{feff}[folders]\nsaves = ./other/../My saves/\n".as_bytes());
        let plan = seen(&all, &root, &[]);
        assert_eq!((plan.saves.as_path(), plan.troubles.as_slice()), (Path::new("My saves"), &[][..]));
        assert_eq!(found(&plan, "save/game/battery.bin").verdict, Verdict::Fits);

        cfg(&root, "Gone");
        assert_eq!(seen(&all, &root, &[]).troubles, [Trouble::Missing("Gone".into())]);
    }

    #[test]
    fn no_partial_plan_while_the_older_folder_is_being_moved() {
        let root = folder_for("moving");
        let staged = root.join(STAGED);
        cfg(&root, "Saves");
        put(&root, "Saves/companion/game/note", b"note");
        put(&staged, "Saves/save/game/battery.bin", &[1, 2]);
        // A copy without its final cfg is not ready to move. Only the original is eligible.
        assert!(seen(&root, &root, &[]).troubles.is_empty());
        assert_eq!(seen(&root, &staged, &[]).troubles, [Trouble::PendingMigration]);
        cfg(&staged, "Saves");
        for selection in [root.clone(), root.join("Saves"), staged.clone(), staged.join("Saves")] {
            let plan = seen(&root, &selection, &[]);
            assert_eq!(plan.troubles, [Trouble::PendingMigration]);
            assert!(plan.games.is_empty() && plan.others.is_empty());
        }
    }

    #[test]
    fn an_unusable_staging_path_does_not_count_as_a_missing_marker() {
        let root = folder_for("blocked");
        put(&root, "Saves/save/game/battery.bin", &[1, 2]);
        put(&root, STAGED, b"?");
        let plan = seen(&root, &root, &[]);
        assert_eq!(plan.troubles, [Trouble::Link(root.join(STAGED))]);
        assert!(plan.games.is_empty() && plan.others.is_empty());
    }

    #[test]
    fn what_the_older_program_left_unfinished() {
        let root = folder_for("unfinished");
        cfg(&root, "Saves");
        put(&root, "Saves/save/game/battery.bin", &[1, 2]);
        for (state, stopped) in [("undo", true), ("done", false), ("kept", false)] {
            put(&root, "Settings/import/list", format!(r#"{{"state":"{state}"}}"#).as_bytes());
            assert_eq!(seen(&root, &root, &[]).troubles.contains(&Trouble::StoppedImport), stopped, "{state}");
        }
        fs::create_dir(root.join("Saves").join(COPYING)).unwrap();
        assert_eq!(seen(&root, &root, &[]).troubles, [Trouble::UnfinishedCopy]);
    }

    #[test]
    fn two_looks_are_equal_until_a_save_changes() {
        let root = folder_for("twice");
        cfg(&root, "Saves");
        put(&root, "Saves/save/game/battery.bin", &[1, 2]);
        put(&root, "Saves/save/other/battery.bin", &[3, 4]);
        let first = seen(&root, &root, &[]);
        assert_eq!(seen(&root, &root, &[]), first);

        // `put` gives the same time again: only the size differs.
        put(&root, "Saves/save/game/battery.bin", &[5, 6, 7]);
        let second = seen(&root, &root, &[]);
        assert_ne!(second, first);

        let save = File::options().write(true).open(root.join("Saves/save/game/battery.bin")).unwrap();
        save.set_modified(UNIX_EPOCH + Duration::from_millis(TIME + 60_000)).unwrap();
        drop(save);
        assert_ne!(seen(&root, &root, &[]), second);
    }

    /// `running` of `root`. No file below `all` may change.
    fn asked(all: &Path, root: &Path) -> Running {
        let before = everything(all);
        let answer = running(root);
        assert!(!before.is_empty());
        assert_eq!(everything(all), before);
        answer
    }

    #[test]
    fn open_in_the_named_or_the_default_settings_folder() {
        for lock in ["Mine/Chromium/lockfile", "Settings/Chromium/lockfile", "Mine/Chromium/SingletonLock"] {
            let root = folder_for("open");
            put(&root, portable::NAME, b"[folders]\nsettings = Mine\n");
            put(&root, "Mine/settings.json", b"{}");
            assert_eq!(asked(&root, &root), Running::Closed, "{lock}");
            put(&root, lock, b"");
            assert_eq!(asked(&root, &root), Running::Open, "{lock}");
        }
    }

    #[test]
    fn closed_or_it_cannot_be_told() {
        let root = folder_for("closed");
        cfg(&root, "Saves");
        // No settings folder anywhere.
        assert_eq!(asked(&root, &root), Running::Unknown);
        assert_eq!(asked(&root, &root.join("not there")), Running::Unknown);

        put(&root, "Settings/settings.json", b"{}");
        assert_eq!(asked(&root, &root), Running::Closed);
        put(&root, "Settings/Chromium/Preferences", b"{}");
        assert_eq!(asked(&root, &root), Running::Closed);

        // The named folder is not there, though the default one is.
        put(&root, portable::NAME, b"[folders]\nsettings = Gone\n");
        assert_eq!(asked(&root, &root), Running::Unknown);
        put(&root, "Settings/Chromium/lockfile", b"");
        assert_eq!(asked(&root, &root), Running::Open);
    }

    #[test]
    fn a_file_where_the_browser_folder_belongs() {
        let root = folder_for("blocked-lock");
        cfg(&root, "Saves");
        put(&root, "Settings/Chromium", b"?");
        assert_eq!(asked(&root, &root), Running::Unknown);
    }

    #[test]
    fn open_asked_of_the_saves_folder() {
        let all = folder_for("open-saves");
        let root = all.join("program");
        let saves = root.join("Saves");
        cfg(&root, "Saves");
        put(&root, "Saves/save/game/battery.bin", &[1, 2]);
        put(&root, "Settings/settings.json", b"{}");
        assert_eq!(asked(&all, &saves), Running::Closed);
        put(&root, "Settings/Chromium/lockfile", b"");
        assert_eq!(asked(&all, &saves), Running::Open);

        // The installation around it keeps its saves elsewhere.
        cfg(&root, "My saves");
        put(&root, "My saves/save/game/battery.bin", &[3, 4]);
        assert_eq!(asked(&all, &saves), Running::Unknown);

        // No installation around it.
        put(&all, "elsewhere/save/game/battery.bin", &[5, 6]);
        assert_eq!(asked(&all, &all.join("elsewhere")), Running::Unknown);
    }
}
