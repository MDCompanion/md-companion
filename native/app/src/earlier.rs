// SPDX-License-Identifier: GPL-3.0-only
//! Imports, once, what the versions before the native program stored in Android's web view: every save, state and note, all
//! settings, the ROM and saves folders and the games added from the ROM folder. The web view's files are only read.
//!
//! Each file is written under its name and with its time, so that the `Store` treats it as a plain file of an older
//! version. Each kind is moved by itself. What is damaged is left out and reported, and a later version of the program
//! tries it again. After a failure that may pass, such as a full device, everything is tried again at the next start.
//! Where the player has played on meanwhile, the newer save stays and the older one waits beside it (`store::beside`)
//! for a free slot when its game is opened (`Saves::place_earlier`).

use crate::games::title;
use crate::{log, roms};
use mdarchive::web_store::WebStore;
use mdarchive::{kept, web_settings, web_store, Refusal, Tail, Value};
use mdprogram::carry::BROUGHT;
use mdprogram::{library, proof};
use mdprogram::saves::Place;
use mdprogram::settings::{Settings, FILE, RECORDS};
use mdprogram::store::{beside, Brought, Store, Trouble};
use std::collections::{BTreeMap, BTreeSet};
use std::io::{self, ErrorKind};
use std::path::Path;

/// Where the old app kept the path of each game's file in the ROM folder.
const SOURCES: &str = "meta/rom-sources";
/// Settings that only the old app's page used.
const PAGE_ONLY: [&str; 4] = ["psc.start", "psc.startShort", "psc.startProblem", "psc.hiddenGames"];
/// Switches of single games that the old app kept under names the pages here do not read: its name and its value for off,
/// then theirs. Each is on until the player turns it off, in both.
const TURNED_OFF: [(&str, &str, &str, &str); 7] = [
    ("sr.goals", "0", "sfp.shadowrun.goals", "off"),
    ("sfp.shadowrun.snap-to-party", "off", "sfp.shadowrun.track", "off"),
    ("sfp.sword-of-vermilion.snap-to-party", "off", "sfp.sword-of-vermilion.track", "off"),
    ("sfc.homeWarn", "0", "sfp.starflight.homeWarn", "off"),
    ("sfc.rooms", "normal", "sfp.starflight.rooms", "normal"),
    ("sfc.recapAuto", "0", "sfp.starflight.recapAuto", "off"),
    // Kept for each shape of screen, of which the Android app had this one. Only this game had the box.
    ("psc.beside.handheld", "off", "sfp.phantasy-star-4.helper", "off"),
];
/// The value of `BROUGHT` once there is nothing left to move. Otherwise it is the version of the program that could not
/// read all of it; another version tries again.
const ALL: &[u8] = b"1";

#[derive(Default)]
pub struct Came {
    /// For the player.
    pub lines: Vec<String>,
    /// The settings are tried again at the next start. Until then no defaults may be chosen for the player.
    pub settings_wait: bool,
}

/// `data`: the program's own folder. Android keeps the folders of the web view and of `SharedPreferences` beside it.
/// `version`: the program's.
pub fn bring(data: &Path, version: &str, store: &mut Store, settings: &mut Settings) -> Came {
    let Some(app) = data.parent() else { return Came::default() };
    let profile = app.join("app_webview/Default");
    let done = |kept: &[u8]| kept == ALL || kept == version.as_bytes();
    if !profile.is_dir() || matches!(store.get(BROUGHT), Ok(Some(kept)) if done(&kept.bytes)) {
        return Came::default();
    }
    let mut out = Bringing::new(store, settings);
    if out.settings.raw(crate::app::ROM_FOLDER).is_none() {
        out.settings.set_raw(crate::app::ROM_FOLDER, java_setting(app, "rom-folder", "tree").as_deref());
    }
    if out.settings.raw(crate::app::SAVES_FOLDER).is_none() {
        out.settings.set_raw(crate::app::SAVES_FOLDER, java_setting(app, "saves-folder", "tree").as_deref());
    }
    let chosen = web_settings::read(&profile, web_settings::ANDROID, Tail::Drop);
    let mut chosen: BTreeMap<_, _> = out.opened("settings", chosen).unwrap_or_default().into_iter().collect();
    let settings_wait = out.again;
    let files = WebStore::open(&profile.join("IndexedDB"), web_store::ANDROID, Tail::Drop);
    let files = out.opened("saves", files);
    if let Some(files) = &files {
        chosen.extend(files.settings.iter().cloned());
    }
    chosen.retain(|name, _| !PAGE_ONLY.contains(&name.as_str()) && !name.ends_with(".lastLook"));
    rename(&mut chosen);
    out.settings.bring(&chosen);
    log(&format!("earlier version: {} settings", chosen.len()));
    if let Some(files) = files {
        out.files(&files);
    }
    Came { lines: out.finish(version), settings_wait }
}

