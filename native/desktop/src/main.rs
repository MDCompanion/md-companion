// SPDX-License-Identifier: GPL-3.0-only
//! mddesktop [the program's own folder]
//!
//! A folder that is named must be there already. Without one the program keeps
//! everything in the folder `BESIDE`, next to itself.

#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

#[cfg(windows)]
mod temporary;

#[cfg(target_os = "windows")]
use std::{
    fs::{create_dir, create_dir_all, File, TryLockError},
    io::{self, ErrorKind},
    path::{Path, PathBuf},
};

/// The desktop program up to 0.71 keeps `mdcompanion.cfg`, `App`, `ROMs`, `Saves` and `Settings` next to itself. To Windows
/// `Saves` and `saves` are one folder, so this program's folders lie one level down, under a name that the other never uses.
#[cfg(target_os = "windows")]
const BESIDE: &str = "MD Companion data";

/// An empty file, locked for as long as the program runs.
#[cfg(target_os = "windows")]
const LOCK: &str = "open.lock";

#[cfg(target_os = "windows")]
fn main() {
    // Release builds abort on panic, so even a failure on a worker thread needs a message before it ends the app.
    #[cfg(all(not(debug_assertions), panic = "abort"))]
    std::panic::set_hook(Box::new(|_| {
        mdhost::windows::say("MD Companion stopped unexpectedly. Your latest progress may not have been saved.");
    }));
    // `_lock` is held until the program ends.
    let (data, _lock) = match folder().and_then(|data| Ok((data.clone(), claim(&data)?))) {
        Ok(claimed) => claimed,
        Err(why) => {
            mdhost::note(&why);
            mdhost::windows::say(&why);
            std::process::exit(2);
        }
    };
    let about = mdhost::About {
        files: Some(data.clone()),
        data,
        roms: Vec::new(),
        model: "PC".into(),
        system: "Windows".into(),
        version: env!("CARGO_PKG_VERSION").into(),
        two_screens: false,
        handheld: false,
        // A folder can be chosen and read. The pages behind this also choose files, and write in chosen places.
        pickers: false,
    };
    mdhost::note(&format!("MD Companion {}, {}, {}", about.version, about.model, about.system));
    if let Err(why) = mdhost::windows::run(about, mdcompanion::app::make) {
        mdhost::note(&why);
        mdhost::windows::say("MD Companion could not keep its window open. Close other programs and try again.");
        std::process::exit(1);
    }
}

/// The folder to use, as a whole path. Only the one next to the program is made: a named one that is missing may be on a
/// drive that is not connected, and an empty one in its place would look as if all saves were lost.
#[cfg(target_os = "windows")]
fn folder() -> Result<PathBuf, String> {
    let failed = |why: io::Error| unwritable(None, &why);
    if let Some(named) = std::env::args_os().nth(1) {
        return std::path::absolute(named).map_err(failed);
    }
    let folder = std::env::current_exe().map_err(failed)?.with_file_name(BESIDE);
    if matches!(folder.try_exists(), Ok(false)) && folder.parent().is_some_and(temporary::contains) {
        return Err("MD Companion started in a temporary folder. Your saves could be lost there, so nothing was written.\n\nExtract the ZIP to a folder you keep, such as Documents, and start MD Companion from there.".into());
    }
    match create_dir(&folder) {
        Err(why) if why.kind() != ErrorKind::AlreadyExists => Err(failed(why)),
        _ => Ok(folder),
    }
}

/// Takes the folder for this start, if it is the program's to use, can be written to and no other start has it: a second
/// one would write its older saves over those of the first. An error is a message for the player.
#[cfg(target_os = "windows")]
fn claim(data: &Path) -> Result<File, String> {
    if !usable(data) {
        return Err(refusal(data));
    }
    let unwritable = |why: io::Error| unwritable(Some(data), &why);
    // `own` is what `usable` knows the folder by, and the settings may come into it only later.
    create_dir_all(data.join("own")).map_err(unwritable)?;
    let lock = File::options().write(true).create(true).truncate(false).open(data.join(LOCK)).map_err(unwritable)?;
    match lock.try_lock() {
        Ok(()) => Ok(lock),
        Err(TryLockError::WouldBlock) => Err(format!("MD Companion is already open with this folder:\n{}", data.display())),
        Err(TryLockError::Error(why)) => Err(unwritable(why)),
    }
}

