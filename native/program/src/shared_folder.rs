// SPDX-License-Identifier: GPL-3.0-only
//! Syncs the saves with a folder that a sync app mirrors to other devices.
//!
//! Which of two different saves is newer is decided by history, not by clocks: each device records the marks of a save's
//! contents in the order it had them, for itself and in the folder (`devices/<name>.json`). A save that some device had
//! before the other one is older, unless the player went back to it (`Sync::later`). Without such a record, for example
//! because a sync app delivers it after the save, a save that changed in the folder since the last sync is newer than an
//! unchanged one here. If both changed, the later time wins.
//!
//! A save is replaced without a copy only when it was certainly the one before. Otherwise it is put aside on this device
//! and offered in a free state slot (`Saves::place_earlier`).
//!
//! Nothing in the folder is deleted. A save removed on this device stays there, and comes back once another device has
//! changed it or the player brings the game back (`returned`). Two cartridge saves of different sizes that can both be whole
//! belong to two editions of the game: neither replaces the other, and each has a name of its own on either side
//! (`Sync::edition`). New contents are written under a temporary name first, so that an interrupted write replaces nothing.
//! The first of a game's cartridge saves has the same file name there as in older versions.

use crate::disk::{self, safe, Disk};
use crate::keeper::Keeper;
use crate::proof;
use crate::saves::Moment;
use crate::settings::{RECORDS, TIME_PLAYED};
use crate::store::{self, beside, mark, plays_shared, Brought, Kept, Store, Trouble};
use serde::{Deserialize, Serialize};
use std::collections::hash_map::RandomState;
use std::collections::{BTreeMap, BTreeSet};
use std::hash::{BuildHasher, Hasher};
use std::io;
use std::sync::{Mutex, MutexGuard};

/// The key of this device's own record.
pub const SEEN: &str = "folder-seen.json";
const DEVICES: &str = "devices";
const PARTS: [&str; 2] = ["save", "companion"];
/// How many contents of each save are remembered.
const MOST: usize = 16;
/// Devices that share a folder, and the size of one's record. Real ones stay far below both.
const MOST_DEVICES: usize = 32;
const MOST_RECORD: usize = 2 << 20;
/// A file changed less than this many milliseconds ago may change again without a new size or time.
const FRESH: u64 = 5000;

type Mark = (u32, u32);

#[derive(Default, Serialize, Deserialize)]
struct Known {
    #[serde(default)]
    device: String,
    /// The folder of the last sync. Used only on this device.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    folder: String,
    #[serde(default)]
    saves: BTreeMap<String, Past>,
}

#[derive(Clone, Default, PartialEq, Serialize, Deserialize)]
struct Past {
    /// Names, sizes and times of its files in the folder when both sides were last equal. Used only on this device.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    files: String,
    /// Length, checksum and save time of its contents, oldest first.
    had: Vec<(u32, u32, u64)>,
    /// The older of two files that hold this state in the folder (`Sync::theirs`). `had` forgets it after `MOST` saves.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    passed: Option<Mark>,
    /// What the folder held when the player removed the save here.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    removed: Option<Mark>,
    /// The folder's save that this device was about to take. If the program ended before `had` was stored, this tells that
    /// the save here came from there.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    coming: Option<Mark>,
    /// The last sync was with another folder.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    elsewhere: bool,
}

impl Past {
    fn place(&self, of: Mark) -> Option<usize> {
        self.had.iter().rposition(|(length, sum, _)| (*length, *sum) == of)
    }

    fn last(&self) -> Option<Mark> {
        self.had.last().map(|(length, sum, _)| (*length, *sum))
    }

    fn add(&mut self, (length, sum): Mark, time: u64) {
        if self.last() != Some((length, sum)) {
            self.had.push((length, sum, time));
            self.had.drain(..self.had.len().saturating_sub(MOST));
        }
    }

    /// How often it changed between `a` and `b`, with `now` after all that is recorded, and which of them it ended with.
    fn changes(&self, a: Mark, b: Mark, now: Option<Mark>) -> (usize, Option<Mark>) {
        let had = self.had.iter().map(|&(length, sum, _)| (length, sum));
        let mut both: Vec<Mark> = had.chain(now).filter(|m| [a, b].contains(m)).collect();
        both.dedup();
        (both.len().saturating_sub(1), both.last().copied())
    }

    /// How many contents come more than once: the player went back so often.
    fn repeats(&self) -> usize {
        let once: BTreeSet<Mark> = self.had.iter().map(|(length, sum, _)| (*length, *sum)).collect();
        self.had.len() - once.len()
    }

    /// Adopts the history of a device that now has the same save and saw the player go back to earlier saves more often.
    /// Contents that only this device has recorded are kept as older ones.
    fn learn(&mut self, theirs: &Past) {
        if self.last().is_some() && self.last() == theirs.last() && theirs.repeats() > self.repeats() {
            self.had.retain(|&(length, sum, _)| theirs.place((length, sum)).is_none());
            self.had.extend(&theirs.had);
            self.had.drain(..self.had.len().saturating_sub(MOST));
        }
    }
}

/// The part of a key before the name.
fn folder_of(key: &str) -> &str {
    &key[..key.rfind('/').map_or(0, |at| at + 1)]
}

