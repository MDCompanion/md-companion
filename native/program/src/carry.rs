// SPDX-License-Identifier: GPL-3.0-only
//! Export and import of saves as one file. `shared_folder` syncs saves with other devices.

use crate::disk::safe;
use crate::keeper::Keeper;
use crate::proof;
use crate::saves::Place;
use crate::settings::Settings;
use crate::store::{beside, game, mark, Brought, Kept, Store, Trouble};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::io::Write;

pub(crate) const PARTS: [&str; 3] = ["save/", "companion/", "log/"];
/// Version 1 is the format before this program. Its readers cannot use this program's states, and refuse a later version
/// instead of overwriting their own.
const BACKUP_VERSION: u32 = 2;

/// True for keys that are exported and imported. ROMs never are.
pub fn travels(key: &str) -> bool {
    PARTS.iter().any(|part| key.starts_with(part)) && safe(key)
}

fn base64(bytes: &[u8], out: &mut String) {
    const DIGITS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    for three in bytes.chunks(3) {
        let bits = three.iter().fold(0u32, |n, &b| n << 8 | b as u32) << (8 * (3 - three.len()));
        for n in 0..4 {
            out.push(if n <= three.len() { DIGITS[(bits >> (18 - 6 * n) & 63) as usize] as char } else { '=' });
        }
    }
}

/// "md-companion-saves-2026-01-31.json"
pub fn backup_name(date: &str) -> String {
    format!("md-companion-saves-{date}.json")
}

/// Result of `write_backup`.
#[derive(Debug, Default)]
pub struct Written {
    pub count: usize,
    /// Keys of saves that could not be read, or that an import would reject.
    pub left_out: Vec<String>,
    seen: Vec<(String, Option<Mark>)>,
}

impl Written {
    /// False if a save was changed, added or removed while the others were written.
    pub fn is_current(&self, keeper: &Keeper) -> Result<bool, Trouble> {
        let read = |key: String| {
            let kept = keeper.store().get(&key);
            (key, mark_read(&kept))
        };
        Ok(exported(keeper)?.into_iter().map(read).eq(self.seen.iter().cloned()))
    }
}

fn mark_read(kept: &Result<Option<Kept>, Trouble>) -> Option<Mark> {
    kept.as_ref().ok()?.as_ref().map(|kept| mark(&kept.bytes))
}

fn exported(keeper: &Keeper) -> Result<Vec<String>, Trouble> {
    let store = keeper.store();
    let mut keys = Vec::new();
    for part in PARTS {
        keys.extend(store.keys(part)?);
    }
    keys.retain(|key| travels(key));
    Ok(keys)
}

/// Writes every save, record and setting as one file, one save at a time. `made` is the time as ISO 8601. `whole` says
/// whether an import would accept a save: one damaged save must not cost the player the import of all the others. After
/// an error the output is not a usable backup. The store is never locked while `to` is written, which can be slow: a game
/// can save meanwhile.
pub fn write_backup(keeper: &Keeper, settings: &Settings, made: &str, whole: &dyn Fn(&str, &[u8]) -> bool, to: &mut dyn Write) -> Result<Written, Trouble> {
    let written = Trouble::Unwritten;
    write!(to, "{{\"format\":\"md-companion-saves\",\"version\":{BACKUP_VERSION},\"made\":\"{made}\",\"files\":{{").map_err(written)?;
    let mut out = Written::default();
    for key in exported(keeper)? {
        let kept = keeper.store().get(&key);
        out.seen.push((key.clone(), mark_read(&kept)));
        let kept = match kept {
            Ok(None) => continue,
            Ok(Some(kept)) if whole(&key, &kept.bytes) => kept,
            _ => {
                out.left_out.push(key);
                continue;
            }
        };
        let mut line = if out.count > 0 { String::from(",") } else { String::new() };
        line += &serde_json::to_string(&key).unwrap_or_default();
        line += &format!(":{{\"savedAt\":{},\"crc32\":{},\"data\":\"", kept.time, crc32fast::hash(&kept.bytes));
        base64(&kept.bytes, &mut line);
        line += "\"}";
        to.write_all(line.as_bytes()).map_err(written)?;
        out.count += 1;
    }
    let settings = serde_json::to_string(settings.all()).unwrap_or_default();
    write!(to, "}},\"settings\":{settings}}}").map_err(written)?;
    Ok(out)
}

