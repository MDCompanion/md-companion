// SPDX-License-Identifier: GPL-3.0-only
//! Exports all saves into one backup file, and imports such a file. No game runs during an import.

use crate::clock;
use mdarchive::backup::Backup;
use mdarchive::{kept, Refusal};
use mdhost::{How, Shell};
use mdprogram::carry::{self, Coming, Stopped};
use mdprogram::disk::now;
use mdprogram::keeper::Keeper;
use mdprogram::settings::Settings;
use mdprogram::store::Trouble;
use std::collections::{BTreeMap, BTreeSet};
use std::fs::{self, File};
use std::io::{self, BufWriter, ErrorKind, Read, Seek, SeekFrom, Write};
use std::path::PathBuf;
use std::time::Duration;

/// The largest file that is written or read, far more than the saves of all games.
const MOST: u64 = if cfg!(test) { 1 << 20 } else { 1 << 30 };
const TOO_LARGE: &str = "the backup exceeds 1 GB";
/// How long to wait for pending writes: they belong in an export, and must not overwrite what an import brings.
const PATIENCE: Duration = Duration::from_secs(10);
/// How often an export begins again because a save changed meanwhile.
const TRIES: usize = 3;
const MISSING: &str = "A recent save couldn't be written and is missing.";
const WAITS: &str = "a recent save is still pending. Free space and try again.";
/// The most games named in one message.
const NAMED: usize = 8;

/// A game's title, by its id.
pub type Title<'a> = &'a dyn Fn(&str) -> String;

/// The titles of the games these saves belong to, for a sentence.
pub fn games<'a>(keys: impl IntoIterator<Item = &'a String>, title: Title) -> String {
    listed(keys.into_iter().map(|key| kept::game(key).map_or("a log".into(), title)).collect())
}

pub fn listed(names: BTreeSet<String>) -> String {
    let more = names.len().saturating_sub(NAMED);
    let shown = names.into_iter().take(NAMED).collect::<Vec<_>>().join(", ");
    if more > 0 { format!("{shown} and {more} more") } else { shown }
}

pub fn saves(count: usize) -> String {
    if count == 1 { "1 save".into() } else { format!("{count} saves") }
}

pub enum Exported {
    Done(String),
    /// The backup would be incomplete, and there is a file in its place already. Holds what is missing, for the
    /// question.
    Ask(String),
}

/// A writer that fails once more than `left` bytes were written.
struct LimitedWriter<'a> {
    to: &'a mut dyn Write,
    left: u64,
}

impl Write for LimitedWriter<'_> {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        let count = self.to.write(bytes)?;
        self.left = self.left.checked_sub(count as u64).ok_or(io::Error::new(ErrorKind::FileTooLarge, TOO_LARGE))?;
        Ok(count)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.to.flush()
    }
}

/// A backup that is complete and checked, in a private file that is removed with it.
pub struct Ready {
    file: PathBuf,
    count: usize,
    /// What is missing, for the player.
    lacks: String,
}

impl Drop for Ready {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.file);
    }
}

/// Why no backup was made.
pub enum Failed {
    /// The file could not be written or read back. For a private file that usually means a full device.
    File(io::Error),
    Other(String),
}

/// Writes the backup to `file`, a private one. The game can save meanwhile, but no import or sync may run.
pub fn prepare(keeper: &Keeper, settings: &Settings, file: PathBuf, title: Title) -> Result<Ready, Failed> {
    let mut ready = Ready { file, count: 0, lacks: String::new() };
    let open = |how| if matches!(how, How::Write) { File::create(&ready.file) } else { File::open(&ready.file) };
    (ready.count, ready.lacks) = write(keeper, settings, title, &open)?;
    Ok(ready)
}