/// What a device recorded of a save. A cartridge's save can have had either of its names in the folder, so the records under
/// all of them count: contents of other sizes never compare equal.
fn pasts<'a>(known: &'a Known, key: &'a str) -> impl Iterator<Item = &'a Past> + 'a {
    let all = known.saves.iter().filter(move |entry| {
        let other: &str = entry.0;
        other == key || proof::is_cartridge(key) && proof::is_cartridge(other) && folder_of(other) == folder_of(key)
    });
    all.map(|entry| entry.1)
}

/// The key under which this device's record follows its save `key`, now of this length: the name that the save has in the
/// folder.
fn told_under(saves: &BTreeMap<String, Past>, key: &str, length: usize) -> String {
    let follows = |past: &Past| past.last().is_some_and(|last| last.0 as usize == length);
    if !proof::is_cartridge(key) || saves.get(key).is_some_and(follows) {
        return key.into();
    }
    let mut others = saves.iter().filter(|entry| proof::is_cartridge(entry.0) && folder_of(entry.0) == folder_of(key));
    others.find(|entry| follows(entry.1)).map_or(key.into(), |entry| entry.0.clone())
}

/// Result of a sync.
#[derive(Debug, Default, PartialEq)]
pub struct Synced {
    pub taken: usize,
    pub sent: usize,
    /// Saves that could not be read or written, and are unchanged on both sides.
    pub failed: usize,
    /// In-game saves here that were not copied: the folder has one of another size, and this one's size is not that of a whole
    /// save, so it has no name of its own.
    pub differ: usize,
    /// An in-game save got a name of its own beside one of another size.
    pub sizes: bool,
    /// The folder has a newer save of the game being played. A sync after the game is closed takes it.
    pub waiting: bool,
    /// It ended early (`Reach::All`). What is done is recorded, and the next sync does the rest.
    pub cut: bool,
    /// The time played, merged from both sides, in the format of the settings.
    pub played: Option<String>,
}

/// The id of the game being played. Its saves are sent to the folder, but none is replaced here.
pub type Running = Mutex<Option<String>>;

/// What a sync covers.
#[derive(Clone, Copy)]
pub enum Reach<'a> {
    /// The saves of every game, unless this becomes true meanwhile: then the sync ends after the save it is at.
    All(&'a (dyn Fn() -> bool + std::marker::Sync)),
    /// The saves under these ids only: those of one game.
    Game(&'a [&'a str]),
}

struct Sync<'a> {
    /// This device's record as it is stored.
    before: BTreeMap<String, Past>,
    keeper: &'a Keeper,
    folder: &'a dyn Disk,
    running: &'a Running,
    files: BTreeSet<String>,
    /// The saves of this device.
    here: BTreeMap<String, Mark>,
    own: Known,
    others: Vec<Known>,
    /// The cartridge saves done, by the names of their sizes.
    editions: BTreeSet<String>,
    done: Synced,
}

