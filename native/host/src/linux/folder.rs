// SPDX-License-Identifier: GPL-3.0-only
//! What lies in a chosen folder.

use crate::{note, Entry};
use std::fs::read_dir;
use std::io;
use std::time::UNIX_EPOCH;

/// What lies in a folder, without links and names that are not Unicode. The error is the system's own; also when the card
/// goes away meanwhile, because half a list would look as if the other files were gone.
pub fn list(folder: &str) -> io::Result<Vec<Entry>> {
    let mut entries = Vec::new();
    let mut unnamed = 0;
    for entry in read_dir(folder)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        // A link could lead into another folder of the player's.
        if kind.is_symlink() {
            continue;
        }
        let (path, name) = (entry.path(), entry.file_name());
        let (Some(place), Some(name)) = (path.to_str(), name.to_str()) else {
            unnamed += 1;
            continue;
        };
        let about = entry.metadata()?;
        let modified = about.modified().ok().and_then(|time| time.duration_since(UNIX_EPOCH).ok());
        entries.push(Entry {
            place: place.into(),
            name: name.into(),
            folder: kind.is_dir(),
            size: kind.is_file().then(|| about.len()),
            modified: modified.map(|since| since.as_millis() as u64),
        });
    }
    if unnamed > 0 {
        note(&format!("{unnamed} entries left out, their names are not valid Unicode"));
    }
    Ok(entries)
}

#[cfg(test)]
mod tests {
    use super::list;
    use std::ffi::OsStr;
    use std::io::ErrorKind;
    use std::os::unix::ffi::OsStrExt;

    #[test]
    fn a_folder_is_listed_without_names_that_are_not_unicode() {
        let folder = std::env::temp_dir().join(format!("MD Companion list {}", std::process::id()));
        std::fs::create_dir(&folder).unwrap();
        std::fs::create_dir(folder.join("Japan")).unwrap();
        std::fs::write(folder.join("Pokémon é.md"), "game").unwrap();
        std::fs::write(folder.join("empty.bin"), "").unwrap();
        std::fs::write(folder.join(OsStr::from_bytes(b"bad\xff.md")), "").unwrap();

        let mut entries = list(folder.to_str().unwrap()).unwrap();
        entries.sort_by(|a, b| a.name.cmp(&b.name));
        let seen: Vec<_> = entries.iter().map(|e| (e.name.as_str(), e.folder, e.size)).collect();
        assert_eq!(seen, [("Japan", true, None), ("Pokémon é.md", false, Some(4)), ("empty.bin", false, Some(0))]);
        assert!(entries.iter().all(|e| e.modified.is_some()));
        assert_eq!(std::fs::read(&entries[1].place).unwrap(), b"game");
        assert!(list(&entries[0].place).unwrap().is_empty());

        let missing = folder.join("missing");
        assert_eq!(list(missing.to_str().unwrap()).unwrap_err().kind(), ErrorKind::NotFound);
    }
}
