// SPDX-License-Identifier: GPL-3.0-only
//! The desktop copy is additive. A preview owns a bounded snapshot, never a writable
//! handle to the older version. At confirmation the entire snapshot must still agree.

use super::*;
use crate::keys::{KEPT_KEYS, KEPT_PAD};
use crate::settings::{self, Settings, TIME_PLAYED};
use crate::store::{beside, Brought, Store};
use std::os::windows::ffi::OsStrExt;
use std::os::windows::fs::MetadataExt;

type Values = BTreeMap<String, String>;
type ResultOf<T> = Result<T, &'static str>;
const LIMIT: u64 = 256 << 20;
const CHANGED: &str = "The older saves changed. Close the older app and check again.";
const OPEN: &str = "Close the older app first, then check again. If it is closed, open it once and close it again.";
const UNSAFE: &str = "Choose a local folder without links, separate from this app's data.";
const UNREADABLE: &str = "Couldn't read the older folder. Check access and try again.";
const SPACE: &str = "Check free space on the drive holding this app, then try again.";
const WRITING: &str = "Copy stopped. Some files may already be here. Check free space and copy again to finish.";
const SETTINGS: &str = "Couldn't check the settings folder. Close the older app and check the folder.";
const AMBIGUOUS: &str = "shining-force-2";

pub(super) fn linked(meta: &Metadata) -> bool {
    meta.file_attributes() & 0x400 != 0
}

// Inspect each existing component from the drive down. A missed junction in
// either tree could turn a destination into part of the source.
fn local(path: &Path) -> ResultOf<()> {
    use std::path::Prefix;
    if !path.is_absolute() || !matches!(path.components().next(),
        Some(Component::Prefix(p)) if matches!(p.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)))
        || path.components().any(|p| matches!(p, Component::ParentDir)) {
        return Err(UNSAFE);
    }
    let mut at = PathBuf::new();
    for part in path.components() {
        at.push(part);
        if !matches!(part, Component::Normal(_)) { continue }
        match fs::symlink_metadata(&at) {
            Ok(meta) if linked(&meta) => return Err(UNSAFE),
            Ok(_) => {}
            Err(e) if e.kind() == ErrorKind::NotFound => break,
            Err(_) => return Err(UNREADABLE),
        }
    }
    Ok(())
}

fn destination(root: &Path) -> ResultOf<()> {
    local(root)?;
    // Store::keys walks recursively. Check the tree first, including aliases
    // and temporary names that aren't returned by keys.
    let mut pending = vec![root.join("saves"), root.join("own")];
    while let Some(folder) = pending.pop() {
        local(&folder)?;
        let entries = match fs::read_dir(&folder) {
            Ok(entries) => entries,
            Err(e) if e.kind() == ErrorKind::NotFound => continue,
            Err(_) => return Err(UNSAFE),
        };
        for item in entries {
            let item = item.map_err(|_| UNSAFE)?;
            let meta = fs::symlink_metadata(item.path()).map_err(|_| UNSAFE)?;
            if linked(&meta) { return Err(UNSAFE) }
            if meta.is_dir() { pending.push(item.path()); }
        }
    }
    Ok(())
}

fn room(root: &Path, bytes: u64) -> ResultOf<()> {
    #[link(name = "kernel32", kind = "raw-dylib")]
    extern "system" {
        fn GetDiskFreeSpaceExW(name: *const u16, available: *mut u64, total: *mut u64, free: *mut u64) -> i32;
    }
    let path: Vec<_> = root.as_os_str().encode_wide().chain([0]).collect();
    let mut available = 0;
    // SAFETY: the string is terminated and the only output requested is a live u64.
    let ok = unsafe { GetDiskFreeSpaceExW(path.as_ptr(), &mut available, std::ptr::null_mut(), std::ptr::null_mut()) };
    if ok == 0 || available < bytes.saturating_mul(2).saturating_add(16 << 20) { Err(SPACE) } else { Ok(()) }
}