/// Syncs both sides. An error concerns the whole sync, not one save.
pub fn sync(keeper: &Keeper, folder: &dyn Disk, reach: Reach, played: Option<&str>, running: &Running) -> Result<Synced, Trouble> {
    let stopped = || matches!(reach, Reach::All(stop) if stop());
    let parts: Vec<String> = match reach {
        Reach::All(_) => PARTS.map(String::from).into(),
        Reach::Game(ids) => ids.iter().flat_map(|id| PARTS.map(|part| format!("{part}/{id}"))).collect(),
    };
    let mut files = BTreeSet::new();
    for part in &parts {
        files.extend(folder.list(part).map_err(Trouble::Unreadable)?);
    }
    let mut own = record(&keeper.store())?.unwrap_or_default();
    let before = own.saves.clone();
    if own.device.is_empty() {
        own.device = format!("{:016x}", RandomState::new().build_hasher().finish());
    }
    let own_file = format!("{DEVICES}/{}.json", own.device);
    let mut others = Vec::new();
    let devices = folder.list(DEVICES).map_err(Trouble::Unreadable)?;
    for path in devices.iter().filter(|path| **path != own_file && path.ends_with(".json")).take(MOST_DEVICES) {
        if folder.stamp(path).is_some_and(|(size, _)| size > MOST_RECORD as u64) {
            continue;
        }
        let file = folder.read(path).map_err(Trouble::Unreadable)?.filter(|f| f.bytes.len() <= MOST_RECORD);
        // One that is still being copied does not parse. The next sync reads it again.
        let Some(mut known) = file.and_then(|f| serde_json::from_slice::<Known>(&f.bytes).ok()) else { continue };
        for past in known.saves.values_mut() {
            past.had.drain(..past.had.len().saturating_sub(MOST));
        }
        others.push(known);
    }
    // The last sync ended while it took a save. This comes before the others' records, which may tell of later changes.
    for (key, past) in &mut own.saves {
        let Some(coming) = past.coming else { continue };
        let mut places = vec![key.clone()];
        if proof::is_cartridge(key) {
            // It can have the other name here.
            let names = [proof::SHARED.to_string(), proof::sized(coming.0 as usize)];
            places.extend(names.iter().map(|name| format!("{}{name}", folder_of(key))));
        }
        let (mut came, mut unread) = (None, false);
        for place in &places {
            match keeper.get(place, None) {
                Ok(Some(ours)) if mark(&ours.bytes) == coming => came = Some(ours.time),
                Ok(_) | Err(Trouble::Damaged) => {}
                Err(_) => unread = true,
            }
        }
        if let Some(time) = came {
            past.add(coming, time);
            // The cached file times describe the save before the interruption.
            past.files.clear();
        } else if unread {
            // Retry this save next time without losing its history.
            continue;
        }
        past.coming = None;
    }
    for known in &others {
        for (key, theirs) in &known.saves {
            if let Some(past) = own.saves.get_mut(key) {
                past.learn(theirs);
            }
        }
    }
    let mut keys = BTreeSet::new();
    for part in &parts {
        keys.extend(keeper.store().keys(&format!("{part}/"))?.into_iter().filter(|key| travels(key)));
    }
    let mut here = BTreeMap::new();
    let mut told = Known { device: own.device.clone(), saves: own.saves.clone(), ..Known::default() };
    for key in &keys {
        if stopped() {
            // Nothing is changed yet, on either side.
            return Ok(Synced { cut: true, ..Synced::default() });
        }
        if let Ok(Some(ours)) = keeper.get(key, None) {
            here.insert(key.clone(), mark(&ours.bytes));
            if !ours.earlier {
                let under = told_under(&told.saves, key, ours.bytes.len());
                told.saves.entry(under).or_default().add(mark(&ours.bytes), ours.time);
            }
        }
    }
    // The record goes first: a sync app may deliver files in the order they were written, and the other devices need the
    // record to judge the saves. If this fails, they decide without it.
    let _ = publish(folder, &own_file, told);
    keys.extend(files.iter().filter_map(|path| key_of(path)));
    // Of two saves here the one with the higher number counts as newer, and each save taken gets the next number.
    let mut keys: Vec<String> = keys.into_iter().filter(|key| travels(key)).collect();
    keys.sort_by_cached_key(|key| made_at(&others, folder, &files, key));
    let mut sync = Sync { keeper, folder, running, files, here, before, own, others, editions: BTreeSet::new(), done: Synced::default() };
    for key in &keys {
        if stopped() {
            sync.done.cut = true;
            break;
        }
        if sync.own.saves.get(key).is_some_and(|past| past.coming.is_some()) || sync.step(key).is_err() {
            sync.done.failed += 1;
        }
    }
    if !sync.done.cut && matches!(reach, Reach::All(_)) {
        sync.done.played = records(folder, played);
    }
    let Sync { mut own, done, before, .. } = sync;
    {
        let mut store = keeper.store();
        // The player may have started a game anew meanwhile (`forget`): that change stays.
        if let Some(now) = record(&store)? {
            own.saves.retain(|key, _| !before.contains_key(key) || now.saves.contains_key(key));
            own.saves.extend(now.saves.into_iter().filter(|(key, past)| before.get(key) != Some(past)));
        }
        store.set(SEEN, &serde_json::to_vec(&own).unwrap_or_default())?;
    }
    publish(folder, &own_file, own)?;
    Ok(done)
}

/// When the folder's save was made: as the other devices recorded it, else the time of its files.
fn made_at(others: &[Known], folder: &dyn Disk, files: &BTreeSet<String>, key: &str) -> u64 {
    let told = others.iter().filter_map(|known| known.saves.get(key)?.had.last()).map(|(_, _, time)| *time).max();
    told.unwrap_or_else(|| {
        let related = [Some(key.to_string()), Some(format!("{key}.kept1")), Some(format!("{key}.kept2")), state_file(key)];
        let there = related.into_iter().flatten().filter(|path| files.contains(path));
        there.filter_map(|path| folder.stamp(&path)).map(|(_, time)| time).max().unwrap_or(0)
    })
}

/// Writes this device's record into the folder, if it changed.
fn publish(folder: &dyn Disk, path: &str, mut own: Known) -> Result<(), Trouble> {
    own.folder.clear();
    for past in own.saves.values_mut() {
        (past.files, past.removed, past.coming, past.elsewhere) = (String::new(), None, None, false);
    }
    let told = serde_json::to_vec(&own).unwrap_or_default();
    if folder.read(path).ok().flatten().is_none_or(|file| file.bytes != told) {
        write_whole(folder, path, &told, None).map_err(Trouble::Unwritten)?;
    }
    Ok(())
}

/// False for saves under `store::beside`, which wait for a slot on this device.
fn travels(key: &str) -> bool {
    safe(key) && key.split('/').count() == 3
}

/// The key a file of the folder belongs to; `None` for temporary files, files put aside and a sync app's own files.
fn key_of(path: &str) -> Option<String> {
    let name = path.rsplit('/').next()?;
    let ends = [".before", ".tmp", ".partial", ".damaged", ".old"];
    if ends.iter().any(|end| name.ends_with(end)) || name.starts_with(['.', '~']) || name.contains(".sync-conflict-") {
        return None;
    }
    let stem = [".kept1", ".kept2"].iter().find_map(|end| path.strip_suffix(end)).unwrap_or(path);
    Some(stem.strip_suffix(".mdc").map_or(stem.into(), |stem| format!("{stem}.bin")))
}