/// Adds the switches of `TURNED_OFF` under the names they have here.
fn rename(chosen: &mut BTreeMap<String, String>) {
    for (old, off, new, now) in TURNED_OFF {
        if chosen.get(old).is_some_and(|value| value == off) {
            chosen.insert(new.into(), now.into());
        }
    }
}

struct Bringing<'a> {
    store: &'a mut Store,
    settings: &'a mut Settings,
    lines: Vec<String>,
    /// Something could not be read or written now, but may be the next time.
    again: bool,
    /// Something is damaged, or made by a version this one does not know.
    unread: bool,
    here: usize,
    skipped_save: bool,
    /// What is damaged, in words, and the games with a save that waits beside a newer one.
    damaged: BTreeSet<String>,
    waiting: BTreeSet<String>,
    /// The pictures of states that wait beside newer ones: they wait there too.
    pictures: BTreeSet<String>,
    stuck: Option<Trouble>,
}

/// The pass in which a file is moved, the small and valuable ones first in case the device is full or the app is
/// closed: 0 the games' own saves and the notes, 1 the states, 2 their pictures and the logs.
fn turn(key: &str) -> usize {
    match key {
        _ if kept::names_state(key) => 1,
        _ if key.ends_with(".png") || key.starts_with("log/") => 2,
        _ => 0,
    }
}