/// Only consider the old portable program's own marker, never a generic Saves
/// directory on a neighbour. Folder choice also supports a standalone Saves.
pub fn discover(data: &Path) -> Option<PathBuf> {
    let base = data.parent()?;
    let mut candidates = vec![base.to_owned()];
    if let Some(parent) = base.parent().filter(|p| p.parent().is_some()) {
        if let Ok(entries) = fs::read_dir(parent) {
            candidates.extend(entries.flatten().filter(|item| item.file_type().is_ok_and(|t| t.is_dir())).map(|item| item.path()));
        }
    }
    candidates.sort();
    candidates.dedup();
    candidates.into_iter().filter_map(|root| {
        local(&root).ok()?;
        let cfg = root.join(portable::NAME);
        let meta = fs::symlink_metadata(&cfg).ok()?;
        if !meta.is_file() || linked(&meta) { return None }
        let (saves, _) = named_folders(&root).ok()??;
        let saves = root.join(saves);
        local(&saves).ok()?;
        let latest = ["save", "companion", RECORDS, "log"].iter().filter_map(|name| {
            let path = saves.join(name);
            local(&path).ok()?;
            fs::symlink_metadata(path).ok()?.modified().ok()
        }).max()?;
        Some((latest, root))
    }).max().map(|(_, root)| root)
}

fn sources(root: &Path) -> ResultOf<Option<(PathBuf, PathBuf)>> {
    local(root)?;
    local(&root.join(portable::NAME))?;
    let (saves, settings) = named_folders(root).map_err(|_| UNREADABLE)?.ok_or(
        "Choose the older app's folder or its Saves folder.")?;
    local(&root.join(saves))?;
    let pair = match settings {
        Some(named) => Some((root.to_owned(), named)),
        None => around(root).map_err(|_| SETTINGS)?,
    };
    if let Some((at, named)) = &pair {
        for folder in [at.join(named), at.join("Settings")] {
            local(&folder.join("Chromium"))?;
            local(&folder.join("import/list"))?;
            if import_stopped(&folder) {
                return Err("The older app stopped during an import. Open it once and close it before copying.");
            }
        }
    }
    Ok(pair)
}

fn optional(path: &Path, max: u64) -> ResultOf<Option<Vec<u8>>> {
    local(path)?;
    match fs::symlink_metadata(path) {
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Ok(meta) if meta.is_file() && !linked(&meta) => whole(path, meta.len(), max).map(Some).map_err(|_| SETTINGS),
        _ => Err(SETTINGS),
    }
}

fn preferences(pair: Option<(PathBuf, PathBuf)>) -> ResultOf<Values> {
    let Some((at, named)) = pair else { return Ok(Values::new()) };
    let mut values = Values::new();
    if let Some(raw) = optional(&at.join(portable::NAME), LARGEST_CFG)? {
        let text = std::str::from_utf8(&raw).map_err(|_| SETTINGS)?;
        values = portable::read(text.trim_start_matches('\u{feff}'), Path::new("")).starting;
    }
    if let Some(raw) = optional(&at.join(named).join(settings::FILE), LARGEST)? {
        values.extend(serde_json::from_slice::<Values>(&raw).map_err(|_| SETTINGS)?);
    }
    values.retain(|key, value| {
        if key.contains(AMBIGUOUS) { return false }
        if key == KEPT_KEYS || key == KEPT_PAD { return true }
        // Do not import Electron settings, paths, last game, device choices or
        // unknown future keys. Validate ordinary global and game choices.
        let Some(name) = key.strip_prefix("sfp.").or_else(|| key.strip_prefix("psc.")) else { return false };
        let group = name.rsplit_once('.').map_or("", |(group, _)| group);
        let game = settings::GameTraits { id: group.to_owned(), first: group.is_empty(), ..Default::default() };
        settings::ALL.iter().any(|row| {
            Settings::kept_as(row, &game) == *key &&
                row.choices.iter().any(|(choice, _)| value.as_str() == *choice)
        })
    });
    Ok(values)
}