/// Why a folder that is not `usable` is refused. One with `own` in it is the program's, with something else put into it.
#[cfg(target_os = "windows")]
fn refusal(data: &Path) -> String {
    let place = data.display();
    if std::fs::read_dir(data).is_err() {
        format!("MD Companion can't find or open this folder:\n{place}\n\nIf it is on a drive or card, connect that and start MD Companion again. Don't make a new folder in its place, as any saves would stay behind in the old one.")
    } else if data.join("own").is_dir() {
        format!("MD Companion did not start and changed nothing, because something in this folder is unknown to it:\n{place}\n\nROMs go into the \"roms\" folder inside it. Move out only files that you recognise and put there yourself, and delete nothing. Leave everything else as it is; any saves are still in this folder. If you are unsure, change nothing and ask for help.")
    } else {
        format!("MD Companion can't use this folder, and nothing in it was changed:\n{place}\n\nLeave this folder as it is. Choose or make an empty folder for MD Companion, or move the program to another place, and start it again.")
    }
}

#[cfg(target_os = "windows")]
fn unwritable(data: Option<&Path>, why: &io::Error) -> String {
    let place = data.map(|data| format!(":\n{}\n", data.display())).unwrap_or(".".into());
    format!("MD Companion can't write to its folder{place}\nMove the program to a folder that can be written to, such as Documents, and start it again. ({why})")
}

/// Whether the folder exists and is empty or holds only what this program puts there. `own` is there from the first start
/// on, so a folder with nothing but games or saves is somebody else's.
#[cfg(target_os = "windows")]
fn usable(folder: &Path) -> bool {
    const FILES: [&str; 5] = ["own", "saves", "roms", "export.tmp", LOCK];
    let Ok(entries) = std::fs::read_dir(folder) else { return false };
    let (mut empty, mut own) = (true, false);
    for entry in entries {
        let Ok(entry) = entry else { return false };
        let name = entry.file_name();
        // A link could lead into another folder of the player's.
        let link = entry.file_type().map_or(true, |kind| kind.is_symlink());
        if link || !FILES.iter().any(|file| name == *file) {
            return false;
        }
        empty = false;
        own |= name == "own";
    }
    empty || own
}

#[cfg(not(target_os = "windows"))]
fn main() {
    eprintln!("This program is for Windows.");
}

#[cfg(all(test, target_os = "windows"))]
mod tests {
    use super::{claim, refusal, usable};
    use std::fs::create_dir_all;

    #[test]
    fn only_an_empty_folder_or_its_own() {
        let folder = std::env::temp_dir().join(format!("mdcompanion-desktop-{}", std::process::id()));
        assert!(!usable(&folder));
        create_dir_all(&folder).unwrap();
        assert!(usable(&folder));
        create_dir_all(folder.join("roms")).unwrap();
        assert!(!usable(&folder));
        assert!(refusal(&folder).contains("empty folder"));
        create_dir_all(folder.join("own")).unwrap();
        assert!(usable(&folder));
        create_dir_all(folder.join("photos")).unwrap();
        assert!(!usable(&folder));
        let why = refusal(&folder);
        assert!(why.contains("delete nothing") && !why.contains("photos"));
        assert!(refusal(&folder.join("gone")).contains("can't find or open"));
    }

    #[test]
    fn one_start_at_a_time_and_never_in_the_older_folder() {
        let folder = std::env::temp_dir().join(format!("mdcompanion desktop é {}", std::process::id()));
        assert!(claim(&folder).is_err());
        assert!(!folder.exists());
        create_dir_all(&folder).unwrap();
        let first = claim(&folder).unwrap();
        assert!(claim(&folder).unwrap_err().contains("already open"));
        drop(first);
        drop(claim(&folder).unwrap());

        let older = folder.join("own").join("older");
        create_dir_all(older.join("Saves")).unwrap();
        assert!(claim(&older).is_err());
        assert!(!older.join("own").exists());
    }
}
