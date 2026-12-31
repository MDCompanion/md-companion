// SPDX-License-Identifier: GPL-3.0-only
//! Moving over from the older Android version, with made-up saves: all of them are there at the first start, and the
//! old files stay byte for byte the same.

use mdcompanion::{app, earlier};
use mdhost::{About, Ask, Shell};
use mdprogram::disk::Folder;
use mdprogram::settings::Settings;
use mdprogram::store::{beside, Store};
use rusqlite::Connection;
use std::collections::BTreeMap;
use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::sync::Arc;

struct Host;

impl Shell for Host {
    fn ask(&self, _: Ask) {}
    fn wake(&self) {}
    fn give_way(&self) {}
}

/// An empty folder of its own for each run.
fn folder(name: &str) -> PathBuf {
    let since = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap();
    let folder = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("{name}-{}", since.as_millis()));
    fs::create_dir_all(&folder).unwrap();
    folder
}

/// All files with their bytes. SQLite's own index of its log (`-shm`) is locked while the database is open.
fn everything(folder: &Path) -> BTreeMap<PathBuf, Vec<u8>> {
    let mut out = BTreeMap::new();
    for entry in fs::read_dir(folder).unwrap().map(Result::unwrap) {
        if entry.path().is_dir() {
            out.extend(everything(&entry.path()));
        } else if !entry.path().to_string_lossy().ends_with("-shm") {
            out.insert(entry.path(), fs::read(entry.path()).unwrap());
        }
    }
    out
}