/// The file name of a state in the folder. Older versions store their states as ".bin" and cannot read these.
fn state_file(key: &str) -> Option<String> {
    key.strip_suffix(".bin").map(|stem| format!("{stem}.mdc"))
}

fn write_whole(folder: &dyn Disk, path: &str, bytes: &[u8], time: Option<u64>) -> io::Result<()> {
    let unfinished = format!("{path}.tmp");
    folder.write_dated(&unfinished, bytes, time)?;
    // A full card can drop data without an error.
    if folder.read(&unfinished)?.is_none_or(|file| file.bytes != bytes) {
        return Err(io::ErrorKind::WriteZero.into());
    }
    folder.rename(&unfinished, path)
}

fn held(running: &Running) -> MutexGuard<'_, Option<String>> {
    running.lock().unwrap_or_else(|e| e.into_inner())
}

impl Sync<'_> {
    /// Names, sizes and times of the save's files in the folder, to recognise unchanged files without reading them. "" if
    /// these are not reliable.
    fn look(&self, key: &str) -> String {
        let related = [Some(key.to_string()), Some(format!("{key}.kept1")), Some(format!("{key}.kept2")), state_file(key)];
        let mut out = String::new();
        for path in related.into_iter().flatten().filter(|path| self.files.contains(path)) {
            match self.folder.stamp(&path) {
                Some((size, time)) if time > 0 && time + FRESH < disk::now() => out += &format!("{path} {size} {time};"),
                _ => return String::new(),
            }
        }
        out
    }

    /// The save time that some device recorded for these contents. The file's own time is that of the copying.
    fn time_of(&self, key: &str, of: Mark, file: u64) -> u64 {
        let lists = self.others.iter().chain([&self.own]).flat_map(|known| pasts(known, key));
        lists.filter_map(|past| past.place(of).map(|at| past.had[at].2)).max().unwrap_or(file)
    }

    /// Whether some device has recorded these contents.
    fn known(&self, key: &str, of: Mark) -> bool {
        self.others.iter().chain([&self.own]).flat_map(|known| pasts(known, key)).any(|past| past.place(of).is_some())
    }

    /// Whether the devices' records show that `a` came after `b`; `None` if they do not tell. `now` is what this device
    /// holds, if that is not in its record yet.
    ///
    /// When the player goes back to an earlier save, one device had the two in the order a, b, a and another only a, b. The
    /// record that changed between them most often knows of all the changes in the others.
    fn later(&self, key: &str, a: Mark, b: Mark, now: Option<Mark>) -> Option<bool> {
        let (mut most, mut a_last) = (0, None);
        let own = [(&self.own, now)];
        for (known, now) in self.others.iter().map(|known| (known, None)).chain(own) {
            for past in pasts(known, key) {
                let (changes, last) = past.changes(a, b, now);
                let ends_in_a = last == Some(a);
                if changes > most {
                    (most, a_last) = (changes, Some(ends_in_a));
                } else if changes > 0 && changes == most && a_last != Some(ends_in_a) {
                    a_last = None;
                }
            }
        }
        a_last
    }

    /// The folder's save. A state can be there in the format of older versions and in this one's: returns the newer.
    fn theirs(&mut self, key: &str) -> Result<Option<Kept>, Trouble> {
        let mut found = Vec::new();
        if ["", ".kept1", ".kept2"].iter().any(|end| self.files.contains(&format!("{key}{end}"))) {
            found.extend(store::read_in(self.folder, key, None)?);
        }
        if found.iter().any(|kept| kept.number.is_none() && kept.time.abs_diff(disk::now()) < FRESH && !self.known(key, mark(&kept.bytes))) {
            // The copying may not be finished, and nothing in such a file tells.
            return Err(Trouble::Damaged);
        }
        if let Some(path) = state_file(key).filter(|path| self.files.contains(path)) {
            let file = self.folder.read(&path).map_err(Trouble::Unreadable)?;
            if let Some(file) = file {
                Moment::unpack(&file.bytes).ok_or(Trouble::Damaged)?;
                found.push(Kept { bytes: file.bytes, time: file.time, number: None, earlier: false });
            }
        }
        for kept in &mut found {
            kept.time = self.time_of(key, mark(&kept.bytes), kept.time);
        }
        let Some(last) = found.pop() else { return Ok(None) };
        let Some(first) = found.pop().filter(|first| first.bytes != last.bytes) else { return Ok(Some(last)) };
        let passed = |of: &Kept| {
            let of = Some(mark(&of.bytes));
            self.others.iter().chain([&self.own]).filter_map(|known| known.saves.get(key)).any(|past| past.passed == of)
        };
        let told = self.later(key, mark(&last.bytes), mark(&first.bytes), None);
        let last_is_newer = told.unwrap_or(match (passed(&last), passed(&first)) {
            (true, false) => false,
            (false, true) => true,
            _ => last.time >= first.time,
        });
        let (newer, older) = if last_is_newer { (last, first) } else { (first, last) };
        self.own.saves.entry(key.into()).or_default().passed = Some(mark(&older.bytes));
        Ok(Some(newer))
    }

    fn local(&self, key: &str) -> Result<Option<Kept>, Trouble> {
        match self.keeper.get(key, None) {
            // The next write puts damaged files aside.
            Err(Trouble::Damaged) => Ok(None),
            ours => ours,
        }
    }

    fn step(&mut self, key: &str) -> Result<(), Trouble> {
        if proof::is_cartridge(key) {
            return self.cartridge(key);
        }
        let look = self.look(key);
        let past = self.own.saves.get(key);
        if !look.is_empty() && past.is_some_and(|past| past.files == look && past.last().is_some() && past.last().as_ref() == self.here.get(key)) {
            return Ok(());
        }
        let ours = self.local(key)?;
        let theirs = self.theirs(key)?;
        self.pair(key, key, ours, theirs, look)
    }

    /// Whether every cartridge save in this folder of the game is as the last sync left it, on both sides.
    fn is_settled(&self, folder: &str) -> bool {
        let of_game = |key: &str| proof::is_cartridge(key) && folder_of(key) == folder;
        let there: BTreeSet<String> = self.files.iter().filter_map(|path| key_of(path)).filter(|key| of_game(key)).collect();
        let here: Vec<Mark> = self.here.iter().filter(|entry| of_game(entry.0)).map(|entry| *entry.1).collect();
        let mut settled = Vec::new();
        for key in &there {
            let look = self.look(key);
            let past = self.own.saves.get(key).filter(|past| !look.is_empty() && past.files == look);
            match past.and_then(Past::last) {
                Some(last) if here.contains(&last) => settled.push(last),
                _ => return false,
            }
        }
        here.iter().all(|ours| settled.contains(ours))
    }

    /// The cartridge's saves that this name has on either side. Each size that a whole save can have is an edition's own.
    fn cartridge(&mut self, key: &str) -> Result<(), Trouble> {
        if self.is_settled(folder_of(key)) {
            return Ok(());
        }
        let look = self.look(key);
        let ours = self.local(key)?;
        let theirs = self.theirs(key)?;
        let sizes = [&ours, &theirs].map(|kept| kept.as_ref().map(|kept| kept.bytes.len()));
        let is_cut = |size: Option<usize>| size.is_some_and(|size| !proof::can_be_whole(key, size));
        let [ours_cut, theirs_cut] = sizes.map(is_cut);
        if ours_cut || theirs_cut {
            // Of two sizes the shorter was cut short, unless it can be another edition's.
            let apart = match sizes {
                [Some(a), Some(b)] => a != b && proof::can_be_whole(key, a.min(b)),
                _ => false,
            };
            if !apart {
                return self.pair(key, key, ours, theirs, look);
            }
            self.done.differ += usize::from(ours_cut);
        }
        let mut done = if theirs_cut { Err(Trouble::Damaged) } else { Ok(()) };
        for size in sizes.into_iter().flatten().filter(|size| proof::can_be_whole(key, *size)) {
            let edition = self.edition(folder_of(key), size);
            done = done.and(edition);
        }
        done
    }

    /// The save of the edition with memory of this size. On either side it can be under the shared name or under that of its
    /// size (`Store::place_of`), and in the folder also under both, after syncs of earlier versions: then the later one
    /// counts, and both names get it.
    fn edition(&mut self, folder: &str, size: usize) -> Result<(), Trouble> {
        let shared = format!("{folder}{}", proof::SHARED);
        let own = format!("{folder}{}", proof::sized(size));
        if !self.editions.insert(own.clone()) {
            return Ok(());
        }
        let fits = |kept: &Kept| kept.bytes.len() == size;
        let (shared_look, own_look) = (self.look(&shared), self.look(&own));

        let ours_shared = self.local(&shared)?.filter(fits);
        let ours_own = self.local(&own)?.filter(fits);
        let is_shared_here = plays_shared(ours_shared.as_ref(), ours_own.as_ref(), size);
        let ours = if is_shared_here { ours_shared } else { ours_own };

        let theirs_shared = self.theirs(&shared);
        // Nothing is sent over a file there that cannot be read.
        let is_free = matches!(&theirs_shared, Ok(None));
        let theirs_shared = theirs_shared.ok().flatten().filter(fits);
        let theirs_own = self.theirs(&own);
        // One of another size under this name is no whole save.
        let is_cut = matches!(&theirs_own, Ok(Some(kept)) if !fits(kept));
        let whole_own = if is_cut { None } else { theirs_own.as_ref().ok().and_then(Option::as_ref) };
        let is_shared_there = match (&theirs_shared, whole_own) {
            (Some(a), Some(b)) => a.bytes == b.bytes || self.later(&shared, mark(&a.bytes), mark(&b.bytes), None).unwrap_or(a.time >= b.time),
            (Some(_), None) => true,
            (None, Some(_)) => false,
            (None, None) => is_shared_here && is_free,
        };
        let (there, twin) = if is_shared_there { (shared.clone(), own.clone()) } else { (own.clone(), shared.clone()) };
        let (theirs, theirs_twin) = if is_shared_there { (theirs_shared, theirs_own.ok().flatten().filter(fits)) } else { (theirs_own?, theirs_shared) };
        if theirs.as_ref().is_some_and(|kept| kept.bytes.len() > size) {
            return Err(Trouble::Damaged);
        }
        let (look, twin_look) = if is_shared_there { (shared_look, own_look) } else { (own_look, shared_look) };
        if self.own.saves.get(&there).is_some_and(|past| past.coming.is_some()) {
            return Err(Trouble::Damaged);
        }
        let here = match (&ours, is_shared_here) {
            (Some(_), true) => shared,
            (Some(_), false) => own.clone(),
            (None, _) => self.keeper.store().place_of(&there, size)?,
        };

        let is_first = ours.is_none() || theirs.is_none();
        let moved = self.done.taken + self.done.sent;
        self.gather(&there, size);
        self.pair(&here, &there, ours, theirs, look)?;
        if is_first && (here == own || there == own) && self.done.taken + self.done.sent > moved {
            self.done.sizes = true;
        }
        match theirs_twin {
            Some(old) => self.mend(&here, &there, &twin, &old, twin_look),
            None => Ok(()),
        }
    }

    /// Puts the history of the saves of this size last in the record under `there`, also where the folder had them under the
    /// other name before.
    fn gather(&mut self, there: &str, size: usize) {
        let is_one = |had: &(u32, u32, u64)| had.0 as usize == size;
        if !self.own.saves.get(there).is_some_and(|past| past.had.iter().any(is_one)) {
            let from = pasts(&self.own, there).find(|past| past.had.iter().any(is_one)).cloned();
            let Some(from) = from else { return };
            let past = self.own.saves.entry(there.into()).or_default();
            past.had.extend(from.had.iter().copied().filter(is_one));
            past.had.drain(..past.had.len().saturating_sub(MOST));
            past.elsewhere |= from.elsewhere;
        }
        if let Some(past) = self.own.saves.get_mut(there) {
            past.had.sort_by_key(is_one);
        }
    }

    /// The folder has an edition's save under two names, and `there` is in step with this device: `twin` gets the same.
    /// Earlier versions look at one of the two names only. A save under it that this device never had is offered here.
    fn mend(&mut self, here: &str, there: &str, twin: &str, old: &Kept, look: String) -> Result<(), Trouble> {
        let Some(now) = self.local(here)? else { return Ok(()) };
        let in_step = self.own.saves.get(there).and_then(Past::last) == Some(mark(&now.bytes));
        if self.done.waiting || !in_step {
            return Ok(());
        }
        if old.bytes == now.bytes {
            self.same(twin, &now, look);
            return Ok(());
        }
        let of = mark(&old.bytes);
        if !pasts(&self.own, twin).any(|past| past.place(of).is_some()) {
            self.put_aside(here, twin, old, true)?;
        }
        write_whole(self.folder, twin, &now.bytes, Some(now.time)).map_err(Trouble::Unwritten)?;
        self.same(twin, &now, String::new());
        Ok(())
    }

    /// Brings the save `here` on this device and the save `there` in the folder in step. The names differ only for a
    /// cartridge's save.
    fn pair(&mut self, here: &str, there: &str, ours: Option<Kept>, theirs: Option<Kept>, look: String) -> Result<(), Trouble> {
        let (ours, theirs) = match (ours, theirs) {
            (None, None) => return Ok(()),
            (Some(ours), None) => return self.send(there, &ours),
            (None, Some(theirs)) => {
                if proof::size_in(there).is_some_and(|size| size != theirs.bytes.len()) {
                    return Err(Trouble::Damaged);
                }
                let of = mark(&theirs.bytes);
                let removed = pasts(&self.own, there).any(|past| past.removed == Some(of));
                return if removed { Ok(()) } else { self.take(here, there, &theirs, look, None, None) };
            }
            (Some(ours), Some(theirs)) => (ours, theirs),
        };
        if ours.bytes == theirs.bytes {
            self.same(there, &ours, look);
            return Ok(());
        }
        let (made, theirs_mark) = (mark(&ours.bytes), mark(&theirs.bytes));
        if made == theirs_mark {
            // Other contents with the same checksum were made on purpose. No record can tell the two apart.
            return Err(Trouble::Damaged);
        }
        let past = self.own.saves.get(there);
        let (last, elsewhere) = (past.and_then(Past::last), past.is_some_and(|past| past.elsewhere));
        let unchanged = last == Some(made) && !elsewhere;
        // After damage an earlier copy of ours was read: the player did not go back to it.
        let now = (!ours.earlier).then_some(made);
        // An edition's memory has one size, so the shorter of two was cut short: `cartridge` keeps those of two editions apart,
        // also where the shorter is the beginning of the longer, as editions can lay out their memory alike.
        let cut_short = proof::is_cartridge(there) && ours.bytes.len() != theirs.bytes.len();
        let longer = ours.bytes.len() > theirs.bytes.len();
        if cut_short && longer && theirs.time.abs_diff(disk::now()) < FRESH {
            // The folder's is still being copied.
            return Err(Trouble::Damaged);
        }
        // The folder still holds the save this device recorded last, and there is another one here now: the player went on
        // from it.
        let went_on = !cut_short && last == Some(theirs_mark) && !ours.earlier && !elsewhere;
        let told = match (cut_short, went_on) {
            (true, _) => None,
            (_, true) => Some(true),
            _ => self.later(there, made, theirs_mark, now),
        };
        let ours_wins = if cut_short { longer } else { told.unwrap_or(!unchanged && !ours.earlier && ours.time >= theirs.time) };
        if ours_wins {
            // Another device may have put it there since our last sync, on purpose.
            let last_there = |known: &Known| pasts(known, there).any(|past| past.last() == Some(theirs_mark));
            // If the player went on here as well, the other device's record may only be late.
            let theirs_changed = last != Some(theirs_mark) && (!unchanged || self.others.iter().any(last_there));
            if told.is_none() || theirs_changed {
                self.put_aside(here, there, &theirs, !cut_short)?;
            }
            if went_on {
                self.outdo(there, &ours, theirs_mark);
            }
            return self.send(there, &ours);
        }
        let keep = told.is_none() || !unchanged || self.went_back_unseen(there, made, theirs_mark);
        self.take(here, there, &theirs, look, Some(&ours), keep.then_some(!cut_short))
    }

    /// Makes this device's record the one that changed most often between the two, so that the others follow it.
    fn outdo(&mut self, key: &str, ours: &Kept, theirs: Mark) {
        let made = mark(&ours.bytes);
        let there = self.others.iter().flat_map(|known| pasts(known, key));
        let most = there.map(|past| past.changes(made, theirs, None).0).max().unwrap_or(0).min(MOST - 2);
        let past = self.own.saves.entry(key.into()).or_default();
        let before = past.place(theirs).map_or(ours.time, |at| past.had[at].2);
        past.add(made, ours.time);
        while past.changes(made, theirs, None).0 <= most {
            past.had.extend([(theirs.0, theirs.1, before), (made.0, made.1, ours.time)]);
        }
        past.had.drain(..past.had.len().saturating_sub(MOST));
    }

    /// Whether the player went back to `made` here, and no device that has `theirs` knows of it.
    fn went_back_unseen(&self, key: &str, made: Mark, theirs: Mark) -> bool {
        let times = |past: &Past| past.had.iter().filter(|(length, sum, _)| (*length, *sum) == made).count();
        let here = self.own.saves.get(key).map_or(0, times);
        let there = self.others.iter().flat_map(|known| pasts(known, key)).filter(|past| past.place(theirs).is_some());
        here > 1 && there.map(times).all(|there| there < here)
    }

    fn same(&mut self, key: &str, kept: &Kept, look: String) {
        let past = self.own.saves.entry(key.into()).or_default();
        past.add(mark(&kept.bytes), kept.time);
        (past.files, past.removed, past.coming, past.elsewhere) = (look, None, None, false);
    }

    fn take(&mut self, here: &str, there: &str, theirs: &Kept, look: String, ours: Option<&Kept>, keep: Option<bool>) -> Result<(), Trouble> {
        // A game may have saved and closed while the folder was being read.
        let running = held(self.running);
        if running.as_deref().is_some_and(|game| is_of(here, game))
            || self.local(here)?.as_ref().map(|s| &s.bytes) != ours.map(|s| &s.bytes)
        {
            self.done.waiting = true;
            return Ok(());
        }
        if let (Some(ours), Some(whole)) = (ours, keep) {
            self.put_aside(here, there, ours, whole)?;
        }
        let past = self.own.saves.entry(there.into()).or_default();
        past.files.clear();
        past.coming = Some(mark(&theirs.bytes));
        self.remember(there)?;
        self.keeper.store().set_proved(here, &theirs.bytes, None, Some(theirs.time))?;
        drop(running);
        self.done.taken += 1;
        self.same(there, theirs, look);
        Ok(())
    }

    fn send(&mut self, key: &str, ours: &Kept) -> Result<(), Trouble> {
        let state = state_file(key).filter(|_| Moment::unpack(&ours.bytes).is_some());
        // With no sizes and times recorded, the next sync reads the file again. Stored first: if the program ends in
        // between, the next sync must know that this save was meant for the folder.
        let earlier = self.before.get(key).cloned();
        self.same(key, ours, String::new());
        self.remember(key)?;
        if let Err(why) = write_whole(self.folder, &state.unwrap_or(key.into()), &ours.bytes, Some(ours.time)) {
            // The folder never had it.
            match earlier {
                Some(past) => self.own.saves.insert(key.into(), past),
                None => self.own.saves.remove(key),
            };
            self.remember(key)?;
            return Err(Trouble::Unwritten(why));
        }
        self.done.sent += 1;
        Ok(())
    }

    /// Stores what this device's record says of one save.
    fn remember(&mut self, key: &str) -> Result<(), Trouble> {
        let past = self.own.saves.get(key).cloned();
        let mut store = self.keeper.store();
        let mut now = record(&store)?.unwrap_or_else(|| Known { saves: self.before.clone(), folder: self.own.folder.clone(), ..Known::default() });
        // Otherwise the player started the game anew meanwhile (`forget`): that change stays.
        if now.saves.get(key) == self.before.get(key) {
            now.device.clone_from(&self.own.device);
            for saves in [&mut now.saves, &mut self.before] {
                match &past {
                    Some(past) => saves.insert(key.into(), past.clone()),
                    None => saves.remove(key),
                };
            }
            store.set(SEEN, &serde_json::to_vec(&now).unwrap_or_default())?;
        }
        Ok(())
    }

    /// Keeps the save that lost: the cartridge's save, a slot or the Exit state waits for a free slot, anything else is
    /// stored as a copy among the game's files, as is one that is not `whole`. The record then tells the other devices that
    /// this one knew of it.
    fn put_aside(&mut self, here: &str, there: &str, kept: &Kept, whole: bool) -> Result<(), Trouble> {
        let mut store = self.keeper.store();
        let name = here.rsplit('/').next().unwrap_or(here);
        let own = proof::is_cartridge(here) || name == "exit.bin" || name.starts_with("state") && name.ends_with(".bin");
        if !(own && whole) || store.bring(&beside(here), &kept.bytes, Some(kept.time))? == Brought::Taken {
            store.copy_aside(&format!("{here}.{:08x}", mark(&kept.bytes).1), &kept.bytes)?;
        }
        drop(store);
        self.own.saves.entry(there.into()).or_default().add(mark(&kept.bytes), kept.time);
        Ok(())
    }
}

