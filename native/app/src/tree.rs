// SPDX-License-Identifier: GPL-3.0-only
//! A folder the player picked, as a `Disk`. The system names each file by a place of its own, never replaces a file by
//! another one, and does not let the time of a file be set.

use crate::read_most;
use mdhost::{Entry, How, Shell};
use mdprogram::disk::{Disk, File};
use mdprogram::settings::RECORDS;
use std::collections::{BTreeMap, BTreeSet};
use std::io::{self, Write};
use std::sync::{Mutex, MutexGuard};

const MOST_DEEP: usize = 4;
/// The largest file accepted, in bytes.
const MOST: u64 = 64 << 20;
/// A file on its way out while its new contents take its name.
const OLD: &str = ".old";
/// The folders in it that are the program's. Everything else there is the player's and stays as it is.
const OWN: [&str; 3] = ["save", "companion", "devices"];

pub struct Tree<'a> {
    shell: &'a dyn Shell,
    root: String,
    /// Ends the listing of a large folder with `Interrupted` once it is true.
    stop: &'a (dyn Fn() -> bool + Sync),
    known: Mutex<Known>,
}

#[derive(Default)]
struct Known {
    /// By their paths, folders too.
    entries: BTreeMap<String, Entry>,
    listed: BTreeSet<String>,
}

fn split(path: &str) -> (&str, &str) {
    path.rsplit_once('/').unwrap_or(("", path))
}

impl<'a> Tree<'a> {
    /// An error when the folder is gone, or the access to it.
    pub fn open(shell: &'a dyn Shell, root: &str, stop: &'a (dyn Fn() -> bool + Sync)) -> io::Result<Tree<'a>> {
        let tree = Tree { shell, root: root.into(), stop, known: Mutex::default() };
        tree.list_once(&mut tree.held(), "")?;
        Ok(tree)
    }

    fn held(&self) -> MutexGuard<'_, Known> {
        self.known.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn place(&self, known: &Known, folder: &str) -> Option<String> {
        if folder.is_empty() { Some(self.root.clone()) } else { known.entries.get(folder).filter(|e| e.folder).map(|e| e.place.clone()) }
    }

    /// Lists a folder, and those above it, once.
    fn list_once(&self, known: &mut Known, folder: &str) -> io::Result<()> {
        if known.listed.contains(folder) {
            return Ok(());
        }
        if !folder.is_empty() {
            self.list_once(known, split(folder).0)?;
        }
        let Some(place) = self.place(known, folder) else { return Ok(()) };
        let below = if folder.is_empty() { String::new() } else { format!("{folder}/") };
        let entries = self.shell.list(&place)?;
        let names: BTreeSet<String> = entries.iter().map(|e| e.name.clone()).collect();
        for mut entry in entries {
            // Not a file name; it could stand for a file elsewhere.
            if entry.name.contains('/') || [".", ".."].contains(&entry.name.as_str()) {
                continue;
            }
            // A rename was cut short before the new contents got the name: the old file gets it back.
            let own = OWN.contains(&folder.split('/').next().unwrap_or("")) || entry.name.strip_suffix(OLD) == Some(RECORDS);
            if let Some(name) = entry.name.strip_suffix(OLD).filter(|name| own && !["", ".", ".."].contains(name) && !entry.folder && !names.contains(*name)) {
                entry = self.shell.rename(&entry.place, name)?;
            }
            known.entries.insert(format!("{below}{}", entry.name), entry);
        }
        known.listed.insert(folder.into());
        Ok(())
    }

    /// The place of a folder, which is made if need be.
    fn folder(&self, known: &mut Known, folder: &str) -> io::Result<String> {
        self.list_once(known, folder)?;
        if let Some(place) = self.place(known, folder) {
            return Ok(place);
        }
        let (above, name) = split(folder);
        let above = self.folder(known, above)?;
        let made = self.named(self.shell.make(&above, name, true)?, name)?;
        let place = made.place.clone();
        known.entries.insert(folder.into(), made);
        known.listed.insert(folder.into());
        Ok(place)
    }

    /// Refuses a file that the system gave another name because the wanted one was taken.
    fn named(&self, entry: Entry, name: &str) -> io::Result<Entry> {
        if entry.name == name {
            return Ok(entry);
        }
        let _ = self.shell.remove(&entry.place);
        Err(io::ErrorKind::AlreadyExists.into())
    }
}

