// SPDX-License-Identifier: GPL-3.0-only
//! Check for updates, from the game list's menu: what the player is asked, step by step. GitHub is asked only after the
//! first choice, the download starts only after the second, and Android's installer asks once more. The work is done by
//! `crate::update` on a background thread.

use super::{App, ASK_UPDATE};
use crate::update::{self, Release};
use mdhost::update::{Package, Updates};
use mdhost::Shell;
use mdmenus::Answer;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::{Arc, Mutex, PoisonError};
use std::thread;

#[derive(Default)]
enum Step {
    /// Nothing is under way; a last sentence may still be on the screen.
    #[default]
    Idle,
    Looking,
    /// The player is asked whether to download it.
    Offered(Release),
    /// The player has chosen the download, but Android does not let the app hand over packages yet.
    NotAllowed(Release),
    Loading(Release),
    /// Checked and in the app's own folder, until the app is in front and no save is being written.
    Ready(Release),
    /// Android asks the player.
    Installing,
}

enum News {
    Looked(Result<Option<Release>, &'static str>),
    Percent(u64),
    Loaded(Result<(), &'static str>),
    /// Android's installer is done, and the app still runs.
    Done(&'static str),
}

pub(super) struct Update {
    /// This app, where it can be updated.
    app: Option<Package>,
    file: PathBuf,
    step: Step,
    /// Counts the attempts. News of an earlier one is ignored.
    attempt: u32,
    stop: Arc<AtomicBool>,
    /// Held by the thread at work: a stopped one may still wait for its connection.
    turn: Arc<Mutex<()>>,
    tell: Sender<(u32, News)>,
    news: Receiver<(u32, News)>,
}

impl Update {
    pub fn new(shell: &dyn Shell, file: PathBuf) -> Update {
        let system = shell.updates();
        let app = system.and_then(|system| system.package(None).ok()).filter(update::published);
        if let (Some(system), Some(_)) = (system, &app) {
            // The app was closed during an update.
            system.stop();
            update::remove(&file);
        }
        let (tell, news) = channel();
        Update { app, file, step: Step::Idle, attempt: 0, stop: Arc::default(), turn: Arc::default(), tell, news }
    }

    pub fn offered(&self) -> bool {
        self.app.is_some()
    }

    pub fn installing(&self) -> bool {
        matches!(self.step, Step::Installing)
    }
}

fn megabytes(bytes: u64) -> String {
    format!("{:.1} MB", bytes as f64 / f64::from(1 << 20))
}

impl App {
    pub(super) fn check_updates(&mut self) {
        let Some(app) = self.update.app.clone().filter(|_| self.play.is_none()) else { return };
        self.stop_update();
        let body = format!("Checking GitHub for a version newer than {}...", app.version);
        self.ask_update("Check for updates", &body, None, "Cancel");
        self.update.step = Step::Looking;
        self.work_on_update(move |system, _, _| News::Looked(update::look(system, &app)));
    }

    /// The updater's only dialog: a text, perhaps a way on, and last the way out, which has the focus.
    fn ask_update(&mut self, title: &str, body: &str, yes: Option<&str>, no: &str) {
        let answer = |yes, words: &str| Answer { number: ASK_UPDATE, yes, words: words.into(), detail: String::new() };
        let answers = yes.map(|words| answer(true, words)).into_iter().chain([answer(false, no)]).collect();
        if let Some(menus) = &mut self.menus {
            menus.ask_for_one(title, body, answers, &self.desk);
        }
        self.opened();
    }

    fn end_update(&mut self, line: &str) {
        self.update.step = Step::Idle;
        self.record.event(line);
        self.ask_update("Check for updates", line, None, "Back to games");
    }

    /// Runs a step in the background. Its news comes with `Event::Woken`.
    fn work_on_update(&mut self, work: impl FnOnce(&dyn Updates, &AtomicBool, &dyn Fn(News)) -> News + Send + 'static) {
        let update = &mut self.update;
        update.attempt += 1;
        update.stop = Arc::default();
        let (attempt, stop, turn, tell, shell) =
            (update.attempt, update.stop.clone(), update.turn.clone(), update.tell.clone(), self.shell.clone());
        let begun = thread::Builder::new().name("update".into()).spawn(move || {
            shell.give_way();
            let _turn = turn.lock().unwrap_or_else(PoisonError::into_inner);
            let Some(system) = shell.updates().filter(|_| !stop.load(Ordering::Relaxed)) else { return };
            let send = |news| {
                // The program ends before its threads do.
                let _ = tell.send((attempt, news));
                shell.wake();
            };
            let last = work(system, &stop, &send);
            send(last);
        });
        if begun.is_err() {
            self.end_update("Couldn't start the updater. Close other apps and try again.");
        }
    }

    /// Ends whatever is under way and leaves nothing of it.
    fn stop_update(&mut self) {
        self.update.stop.store(true, Ordering::Relaxed);
        self.update.attempt += 1;
        let step = std::mem::take(&mut self.update.step);
        if matches!(step, Step::Looking | Step::Loading(_) | Step::Installing) {
            if let Some(system) = self.shell.updates() {
                system.stop();
            }
        }
        // In the other steps with a file, the thread removes it.
        if matches!(step, Step::Ready(_)) {
            update::remove(&self.update.file);
        }
    }

    /// Whether the updater's dialog is still open. A game started by another app closes it, and so ends the update.
    fn update_shown(&mut self) -> bool {
        self.play.is_none() && self.menus.as_mut().and_then(|menus| menus.asking()).is_some_and(|(number, _)| number == ASK_UPDATE)
    }

    pub(super) fn take_update_news(&mut self) {
        while let Ok((attempt, news)) = self.update.news.try_recv() {
            if attempt != self.update.attempt {
                // It was stopped just as its file was finished.
                if matches!((&news, &self.update.step), (News::Loaded(Ok(())), Step::Idle)) {
                    update::remove(&self.update.file);
                }
                continue;
            }
            match news {
                News::Loaded(Ok(())) => {
                    if let Step::Loading(release) = std::mem::take(&mut self.update.step) {
                        self.update.step = Step::Ready(release);
                    }
                }
                _ if !self.update_shown() => self.stop_update(),
                News::Looked(Ok(Some(release))) => self.offer_update(release),
                News::Looked(Ok(None)) => {
                    let version = self.update.app.as_ref().map_or("", |app| &app.version);
                    self.end_update(&format!("Version {version} is up to date."));
                }
                News::Percent(percent) => {
                    if let Step::Loading(release) = &self.update.step {
                        let body = format!("{percent}% of {}.", megabytes(release.size));
                        if let Some((_, text)) = self.menus.as_mut().and_then(|menus| menus.asking()) {
                            *text = body;
                        }
                        self.refresh_menus();
                    }
                }
                News::Looked(Err(line)) | News::Loaded(Err(line)) | News::Done(line) => self.end_update(line),
            }
        }
        self.update_goes_on();
    }

    fn offer_update(&mut self, release: Release) {
        let version = self.update.app.as_ref().map_or("", |app| &app.version);
        let body = format!(
            "You have {version}. Version {} is a download of {} from GitHub. Android asks before installing. Uninstalling can erase games, saves and settings.",
            release.version,
            megabytes(release.size)
        );
        self.ask_update(&format!("Update to {}?", release.version), &body, Some("Download"), "Not now");
        self.update.step = Step::Offered(release);
    }

    pub(super) fn update_answered(&mut self, yes: bool) {
        if !yes {
            return self.stop_update();
        }
        let allowed = self.shell.updates().is_some_and(|system| system.allowed());
        match std::mem::take(&mut self.update.step) {
            Step::Offered(release) | Step::NotAllowed(release) if allowed => self.load_update(release),
            // Asked before the download: Android 11 closes the app when the player allows it.
            Step::Offered(release) => self.ask_to_allow(release),
            Step::NotAllowed(release) => {
                self.ask_to_allow(release);
                if let Some(system) = self.shell.updates() {
                    system.allow();
                }
            }
            step => self.update.step = step,
        }
    }

    fn ask_to_allow(&mut self, release: Release) {
        let body = "Android asks if MD Companion may install apps. This app uses that permission only for updates you choose. Allow it and return to download. If the app closes, reopen it and check again.";
        self.ask_update("Allow app installs", body, Some("Open Android settings"), "Not now");
        self.update.step = Step::NotAllowed(release);
    }

    fn load_update(&mut self, release: Release) {
        let Some(app) = self.update.app.clone() else { return };
        self.ask_update(&format!("Downloading {}", release.version), &format!("0% of {}.", megabytes(release.size)), None, "Cancel");
        self.update.step = Step::Loading(release.clone());
        let file = self.update.file.clone();
        self.work_on_update(move |system, stop, send| {
            News::Loaded(update::fetch(system, &app, &release, &file, stop, &mut |percent| send(News::Percent(percent))))
        });
    }

    /// Goes on after the player is back from Android's page, and hands a finished download over once the app is in front
    /// and no save is on its way.
    pub(super) fn update_goes_on(&mut self) {
        if !self.awake || !matches!(self.update.step, Step::NotAllowed(_) | Step::Ready(_) | Step::Installing) {
            return;
        }
        if !self.update_shown() {
            return self.stop_update();
        }
        if self.update.installing() {
            return;
        }
        if matches!(self.update.step, Step::NotAllowed(_)) {
            if self.shell.updates().is_some_and(|system| system.allowed()) {
                self.update_answered(true);
            }
            return;
        }
        if self.saves.importing || self.desk.facts.carry.working {
            return;
        }
        // The update ends this process: everything is written first.
        if !self.leave() {
            self.stop_update();
            return self.end_update("Couldn't save all changes. Update not installed. Check free space.");
        }
        let Step::Ready(release) = std::mem::take(&mut self.update.step) else { return };
        let body = "Android will ask you to confirm. The app closes during installation. Reopen it afterwards.";
        self.ask_update(&format!("Install {}", release.version), body, None, "Cancel");
        self.update.step = Step::Installing;
        let file = self.update.file.clone();
        self.work_on_update(move |system, _, _| News::Done(update::install(system, &release, &file)));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::update::tests::{system, System};
    use mdhost::{About, Ask, Event, Program, Screen, Size};
    use std::sync::mpsc::RecvTimeoutError;
    use std::time::Duration;

    struct Host(System, Mutex<Sender<()>>);

    impl Shell for Host {
        fn ask(&self, _: Ask) {}
        fn wake(&self) {
            let _ = self.1.lock().unwrap().send(());
        }
        fn give_way(&self) {}
        fn updates(&self) -> Option<&dyn Updates> {
            Some(&self.0)
        }
    }

    struct Run {
        app: App,
        host: Arc<Host>,
        woken: Receiver<()>,
        file: PathBuf,
    }

    impl Run {
        fn new(name: &str, system: System) -> Run {
            let data = std::env::temp_dir().join(format!("mdcompanion-update-{name}-{}", std::process::id()));
            std::fs::create_dir_all(&data).unwrap();
            let file = data.join("update.apk");
            std::fs::write(&file, "half").unwrap();
            let (tell, woken) = channel();
            let host = Arc::new(Host(system, Mutex::new(tell)));
            let (model, system) = ("Test".into(), "Test".into());
            let about = About { data, files: None, model, system, version: "0.72".into(), two_screens: false, roms: Vec::new(), handheld: false, pickers: true };
            let mut app = App::new(about, host.clone());
            assert!(!file.exists(), "a file left by a closed app is removed");
            app.event(Event::Screen { screen: Screen::Main, size: Some(Size { width: 1920, height: 1080, per_mm: 14.0 }) });
            app.wake();
            // The list opens after the first look at the folder of games.
            while !app.menus_open() {
                woken.recv_timeout(Duration::from_secs(10)).unwrap();
                app.event(Event::Woken);
            }
            Run { app, host, woken, file }
        }

        /// Handles news until the text on the screen contains `text`.
        fn until(&mut self, text: &str) {
            while !self.body().contains(text) {
                match self.woken.recv_timeout(Duration::from_secs(10)) {
                    Ok(()) => self.app.event(Event::Woken),
                    Err(RecvTimeoutError::Timeout | RecvTimeoutError::Disconnected) => panic!("{}", self.body()),
                }
            }
        }

        fn body(&mut self) -> String {
            self.app.menus.as_mut().and_then(|menus| menus.asking()).map_or(String::new(), |(_, body)| body.clone())
        }

        fn asked(&self) -> usize {
            self.host.0.asked.lock().unwrap().len()
        }

        fn handed_over(&self) -> usize {
            self.host.0.handed_over.lock().unwrap().len()
        }
    }

    #[test]
    fn each_step_waits_for_the_player() {
        let mut run = Run::new("steps", system());
        assert!(run.app.desk.facts.device.updates && run.asked() == 0);
        run.app.check_updates();
        run.until("Version 0.73 is a download of 1.0 MB");
        assert_eq!(run.asked(), 1);
        // Android asks, the player refuses there: the app says so and goes on, and the file is gone.
        run.app.update_answered(true);
        run.until("not installed");
        assert_eq!((run.asked(), run.handed_over(), run.file.exists()), (3, 1, false));
    }

    #[test]
    fn no_means_no_and_a_missing_permission_stops_before_the_download() {
        let system = system();
        system.allowed.store(false, Ordering::Relaxed);
        let mut run = Run::new("no", system);
        run.app.check_updates();
        run.until("0.73");
        run.app.update_answered(true);
        assert!(run.body().contains("may install apps"));
        // Back from Android's page without it: the same question, and nothing by itself.
        run.app.update_answered(true);
        run.app.wake();
        assert!(run.body().contains("may install apps") && run.asked() == 1);
        run.app.update_answered(false);
        run.host.0.allowed.store(true, Ordering::Relaxed);
        run.app.wake();
        assert_eq!((run.asked(), run.handed_over(), run.file.exists()), (1, 0, false));
    }

    #[test]
    fn nothing_is_handed_over_while_the_app_is_away_or_a_save_is_on_its_way() {
        let mut run = Run::new("away", system());
        run.app.check_updates();
        run.until("0.73");
        run.app.sleep();
        run.app.update_answered(true);
        while !matches!(run.app.update.step, Step::Ready(_)) {
            run.woken.recv_timeout(Duration::from_secs(10)).unwrap();
            run.app.event(Event::Woken);
        }
        run.app.desk.facts.carry.working = true;
        run.app.wake();
        assert!(run.handed_over() == 0 && run.file.exists());
        run.app.desk.facts.carry.working = false;
        run.app.event(Event::Woken);
        run.until("not installed");
        assert_eq!(run.handed_over(), 1);
    }

    #[test]
    fn only_the_published_app_offers_updates() {
        let mut other = system();
        other.installed.signers = vec!["0".repeat(64)];
        let data = std::env::temp_dir().join("mdcompanion-update-other.apk");
        assert!(!Update::new(&Host(other, Mutex::new(channel().0)), data.clone()).offered());
        let mut next = system();
        next.installed.id = "app.mdcompanion.next".into();
        assert!(!Update::new(&Host(next, Mutex::new(channel().0)), data).offered());
    }
}