/// This device's own record. A damaged one counts as none, and the next sync begins a new one. Any other error must stop
/// the sync: without the record this device's own history would count as another device's.
fn record(store: &Store) -> Result<Option<Known>, Trouble> {
    let kept = match store.get(SEEN) {
        Err(Trouble::Damaged) => None,
        kept => kept?,
    };
    Ok(kept.and_then(|kept| serde_json::from_slice(&kept.bytes).ok()))
}

fn change(keeper: &Keeper, change: impl FnOnce(&mut Known)) -> Result<(), Trouble> {
    let mut store = keeper.store();
    let Some(mut own) = record(&store)? else { return Ok(()) };
    let before = serde_json::to_vec(&own).unwrap_or_default();
    change(&mut own);
    let after = serde_json::to_vec(&own).unwrap_or_default();
    if after == before { Ok(()) } else { store.set(SEEN, &after).map(|_| ()) }
}

impl Known {
    /// What is known of the files belongs to another folder.
    fn move_away(&mut self) {
        for past in self.saves.values_mut() {
            past.files.clear();
            past.elsewhere = true;
        }
    }
}

/// Call before the first sync with a folder the player has just chosen, even if it is the one of before.
pub fn change_folder(keeper: &Keeper) -> Result<(), Trouble> {
    change(keeper, Known::move_away)
}