impl Disk for Tree<'_> {
    fn read(&self, path: &str) -> io::Result<Option<File>> {
        let mut known = self.held();
        self.list_once(&mut known, split(path).0)?;
        let Some(entry) = known.entries.get(path).filter(|e| !e.folder) else { return Ok(None) };
        let bytes = read_most(self.shell.open(&entry.place, How::Read)?, MOST)?;
        Ok(Some(File { bytes, time: entry.modified.unwrap_or(0) }))
    }

    fn stamp(&self, path: &str) -> Option<(u64, u64)> {
        let known = self.held();
        let entry = known.entries.get(path)?;
        entry.size.zip(entry.modified)
    }

    fn list(&self, folder: &str) -> io::Result<Vec<String>> {
        let mut known = self.held();
        let mut out = Vec::new();
        let mut folders = vec![(folder.to_string(), 0)];
        while let Some((folder, deep)) = folders.pop() {
            if (self.stop)() {
                return Err(io::ErrorKind::Interrupted.into());
            }
            self.list_once(&mut known, &folder)?;
            for (path, entry) in known.entries.iter().filter(|(path, _)| split(path).0 == folder) {
                if !entry.folder {
                    out.push(path.clone());
                } else if deep < MOST_DEEP {
                    folders.push((path.clone(), deep + 1));
                }
            }
        }
        out.sort();
        Ok(out)
    }

    /// The time stays the system's own.
    fn write_dated(&self, path: &str, bytes: &[u8], _: Option<u64>) -> io::Result<()> {
        let mut known = self.held();
        let (folder, name) = split(path);
        let folder = self.folder(&mut known, folder)?;
        let entry = match known.entries.remove(path) {
            Some(entry) => entry,
            None => self.named(self.shell.make(&folder, name, false)?, name)?,
        };
        let mut file = self.shell.open(&entry.place, How::Write)?;
        known.entries.insert(path.into(), Entry { size: None, modified: None, ..entry });
        file.write_all(bytes)?;
        // Not every folder can do this; the caller reads the file again in any case.
        let _ = file.sync_all();
        Ok(())
    }

    /// Replaces the file that has the name. The old one is removed only once the new one is in its place.
    fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        let mut known = self.held();
        self.list_once(&mut known, split(to).0)?;
        let (name, aside) = (split(to).1, format!("{to}{OLD}"));
        let moved = known.entries.get(from).ok_or(io::ErrorKind::NotFound)?.place.clone();
        if known.entries.contains_key(to) {
            if let Some(left) = known.entries.remove(&aside) {
                self.shell.remove(&left.place)?;
            }
            let old = self.shell.rename(&known.entries[to].place, split(&aside).1)?;
            known.entries.remove(to);
            known.entries.insert(aside.clone(), old);
        }
        let new = self.shell.rename(&moved, name)?;
        known.entries.remove(from);
        if new.name != name {
            // A file that was not listed has the name. This one is a copy, and is not left there under another name.
            let _ = self.shell.remove(&new.place);
            return Err(io::ErrorKind::AlreadyExists.into());
        }
        known.entries.insert(to.into(), Entry { size: None, modified: None, ..new });
        if let Some(old) = known.entries.remove(&aside) {
            // A leftover does no harm.
            let _ = self.shell.remove(&old.place);
        }
        Ok(())
    }

    fn remove(&self, path: &str) -> io::Result<()> {
        let mut known = self.held();
        self.list_once(&mut known, split(path).0)?;
        known.entries.remove(path).map_or(Ok(()), |entry| self.shell.remove(&entry.place))
    }
}