/// Writes the backup, reads it back, and returns the number of saves and what is missing.
fn write(keeper: &Keeper, settings: &Settings, title: Title, open: &dyn Fn(How) -> io::Result<File>) -> Result<(usize, String), Failed> {
    // If saves cannot be written here any more, a backup of the rest matters all the more.
    let waits = !keeper.flush(PATIENCE);
    let made = clock::iso(now());
    // The checks that an import will make.
    let whole = |key: &str, bytes: &[u8]| bytes.len() as u64 <= kept::LARGEST && kept::check(key, bytes).is_ok();
    let unread = |why: Trouble| Failed::Other(format!("a save {why}"));
    for _ in 0..TRIES {
        let mut file = BufWriter::new(open(How::Write).map_err(Failed::File)?);
        let written = carry::write_backup(keeper, settings, &made, &whole, &mut LimitedWriter { to: &mut file, left: MOST }).map_err(|why| match why {
            Trouble::Unwritten(why) if why.kind() == ErrorKind::FileTooLarge => Failed::Other(why.to_string()),
            Trouble::Unwritten(why) => Failed::File(why),
            why => unread(why),
        })?;
        to_device(&file.into_inner().map_err(|why| Failed::File(why.into_error()))?).map_err(Failed::File)?;
        if written.is_current(keeper).map_err(unread)? {
            let read = Backup::open(open(How::Read).map_err(Failed::File)?).map_err(|why| Failed::Other(why.to_string()))?;
            if read.files.len() != written.count {
                return Err(Failed::Other("not every save is in the file".into()));
            }
            let damaged = || format!("Skipped damaged or unreadable saves for {}.", games(&written.left_out, title));
            let lines = [waits.then(|| MISSING.to_string()), (!written.left_out.is_empty()).then(damaged)];
            return Ok((written.count, lines.into_iter().flatten().collect::<Vec<_>>().join(" ")));
        }
    }
    Err(Failed::Other("saves changed during export. Try again".into()))
}

/// Flushes the file to its storage, so that a memory card can be removed once the player is told.
fn to_device(file: &File) -> io::Result<()> {
    match file.sync_all() {
        // The file is a stream, which cannot be synced.
        Err(why) if why.kind() == ErrorKind::InvalidInput => Ok(()),
        done => done,
    }
}

fn is_empty(shell: &dyn Shell, place: &str) -> bool {
    shell.open(place, How::Read).and_then(|mut file| file.read(&mut [0])).is_ok_and(|read| read == 0)
}

/// The export when no private file could be made: straight into the player's file, if that is empty.
pub fn export_unprepared(shell: &dyn Shell, keeper: &Keeper, settings: &Settings, place: &str, title: Title, why: Failed) -> String {
    let why = match why {
        Failed::Other(why) => return format!("Export failed: {why}. Existing file unchanged."),
        Failed::File(why) => why,
    };
    if !is_empty(shell, place) {
        return format!("Not enough space for export ({why}). Existing file unchanged. Export to a new file name.");
    }
    match write(keeper, settings, title, &|how| shell.open(place, how)) {
        Ok((count, lacks)) if lacks.is_empty() => format!("Exported {} and your settings.", saves(count)),
        Ok((count, lacks)) => format!("Backup incomplete. Exported {} and your settings. {lacks}", saves(count)),
        Err(Failed::File(why)) => not_complete(why),
        Err(Failed::Other(why)) => not_complete(why),
    }
}

fn not_complete(why: impl std::fmt::Display) -> String {
    format!("Export failed. Backup incomplete: {why}")
}

/// Copies the backup to the player's file. `anyway`: the player agreed that an incomplete one may replace the file there.
pub fn export(shell: &dyn Shell, ready: &Ready, place: &str, anyway: bool) -> Exported {
    if !ready.lacks.is_empty() && !anyway && !is_empty(shell, place) {
        return Exported::Ask(ready.lacks.clone());
    }
    let copied = File::open(&ready.file).and_then(|mut from| {
        let mut to = shell.open(place, How::Write)?;
        io::copy(&mut from, &mut to)?;
        to_device(&to)
    });
    Exported::Done(match copied {
        Ok(()) => {
            let said = format!("Exported {} and your settings.", saves(ready.count));
            if ready.lacks.is_empty() { said } else { format!("Backup incomplete. {said} {}", ready.lacks) }
        }
        Err(why) => not_complete(why),
    })
}

