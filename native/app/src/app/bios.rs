// SPDX-License-Identifier: GPL-3.0-only
//! The folders the player chose for the BIOS of the Sega CD, one for each console, and the disc that waits for one: what
//! `App` asks and tells the player. The search is done by `roms` on background threads.

use super::{rom_folders, App, ASK_BIOS, BIOS_FOLDERS, PATIENCE, PICK_BIOS, PICK_BIOS_ADD, SAVES_FOLDER};
use crate::bios::{self, NoBios};
use crate::roms::{Again, Checked};
use mdhost::Ask;
use mdmenus::facts::Chosen;
use mdmenus::{Answer, Seen};
use mdprogram::rom::Console;

#[derive(Default)]
pub(super) struct Bios {
    /// The player can choose a folder here.
    pub offered: bool,
    waiting: Option<Waiting>,
    /// The text of the question, until there are menus to show it, and whether a folder can be chosen now.
    asks: Option<(String, bool)>,
    /// The last question over a game was this one, and it has no answer yet. `Menus::asking` sees only those on the list.
    pub over_game: bool,
    /// The ticket of the disc that the folder picker was opened for. None after the system ended the app meanwhile.
    picks_for: Option<u32>,
    /// The folder that is searched, and whether for a disc.
    checking: Option<(String, bool)>,
    /// The number of the last search. The answers to earlier ones are ignored.
    pub checks: u32,
}

impl Bios {
    pub fn new(offered: bool) -> Bios {
        Bios { offered, ..Bios::default() }
    }
}

/// A disc that starts once its BIOS is there.
struct Waiting {
    ticket: u32,
    console: Console,
    title: String,
    again: Again,
}

impl App {
    pub(super) fn bios_folders(&self) -> Vec<(Console, String)> {
        BIOS_FOLDERS.iter().filter_map(|(console, key)| Some((*console, self.desk.settings.raw(key)?.to_string()))).collect()
    }

    /// Gives up the access to a folder that no setting names any more.
    pub(super) fn forget(&self, folder: &str) {
        let mut keys = BIOS_FOLDERS.iter().map(|(_, key)| *key).chain([SAVES_FOLDER]);
        let used = keys.any(|key| self.desk.settings.raw(key) == Some(folder)) || rom_folders(&self.desk.settings).iter().any(|root| root == folder);
        if !used && !self.bios.checking.as_ref().is_some_and(|(place, _)| place == folder) {
            self.shell.ask(Ask::Forget { folder: folder.into() });
        }
    }

    /// A disc was found, but no BIOS for it.
    pub(super) fn no_bios(&mut self, ticket: u32, none: NoBios, again: Again) {
        self.clear_starting();
        let offered = self.bios.offered;
        let reason = if none.roms_unread { bios::ROMS_UNREAD.to_string() } else { none.looked.reason(Some(none.console), false, offered) };
        self.bios.waiting = Some(Waiting { ticket, console: none.console, title: none.title, again });
        self.ask_bios(&reason);
    }

    fn ask_bios(&mut self, reason: &str) {
        let Some(waiting) = &self.bios.waiting else { return };
        let mut text = format!("{} {reason}", bios::needs(waiting.console));
        if !self.bios.offered {
            text = format!("{text} {}", bios::put_it_in(&self.desk.facts.folder.name));
        }
        self.record.event(&text);
        self.bios.asks = Some((text, self.bios.offered));
    }

    /// Shows the question as soon as there are menus.
    pub(super) fn show_bios_question(&mut self) {
        if self.menus.is_none() {
            return;
        }
        let Some((text, choose)) = self.bios.asks.take() else { return };
        if self.saves.importing {
            // The import may be waiting for an answer, and this question would take the place of that one.
            self.end_waiting();
            return self.say("Wait for the import to finish before playing.");
        }
        if self.play.is_some() {
            // Another app asked for the disc during a game.
            if !choose {
                return self.say(text);
            }
            self.close_over();
            if !self.menus_open() {
                self.stop();
            }
            return self.ask(bios::TITLE, &text, bios::CHOOSE, bios::CANCEL, ASK_BIOS);
        }
        // As at the start of a game: that question closes, so the file there stays.
        self.export_answered(false);
        self.show_list();
        let answer = |yes, words: &str| Answer { number: ASK_BIOS, yes, words: words.into(), detail: String::new() };
        let answers = choose.then(|| answer(true, bios::CHOOSE)).into_iter().chain([answer(false, bios::CANCEL)]).collect();
        if let Some(menus) = &mut self.menus {
            menus.ask_for_one(bios::TITLE, &text, answers, &self.desk);
        }
        self.opened();
    }

    pub(super) fn bios_answered(&mut self, yes: bool) {
        self.bios.over_game = false;
        if yes {
            self.bios.picks_for = self.bios.waiting.as_ref().map(|waiting| waiting.ticket);
            return self.shell.ask(Ask::PickFolder { tag: PICK_BIOS, write: false });
        }
        self.end_waiting();
        self.clear_starting();
    }

