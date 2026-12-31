// SPDX-License-Identifier: GPL-3.0-only
//! The folders in which the system keeps Sega CD games and BIOS files. They are entered in the settings before the app
//! starts, as if the player had picked them.

use mdprogram::disk::Folder;
use mdprogram::library::Library;
use mdprogram::settings::{Settings, FILE};
use mdprogram::store::Store;
use std::fs;
use std::path::{Path, PathBuf};

/// The app's keys, as in `../../app/src/app.rs`. The picked ROM folders are `device.romFolder`, `device.romFolder.1` and so
/// on, without a gap.
const ROMS: &str = "device.romFolder";
const BIOS: [&str; 3] = ["device.biosFolderUS", "device.biosFolderEurope", "device.biosFolderJapan"];
const SAVES: &str = "device.savesFolder";

fn rom_key(number: usize) -> String {
    if number == 0 { ROMS.into() } else { format!("{ROMS}.{number}") }
}

fn rom_folders(settings: &Settings) -> Vec<String> {
    (0..).map_while(|number| settings.raw(&rom_key(number)).map(String::from)).collect()
}

/// The number of the picked folder that a file of the library is in. It is part of the file's path there.
fn number_of(path: &str) -> Option<usize> {
    let path = path.strip_prefix("picked:")?;
    path.strip_prefix('/').map_or(Some(0), |rest| rest.split_once('/')?.0.parse().ok())
}

/// The folder of this name beside `folder`, as the card spells it: names on it have no case.
fn beside(folder: &Path, name: &str) -> Option<String> {
    let fits = |entry: &fs::DirEntry| entry.file_name().eq_ignore_ascii_case(name) && entry.file_type().is_ok_and(|kind| kind.is_dir());
    fs::read_dir(folder.parent()?).ok()?.flatten().find(fits)?.path().to_str().map(String::from)
}

/// Gives each new folder the next number, but none whose games the library still knows: they would change their folder.
fn add_roms(settings: &mut Settings, found: &[String], known: impl Fn(usize) -> bool) {
    for place in found {
        let there = rom_folders(settings);
        if there.iter().any(|old| old.eq_ignore_ascii_case(place)) {
            continue;
        }
        if known(there.len()) {
            return;
        }
        settings.set_raw(&rom_key(there.len()), Some(place.as_str()));
    }
}

/// Never replaces the player's choice.
fn add_bios(settings: &mut Settings, folder: &str) {
    for key in BIOS {
        if settings.raw(key).is_none() {
            settings.set_raw(key, Some(folder));
        }
    }
}

/// Enters the folders `megacd` beside those with ROM files, and `bios` beside `roms` on the first card, if they are there.
/// Changes nothing when the settings or the list of games cannot be read. Returns the picked ROM folders, without any that has
/// another use too.
pub fn enter(data: &Path, roms: &[PathBuf]) -> Vec<String> {
    let folder = |name: &str| Box::new(Folder::new(data.join(name)));
    let mut store = Store::new(folder("saves"), folder("own"));
    let mut settings = Settings::load(&store).0;
    let library = Library::load(&store);
    if !settings.locked(FILE) && !library.locked() {
        let found: Vec<String> = roms.iter().filter_map(|roms| beside(roms, "megacd")).collect();
        add_roms(&mut settings, &found, |number| library.paths().any(|path| number_of(path) == Some(number)));
        if let Some(bios) = roms.first().and_then(|roms| beside(roms.parent()?, "bios")) {
            add_bios(&mut settings, &bios);
        }
        for (file, bytes) in settings.to_write() {
            if let Err(why) = store.set(file, &bytes) {
                mdhost::note(&format!("the system's Sega CD folders were not entered: {file} {why}"));
            }
        }
        // What is really there, should that have failed.
        settings = Settings::load(&store).0;
    }
    let other = |place: &String| BIOS.iter().chain([&SAVES]).any(|key| settings.raw(key) == Some(place.as_str()));
    rom_folders(&settings).into_iter().filter(|place| !other(place)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn found(names: &[&str]) -> Vec<String> {
        names.iter().map(|name| name.to_string()).collect()
    }

    #[test]
    fn new_folders_get_the_next_number() {
        let mut settings = Settings::default();
        settings.set_raw(ROMS, Some("/data/mine"));
        add_roms(&mut settings, &found(&["/data/roms/megacd", "/card/roms/megacd"]), |_| false);
        let all = ["/data/mine", "/data/roms/megacd", "/card/roms/megacd"];
        assert_eq!(rom_folders(&settings), all);
        // Known by now, also in other letters. The second card is out: its folder stays.
        add_roms(&mut settings, &found(&["/data/roms/MegaCD"]), |_| true);
        assert_eq!(rom_folders(&settings), all);
    }

    #[test]
    fn a_number_the_library_knows_is_not_given_away() {
        let known = ["Game.md", "Second card/Game.md", "picked:Disc.cue", "picked:/2/a/Disc.cue"].map(number_of);
        assert_eq!(known, [None, None, Some(0), Some(2)]);
        let mut settings = Settings::default();
        add_roms(&mut settings, &found(&["/data/roms/megacd"]), |number| known.contains(&Some(number)));
        assert!(rom_folders(&settings).is_empty());
    }

    #[test]
    fn a_chosen_bios_folder_stays() {
        let mut settings = Settings::default();
        settings.set_raw(BIOS[1], Some("/data/mine"));
        add_bios(&mut settings, "/data/bios");
        assert_eq!(BIOS.map(|key| settings.raw(key)), [Some("/data/bios"), Some("/data/mine"), Some("/data/bios")]);
    }

    #[test]
    fn the_folders_stay_entered() {
        let root = std::env::temp_dir().join(format!("mdlinux-folders-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let (data, card) = (root.join("app"), root.join("card"));
        for name in ["roms/megadrive", "roms/MegaCD", "bios"] {
            fs::create_dir_all(card.join(name)).unwrap();
        }
        let roms = [card.join("roms/megadrive"), root.join("out/roms/megadrive")];
        let first = enter(&data, &roms);
        assert_eq!(first.len(), 1);
        assert!(first[0].ends_with("MegaCD"));
        // The card is out, then back.
        assert_eq!(enter(&data, &roms[1..]), first);
        assert_eq!(enter(&data, &roms), first);

        // The settings are lost, but the library knows a game in the first folder.
        let lost = root.join("lost");
        let folder = |name: &str| Box::new(Folder::new(lost.join(name)));
        let list = Library::of(["picked:Disc.cue".to_string()]).to_write();
        Store::new(folder("saves"), folder("own")).set(mdprogram::library::FILE, &list).unwrap();
        assert!(enter(&lost, &roms).is_empty());

        // Damaged settings are left alone.
        let damaged = root.join("damaged");
        fs::create_dir_all(damaged.join("own")).unwrap();
        fs::write(damaged.join("own").join(FILE), b"{").unwrap();
        assert!(enter(&damaged, &roms).is_empty());
        assert_eq!(fs::read_dir(damaged.join("own")).unwrap().count(), 1);
        fs::remove_dir_all(&root).unwrap();
    }
}