/// The result of an import.
#[derive(Debug)]
pub struct Taken {
    saves: usize,
    /// Newer saves here stayed.
    stayed: bool,
    /// The games with a save that the import left alone, because it changed here while the player was being asked.
    changed: Option<String>,
    pub settings: BTreeMap<String, String>,
}

impl Taken {
    pub fn said(&self) -> String {
        let mut parts = Vec::new();
        if self.saves > 0 {
            parts.push(format!("Imported {}.", saves(self.saves)));
        }
        if self.stayed {
            parts.push("Kept newer saves.".into());
        }
        if let Some(games) = &self.changed {
            parts.push(format!("Not replaced because the save here is newer or changed meanwhile: {games}."));
        }
        if parts.is_empty() {
            parts.push("No saves changed.".into());
        }
        if self.settings.keys().any(|key| key.starts_with("sfp.") || key.starts_with("psc.")) {
            parts.push("Imported settings.".into());
        }
        parts.join(" ")
    }
}

/// An import whose file was read to its end. Nothing is replaced yet.
pub struct Waiting {
    coming: Coming,
    settings: BTreeMap<String, String>,
}

impl Waiting {
    /// The games with a save here that is newer than the file's, or may be: the player is asked first.
    pub fn newer(&self, title: Title) -> Option<String> {
        (!self.coming.newer().is_empty()).then(|| games(self.coming.newer(), title))
    }
}

/// Reopens the picked file whenever it is rewound to its start: the system may hand over a stream, which cannot seek.
struct Reopening<'a> {
    shell: &'a dyn Shell,
    place: &'a str,
    file: Option<File>,
    left: u64,
}

impl Read for Reopening<'_> {
    fn read(&mut self, bytes: &mut [u8]) -> io::Result<usize> {
        let count = self.file.as_mut().map_or(Ok(0), |file| file.read(bytes))?;
        self.left = self.left.checked_sub(count as u64).ok_or(io::Error::new(ErrorKind::FileTooLarge, TOO_LARGE))?;
        Ok(count)
    }
}

impl Seek for Reopening<'_> {
    fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
        if to != SeekFrom::Start(0) {
            return Err(ErrorKind::Unsupported.into());
        }
        self.file = Some(self.shell.open(self.place, How::Read)?);
        self.left = MOST;
        Ok(0)
    }
}

fn failed(why: impl std::fmt::Display) -> String {
    format!("Nothing was imported: {why}")
}

/// Reads the file one save at a time and stores its saves beside those here. Nothing is replaced yet.
pub fn read(shell: &dyn Shell, keeper: &Keeper, place: &str) -> Result<Waiting, String> {
    let mut backup = Backup::open(Reopening { shell, place, file: None, left: MOST }).map_err(failed)?;
    if !keeper.flush(PATIENCE) {
        return Err(failed(WAITS));
    }
    let mut coming = Coming::begin(&mut keeper.store()).map_err(|why| failed(format!("a save {why}.")))?;
    let mut trouble = None;
    let read = backup.each(|kept| {
        coming.add(&mut keeper.store(), &kept.key, &kept.bytes, kept.saved_at.unwrap_or(0)).map_err(|why| {
            trouble = Some(why);
            Refusal::StoppedImport
        })
    });
    if let Err(why) = read {
        let _ = carry::recover(&mut keeper.store());
        return Err(trouble.map_or_else(|| failed(why), |why| failed(no_room(&why))));
    }
    Ok(Waiting { coming, settings: backup.settings.into_iter().collect() })
}

fn no_room(why: &Trouble) -> String {
    let room = if matches!(why, Trouble::Unwritten(_)) { " Free some space and try again." } else { "" };
    format!("a save {why}.{room}")
}