#[cfg(test)]
#[path = "../tests/folder/mod.rs"]
pub(crate) mod folder;

#[cfg(test)]
mod tests {
    use super::*;
    use mdhost::Ask;
    use std::cell::Cell;
    use std::fs;

    const KEY: &str = "save/game/battery.bin";

    /// How many more renames succeed before the access is lost.
    struct Saf(Mutex<Cell<usize>>);

    impl Shell for Saf {
        fn ask(&self, _: Ask) {}
        fn wake(&self) {}
        fn give_way(&self) {}
        fn list(&self, place: &str) -> io::Result<Vec<Entry>> {
            folder::list(place)
        }
        fn open(&self, place: &str, how: How) -> io::Result<fs::File> {
            folder::open(place, how)
        }
        fn make(&self, place: &str, name: &str, is_folder: bool) -> io::Result<Entry> {
            folder::make(place, name, is_folder)
        }
        fn rename(&self, place: &str, name: &str) -> io::Result<Entry> {
            let left = self.0.lock().unwrap();
            left.set(left.get().checked_sub(1).ok_or(io::ErrorKind::PermissionDenied)?);
            folder::rename(place, name)
        }
        fn remove(&self, place: &str) -> io::Result<()> {
            folder::remove(place)
        }
    }

    #[test]
    fn a_new_save_takes_the_name_of_the_old_one() {
        for names in 0..3 {
            let root = std::env::temp_dir().join(format!("tree-{}-{names}", std::process::id()));
            fs::create_dir_all(&root).unwrap();
            let root = root.to_string_lossy().into_owned();
            let open = |names| (Saf(Mutex::new(Cell::new(names))), &root);
            let (shell, root) = open(9);
            let tree = Tree::open(&shell, root, &|| false).unwrap();
            assert_eq!(tree.list("save").unwrap(), [""; 0]);
            tree.write("save/game/new.tmp", b"old").unwrap();
            tree.rename("save/game/new.tmp", KEY).unwrap();
            // The access is lost after this many renames.
            let (shell, root) = open(names);
            let tree = Tree::open(&shell, root, &|| false).unwrap();
            tree.write("save/game/new.tmp", b"newer").unwrap();
            let went = tree.rename("save/game/new.tmp", KEY).is_ok();
            assert_eq!(went, names == 2);
            let (shell, root) = open(9);
            let tree = Tree::open(&shell, root, &|| false).unwrap();
            let expected: &[u8] = if went { b"newer" } else { b"old" };
            assert_eq!(tree.read(KEY).unwrap().unwrap().bytes, expected, "{names}");
            assert_eq!(tree.stamp(KEY).unwrap().0, expected.len() as u64);
            // The next save goes through, whatever was left there.
            tree.write("save/game/new.tmp", b"last").unwrap();
            tree.rename("save/game/new.tmp", KEY).unwrap();
            assert_eq!(tree.read(KEY).unwrap().unwrap().bytes, b"last");
            assert_eq!(tree.list("").unwrap(), [KEY]);
        }
    }

    /// Names that a stranger put into the folder do not stop it.
    #[test]
    fn odd_names_in_the_folder() {
        let root = std::env::temp_dir().join(format!("mdcompanion-odd-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("save/game")).unwrap();
        for name in [".old", "..old", "...old"] {
            fs::write(root.join(name), b"x").unwrap();
        }
        fs::write(root.join("save/game/battery.bin"), b"save").unwrap();
        let (shell, place) = (Saf(Mutex::new(Cell::new(9))), root.to_string_lossy().into_owned());
        let tree = Tree::open(&shell, &place, &|| false).unwrap();
        assert_eq!(tree.list("save").unwrap(), [KEY]);
        assert_eq!(tree.read(KEY).unwrap().unwrap().bytes, b"save");
        fs::remove_dir_all(&root).unwrap();
    }
}
