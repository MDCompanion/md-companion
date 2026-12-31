// SPDX-License-Identifier: GPL-3.0-only
//! Windows copies the older desktop version only on an explicit answer.
//! The menu and the renderer stay on their own thread. The copy cannot
//! overlap a game, another import, or the final write on window close.

use super::*;
use mdarchive::{state::State, Refusal};
use mdprogram::legacy::{windows::{self as old, Completed, Preview, Summary}, Kind, Running, Unread};
use mdprogram::saves::Moment;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread::JoinHandle;

pub(super) const PICK: u16 = 9;
pub(super) const COPY: u32 = 11;
pub(super) const RETRY: u32 = 12;
pub(super) const FINISHED: u32 = 13;
const MARKER: &str = "import/windows-copy";
const INTERRUPTED: &str = "The copy stopped. Your older saves are unchanged. Copy again to finish.";
const SAVE_FAILED: &str = "Couldn't save the result. Check free space and copy again. Your older files are unchanged.";

enum Outcome {
    Found(Option<Preview>),
    Copied(Completed),
}
type Work = Result<Outcome, &'static str>;

#[derive(Default)]
pub(super) struct Migration {
    data: Option<PathBuf>,
    first: bool,
    discover: bool,
    interrupted: bool,
    previous: Option<(String, String)>,
    retry: Option<PathBuf>,
    offer: Option<Preview>,
    worker: Option<JoinHandle<Work>>,
    progress: Arc<AtomicUsize>,
    count: usize,
    shown: usize,
}

impl Migration {
    pub(super) fn new(about: &About, store: &mut Store) -> Self {
        if about.system != "Windows" || !mdhost::windows::in_window() { return Self::default() }
        let mut migration = Self::default();
        migration.data = Some(about.data.clone());
        // Mark the pending question before first_start creates device settings.
        // Closing without an answer leaves it pending. A later manual selection
        // never acquires permission to change preferences.
        match store.get(MARKER) {
            Ok(None) if matches!(store.get(mdprogram::settings::FILE), Ok(None)) && !store.holds() => {
                migration.first = true;
                migration.discover = store.set(MARKER, b"pending").is_ok();
            }
            Ok(Some(saved)) if saved.bytes == b"pending" => migration.discover = true,
            Ok(Some(saved)) if saved.bytes == b"copying" => migration.interrupted = true,
            _ => {}
        }
        migration
    }

    pub(super) fn enabled(&self) -> bool { self.data.is_some() }
    pub(super) fn busy(&self) -> bool { self.worker.is_some() }
}

impl Drop for Migration {
    fn drop(&mut self) {
        // Even a renderer failure must not detach an active save writer.
        if let Some(worker) = self.worker.take() { let _ = worker.join(); }
    }
}

fn read(bytes: &[u8]) -> Result<Moment, Unread> {
    match State::read(bytes) {
        Ok(_) => crate::older::moment(bytes).ok_or_else(|| Unread::Damaged("Invalid saved state".into())),
        Err(Refusal::OtherVersion(_, version)) => Err(Unread::OtherVersion(version)),
        Err(Refusal::CutShort(_)) => Err(Unread::CutShort),
        Err(Refusal::TooLarge(_)) => Err(Unread::TooLarge),
        Err(why) => Err(Unread::Damaged(why.to_string())),
    }
}

fn totals(summary: &Summary) -> String {
    let mut text = format!("{} new files. {} already here. {} kept separately. {} left in the older folder.",
        summary.added, summary.same, summary.waiting, summary.skipped);
    if summary.waiting > 0 {
        text.push_str(" Current saves stay active. Older saves and states wait for a free slot when you start the game. If all slots are full, they stay separate.");
    }
    for note in &summary.notes {
        text.push('\n');
        text.push_str(note);
    }
    text
}