/// Puts the imported saves in place, all of them or none. `replace`: also over the newer ones here.
pub fn take_in(keeper: &Keeper, waiting: Waiting, title: Title, replace: bool) -> Result<Taken, String> {
    // A pending write would later overwrite what the file brings.
    if !keeper.flush(PATIENCE) {
        let _ = carry::recover(&mut keeper.store());
        return Err(failed(WAITS));
    }
    let stayed = !replace && !waiting.coming.newer().is_empty();
    let mut store = keeper.store();
    match waiting.coming.take_in(&mut store, replace) {
        Ok((saves, changed)) => {
            drop(store);
            let changed = (!changed.is_empty()).then(|| games(&changed, title));
            Ok(Taken { saves, stayed, changed, settings: waiting.settings })
        }
        Err(Stopped::Unchanged(why)) => Err(failed(no_room(&why))),
        Err(Stopped::HalfWay(why)) => Err(format!("Import stopped partway: a save {why}. {}", not_back(store.held(), title))),
    }
}

/// The message for the player while `Store::holds`.
pub fn not_back<'a>(held: impl Iterator<Item = &'a str>, title: Title) -> String {
    let games = listed(held.map(|id| if id.is_empty() { "every game".into() } else { title(id) }).collect());
    format!("Some saves still need restoring. Overwrites are blocked. Free space and reopen {games}.")
}