#[derive(Debug, PartialEq)]
struct Item {
    kind: Kind,
    to: Option<String>,
    time: u64,
    bytes: Vec<u8>,
}

#[derive(Debug, Default, PartialEq)]
pub struct Summary {
    pub added: usize,
    pub same: usize,
    pub waiting: usize,
    pub skipped: usize,
    pub notes: Vec<String>,
}

#[derive(Debug, PartialEq)]
pub struct Preview {
    pub root: PathBuf,
    pub running: Running,
    pub plan: Plan,
    pub summary: Summary,
    items: BTreeMap<String, Item>,
    preferences: Values,
    first: bool,
}

fn acceptable(file: &Found) -> bool {
    if !matches!(file.verdict, Verdict::Fits | Verdict::Conflict(_)) { return false }
    if file.kind == Some(Kind::Battery) {
        let length = file.size as usize;
        if !(128..=65536).contains(&length) || !length.is_power_of_two()
            || !proof::can_be_whole(&file.key, length) { return false }
    }
    true
}

fn readable(plan: &Plan) -> ResultOf<()> {
    for trouble in &plan.troubles {
        match trouble {
            Trouble::UnfinishedCopy | Trouble::PendingMigration =>
                return Err("The older app did not finish moving saves. Open it once and close it before copying."),
            Trouble::StoppedImport =>
                return Err("The older app stopped during an import. Open it once and close it before copying."),
            Trouble::Missing(_) => return Err("The older saves folder is missing. Connect its drive and check again."),
            Trouble::Leaves(_) | Trouble::SameFolder | Trouble::Nested => return Err(UNSAFE),
            Trouble::Link(path) | Trouble::NotRead(path, _) if !plan.saves.as_os_str().is_empty()
                && path.starts_with(&plan.saves) && path != &plan.saves => {}
            Trouble::SameButCase(_, _) => {}
            _ => return Err(UNREADABLE),
        }
    }
    Ok(())
}

/// Do not pair a new state with a stale picture, or a picture with a
/// different state. A waiting state and its picture always travel together.
fn location(store: &Store, file: &Found, bytes: &[u8]) -> Option<(String, bool)> {
    let key = &file.key;
    let picture = match file.kind {
        Some(Kind::State(at)) => Some(format!("{}/{}", key.rsplit_once('/')?.0, at.picture())),
        _ => None,
    };
    for waiting in [false, true] {
        let name = |path: &str| if waiting { beside(path) } else { path.to_owned() };
        let to = name(key);
        match store.get(&to).ok()? {
            Some(old) if old.bytes == bytes => return Some((to, true)),
            Some(_) => continue,
            None => {}
        }
        if let Some(ref photo) = picture {
            if store.get(&name(photo)).ok()?.is_some() { continue }
        }
        return Some((to, false));
    }
    None
}

fn hold(summary: &mut Summary, key: &str, why: &str) {
    summary.skipped += 1;
    if summary.notes.len() < 12 {
        summary.notes.push(format!("{key} — {why}"));
    }
}