/// Call before a sync with the folder `place`. What the last sync, with another folder, recorded is put right, however long
/// ago that was.
pub fn at(keeper: &Keeper, place: &str) -> Result<(), Trouble> {
    let mut store = keeper.store();
    let mut own = record(&store)?.unwrap_or_default();
    if own.folder == place {
        return Ok(());
    }
    if !own.folder.is_empty() {
        own.move_away();
    }
    own.folder = place.into();
    store.set(SEEN, &serde_json::to_vec(&own).unwrap_or_default()).map(|_| ())
}

fn is_of(key: &str, game: &str) -> bool {
    key.split('/').nth(1) == Some(game)
}

/// Call when the player has removed a game's saves here: the folder's do not come back by themselves, and a new game does
/// not count as following them.
pub fn removed(keeper: &Keeper, game: &str) -> Result<(), Trouble> {
    change(keeper, |own| {
        for (_, past) in own.saves.iter_mut().filter(|(key, _)| is_of(key, game)) {
            *past = Past { removed: past.last().or(past.removed), ..Past::default() };
        }
    })
}

/// Call before the sync when the player adds or opens a game: saves removed here are taken from the folder again.
pub fn returned(keeper: &Keeper, game: &str) -> Result<(), Trouble> {
    change(keeper, |own| own.saves.iter_mut().filter(|(key, _)| is_of(key, game)).for_each(|(_, past)| past.removed = None))
}