    /// The row in Add games.
    pub(super) fn add_bios_folder(&mut self) {
        self.end_waiting();
        self.shell.ask(Ask::PickFolder { tag: PICK_BIOS_ADD, write: false });
    }

    /// No disc waits any more: the player cancelled, or something else is started.
    pub(super) fn end_waiting(&mut self) {
        (self.bios.waiting, self.bios.asks) = (None, None);
        if self.bios.checking.take_if(|(_, for_disc)| *for_disc).is_some() {
            self.bios.checks += 1;
        }
        let over_game = std::mem::take(&mut self.bios.over_game);
        if let Some(menus) = &mut self.menus {
            if over_game && menus.seen() == Seen::Menu {
                menus.back(&mut self.desk);
                // Without `Resume`, a game that the player paused stays paused.
                self.desk.queue.retain(|what| !matches!(what, Chosen::Answer(ASK_BIOS, _) | Chosen::Resume));
                // What still touches the question is not for what was beneath it.
                self.finger = None;
                self.changed[0] = true;
            } else if menus.asking().is_some_and(|(number, _)| number == ASK_BIOS) {
                menus.back(&mut self.desk);
                self.desk.queue.retain(|what| !matches!(what, Chosen::Answer(ASK_BIOS, _)));
            }
        }
    }

    /// Clears "Starting" under the list.
    fn clear_starting(&mut self) {
        self.looking = false;
        self.desk.facts.list.line.clone_from(&self.first);
        self.refresh_menus();
    }

    /// The folder picker was closed, with a folder or without. It was opened for a disc, or from Add games.
    pub(super) fn bios_picked(&mut self, for_disc: bool, place: Option<String>) {
        let mut console = None;
        if for_disc {
            let ticket = self.bios.picks_for.take();
            console = self.bios.waiting.as_ref().filter(|waiting| Some(waiting.ticket) == ticket).map(|waiting| waiting.console);
            if console.is_none() {
                // That disc waits no more.
                place.iter().for_each(|place| self.forget(place));
                if ticket.is_none() {
                    self.say(bios::START_AGAIN);
                }
                return;
            }
        }
        let Some(place) = place else {
            if console.is_some() {
                return self.ask_bios(bios::NOT_CHOSEN);
            }
            self.desk.facts.folder.bios_notice = Some((bios::NOT_CHOSEN.into(), false));
            return;
        };
        self.bios.checks += 1;
        let previous = self.bios.checking.replace((place.clone(), console.is_some()));
        if console.is_some() {
            if let Some((_, false)) = previous {
                // The superseded search won't clear its progress message. Keep any later cancellation.
                self.desk.facts.folder.bios_notice.take_if(|(_, good)| *good);
            }
            self.bios.asks = Some((bios::CHECKING.into(), false));
        } else {
            self.desk.facts.folder.bios_notice = Some((bios::CHECKING.into(), true));
        }
        self.roms.look_for_bios(self.bios.checks, place, console);
    }

    /// A chosen folder was searched.
    pub(super) fn bios_checked(&mut self, done: Checked) {
        let Checked { number, place, console, looked, sets } = done;
        if number != self.bios.checks {
            return self.forget(&place);
        }
        self.bios.checking = None;
        let before = self.bios_folders();
        for (_, key) in BIOS_FOLDERS.iter().filter(|(of, _)| sets.contains(of)) {
            self.desk.settings.set_raw(key, Some(&place));
        }
        if !sets.is_empty() {
            self.keep_settings();
            self.roms.set_bios_folders(self.bios_folders());
            self.name_folder();
            // The new choice must be on the disk before the access to an old folder is given up.
            let old: Vec<_> = before.iter().filter(|old| !self.bios_folders().contains(old)).collect();
            if !old.is_empty() && self.keeper.flush(PATIENCE) {
                old.into_iter().for_each(|(_, folder)| self.forget(folder));
            }
        }
        self.forget(&place);
        let refusal = |console| looked.refusal(console, !before.is_empty());
        if console.is_none() {
            let found = format!("Found the {} BIOS.", bios::regions(&sets));
            self.desk.facts.folder.bios_notice = Some(if sets.is_empty() { (refusal(None), false) } else { (found, true) });
        }
        match self.bios.waiting.take_if(|waiting| looked.has(waiting.console)) {
            Some(waiting) => self.start_waiting(waiting),
            None if console.is_some() => self.ask_bios(&refusal(console)),
            None => {}
        }
    }

    fn start_waiting(&mut self, waiting: Waiting) {
        let ticket = self.new_ticket();
        if self.first.is_empty() {
            self.desk.facts.list.line = format!("Starting {}", waiting.title);
        }
        self.roms.again(ticket, waiting.again);
    }
}