/// The list of what the last import replaced. Written before the import begins and kept until the next one, for undo.
const JOURNAL: &str = "import/journal";
/// Holds an import's saves while they are checked. Nothing is replaced until all of them are here.
const NEW: &str = "import/new/";
/// Copies of what an import replaced, in alternating folders, so that the last import can be undone if the next one fails.
const OLD: [&str; 2] = ["import/old/", "import/older/"];
/// Allowed difference between the clocks of two devices.
const CLOCKS_DIFFER_MS: u64 = 10 * 60_000;

type Mark = (u32, u32);

#[derive(Default, Serialize, Deserialize)]
struct Journal {
    done: bool,
    /// Index into `OLD`.
    old: usize,
    changes: Vec<Change>,
}

#[derive(Serialize, Deserialize)]
struct Change {
    key: String,
    /// What was here before, if anything. Its copy is in the folder `old`, named by the number `copy`.
    was: Option<Mark>,
    copy: usize,
    /// What the import wrote.
    is: Mark,
}

fn journal(store: &Store) -> Result<Option<Journal>, Trouble> {
    let Some(kept) = store.get(JOURNAL)? else { return Ok(None) };
    serde_json::from_slice(&kept.bytes).map(Some).map_err(|_| Trouble::Damaged)
}

fn write_journal(store: &mut Store, journal: &Journal) -> Result<(), Trouble> {
    store.set(JOURNAL, &serde_json::to_vec(journal).unwrap_or_default()).map(|_| ())
}

fn copy_of(old: usize, copy: usize) -> String {
    format!("{}{copy}", OLD[old % 2])
}

/// Deletes an import's own copies.
fn sweep(store: &mut Store, folder: &str) -> Result<(), Trouble> {
    store.keys(folder)?.iter().try_for_each(|key| store.delete(key))
}

/// A damaged save counts as none, because there is nothing to lose. An unreadable one is an error.
fn whole(store: &Store, key: &str) -> Result<Option<Kept>, Trouble> {
    match store.get(key) {
        Err(Trouble::Damaged) => Ok(None),
        kept => kept,
    }
}

struct Save {
    key: String,
    time: u64,
    mark: Mark,
    /// What was here when this save was added.
    was: Option<Mark>,
    /// Its number under `NEW`.
    copy: usize,
}

/// Why an import did not happen.
#[derive(Debug)]
pub enum Stopped {
    /// All saves are as they were before.
    Unchanged(Trouble),
    /// Some replaced saves could not be restored yet. The store blocks the games concerned until `recover` succeeds.
    HalfWay(Trouble),
}

impl From<Trouble> for Stopped {
    fn from(trouble: Trouble) -> Stopped {
        Stopped::Unchanged(trouble)
    }
}

/// An import in progress: `add` collects the saves, then `take_in` replaces all of them or none. No game may be running.
pub struct Coming {
    saves: Vec<Save>,
    newer: Vec<String>,
    /// The keys that the file's saves go to, also of those that are here already.
    places: BTreeSet<String>,
}

impl Coming {
    pub fn begin(store: &mut Store) -> Result<Coming, Trouble> {
        recover(store)?;
        Ok(Coming { saves: Vec::new(), newer: Vec::new(), places: BTreeSet::new() })
    }

    /// `time` is when it was saved, or 0 if unknown. A cartridge's save of another size than the one here goes to a key of its
    /// own.
    pub fn add(&mut self, store: &mut Store, key: &str, bytes: &[u8], time: u64) -> Result<(), Trouble> {
        if !travels(key) {
            return Ok(());
        }
        let mut place = store.place_of(key, bytes.len())?;
        // The file can hold two of one size, which are apart there. The second waits for a free slot.
        while proof::is_cartridge(&place) && self.places.contains(&place) {
            place = beside(&place);
        }
        self.places.insert(place.clone());
        let key = place.as_str();
        let here = whole(store, key)?;
        if here.as_ref().is_some_and(|here| here.bytes == bytes) {
            return Ok(());
        }
        if here.as_ref().is_some_and(|here| may_be_newer(store, here, time)) {
            if key.starts_with("log/") {
                return Ok(());
            }
            self.newer.push(key.into());
        }
        let copy = self.saves.len();
        store.set_proved(&format!("{NEW}{copy}"), bytes, None, Some(time))?;
        self.saves.push(Save { key: key.into(), time, mark: mark(bytes), was: here.map(|here| mark(&here.bytes)), copy });
        Ok(())
    }