/// The smallest file with the form of a saved state.
fn state(n: u8) -> Vec<u8> {
    let head = format!(r#"{{"tag":"play{n}"}}"#);
    [&b"SFRS"[..], &2u32.to_le_bytes(), &(head.len() as u32).to_le_bytes(), head.as_bytes()].concat()
}

const TIME: u64 = 1_766_620_800_000;

/// Every kind of file that the version before keeps, each with its time.
fn files() -> Vec<(String, Vec<u8>, u64)> {
    let mut out: Vec<(String, Vec<u8>)> = Vec::new();
    for game in ["phantasy-star-4", "sonic-2", "rom-0011aabb"] {
        out.push((format!("save/{game}/battery.bin"), (0..8192u32).map(|n| (n * 31) as u8).collect()));
        out.extend((0..12).map(|n| (format!("save/{game}/state{n}.bin"), state(n))));
        out.extend((0..3).map(|n| (format!("save/{game}/auto{n}.bin"), state(20 + n))));
        out.push((format!("save/{game}/exit.bin"), state(30)));
        out.push((format!("save/{game}/thumb0.png"), vec![0x89; 9000]));
    }
    let text = |name: &str, text: &str| (name.to_string(), text.as_bytes().to_vec());
    out.extend([
        text("save/phantasy-star-4/slot-tags.json", r#"["play1",null,null]"#),
        text("save/phantasy-star-4/view-play1.json", "1;16:4:4:3,2"),
        text("save/phantasy-star-4/view-cartridge.json", r#"{"version":1,"snapshots":[]}"#),
        text("companion/phantasy-star-4/explored.json", r#"{"explored":"1","fields":{}}"#),
        text("companion/might-and-magic-2/journal.json", r#"{"lines":["é"]}"#),
        text("log/play1/events/000001", "{}\n"),
    ]);
    (0..).zip(out).map(|(n, (name, bytes))| (name, bytes, TIME + n * 1000)).collect()
}

fn choices() -> BTreeMap<String, String> {
    let all = [
        ("sfp.volume", "0.25"),
        ("sfp.phantasy-star-4.house.walking", "on"),
        ("sfp.phantasy-star-4.snap-to-party", "off"),
        ("sfp.pad", r#"{"save":["b5"]}"#),
        ("psc.lastGame", "sonic-2"),
        ("psc.timePlayed", r#"{"sonic-2":3600.5}"#),
    ];
    all.map(|(name, value)| (name.to_string(), value.to_string())).into()
}

/// A file as the web view's IndexedDB stores it, with its bytes and its time.
fn stored(bytes: &[u8], time: u64) -> Vec<u8> {
    let length = |mut n: usize| {
        let mut out = Vec::new();
        while n > 0x7f {
            out.push(n as u8 | 0x80);
            n >>= 7;
        }
        out.push(n as u8);
        out
    };
    let size = length(bytes.len());
    let head = [&[0xff, 21, 0xfe][..], &[0; 12], &[0xff, 16], b"o\"\x05bytesB"].concat();
    let view = [&b"VB\0"[..], &size, b"\0\"\x07savedAtN", &(time as f64).to_le_bytes(), b"{\x02"].concat();
    [&head[..], &size, bytes, &view].concat()
}

/// Android's folders of the app. The databases stay open, as when the system ended the app.
fn device(app: &Path, files: &[(String, Vec<u8>, u64)]) -> [Connection; 2] {
    const META: &str = "PRAGMA journal_mode=WAL; CREATE TABLE meta(key LONGVARCHAR NOT NULL UNIQUE PRIMARY KEY, value LONGVARCHAR);
        INSERT INTO meta VALUES('version', 1), ('last_compatible_version', 1);";
    let profile = app.join("app_webview/Default");
    let place = profile.join("IndexedDB/https_appassets.androidplatform.net_0");
    fs::create_dir_all(&place).unwrap();
    let store = Connection::open(place.join("KTFW5R5RUZJEHV7SWEEWDBJMFSHP62NZ2EJ2CWBAZPXGK6AMLYPQ")).unwrap();
    store.execute_batch(META).unwrap();
    store
        .execute_batch(
            "CREATE TABLE object_stores(id INTEGER PRIMARY KEY, name BLOB NOT NULL);
             INSERT INTO object_stores VALUES(1, x'660069006c0065007300');
             CREATE TABLE records(row_id INTEGER PRIMARY KEY, object_store_id INTEGER NOT NULL, compression_type INTEGER NOT NULL,
               key BLOB NOT NULL, value BLOB NOT NULL);",
        )
        .unwrap();
    let put = |name: &str, value: Vec<u8>| {
        let key = [&[0x30][..], &name.bytes().map(|c| c + 1).collect::<Vec<_>>(), &[0]].concat();
        store.execute("INSERT INTO records(object_store_id, compression_type, key, value) VALUES(1, 0, ?, ?)", (key, value)).unwrap();
    };
    store.execute_batch("BEGIN").unwrap();
    files.iter().for_each(|(name, bytes, time)| put(name, stored(bytes, *time)));
    put("save/dune/state1.bin", stored(&state(1)[..13], TIME));
    put("save/dune/state2.bin", vec![1, 2, 3]);
    put("companion/dune/empty", stored(&[], TIME));
    put("meta/rom-sources", stored(br#"{"roms":{"rom/sonic-2":{"path":"Sega/Sonic 2.md","crc":1,"size":2}}}"#, TIME));
    store.execute_batch("COMMIT").unwrap();

    let settings = Connection::open(profile.join("LocalStorage")).unwrap();
    settings.execute_batch(META).unwrap();
    settings
        .execute_batch(
            "CREATE TABLE maps(row_id INTEGER PRIMARY KEY AUTOINCREMENT, storage_key BLOB NOT NULL);
             INSERT INTO maps(storage_key) VALUES(CAST('https://appassets.androidplatform.net/' AS BLOB));
             CREATE TABLE map_entries(map_id INTEGER NOT NULL, value_compression_type INTEGER NOT NULL, key BLOB NOT NULL,
               value BLOB NOT NULL, PRIMARY KEY(map_id, key)) WITHOUT ROWID;",
        )
        .unwrap();
    for (name, value) in choices() {
        let latin = |text: &str| [&[1], text.as_bytes()].concat();
        settings.execute("INSERT INTO map_entries VALUES(1, 0, ?, ?)", (latin(&name), latin(&value))).unwrap();
    }
    fs::create_dir_all(app.join("shared_prefs")).unwrap();
    let xml = "<?xml version='1.0' encoding='utf-8' standalone='yes' ?>\n<map>\n    <string name=\"tree\">content://x/tree/1&amp;2</string>\n</map>\n";
    fs::write(app.join("shared_prefs/rom-folder.xml"), xml).unwrap();
    [store, settings]
}

fn holds(store: &Store, files: &[(String, Vec<u8>, u64)]) {
    for (name, bytes, time) in files {
        let kept = store.get(name).unwrap().unwrap_or_else(|| panic!("{name} is not here"));
        assert!(kept.bytes == *bytes && kept.time == *time, "{name}");
    }
}

/// A device with the files of the older version, and a copy of them to compare with.
struct Old {
    app: PathBuf,
    files: Vec<(String, Vec<u8>, u64)>,
    before: [BTreeMap<PathBuf, Vec<u8>>; 2],
    _open: [Connection; 2],
}

impl Old {
    fn new(name: &str) -> Old {
        let app = folder(name);
        let files = files();
        let _open = device(&app, &files);
        let before = Old::own(&app);
        Old { app, files, before, _open }
    }

    fn own(app: &Path) -> [BTreeMap<PathBuf, Vec<u8>>; 2] {
        ["app_webview", "shared_prefs"].map(|of| everything(&app.join(of)))
    }

    fn data(&self) -> PathBuf {
        self.app.join("files")
    }

    fn store(&self) -> Store {
        Store::new(Box::new(Folder::new(self.data().join("saves"))), Box::new(Folder::new(self.data().join("own"))))
    }

    /// The program starts, and is closed again.
    fn start(&self) -> Store {
        let about = About {
            data: self.data(),
            files: Some(self.app.join("shared")),
            model: "Test".into(),
            system: "Android 13".into(),
            version: "0".into(),
            two_screens: true,
            roms: Vec::new(),
            handheld: false,
            pickers: true,
        };
        drop(app::make(about, Arc::new(Host)));
        assert!(self.before == Old::own(&self.app), "an old file was changed");
        self.store()
    }

    /// Only moves the old files over. Returns what the player is told.
    fn bring(&self) -> (Store, String) {
        let mut store = self.store();
        let (mut settings, _) = Settings::load(&store);
        let came = earlier::bring(&self.data(), "0", &mut store, &mut settings);
        assert!(self.before == Old::own(&self.app), "an old file was changed");
        (store, came.lines.join(" "))
    }
}

fn chosen(store: &Store) {
    let settings = Settings::load(store).0;
    for (name, value) in choices() {
        assert_eq!(settings.raw(&name), Some(&value[..]), "{name}");
    }
}

#[test]
fn an_android_device_is_brought_over_once() {
    let old = Old::new("android");
    let mut store = old.start();
    holds(&store, &old.files);
    chosen(&store);
    assert!(store.get("save/dune/state1.bin").unwrap().is_none() && store.get("save/dune/state2.bin").unwrap().is_none());
    assert!(store.get("companion/dune/empty").unwrap().is_none(), "an empty file is nothing, and not damaged");
    assert_eq!(Settings::load(&store).0.raw("device.romFolder"), Some("content://x/tree/1&2"));
    let list = store.get("library.json").unwrap().unwrap().bytes;
    assert!(String::from_utf8(list).unwrap().contains("picked:Sega/Sonic 2.md"));

    // Newer play stays, also when everything is moved over again.
    store.set("save/sonic-2/battery.bin", &[9; 8192]).unwrap();
    store.delete("brought-over").unwrap();
    let store = old.start();
    assert_eq!(store.get("save/sonic-2/battery.bin").unwrap().unwrap().bytes, [9; 8192]);
    assert!(store.get("brought-over").unwrap().is_some());
}

#[test]
fn a_damaged_save_is_told_by_itself_and_tried_again() {
    let old = Old::new("damaged-save");
    let (mut store, said) = old.bring();
    assert!(said.contains("Kept damaged files unchanged: a save of Dune") && said.contains("Transferred other saves."), "{said}");
    assert!(!said.contains("Transferred saves and settings."), "{said}");
    assert_eq!(old.bring().1, "", "once for each version");
    // The next version looks again, and what was played meanwhile stays.
    store.set("save/sonic-2/battery.bin", &[9; 8192]).unwrap();
    let (mut settings, _) = Settings::load(&store);
    let said = earlier::bring(&old.data(), "1", &mut store, &mut settings).lines.join(" ");
    assert!(said.starts_with("Kept damaged files unchanged:"), "{said}");
    assert_eq!(store.get("save/sonic-2/battery.bin").unwrap().unwrap().bytes, [9; 8192]);
}

#[test]
fn damaged_settings_keep_no_save_back() {
    // Those of this version: the old ones take their place, and the damaged file is put aside.
    let old = Old::new("damaged");
    let own = old.data().join("own");
    fs::create_dir_all(&own).unwrap();
    fs::write(own.join("settings.json.kept1"), b"damaged").unwrap();
    let store = old.start();
    holds(&store, &old.files);
    chosen(&store);
    assert_eq!(fs::read(own.join("settings.json.kept1.damaged")).unwrap(), b"damaged");
    assert!(store.get("brought-over").unwrap().is_some());

    // Those of the older version: the damage is reported once for each version.
    let mut old = Old::new("damaged-old");
    let place = old.app.join("app_webview/Default/LocalStorage");
    let mut bytes = fs::read(&place).unwrap();
    bytes.truncate(100);
    old._open = [Connection::open_in_memory().unwrap(), Connection::open_in_memory().unwrap()];
    fs::write(&place, bytes).unwrap();
    old.before = Old::own(&old.app);
    let (store, said) = old.bring();
    holds(&store, &old.files);
    assert!(said.contains("Couldn't read your previous settings"), "{said}");
    assert!(!said.contains("Transferred saves and settings."), "{said}");
    assert_eq!(old.bring().1, "");
}

#[test]
fn it_breaks_off_and_the_player_plays_on() {
    let old = Old::new("broken-off");
    let [own, slot, picture] = ["battery.bin", "state3.bin", "thumb0.png"].map(|name| format!("save/sonic-2/{name}"));
    let slot0 = "save/sonic-2/state0.bin".to_string();
    // Folders in the way of three files.
    let ways = [&own, &slot, &slot0].map(|key| old.data().join("saves").join(key));
    ways.iter().for_each(|way| fs::create_dir_all(way).unwrap());
    let (mut store, said) = old.bring();
    assert!(said.contains("Transfer incomplete.") && said.contains("Retrying on next start."), "{said}");
    assert!(store.get("brought-over").unwrap().is_none());
    let rest: Vec<_> = old.files.iter().filter(|(name, ..)| ![&own, &slot, &slot0].contains(&name)).cloned().collect();
    holds(&store, &rest);

    ways.iter().for_each(|way| fs::remove_dir(way).unwrap());
    let newer: Vec<u8> = (0..8192u32).map(|n| (n * 7) as u8).collect();
    store.set(&own, &newer).unwrap();
    store.set(&slot, &state(99)).unwrap();
    let (store, said) = old.bring();
    assert!(said.contains("Kept newer saves. Open these games to put older saves in free slots:") && said.contains("Sonic the Hedgehog 2"), "{said}");
    assert_eq!(store.get(&own).unwrap().unwrap().bytes, newer);
    assert_eq!(store.get(&slot).unwrap().unwrap().bytes, state(99));
    let (moved, rest): (Vec<_>, Vec<_>) = old.files.iter().cloned().partition(|(name, ..)| [&own, &slot].contains(&name));
    holds(&store, &rest);
    holds(&store, &moved.into_iter().map(|(name, bytes, time)| (beside(&name), bytes, time)).collect::<Vec<_>>());
    assert!(store.get(&picture).unwrap().is_some() && store.get("brought-over").unwrap().is_some());
    assert_eq!(old.bring().1, "");
}

/// The computer's program keeps plain files, which the store reads where they lie.
#[test]
fn a_computers_folder_is_used_as_it_is() {
    let place = folder("computer");
    let files = files();
    for (name, bytes, time) in &files {
        let path = place.join("Saves").join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, bytes).unwrap();
        let file = File::options().write(true).open(&path).unwrap();
        file.set_modified(std::time::UNIX_EPOCH + std::time::Duration::from_millis(*time)).unwrap();
    }
    let (records, settings): (BTreeMap<_, _>, BTreeMap<_, _>) = choices().into_iter().partition(|(name, _)| name == "psc.timePlayed");
    fs::create_dir_all(place.join("Settings")).unwrap();
    fs::write(place.join("Settings/settings.json"), serde_json::to_vec_pretty(&settings).unwrap()).unwrap();
    fs::write(place.join("Saves/records.json"), serde_json::to_vec_pretty(&records).unwrap()).unwrap();
    let before = everything(&place);

    let mut store = Store::new(Box::new(Folder::new(place.join("Saves"))), Box::new(Folder::new(place.join("Settings"))));
    holds(&store, &files);
    let (mut settings, troubles) = Settings::load(&store);
    assert!(troubles.is_empty() && *settings.all() == choices());
    // Playing on writes new files, and leaves the old ones.
    store.set("save/sonic-2/battery.bin", &[9; 8192]).unwrap();
    settings.set_raw("sfp.volume", Some("1"));
    settings.add_played("sonic-2", 10.0);
    for (file, bytes) in settings.to_write() {
        store.set(file, &bytes).unwrap();
    }
    let after = everything(&place);
    assert!(before.iter().all(|(path, bytes)| after.get(path) == Some(bytes)), "an old file was changed");
    assert_eq!(Settings::load(&store).0.time_played()["sonic-2"], 3610.5);
}

/// What Phantasy Star IV's pages kept in records of their own.
#[test]
fn the_records_of_older_pages() {
    let mut record = |name: &str| {
        let text = match name {
            "settings.json" => r#"{"mapStyle":"simple","unexplored":"shown"}"#,
            "explored.json" => {
                r#"{"explored":"1","fields":{"0":{"width":4,"height":2,"blocks":[0,3,1,1,2,4],"places":[{"x":1,"y":1,"to":16}]}}}"#
            }
            "view-cartridge.json" => r#"{"version":1,"snapshots":[{"key":"0011aabb","slot":1,"record":"1;16:4:4:3,2"}]}"#,
            _ => return None,
        };
        Some(text.as_bytes().to_vec())
    };
    let mut kept = mdpages::Kept::default();
    let module = games::all().find(|m| m.game.id == "phantasy-star-4").unwrap();
    let earlier = module.pages.unwrap().earlier.unwrap();
    earlier(&mut record, &mut kept);
    assert_eq!(kept.get("map-style"), Some("simple"));
    assert_eq!(kept.get("unexplored-hidden"), Some("off"));
    assert_eq!(kept.get("fields"), Some("0 4 2 0*3,1*1,2*4 1,1,16\n"));
    assert_eq!(kept.get("saves"), Some("0011aabb 1;16:4:4:3,2\n"));

    // What the player explored before the move is kept, and adding the old records again changes nothing.
    kept.set("map-style", "art");
    kept.set("fields", "0 4 2 3*1,0*7 \n");
    kept.set("saves", "0011aabb newer\n");
    for _ in 0..2 {
        earlier(&mut record, &mut kept);
        assert_eq!(kept.get("map-style"), Some("art"));
        assert_eq!(kept.get("fields"), Some("0 4 2 3*1,0*2,1*1,2*4 1,1,16\n"));
        assert_eq!(kept.get("saves"), Some("0011aabb newer\n"));
    }
}