/// Call when the player starts anew in place of a damaged save: the new one does not follow the folder's. The name of a size
/// stands for that save under the shared name, too.
pub fn forget(keeper: &Keeper, key: &str) -> Result<(), Trouble> {
    change(keeper, |own| {
        own.saves.remove(key);
        let shared = own.saves.get_mut(&format!("{}{}", folder_of(key), proof::SHARED));
        if let (Some(size), Some(past)) = (proof::size_in(key), shared) {
            past.had.retain(|had| had.0 as usize != size);
        }
    })
}

/// Merges the time played from both sides, taking the larger value for each game.
fn records(folder: &dyn Disk, played: Option<&str>) -> Option<String> {
    let table = |text: &str| serde_json::from_str::<BTreeMap<String, f64>>(text).unwrap_or_default();
    let mut all = table(played.unwrap_or("{}"));
    if folder.stamp(RECORDS).is_some_and(|(size, _)| size > MOST_RECORD as u64) {
        return None;
    }
    let file = folder.read(RECORDS).ok()?;
    if file.as_ref().is_some_and(|file| file.bytes.len() > MOST_RECORD) {
        return None;
    }
    let theirs = match &file {
        // A file that cannot be parsed is left alone.
        Some(file) => table(serde_json::from_slice::<BTreeMap<String, String>>(&file.bytes).ok()?.get(TIME_PLAYED).map_or("{}", |t| t)),
        None => BTreeMap::new(),
    };
    for (game, time) in &theirs {
        let ours = all.entry(game.clone()).or_default();
        *ours = ours.max(*time);
    }
    let text = serde_json::to_string(&all).ok()?;
    if all != theirs {
        let _ = write_whole(folder, RECORDS, &serde_json::to_vec_pretty(&BTreeMap::from([(TIME_PLAYED, &text)])).ok()?, None);
    }
    Some(text)
}