    /// Keys whose save here is newer than the incoming one, or may be. Ask the player about them.
    pub fn newer(&self) -> &[String] {
        &self.newer
    }

    /// With `replace`, the player agreed to replace the newer saves here too; without it they stay. A save that changed here
    /// since it was added stays in any case. Returns how many saves were written, and the keys of those that stayed only because
    /// they changed.
    pub fn take_in(mut self, store: &mut Store, replace: bool) -> Result<(usize, Vec<String>), Stopped> {
        let (mut going, mut changed) = (Vec::new(), Vec::new());
        for save in self.saves {
            let here = whole(store, &save.key)?.map(|here| mark(&here.bytes));
            if !replace && self.newer.contains(&save.key) {
                continue;
            }
            if here == save.was {
                going.push(save);
            } else if here != Some(save.mark) {
                changed.push(save.key);
            }
        }
        self.saves = going;
        if self.saves.is_empty() {
            let _ = sweep(store, NEW);
            return Ok((0, changed));
        }
        // In order of time, so that the newest also gets the highest number.
        self.saves.sort_by_key(|save| save.time);
        let last = journal(store).unwrap_or_default().unwrap_or_default();
        let mut now = Journal { done: false, old: 1 - last.old % 2, changes: Vec::new() };
        let (before, here) = (OLD[last.old % 2], OLD[now.old]);
        let done = match self.copy_what_is_here(store, &mut now) {
            Ok(()) => self.replace(store, now),
            Err(trouble) => Err(trouble.into()),
        };
        // Free the space of copies that are no longer needed.
        let _ = sweep(store, NEW);
        let _ = match &done {
            Ok(()) => sweep(store, before),
            Err(Stopped::Unchanged(_)) => sweep(store, here),
            Err(Stopped::HalfWay(_)) => Ok(()),
        };
        done.map(|()| (self.saves.len(), changed))
    }

    fn copy_what_is_here(&self, store: &mut Store, now: &mut Journal) -> Result<(), Trouble> {
        sweep(store, OLD[now.old])?;
        for (copy, save) in self.saves.iter().enumerate() {
            let here = whole(store, &save.key)?;
            if let Some(here) = &here {
                store.set_proved(&copy_of(now.old, copy), &here.bytes, None, Some(here.time))?;
            }
            now.changes.push(Change { key: save.key.clone(), was: here.map(|here| mark(&here.bytes)), copy, is: save.mark });
        }
        Ok(())
    }

    fn replace(&self, store: &mut Store, mut now: Journal) -> Result<(), Stopped> {
        let mut write = || {
            write_journal(store, &now)?;
            for save in &self.saves {
                let new = store.get(&format!("{NEW}{}", save.copy))?.filter(|new| mark(&new.bytes) == save.mark).ok_or(Trouble::Damaged)?;
                store.set_proved(&save.key, &new.bytes, None, Some(save.time))?;
            }
            now.done = true;
            write_journal(store, &now)
        };
        let Err(trouble) = write() else { return Ok(()) };
        match recover(store) {
            Ok(true) => Err(Stopped::Unchanged(trouble)),
            // The last write did reach the device, so the import is complete. Without a journal nothing had begun.
            Ok(false) if journal(store).is_ok_and(|kept| kept.is_some_and(|kept| kept.old == now.old)) => Ok(()),
            Ok(false) => Err(Stopped::Unchanged(trouble)),
            Err(_) => Err(Stopped::HalfWay(trouble)),
        }
    }
}

/// Also true in doubt: a clock can be wrong, and a time can be missing.
fn may_be_newer(store: &Store, here: &Kept, time: u64) -> bool {
    !(here.time > 0 && here.time < time && time <= store.clock() + CLOCKS_DIFFER_MS)
}