/// Read the new store only while no play or save operation is in flight.
/// Use the entire data root for overlap detection, including own/ and roms/.
pub fn preview(root: &Path, data: &Path, store: &Store, read: Reader, first: bool) -> ResultOf<Preview> {
    destination(data)?;
    if store.holds() { return Err("Finish recovering the previous import before copying.") }
    let pair = sources(root)?;
    let status = running(root);
    if status == Running::Open { return Err(OPEN) }
    let there = store.keys("").map_err(|_| "Couldn't check the saves already here.")?;
    let plan = look(root, data, &there, read).ok_or(UNREADABLE)?;
    readable(&plan)?;
    let mut summary = Summary::default();
    for issue in &plan.troubles {
        match issue {
            Trouble::Link(path) | Trouble::NotRead(path, _) => hold(&mut summary, &path.to_string_lossy(), "not readable"),
            Trouble::SameButCase(a, _) => hold(&mut summary, a, "ambiguous name"),
            _ => {}
        }
    }
    let preferences = if first {
        preferences(pair).unwrap_or_else(|_| {
            hold(&mut summary, "Settings", "couldn't read them");
            Values::new()
        })
    } else { Values::new() };
    let mut items = BTreeMap::<String, Item>::new();
    let mut remaining = LIMIT;
    // Process pictures only after deciding where their states belong.
    for pictures in [false, true] {
        for file in plan.games.values().flatten().chain(&plan.others) {
            let key = file.key.as_str();
            let Some(kind) = file.kind else {
                if !pictures && !key.starts_with("meta/") && !key.starts_with(".mdcompanion-") && !key.ends_with(".partial") {
                    hold(&mut summary, key, "unknown file");
                }
                continue;
            };
            if pictures != matches!(kind, Kind::Picture(_)) { continue }
            if key.split('/').any(|part| part.eq_ignore_ascii_case(AMBIGUOUS)) {
                hold(&mut summary, key, "Shining Force II edition uncertain");
                continue;
            }
            if !acceptable(file) || file.time == 0 {
                hold(&mut summary, key, "unreadable, unsupported size or missing date");
                continue;
            }
            let path = root.join(&file.path);
            local(&path)?;
            let bytes = whole(&path, file.size, LARGEST).map_err(|_| CHANGED)?;
            let target = match kind {
                Kind::Picture(at) => {
                    let parent = key.rsplit_once('/').ok_or(UNSAFE)?.0;
                    let state = format!("{parent}/{}", at.name());
                    let Some(item) = items.get(&state) else {
                        hold(&mut summary, key, "no matching saved state");
                        continue;
                    };
                    let to = if item.to.as_ref() == Some(&beside(&state)) { beside(key) } else { key.to_owned() };
                    match store.get(&to) {
                        Ok(None) => Some((to, false)),
                        Ok(Some(old)) if old.bytes == bytes => Some((to, true)),
                        _ => None,
                    }
                }
                Kind::PlayTime => {
                    items.insert(key.to_owned(), Item { kind, time: file.time, to: None, bytes });
                    continue;
                }
                _ => location(store, file, &bytes),
            };
            let Some((to, same)) = target else {
                hold(&mut summary, key, "another copy already waits here or the destination is unreadable");
                continue;
            };
            // A very large library can be finished in another pass. Identical
            // files do not use the staging budget again or need another write.
            let bytes = if same {
                summary.same += 1;
                Vec::new()
            } else {
                if file.size > remaining {
                    hold(&mut summary, key, "copy again to finish this large library");
                    continue;
                }
                remaining -= file.size;
                if to == key { summary.added += 1; } else { summary.waiting += 1; }
                bytes
            };
            items.insert(key.to_owned(), Item { kind, time: file.time, to: Some(to), bytes });
        }
    }
    if running(root) != status { return Err(CHANGED) }
    Ok(Preview { root: root.to_owned(), running: status, plan, summary, items, preferences, first })
}

impl Preview {
    pub fn has_preferences(&self) -> bool { !self.preferences.is_empty() }
    pub fn count(&self) -> usize { self.items.len() }