fn describe(offer: &Preview) -> String {
    let mut lines = Vec::new();
    if offer.running == Running::Unknown {
        lines.push("Is the older app closed? We couldn't tell. Only copy after closing it.".to_owned());
    }
    lines.push(format!("Copy from {}? The older app and its files stay unchanged. The two apps save separately.",
        offer.root.display()));
    lines.push(totals(&offer.summary));
    if offer.has_preferences() {
        lines.push("This first launch can also copy compatible settings and controls you haven't set here. Choosing Not now skips those preferences.".into());
    }
    for (id, files) in &offer.plan.games {
        let saves = files.iter().filter(|f| f.kind == Some(Kind::Battery)).count();
        let states = files.iter().filter(|f| matches!(f.kind, Some(Kind::State(_)))).count();
        let date = files.iter().map(|f| f.time).max().filter(|t| *t != 0).map(clock::date).unwrap_or_default();
        lines.push(format!("{} — {saves} in-game saves, {states} saved states found. {date}", title(id)));
    }
    lines.push("A saved state can only be fully checked when you load it with the matching game.".into());
    lines.join("\n")
}

impl App {
    fn older_ready(&self) -> bool {
        self.windows.enabled() && !self.windows.busy() && self.play.is_none() && self.coming.is_none()
            && !self.desk.facts.carry.working && !self.saves.importing && !self.update.installing()
    }

    pub(super) fn choose_older(&mut self) {
        if !self.older_ready() { return self.say("Finish the current operation and exit the game before copying saves.") }
        self.shell.ask(Ask::PickFolder { tag: PICK, write: false });
    }

    fn older_message(&mut self, title: &str, text: &str) {
        if !self.awake { return }
        if let Some(menus) = &mut self.menus {
            menus.ask_for_one(title, text, vec![Answer {
                number: FINISHED, yes: false, words: "Continue".into(), detail: String::new(),
            }], &self.desk);
            self.opened();
        }
    }

    fn older_done(&mut self) {
        self.windows.first = false;
        self.windows.offer = None;
        self.windows.retry = None;
        if self.keeper.store().set(MARKER, b"done").is_err() {
            self.say(SAVE_FAILED);
        }
    }

    fn older_wait(&mut self, text: &str) {
        self.windows.previous.get_or_insert_with(|| (
            self.desk.facts.carry.said.clone(), self.desk.facts.list.line.clone(),
        ));
        self.desk.facts.carry.said = text.to_owned();
        self.desk.facts.list.line = text.to_owned();
        self.refresh_menus();
        self.changed[0] = true;
    }

    fn older_start(&mut self, job: impl FnOnce() -> Work + Send + 'static) {
        self.held.clear();
        self.finger = None;
        if let Some(menus) = &mut self.menus { menus.cancel(); }
        self.release_all();
        let shell = self.shell.clone();
        match std::thread::Builder::new().name("older-saves".into()).spawn(move || {
            shell.give_way();
            job()
        }) {
            Ok(handle) => self.windows.worker = Some(handle),
            Err(_) => {
                self.older_restore();
                self.older_message("Couldn't start the copy", "Try again from Menu, Saves.");
            }
        }
    }

    pub(super) fn look_older(&mut self, root: Option<PathBuf>) {
        if !self.older_ready() { return }
        let Some(data) = self.windows.data.clone() else { return };
        let first = self.windows.first;
        let keeper = self.keeper.clone();
        self.windows.discover = false;
        self.windows.retry.clone_from(&root);
        self.windows.count = 0;
        self.older_wait("Looking at older saves…");
        self.older_start(move || {
            let Some(root) = root.or_else(|| old::discover(&data)) else { return Ok(Outcome::Found(None)) };
            if !keeper.flush(PATIENCE) { return Err(SAVE_FAILED) }
            let offer = old::preview(&root, &data, &keeper.store(), read, first)?;
            Ok(Outcome::Found(Some(offer)))
        });
    }