/// Undoes an import that failed or was interrupted. Call it at every start before any save is read, and again before a
/// game is opened while `Store::holds`. True if something was restored. Saves made since the import stay.
pub fn recover(store: &mut Store) -> Result<bool, Trouble> {
    store.held.clear();
    let _ = sweep(store, NEW);
    let unfinished = match journal(store) {
        Ok(Some(journal)) if !journal.done => journal,
        Ok(_) => return Ok(false),
        Err(Trouble::Damaged) => {
            // What it replaced is no longer known. This is reported once.
            store.put_by(JOURNAL)?;
            return Err(Trouble::Damaged);
        }
        Err(trouble) => {
            store.held.insert(String::new());
            return Err(trouble);
        }
    };
    let done = put_back(store, &unfinished);
    if done.is_err() {
        store.held = unfinished.changes.iter().map(|change| game(&change.key).to_string()).collect();
    }
    done.map(|()| true)
}

fn put_back(store: &mut Store, journal: &Journal) -> Result<(), Trouble> {
    let still = |store: &Store, change: &Change| Ok(whole(store, &change.key)?.filter(|here| mark(&here.bytes) == change.is));
    for change in &journal.changes {
        // Without the new file the previous one is current again. That needs no space on a full device.
        if let Some(number) = still(store, change)?.and_then(|here| here.number) {
            store.take_back(&change.key, number)?;
        }
        if change.was.is_some() && (whole(store, &change.key)?.is_none() || still(store, change)?.is_some()) {
            let old = store.get(&copy_of(journal.old, change.copy))?.ok_or(Trouble::Damaged)?;
            store.set_proved(&change.key, &old.bytes, None, Some(old.time))?;
        }
    }
    // The journal of the previous import is current again.
    if let Some(number) = store.get(JOURNAL)?.and_then(|kept| kept.number) {
        store.take_back(JOURNAL, number)?;
    }
    Ok(())
}

/// Result of `undo_import`.
#[derive(Debug, Default)]
pub struct Undone {
    /// Number of saves restored.
    pub back: usize,
    /// Keys whose save here is newer by now. It stays, and the older one waits for a free slot (`Saves::place_earlier`).
    pub beside: Vec<String>,
    /// Keys not restored because another save was already waiting there. The undo can be repeated for them.
    pub waiting: Vec<String>,
}

/// True if the last import replaced something that can be restored.
pub fn can_undo(store: &Store) -> bool {
    journal(store).is_ok_and(|kept| kept.is_some_and(|last| last.done && last.changes.iter().any(|change| change.was.is_some())))
}

/// Restores what the last import replaced. Saves made since then stay, and so do those the import added. Can be repeated
/// after an error.
pub fn undo_import(store: &mut Store) -> Result<Undone, Trouble> {
    recover(store)?;
    let mut out = Undone::default();
    let Some(mut last) = journal(store)? else { return Ok(out) };
    let mut changes = Vec::new();
    for change in std::mem::take(&mut last.changes).into_iter().filter(|change| change.was.is_some()) {
        let time = store.get(&copy_of(last.old, change.copy))?.ok_or(Trouble::Damaged)?.time;
        changes.push((time, change));
    }
    changes.sort_by_key(|(time, _)| *time);
    for (time, change) in changes {
        let old = store.get(&copy_of(last.old, change.copy))?.ok_or(Trouble::Damaged)?;
        let key = &change.key;
        let here = whole(store, key)?.map(|here| mark(&here.bytes));
        if here == change.was {
            continue;
        }
        let state = proof::is_cartridge(key) || key.rsplit('/').next().is_some_and(|name| Place::all().any(|place| place.name() == name));
        if here.is_none() || here == Some(change.is) {
            store.set_proved(key, &old.bytes, None, Some(time))?;
            out.back += 1;
        } else if !state || !key.starts_with("save/") {
            store.copy_aside(key, &old.bytes)?;
        } else if store.bring(&beside(key), &old.bytes, Some(time))? == Brought::Taken {
            out.waiting.push(key.clone());
            last.changes.push(change);
        } else {
            out.beside.push(key.clone());
        }
    }
    write_journal(store, &last)?;
    Ok(out)
}

/// The key written once all data of older versions on this device has been taken over.
pub const BROUGHT: &str = "brought-over";