    /// A changed source or destination invalidates consent. No file from a
    /// second, unapproved snapshot is ever substituted for what was shown.
    pub fn copy(self, data: &Path, store: &mut Store, read: Reader,
                closed: bool, progress: impl Fn(usize)) -> ResultOf<Completed> {
        if self.running == Running::Unknown && !closed { return Err("Confirm that the older app is closed.") }
        if preview(&self.root, data, store, read, self.first)? != self { return Err(CHANGED) }
        room(data, self.items.values().map(|f| f.bytes.len() as u64).sum())?;
        if running(&self.root) != self.running { return Err(CHANGED) }
        let mut result = Completed { summary: Summary::default(), preferences: self.preferences, records: Values::new() };
        result.summary.notes = self.summary.notes;
        result.summary.skipped = self.summary.skipped;
        let mut count = 0;
        // The reader never writes the old folder. Each durable addition is
        // independently reusable on retry. A picture cannot precede its state.
        for pictures in [false, true] {
            for (key, item) in &self.items {
                if pictures != matches!(item.kind, Kind::Picture(_)) { continue }
                if count != 0 && count % 32 == 0 && running(&self.root) != self.running {
                    return Err("The older app's status changed. Close it and check again. Files already copied stay here.");
                }
                if item.bytes.is_empty() {
                    result.summary.same += 1;
                } else if let Some(to) = &item.to {
                    match store.bring(to, &item.bytes, Some(item.time)) {
                        Ok(Brought::Same) => result.summary.same += 1,
                        Ok(Brought::Laid) if to == key => result.summary.added += 1,
                        Ok(Brought::Laid) => result.summary.waiting += 1,
                        _ => return Err(WRITING),
                    }
                } else if item.kind == Kind::PlayTime {
                    let records: Values = serde_json::from_slice(&item.bytes).map_err(|_| WRITING)?;
                    if let Some(text) = records.get(TIME_PLAYED) {
                        if let Ok(mut played) = serde_json::from_str::<BTreeMap<String, f64>>(text) {
                            played.retain(|game, time| game != AMBIGUOUS && *time >= 0.0 && time.is_finite());
                            result.records.insert(TIME_PLAYED.into(), serde_json::to_string(&played).map_err(|_| WRITING)?);
                        } else {
                            hold(&mut result.summary, RECORDS, "couldn't read play time");
                        }
                    }
                }
                count += 1;
                progress(count);
            }
        }
        Ok(result)
    }
}

pub struct Completed {
    pub summary: Summary,
    preferences: Values,
    records: Values,
}

// A saved action is an explicit choice, including a cleared binding. Existing
// assignments also win over imported actions competing for the same button.
fn controls(existing: Option<&str>, older: &str) -> Option<String> {
    use crate::keys::Places;
    let mut here = serde_json::from_str::<Places>(existing.unwrap_or("{}")).ok()?;
    let old = serde_json::from_str::<Places>(older).ok()?;
    for (action, codes) in old {
        if here.contains_key(&action) || !crate::keys::ACTIONS.iter().any(|(name, _)| action == *name) { continue }
        if codes.iter().any(|code| !code.is_empty() && here.values().flatten().any(|taken| taken == code)) { continue }
        here.insert(action, codes);
    }
    serde_json::to_string(&here).ok()
}

impl Completed {
    /// Apply against the live map, not a stale clone from before the question.
    /// Save through the existing settings writer and flush before acknowledging.
    pub fn finish(mut self, settings: &mut Settings) -> Summary {
        if !self.records.is_empty() {
            if settings.locked(RECORDS) || settings.raw(TIME_PLAYED).is_some_and(|value| {
                serde_json::from_str::<BTreeMap<String, f64>>(value).is_err()
            }) {
                hold(&mut self.summary, RECORDS, "play time here is unreadable");
            } else {
                settings.take_in(&self.records);
            }
        }
        if settings.locked(settings::FILE) {
            if !self.preferences.is_empty() { hold(&mut self.summary, settings::FILE, "settings here are unreadable"); }
            return self.summary;
        }
        for (key, value) in self.preferences {
            if key == KEPT_KEYS || key == KEPT_PAD {
                if let Some(merged) = controls(settings.raw(&key), &value) {
                    settings.set_raw(&key, Some(&merged));
                } else { hold(&mut self.summary, &key, "couldn't read controls"); }
            } else if settings.raw(&key).is_none() {
                settings.set_raw(&key, Some(&value));
            }
        }
        self.summary
    }
}