impl<'a> Bringing<'a> {
    fn new(store: &'a mut Store, settings: &'a mut Settings) -> Bringing<'a> {
        Bringing {
            store,
            settings,
            lines: Vec::new(),
            again: false,
            unread: false,
            here: 0,
            skipped_save: false,
            damaged: BTreeSet::new(),
            waiting: BTreeSet::new(),
            pictures: BTreeSet::new(),
            stuck: None,
        }
    }

    fn opened<T>(&mut self, what: &str, opened: Result<T, Refusal>) -> Option<T> {
        match opened {
            Ok(opened) => Some(opened),
            // The app was never opened, or never kept any.
            Err(Refusal::NotThis(_)) => None,
            Err(why) => {
                log(&format!("earlier version: {what}: {why}"));
                let line = format!("Couldn't read your previous {what} ({why}). Originals unchanged.");
                if !self.lines.contains(&line) {
                    self.lines.push(line);
                }
                *(if matches!(&why, Refusal::Io(why) if passing(why)) { &mut self.again } else { &mut self.unread }) = true;
                None
            }
        }
    }

    fn files(&mut self, files: &WebStore) {
        for now in 0..3 {
            let wanted = |key: &str| (kept::is_players(key) || key == SOURCES) && turn(key) == now;
            let read = files.each(wanted, |key, found| {
                self.file(key, found);
                Ok(())
            });
            self.opened("saves", read);
        }
        log(&format!("earlier version: {} files are here now", self.here));
        self.report_saves();
        if files.keys().iter().any(|key| key.starts_with("rom/")) {
            self.lines.push("Add game files stored in the old app again. Saves transfer separately.".into());
        }
    }

    fn report_saves(&mut self) {
        let stuck = self.stuck.take();
        if let Some(why) = &stuck {
            self.again = true;
            let room = if matches!(why, Trouble::Unwritten(_)) { " Free some space first." } else { "" };
            self.lines.push(format!(
                "Transfer incomplete. One file {why}. Original kept. Retrying on next start.{room}"
            ));
        }
        let show_success = stuck.is_none() && self.here > 0;
        if self.skipped_save {
            self.lines.push("Save not copied. Original and existing copy kept.".into());
            if show_success {
                self.lines.push("Other data copied.".into());
            }
        } else if show_success {
            let all = !self.again && !self.unread && self.damaged.is_empty();
            let line = if all { "Transferred saves and settings." } else { "Transferred other saves." };
            self.lines.push(line.into());
        }
        let list = |games: &BTreeSet<String>| games.iter().cloned().collect::<Vec<_>>().join(", ");
        if !self.waiting.is_empty() {
            self.lines.push(format!(
                "Kept newer saves. Open these games to put older saves in free slots: {}.",
                list(&self.waiting)
            ));
        }
        if !self.damaged.is_empty() {
            // A later version may be able to read it.
            self.unread = true;
            self.lines.push(format!("Kept damaged files unchanged: {}. Retrying after the next update.", list(&self.damaged)));
        }
    }

    fn file(&mut self, key: &str, found: Result<kept::Kept, Refusal>) {
        let file = match found.and_then(|file| kept::check(key, &file.bytes).map(|()| file)) {
            Ok(file) => file,
            Err(Refusal::Io(why)) if passing(&why) => return self.failed(key, Trouble::Unreadable(why)),
            Err(why) => {
                log(&format!("earlier version: {key} is left out: {why}"));
                self.damaged.insert(what(key));
                return;
            }
        };
        if key == SOURCES {
            return self.list(&file.bytes);
        }
        // The cartridge's save can be another edition's than the one here, of another size. Then both have a place.
        let key = &match self.store.place_of(key, file.bytes.len()) {
            Ok(place) => place,
            Err(Trouble::Newer) => key.into(),
            Err(why) => return self.failed(key, why),
        };
        let taken = self.pictures.contains(key);
        match if taken { Ok(Brought::Taken) } else { self.store.bring(key, &file.bytes, file.saved_at) } {
            Ok(Brought::Laid) => self.here += 1,
            Ok(Brought::Same) => {}
            Ok(Brought::Taken) => self.keep_beside(key, &file),
            Err(why) => self.failed(key, why),
        }
    }

    /// Keeps an old file beside the newer one that is here now.
    fn keep_beside(&mut self, key: &str, file: &kept::Kept) {
        let own = proof::is_cartridge(key);
        if own && file.bytes.windows(2).all(|two| two[0] == two[1]) {
            // Memory of one value throughout is that of a new cartridge.
            return;
        }
        let state = kept::names_state(key);
        if state {
            let place = Place::all().find(|place| key.ends_with(&format!("/{}", place.name())));
            let folder = &key[..key.rfind('/').map_or(0, |at| at + 1)];
            self.pictures.extend(place.map(|place| format!("{folder}{}", place.picture())));
        }
        match self.store.bring(&beside(key), &file.bytes, file.saved_at) {
            Ok(Brought::Laid) => {
                log(&format!("earlier version: {key} waits beside a newer one"));
                if own || state {
                    self.waiting.insert(owner(key));
                }
            }
            Ok(Brought::Taken) if state || own => self.skipped_save = true,
            Ok(_) => {}
            Err(why) => self.failed(key, why),
        }
    }

    fn failed(&mut self, key: &str, why: Trouble) {
        log(&format!("earlier version: {key} did not come over: {why}"));
        self.stuck = Some(why);
    }

    /// Moves the list of games, as paths in the ROM folder. The files are read again as after any update.
    fn list(&mut self, sources: &[u8]) {
        let paths: Vec<String> = match mdarchive::read_json(sources).as_ref().map(|all| all.get("roms")) {
            Ok(Some(Value::Record(roms))) => {
                roms.iter().filter_map(|(_, from)| Some(roms::in_picked(from.get("path")?.text()?))).collect()
            }
            _ => {
                log("earlier version: the list of games is damaged");
                self.damaged.insert("the list of your games".into());
                return;
            }
        };
        log(&format!("earlier version: {} games of the ROM folder", paths.len()));
        if let Err(why) = self.store.bring(library::FILE, &library::Library::of(paths).to_write(), None) {
            self.failed(library::FILE, why);
        }
    }

    /// Writes the settings before it notes that everything was moved.
    fn finish(mut self, version: &str) -> Vec<String> {
        for (file, bytes) in self.settings.to_write() {
            if let Err(why) = self.store.set(file, &bytes) {
                log(&format!("earlier version: {file} {why}"));
                self.again = true;
            }
        }
        self.again |= [FILE, RECORDS].iter().any(|file| self.settings.locked(file));
        if !self.again {
            if let Err(why) = self.store.set(BROUGHT, if self.unread { version.as_bytes() } else { ALL }) {
                log(&format!("earlier version: the end {why}"));
            }
        }
        self.lines
    }
}