    pub(super) fn older_answer(&mut self, number: u32, yes: bool) {
        if number == FINISHED || self.windows.busy() { return }
        if !yes {
            self.older_done();
            let line = if number == COPY { "Nothing copied. You can copy later from Menu, Saves." }
                else { "Your older files are unchanged. Check again from Menu, Saves." };
            self.desk.facts.carry.said = line.into();
            return self.say(line);
        }
        if number == RETRY { return self.look_older(self.windows.retry.clone()) }
        if !self.older_ready() { return self.older_message("Copy paused", "Exit the game and try again from Saves.") }
        let Some(offer) = self.windows.offer.take() else { return };
        let Some(data) = self.windows.data.clone() else { return };
        let keeper = self.keeper.clone();
        let progress = self.windows.progress.clone();
        progress.store(0, Ordering::Relaxed);
        self.windows.count = offer.count();
        self.windows.shown = 0;
        self.older_wait("Copying saves… Keep MD Companion open.");
        self.older_start(move || {
            if !keeper.flush(PATIENCE) { return Err(SAVE_FAILED) }
            let mut store = keeper.store();
            store.set(MARKER, b"copying").map_err(|_| SAVE_FAILED)?;
            offer.copy(&data, &mut store, read, yes, |n| progress.store(n, Ordering::Relaxed)).map(Outcome::Copied)
        });
    }

    pub(super) fn older_poll(&mut self) {
        if !self.awake { return }
        if let Some(thread) = &self.windows.worker {
            if thread.is_finished() { return self.older_join() }
            let done = self.windows.progress.load(Ordering::Relaxed);
            if self.windows.count > 0 && done != self.windows.shown {
                self.windows.shown = done;
                self.older_wait(&format!("Copying saves… {done} of {}. Keep MD Companion open.", self.windows.count));
            }
        } else if (self.windows.discover || self.windows.interrupted) && self.scanned && self.older_ready()
            && self.menus.as_ref().is_some_and(|m| m.seen() == Seen::List) {
            if std::mem::take(&mut self.windows.interrupted) {
                // An interrupted manual choice can lie anywhere. Never silently
                // substitute a different installation discovered nearby.
                return self.older_message("Copy interrupted", "Use Menu, Saves to choose the same older folder again. Files already copied stay here.");
            }
            self.look_older(None);
        }
    }

    fn older_restore(&mut self) {
        if let Some((carry, line)) = self.windows.previous.take() {
            self.desk.facts.carry.said = carry;
            self.desk.facts.list.line = line;
            self.refresh_menus();
        }
    }

    pub(super) fn older_join(&mut self) {
        let Some(thread) = self.windows.worker.take() else { return };
        let outcome = thread.join().unwrap_or(Err(INTERRUPTED));
        self.older_restore();
        match outcome {
            Ok(Outcome::Found(None)) => {
                // A player may still choose a custom folder on this first launch.
                let first = self.windows.first;
                self.older_done();
                self.windows.first = first;
            }
            Ok(Outcome::Found(Some(offer))) if self.awake => {
                self.windows.retry = Some(offer.root.clone());
                let text = describe(&offer);
                if offer.count() == 0 && !offer.has_preferences() {
                    self.older_done();
                    return self.older_message("No saves to copy", &text);
                }
                let yes = if offer.running == Running::Unknown { "It's closed. Copy saves" } else { "Copy saves" };
                self.windows.offer = Some(offer);
                self.ask("Copy saves from the older app?", &text, yes, "Not now", COPY);
            }
            Ok(Outcome::Copied(done)) => {
                let result = done.finish(&mut self.desk.settings);
                self.settings_changed();
                self.keep_settings();
                if !self.keeper.flush(PATIENCE) || self.keeper.refused() {
                    return self.older_message("Check your settings", SAVE_FAILED);
                }
                self.older_done();
                self.list_games();
                self.older_message("Copy finished", &format!("{}\nKeep the older folder until you have checked your games.", totals(&result)));
            }
            Err(why) if self.awake => self.ask("Check the older saves", why, "Check again", "Not now", RETRY),
            _ => {} // Closed during the preview. Leave the first question pending.
        }
    }
}