/// Puts back what the last import replaced.
pub fn undo(keeper: &Keeper, title: Title) -> String {
    if !keeper.flush(PATIENCE) {
        return format!("Couldn't undo import: {WAITS}");
    }
    let undone = match carry::undo_import(&mut keeper.store()) {
        Ok(undone) => undone,
        Err(why) => return format!("Restore incomplete: {}", no_room(&why)),
    };
    let mut said = match undone.back {
        0 => String::new(),
        1 => "Restored 1 save. ".into(),
        n => format!("Restored {n} saves. "),
    };
    if !undone.beside.is_empty() {
        said += "Kept later progress. Open these games to put earlier saves in free slots: ";
        said += &format!("{}. ", games(&undone.beside, title));
    }
    if !undone.waiting.is_empty() {
        said += "Free state slots in these games, then undo the import again: ";
        said += &format!("{}. ", games(&undone.waiting, title));
    }
    if said.is_empty() { "No saves needed restoring.".into() } else { said.trim_end().into() }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use mdhost::Ask;
    use mdprogram::disk::{Disk, File, Folder};
    use mdprogram::store::Store;
    use std::path::Path;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;

    struct Files(PathBuf);

    impl Shell for Files {
        fn ask(&self, _: Ask) {}
        fn wake(&self) {}
        fn give_way(&self) {}
        fn open(&self, file: &str, how: How) -> io::Result<std::fs::File> {
            let path = self.0.join(file);
            if matches!(how, How::Write) { std::fs::File::create(path) } else { std::fs::File::open(path) }
        }
    }

    /// A folder that refuses writes while the flag is set, as on a full device.
    struct Tight(Folder, Arc<AtomicBool>);

    impl Disk for Tight {
        fn read(&self, path: &str) -> io::Result<Option<File>> {
            self.0.read(path)
        }
        fn list(&self, folder: &str) -> io::Result<Vec<String>> {
            self.0.list(folder)
        }
        fn write_dated(&self, path: &str, bytes: &[u8], time: Option<u64>) -> io::Result<()> {
            if self.1.load(Ordering::SeqCst) {
                return Err(io::ErrorKind::StorageFull.into());
            }
            self.0.write_dated(path, bytes, time)
        }
        fn rename(&self, from: &str, to: &str) -> io::Result<()> {
            self.0.rename(from, to)
        }
        fn remove(&self, path: &str) -> io::Result<()> {
            self.0.remove(path)
        }
    }

    pub fn keeper(at: &Path, full: &Arc<AtomicBool>) -> Keeper {
        let disk = |name: &str| Box::new(Tight(Folder::new(at.join(name)), full.clone()));
        Keeper::new(Store::new(disk("saves"), disk("own")), || {})
    }

    /// A new folder for the files and the device's saves, and the flag that makes the device full.
    fn device(name: &str) -> (Files, PathBuf, Arc<AtomicBool>) {
        let at = std::env::temp_dir().join(format!("mdcompanion-{name}-{}-{}", std::process::id(), now()));
        std::fs::create_dir_all(&at).unwrap();
        (Files(at.clone()), at, Arc::default())
    }

    fn name(id: &str) -> String {
        crate::games::title(id).into()
    }

    fn export_to(files: &Files, keeper: &Keeper, place: &str, anyway: bool) -> Result<String, String> {
        let settings = Settings::default();
        let ready = prepare(keeper, &settings, files.0.join("private"), &name);
        let ready = ready.map_err(|why| export_unprepared(files, keeper, &settings, place, &name, why))?;
        match export(files, &ready, place, anyway) {
            Exported::Done(said) => Ok(said),
            Exported::Ask(missing) => Err(missing),
        }
    }

    fn import(files: &Files, keeper: &Keeper, place: &str, replace: bool) -> Result<Taken, String> {
        take_in(keeper, read(files, keeper, place)?, &name, replace)
    }

    const SLOT: &str = "save/dune/state0.bin";

    #[test]
    fn import_message_counts_other_saves_and_names_imported_settings() {
        let settings = BTreeMap::from([("sfp.zoom".into(), "2".into())]);
        let mut taken = Taken { saves: 0, stayed: true, changed: None, settings };
        assert_eq!(taken.said(), "Kept newer saves. Imported settings.");
        taken.saves = 2;
        assert_eq!(taken.said(), "Imported 2 saves. Kept newer saves. Imported settings.");
    }

    #[test]
    fn an_incomplete_backup_says_so_and_takes_no_whole_ones_place() {
        let (files, at, full) = device("incomplete");
        let here = keeper(&at, &full);
        here.keep(SLOT, vec![1; 64], None);
        std::fs::write(at.join("first.json"), "").unwrap();
        assert_eq!(export_to(&files, &here, "first.json", false).unwrap(), "Exported 1 save and your settings.");
        let first = std::fs::read(at.join("first.json")).unwrap();
        full.store(true, Ordering::SeqCst);
        here.keep(SLOT, vec![2; 64], None);
        assert_eq!(export_to(&files, &here, "first.json", false).unwrap_err(), MISSING);
        assert_eq!(std::fs::read(at.join("first.json")).unwrap(), first);
        std::fs::write(at.join("second.json"), "").unwrap();
        for (place, anyway) in [("second.json", false), ("first.json", true)] {
            let said = export_to(&files, &here, place, anyway).unwrap();
            assert_eq!(said, format!("Backup incomplete. Exported 1 save and your settings. {MISSING}"));
        }

        // No import while a save waits to be written. Once it is written it is the newer one, and the player is asked.
        std::fs::write(at.join("first.json"), first).unwrap();
        assert!(import(&files, &here, "first.json", false).unwrap_err().starts_with("Nothing was imported"));
        full.store(false, Ordering::SeqCst);
        let waiting = read(&files, &here, "first.json").unwrap();
        assert_eq!(waiting.newer(&name).unwrap(), name("dune"));
        let taken = take_in(&here, waiting, &name, false).unwrap();
        assert_eq!(taken.said(), "Kept newer saves.");
        assert_eq!(here.get(SLOT, None).unwrap().unwrap().bytes, [2; 64]);
        assert_eq!(import(&files, &here, "first.json", true).unwrap().said(), "Imported 1 save.");
        assert_eq!(here.get(SLOT, None).unwrap().unwrap().bytes, [1; 64]);
        assert_eq!(undo(&here, &name), "Restored 1 save.");
        assert_eq!(here.get(SLOT, None).unwrap().unwrap().bytes, [2; 64]);
    }

    #[test]
    fn a_save_that_changed_while_the_player_was_asked_is_named() {
        let (files, at, full) = device("meanwhile");
        let here = keeper(&at, &full);
        let other = "save/starflight/state0.bin";
        for key in [SLOT, other] {
            here.keep(key, vec![1; 64], None);
        }
        std::fs::write(at.join("whole.json"), "").unwrap();
        export_to(&files, &here, "whole.json", false).unwrap();
        for key in [SLOT, other] {
            here.keep(key, vec![2; 64], None);
        }
        let waiting = read(&files, &here, "whole.json").unwrap();
        here.keep(SLOT, vec![3; 64], None);
        let said = take_in(&here, waiting, &name, true).unwrap().said();
        let left = format!("Not replaced because the save here is newer or changed meanwhile: {}.", name("dune"));
        assert_eq!(said, format!("Imported 1 save. {left}"));
        assert_eq!(here.get(SLOT, None).unwrap().unwrap().bytes, [3; 64]);
        assert_eq!(here.get(other, None).unwrap().unwrap().bytes, [1; 64]);

        // Without another save to import, it doesn't say that no save changed.
        let waiting = read(&files, &here, "whole.json").unwrap();
        here.keep(SLOT, vec![4; 64], None);
        assert_eq!(take_in(&here, waiting, &name, true).unwrap().said(), left);
    }

    #[test]
    fn what_is_exported_can_be_imported() {
        let (files, at, full) = device("large");
        let here = keeper(&at, &full);
        let state = |n: u8| vec![n; 300 << 10];
        for n in 0..2 {
            here.keep(&format!("save/dune/state{n}.bin"), state(n), None);
        }
        assert_eq!(export_to(&files, &here, "whole.json", false).unwrap(), "Exported 2 saves and your settings.");
        let there = keeper(&at.join("there"), &full);
        assert_eq!(import(&files, &there, "whole.json", false).unwrap().said(), "Imported 2 saves.");
        assert!((0..2).all(|n| there.get(&format!("save/dune/state{n}.bin"), None).unwrap().unwrap().bytes == state(n)));

        // One more is too much for a file: the export does not begin, and an import of a file that large is refused.
        here.keep("save/dune/state2.bin", state(2), None);
        let said = export_to(&files, &here, "whole.json", false).unwrap_err();
        assert!(said.starts_with("Export failed") && said.contains(TOO_LARGE), "{said}");
        assert!(import(&files, &there, "whole.json", false).is_ok());
        let mut large = std::fs::read(at.join("whole.json")).unwrap();
        large.resize(MOST as usize + 1, b' ');
        std::fs::write(at.join("large.json"), large).unwrap();
        let said = import(&files, &there, "large.json", false).unwrap_err();
        assert!(said.contains(TOO_LARGE), "{said}");
    }

    /// Saves on a device without room for a private file: a folder has its name.
    fn without_room(name: &str) -> (Files, PathBuf, Arc<AtomicBool>, Keeper) {
        let (files, at, full) = device(name);
        let here = keeper(&at, &full);
        here.keep(SLOT, vec![1; 64], None);
        assert!(here.flush(PATIENCE));
        fs::create_dir(at.join("private")).unwrap();
        (files, at, full, here)
    }

    #[test]
    fn a_full_device_exports_into_an_empty_file() {
        let (files, at, full, here) = without_room("rescue");
        fs::write(at.join("new.json"), "").unwrap();
        assert_eq!(export_to(&files, &here, "new.json", false).unwrap_err(), "Exported 1 save and your settings.");
        let there = keeper(&at.join("there"), &Arc::default());
        assert_eq!(import(&files, &there, "new.json", false).unwrap().said(), "Imported 1 save.");
        // A save that waits for room is not in the file.
        full.store(true, Ordering::SeqCst);
        here.keep(SLOT, vec![2; 64], None);
        fs::write(at.join("later.json"), "").unwrap();
        let said = export_to(&files, &here, "later.json", false).unwrap_err();
        assert_eq!(said, format!("Backup incomplete. Exported 1 save and your settings. {MISSING}"));
    }

    #[test]
    fn a_full_device_leaves_an_older_backup() {
        let (files, at, _, here) = without_room("older");
        fs::write(at.join("old.json"), "an older backup").unwrap();
        let said = export_to(&files, &here, "old.json", true).unwrap_err();
        assert!(said.contains("Not enough space") && said.contains("Existing file unchanged") && said.contains("new file name"), "{said}");
        assert_eq!(fs::read(at.join("old.json")).unwrap(), b"an older backup");
    }
}
