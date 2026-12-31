// SPDX-License-Identifier: GPL-3.0-only
//! The file operations this program needs: whole files, and a rename that replaces a file in one step.

use std::fs;
use std::io::{self, ErrorKind, Write};
use std::path::PathBuf;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub struct File {
    pub bytes: Vec<u8>,
    /// When it was written, in milliseconds since 1970; 0 if unknown.
    pub time: u64,
}

/// One folder of the device. Paths are relative to it, with forward slashes.
pub trait Disk: Send {
    /// `None` only when the file does not exist. Any other failure is an error.
    fn read(&self, path: &str) -> io::Result<Option<File>>;
    /// Size and time of the last change in milliseconds since 1970, if known without reading the file.
    fn stamp(&self, _path: &str) -> Option<(u64, u64)> {
        None
    }
    /// Every file below `folder` ("" for all), at any depth. Empty if the folder does not exist.
    fn list(&self, folder: &str) -> io::Result<Vec<String>>;
    /// Writes a file and returns once the device holds all of it. A failure can destroy a file already at this path.
    fn write(&self, path: &str, bytes: &[u8]) -> io::Result<()> {
        self.write_dated(path, bytes, None)
    }
    /// The same for a file with an earlier time of writing, in milliseconds since 1970.
    fn write_dated(&self, path: &str, bytes: &[u8], time: Option<u64>) -> io::Result<()>;
    /// Renames a file in one step, replacing a file that has the new name.
    fn rename(&self, from: &str, to: &str) -> io::Result<()>;
    /// Not an error if the file does not exist.
    fn remove(&self, path: &str) -> io::Result<()>;
}

/// A folder reached through the standard library.
pub struct Folder {
    root: PathBuf,
}

impl Folder {
    pub fn new(root: impl Into<PathBuf>) -> Folder {
        Folder { root: root.into() }
    }

    fn at(&self, path: &str) -> io::Result<PathBuf> {
        if !safe(path) {
            return Err(io::Error::new(ErrorKind::InvalidInput, "not a path below the folder"));
        }
        Ok(self.root.join(path))
    }

    fn walk(&self, folder: &str, out: &mut Vec<String>) -> io::Result<()> {
        let at = if folder.is_empty() { self.root.clone() } else { self.at(folder)? };
        let entries = match fs::read_dir(at) {
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(()),
            entries => entries?,
        };
        for entry in entries {
            let entry = entry?;
            // This program never writes names that are not valid Unicode.
            let Ok(name) = entry.file_name().into_string() else { continue };
            let path = if folder.is_empty() { name } else { format!("{folder}/{name}") };
            if entry.file_type()?.is_dir() {
                self.walk(&path, out)?;
            } else {
                out.push(path);
            }
        }
        Ok(())
    }
}

/// True for a path that stays below its folder on every system.
pub fn safe(path: &str) -> bool {
    path.len() <= 240
        && !path.contains(['\\', ':', '\0'])
        && path.split('/').all(|part| !part.is_empty() && part != "." && !part.contains(".."))
}

impl Disk for Folder {
    fn read(&self, path: &str) -> io::Result<Option<File>> {
        let at = self.at(path)?;
        let bytes = match fs::read(&at) {
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
            bytes => bytes?,
        };
        let time = fs::metadata(&at).and_then(|m| m.modified()).map(millis).unwrap_or(0);
        Ok(Some(File { bytes, time }))
    }

    fn stamp(&self, path: &str) -> Option<(u64, u64)> {
        let about = fs::metadata(self.at(path).ok()?).ok()?;
        Some((about.len(), about.modified().map(millis).ok()?))
    }

    fn list(&self, folder: &str) -> io::Result<Vec<String>> {
        let mut out = Vec::new();
        self.walk(folder, &mut out)?;
        out.sort();
        Ok(out)
    }

    fn write_dated(&self, path: &str, bytes: &[u8], time: Option<u64>) -> io::Result<()> {
        let at = self.at(path)?;
        if let Some(folder) = at.parent() {
            fs::create_dir_all(folder)?;
        }
        let mut file = fs::File::create(at)?;
        file.write_all(bytes)?;
        if let Some(time) = time {
            file.set_modified(UNIX_EPOCH + Duration::from_millis(time))?;
        }
        file.sync_all()
    }

    fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        let to = self.at(to)?;
        fs::rename(self.at(from)?, &to)?;
        // Without this the rename itself can be lost in a power cut.
        #[cfg(unix)]
        if let Some(folder) = to.parent() {
            fs::File::open(folder)?.sync_all()?;
        }
        Ok(())
    }

    fn remove(&self, path: &str) -> io::Result<()> {
        match fs::remove_file(self.at(path)?) {
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
            done => done,
        }
    }
}

pub(crate) fn millis(time: SystemTime) -> u64 {
    time.duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// Milliseconds since 1970 by the device's clock. It can be set back, so saves are ordered by number where possible.
pub fn now() -> u64 {
    millis(SystemTime::now())
}