/// Whether a later try may succeed.
fn passing(why: &io::Error) -> bool {
    why.kind() != ErrorKind::NotFound
}

/// The title of the game a file belongs to.
fn owner(key: &str) -> String {
    kept::game(key).map_or("a game", title).into()
}

fn what(key: &str) -> String {
    match key.split('/').next() {
        Some("save") => format!("a save of {}", owner(key)),
        Some("companion") => format!("notes of {}", owner(key)),
        Some("log") => "a log".into(),
        // A part of the store that cannot be read has no key.
        Some("") => "some saves".into(),
        _ => "the list of your games".into(),
    }
}

/// A string from Android's `SharedPreferences`: an XML file, with the one before it as `.bak` while a new one is
/// written.
fn java_setting(app: &Path, file: &str, name: &str) -> Option<String> {
    let path = |end: &str| app.join(format!("shared_prefs/{file}.xml{end}"));
    let text = std::fs::read_to_string(path(".bak")).or_else(|_| std::fs::read_to_string(path(""))).ok()?;
    let (_, from) = text.split_once(&format!("<string name=\"{name}\">"))?;
    let (value, _) = from.split_once("</string>")?;
    let plain = [("&lt;", "<"), ("&gt;", ">"), ("&quot;", "\""), ("&apos;", "'"), ("&amp;", "&")];
    Some(plain.iter().fold(value.to_string(), |value, (code, sign)| value.replace(code, sign)))
}

#[test]
fn switches_turned_off_stay_off() {
    let old = |on: bool| -> BTreeMap<String, String> {
        TURNED_OFF.map(|(name, off, ..)| (name.to_string(), (if on { "on" } else { off }).to_string())).into()
    };
    let mut settings = Settings::default();
    // Chosen in this version before the old settings could be read.
    settings.set_raw("sfp.phantasy-star-4.helper", Some("on"));
    let mut chosen = old(false);
    rename(&mut chosen);
    settings.bring(&chosen);
    let now = |name: &str| settings.raw(name).map(String::from);
    for name in ["shadowrun.goals", "shadowrun.track", "sword-of-vermilion.track", "starflight.homeWarn", "starflight.recapAuto"] {
        assert_eq!(now(&format!("sfp.{name}")).as_deref(), Some("off"), "{name}");
    }
    assert_eq!(now("sfp.starflight.rooms").as_deref(), Some("normal"));
    assert_eq!(now("sfp.phantasy-star-4.helper").as_deref(), Some("on"));

    let mut chosen = old(true);
    rename(&mut chosen);
    assert_eq!(chosen, old(true), "what was on needs no word");
}

#[test]
fn a_skipped_save_is_reported_but_an_identical_copy_is_not() {
    use mdprogram::disk::{now, Folder};

    let folder = std::env::temp_dir().join(format!("mdcompanion-skipped-{}-{}", std::process::id(), now()));
    std::fs::create_dir(&folder).unwrap();
    let disk = |name: &str| Box::new(Folder::new(folder.join(name)));
    let mut store = Store::new(disk("saves"), disk("own"));
    let key = "save/sample/battery.bin";
    store.bring(key, &[1, 2], None).unwrap();
    store.bring(&beside(key), &[1, 3], None).unwrap();

    let mut settings = Settings::default();
    let mut out = Bringing::new(&mut store, &mut settings);
    let file = |key: &str, n| Ok(kept::Kept { key: key.into(), bytes: vec![1, n], saved_at: None });
    out.file(key, file(key, 2));
    out.file(key, file(key, 3));
    out.report_saves();
    assert!(out.lines.is_empty());

    for other in ["save/other/battery.bin", "companion/sample/note"] {
        let mut out = Bringing::new(&mut store, &mut settings);
        out.file(key, file(key, 4));
        out.file(other, file(other, 5));
        out.report_saves();
        assert_eq!(out.lines, ["Save not copied. Original and existing copy kept.", "Other data copied."]);
        assert!(!out.again && !out.unread);
        assert_eq!(store.get(key).unwrap().unwrap().bytes, [1, 2]);
        assert_eq!(store.get(&beside(key)).unwrap().unwrap().bytes, [1, 3]);
        assert_eq!(store.get(other).unwrap().unwrap().bytes, [1, 5]);
    }
}
