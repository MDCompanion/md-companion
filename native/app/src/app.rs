// SPDX-License-Identifier: GPL-3.0-only
//! Implements the host's `Program`: which cartridge is played and whether it runs, what each screen shows, where input
//! goes, and when things are saved.

mod bios;
mod report;
mod saves;
mod update;
#[cfg(windows)]
mod windows;

use self::bios::Bios;
use self::report::Report;
use self::saves::Saves;
use self::update::Update;
use crate::beside::Beside;
use crate::buttons::{self, Buttons};
use crate::carrying;
use crate::desk::Desk;
use crate::find::{Found, Wanted};
use crate::notes::Notes;
use crate::over::{self, Over, Pressed};
use crate::ownsize::OwnSized;
use crate::page::{screen_size, Brush};
use crate::panels::Panels;
use crate::play::{Begin, Play, Saved, Start, Unreadable};
use crate::pads::{Controllers, Held, Keys};
use crate::record::{self, Record};
use crate::roms::{place_name, News, Roms};
use crate::games::title;
use crate::{clock, earlier, log, pads};
use mdhost::look::{Effect, Filter, Look};
use mdhost::pad::RIGHT_STICK;
use mdhost::sleep::Choice;
use mdhost::{About, Area, Ask, Canvas, Event, Next, Program, Screen, Shell, Size, Step, Touch};
use mdmenus::facts::{self, Chosen};
use mdmenus::{Answer, Facts, Menus, Seen};
use mdpages::Key;
use mdprogram::disk::{now, Folder};
use mdprogram::gamelist::PlayClock;
use mdprogram::keeper::Keeper;
use mdprogram::keys::{key_name, pad_name, Nav, Pad, PanelButtons, System, SELECT};
use mdprogram::rom::Console;
use mdprogram::saves::{Place, DAMAGED, UNREADABLE};
use mdprogram::settings::{Device, Settings, Shape};
use mdprogram::store::Store;
use mdprogram::{carry, library};
use shared::pages::{BUTTONS, UNASSIGNED};
use shared::touch::{Finger, Fingers, BACKSPACE, ENTER};
use std::sync::mpsc::{channel, Receiver};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// How long leaving waits for pending writes. The host waits four seconds for `sleep`; writes that take longer continue
/// for as long as the system keeps the app alive.
const PATIENCE: Duration = Duration::from_secs(3);
/// How often an idle program checks whether its saves were written.
const LOOK: Duration = Duration::from_millis(500);
/// How often the program wakes while a flung list scrolls, and while a button is held.
const GLIDE: Duration = Duration::from_millis(8);
const HOLD: Duration = Duration::from_millis(16);
/// Frames between two updates of the time played.
const COUNT_EVERY: u32 = 300;

/// The folder picked for ROMs. `Settings::take_in` leaves keys like this one out, so it never goes to another device.
pub(crate) const ROM_FOLDER: &str = "device.romFolder";

// Slot zero keeps the original setting and all its existing relative paths.
// Never renumber slots when a card is out or a grant is renewed.
fn rom_folders(settings: &Settings) -> Vec<String> {
    let mut folders = Vec::new();
    if let Some(first) = settings.raw(ROM_FOLDER) {
        folders.push(first.to_string());
        while let Some(next) = settings.raw(&format!("{ROM_FOLDER}.{}", folders.len())) {
            folders.push(next.to_string());
        }
    }
    folders
}
/// The folder that saves are also kept in.
pub(crate) const SAVES_FOLDER: &str = "device.savesFolder";
/// The folders chosen for the BIOS of each Sega CD. They stay on this device too, and may all be the same one.
const BIOS_FOLDERS: [(Console, &str); 3] =
    [(Console::Overseas, "device.biosFolderUS"), (Console::Europe, "device.biosFolderEurope"), (Console::Japan, "device.biosFolderJapan")];
/// Devices with a controller of their own, which Android may list late or not at all.
const OWN_PAD: [&str; 3] = ["Retroid Pocket Duo", "Retroid Pocket Flip2", "Retroid Pocket Flip2 (D1100)"];

/// Menu rows that this program does not implement: it always fills the screen, paces the frames by vsync and draws with the
/// GPU. Android has the first two.
const WITHOUT: &[&str] =
    &["refreshRate", "screenSleep", "fullScreen", "evenScroll", "gpu", "secondScreenWay", "secondScreenEdgeCheck"];

/// The triggers, by their numbers in the standard layout (`pads::common`).
const L2: u32 = 6;
const R2: u32 = 7;

/// Tags for the system's file and folder pickers.
const PICK_ROMS: u16 = 1;
const PICK_ONCE: u16 = 2;
const PICK_EXPORT: u16 = 3;
const PICK_IMPORT: u16 = 4;
const PICK_SAVES: u16 = 5;
const PICK_REPORT: u16 = 6;
/// For a disc that waits, and from Add games: the answer can come after the system ended the app meanwhile.
const PICK_BIOS: u16 = 7;
const PICK_BIOS_ADD: u16 = 8;

/// The numbers of the program's own questions, which come back with `Chosen::Answer`.
const ASK_OTHER_COPY: u32 = 1;
const ASK_UNREADABLE: u32 = 2;
const ASK_WITHOUT_SAVING: u32 = 3;
const ASK_NOT_SAVED: u32 = 4;
const ASK_NEWER: u32 = 5;
const ASK_INCOMPLETE: u32 = 6;
const ASK_NO_IMPORT: u32 = 8;
const ASK_NEW_GAME: u32 = 7;
const ASK_UPDATE: u32 = 9;
const ASK_BIOS: u32 = 10;

pub fn make(about: About, shell: Arc<dyn Shell>) -> Box<dyn Program> {
    Box::new(App::new(about, shell))
}

/// The state that the menus and pages were last refreshed for.
#[derive(Default, PartialEq)]
struct Shown {
    playing: bool,
    saved: Saved,
    slot: u8,
    paused: bool,
}

pub struct App {
    #[cfg(windows)]
    windows: windows::Migration,
    shell: Arc<dyn Shell>,
    keeper: Arc<Keeper>,
    desk: Desk,
    version: String,
    roms: Arc<Roms>,
    news: Receiver<News>,
    begun: Instant,
    awake: bool,

    play: Option<Play>,
    /// The cartridge in the console, to start it again.
    current: Option<Found>,
    /// Another app opened it: there is no list to go back to.
    launched: bool,
    /// The same for the cartridge on its way. It counts only once that one takes the running game's place.
    coming_launched: bool,
    /// Paused by the player, not by an open menu.
    paused: bool,
    /// No frame was drawn yet: `make_ready` runs first.
    fresh: bool,
    /// The ROM folders were scanned at least once since the start.
    scanned: bool,
    /// The last folder selection, even when the same folder was picked again.
    folder_pick: u64,
    /// The line under the list is about the scan of the folders.
    looking: bool,
    /// What the start of the program had to say. It stays in the line under the list, before anything newer, until the
    /// player picks a game there, or has seen it in a game that another app started.
    first: String,
    /// The ticket of the cartridge being opened.
    coming: Option<u32>,
    tickets: u32,
    /// For the detailed log: when a cartridge or disc was asked for, then until its first frame whether it is a disc.
    open_asked: Option<Instant>,
    first_frame: Option<(Instant, bool)>,
    /// A cartridge whose save cannot be read, until the player answers.
    refused: Option<Found>,
    /// What to do if the player leaves although something is not saved.
    leaving: Option<Chosen>,
    saves: Saves,
    bios: Bios,
    update: Update,

    pub menus: Option<Menus>,
    brush: Brush,
    notes: Option<Notes>,
    /// The game's pages, on the second screen or over the game.
    panels: Option<Panels>,
    /// Opens the pages over the game on a device with one screen.
    over: Option<Over>,
    /// The column of pages beside the game is hidden for now.
    folded: bool,
    /// The small box beside the game's own lists, on such a device.
    beside: Option<Beside>,
    /// The game's status and speech, where they have a size of their own.
    own_sized: OwnSized,
    /// When the pages were last updated.
    pages_updated: Instant,
    /// Something on the pages is animated while the game is paused.
    gliding: bool,
    look: Look,
    /// The number of the graphics context that has the console's current picture as a texture.
    uploaded_to: Option<u32>,
    sizes: [Option<Size>; 2],
    /// The size the menus were last laid out for.
    laid_out: Option<Size>,
    changed: [bool; 2],
    shown: Shown,

    /// The host's buttons that are down, by controller.
    held: Vec<(i32, u32)>,
    panel_buttons: PanelButtons,
    /// The right stick was near its middle since it last went to another tab.
    stick_rested: bool,
    /// The finger that is on the menus.
    finger: Option<i32>,
    /// Only a tap begun on the paused game may resume it on release.
    pause_finger: Option<i32>,
    fingers: Fingers,
    /// The menus need another update soon.
    busy: bool,
    ticked: Instant,

    clock: PlayClock,
    record: Record,
    report: Report,
    controllers: Controllers,
    keys: Keys,
    /// The on-screen controls, while a game is played.
    buttons: Option<Buttons>,
    /// A controller or a keyboard is in use, which hides the on-screen controls until the next tap.
    in_hand: bool,
    /// The system's on-screen keyboard is open.
    typing: bool,
    /// It writes into the text box on the pages.
    typing_pages: bool,
    /// The text box for a name was open at the last check.
    asked_name: bool,
}

impl App {
    pub fn new(about: About, shell: Arc<dyn Shell>) -> App {
        // First, so that a fault from here on is told of next time.
        let stopped = shell.stopped(&about.version);
        let folder = |name: &str| Box::new(Folder::new(about.data.join(name)));
        let mut store = Store::new(folder("saves"), folder("own"));
        let mut said = Vec::new();
        // Before any save is read.
        match carry::recover(&mut store) {
            Ok(true) => said.push("Import interrupted. Previous saves restored.".into()),
            Ok(false) => {}
            Err(why) if store.holds() => {
                said.push(format!("Import interrupted: a save {why}. {}", carrying::not_back(store.held(), &|id| title(id).into())));
            }
            Err(_) => said.push("Import interrupted. The recovery record is damaged. Some saves may have been replaced.".into()),
        }
        let (mut settings, troubles) = Settings::load(&store);
        #[cfg(windows)]
        let migration = windows::Migration::new(&about, &mut store);
        let android = about.system.starts_with("Android");
        let came = if android { earlier::bring(&about.data, &about.version, &mut store, &mut settings) } else { Default::default() };
        said.extend(came.lines);
        said.extend(troubles.iter().map(|(file, why)| {
            let now = if settings.locked(file) { "File unchanged." } else { "Using the previous version's copy." };
            format!("{file} {why}. {now}")
        }));
        said.extend(stopped.clone());

        // On these a second screen is built into the device.
        let own_screens = android || about.handheld;
        let own_pad = about.handheld || OWN_PAD.iter().any(|model| model.eq_ignore_ascii_case(&about.model));
        // This model only: what other handhelds send has not been seen.
        let duo_letters = about.model.eq_ignore_ascii_case("Retroid Pocket Duo");
        let starting = Device { handheld: true, touch_first: true, second_display: about.two_screens, a_right: about.handheld };
        if !came.settings_wait {
            settings.first_start(starting, own_screens);
        }
        let device = facts::Device {
            starting,
            android: own_screens,
            touch: true,
            own_pad,
            pad_only: own_pad,
            duo_letters,
            shape: Shape::Handheld,
            full_screen: true,
            types: android,
            picks: about.pickers,
            without: if android { &WITHOUT[2..] } else { WITHOUT },
            version: about.version.clone(),
            stopped: stopped.unwrap_or_default(),
            ..Default::default()
        };

        let slow = shell.clone();
        let keeper = Arc::new(Keeper::new(store, move || slow.give_way()));
        let (tell, news) = channel();
        let mut own = about.roms.clone();
        if own.is_empty() {
            own.push(about.files.as_ref().unwrap_or(&about.data).join("roms"));
        }
        // Its last two names, as in `roms/megadrive`.
        let own_name = own[0].iter().rev().take(2).map(|name| name.to_string_lossy()).collect::<Vec<_>>();
        let own_name = own_name.into_iter().rev().collect::<Vec<_>>().join("/");
        let mut picked = rom_folders(&settings).into_iter();
        let roms = Roms::new(own, about.data.join("export.tmp"), picked.next(), shell.clone(), keeper.clone(), about.version.clone(), tell);
        for place in picked {
            roms.pick(place);
        }

        let mut app = App {
            #[cfg(windows)]
            windows: migration,
            keeper,
            desk: Desk::new(Facts { device, ..Default::default() }, settings),
            version: about.version,
            roms,
            news,
            begun: Instant::now(),
            awake: false,
            play: None,
            current: None,
            launched: false,
            coming_launched: false,
            paused: false,
            fresh: false,
            scanned: false,
            folder_pick: 0,
            looking: false,
            first: said.join(" "),
            coming: None,
            tickets: 0,
            open_asked: None,
            first_frame: None,
            refused: None,
            leaving: None,
            saves: Saves::default(),
            bios: Bios::new(about.pickers || shell.can_pick_bios()),
            update: Update::new(&*shell, about.data.join("update.apk")),
            menus: None,
            brush: Brush::default(),
            notes: None,
            panels: None,
            over: None,
            folded: false,
            beside: None,
            own_sized: OwnSized::default(),
            pages_updated: Instant::now(),
            gliding: false,
            look: Look::default(),
            uploaded_to: None,
            sizes: [None; 2],
            laid_out: None,
            changed: [true; 2],
            shown: Shown::default(),
            held: Vec::new(),
            panel_buttons: PanelButtons::default(),
            stick_rested: true,
            finger: None,
            pause_finger: None,
            fingers: Fingers::default(),
            busy: false,
            ticked: Instant::now(),
            clock: PlayClock::default(),
            record: Record::new(),
            report: Report::new(format!("{}, {}", about.model, about.system)),
            controllers: Controllers::default(),
            keys: Keys::default(),
            buttons: None,
            in_hand: false,
            typing: false,
            typing_pages: false,
            asked_name: false,
            shell,
        };
        app.desk.facts.list.line.clone_from(&app.first);
        #[cfg(windows)]
        { app.desk.facts.carry.older = app.windows.enabled(); }
        app.desk.facts.device.updates = app.update.offered();
        app.controllers.duo_letters = duo_letters;
        app.desk.facts.carry.undo = carry::can_undo(&app.keeper.store());
        app.roms.share(app.desk.settings.raw(SAVES_FOLDER).map(String::from), false);
        app.roms.set_bios_folders(app.bios_folders());
        app.desk.facts.folder.name = own_name;
        app.name_folder();
        app.list_games();
        app.tell_device();
        app.keep_settings();
        app
    }

    fn now(&self) -> u64 {
        self.begun.elapsed().as_millis() as u64
    }

    fn seconds(&self) -> f64 {
        self.begun.elapsed().as_secs_f64()
    }

    /// Passes on the settings that the system applies.
    fn tell_device(&self) {
        self.shell.ask(Ask::SecondScreen(self.desk.get("secondScreen") == "auto"));
        self.shell.ask(Ask::Sixty(self.desk.get("refreshRate") == "60"));
        self.shell.ask(Ask::ScreenSleep(match self.desk.get("screenSleep").as_str() {
            "auto" => Choice::Auto,
            "never" => Choice::Never,
            minutes => minutes.parse().map_or(Choice::Device, Choice::Minutes),
        }));
    }

    fn keep_settings(&mut self) {
        for (file, bytes) in self.desk.settings.to_write() {
            self.keeper.keep(file, bytes, None);
        }
    }

    /// A line for the player: over the game, or under the list.
    fn say(&mut self, line: impl Into<String>) {
        let line = line.into();
        if let (None, Some(play)) = (&self.notes, &mut self.play) {
            // Another app started the game, and there is no screen yet: `sync` shows the line once there is.
            return play.say(line);
        }
        self.record.event(&line);
        match &mut self.notes {
            Some(notes) if self.play.is_some() => notes.say(line),
            _ => {
                self.looking = false;
                self.desk.facts.list.line = if self.first.is_empty() { line } else { format!("{} {line}", self.first) };
                self.refresh_menus();
            }
        }
    }

    fn name_folder(&mut self) {
        let bios = self.bios.offered.then(|| crate::bios::row(&self.bios_folders()));
        let picked = match rom_folders(&self.desk.settings).as_slice() {
            [] => None,
            [one] => Some(place_name(one)),
            many => Some(format!("{} ROM folders", many.len())),
        };
        self.desk.facts.folder.bios = bios;
        let folder = &mut self.desk.facts.folder;
        folder.opens_files = self.desk.facts.device.picks;
        if !folder.opens_files {
            return;
        }
        folder.name = picked.unwrap_or(if folder.files.is_empty() { String::new() } else { "MD Companion's own folder".into() });
        self.desk.facts.carry.folder = Some(self.desk.settings.raw(SAVES_FOLDER).map(place_name).unwrap_or_default());
    }

    fn list_games(&mut self) {
        let line = std::mem::take(&mut self.desk.facts.list.line);
        self.desk.facts.list = facts::List { line, ..self.roms.list(&self.desk.settings) };
    }

    fn refresh_menus(&mut self) {
        if let Some(menus) = &mut self.menus {
            menus.facts_changed(&self.desk);
        }
    }

    /// Opens the game list, or its page that exports and imports saves.
    fn open_list(&mut self, saves: bool) {
        self.list_games();
        let Some(menus) = &mut self.menus else { return };
        if saves { menus.open_saves(&self.desk) } else { menus.open_list(&self.desk) }
        self.opened();
        if self.scanned {
            // Files may have come meanwhile.
            self.roms.scan(None);
        }
    }

    /// Tells the menus what is held as a page opens, so that it does not act on the page.
    fn opened(&mut self) {
        let (pad, now) = (self.pad(), self.now());
        if let Some(menus) = &mut self.menus {
            menus.pad(&pad, now, &mut self.desk);
        }
        self.finger = None;
        self.busy = true;
        self.changed[0] = true;
    }

    fn take_news(&mut self) {
        while let Ok(news) = self.news.try_recv() {
            let facts = &mut self.desk.facts;
            match news {
                News::Games(line) => {
                    // An empty line clears only the scan's own message.
                    if self.first.is_empty() && (!line.is_empty() || self.looking) {
                        self.looking = !line.is_empty();
                        facts.list.line = line;
                    }
                    // Opening Games or Saves rebuilds the rows, so play needn't wait for the library lock on each scan update.
                    if !self.looking || !self.running() {
                        self.list_games();
                    }
                }
                News::Files(files) => {
                    self.scanned = true;
                    facts.folder.files = files;
                    self.name_folder();
                }
                News::FolderRead(pick) => {
                    if pick == self.folder_pick {
                        facts.folder.reading = false;
                    }
                }
                News::Adding(adding) => {
                    if adding.is_some() {
                        facts.folder.report.clear();
                    }
                    facts.folder.adding = adding;
                }
                News::Report(report) => facts.folder.report = report,
                News::Found(ticket, found) if self.coming == Some(ticket) => {
                    self.coming = None;
                    match found {
                        Ok(found) => {
                            let line = std::mem::take(&mut facts.list.line);
                            let first = Some(line).filter(|_| !std::mem::take(&mut self.first).is_empty());
                            // The menu may still be open over the previous game.
                            if let Some(menus) = self.menus.as_mut().filter(|menus| menus.seen() == Seen::Menu) {
                                menus.close();
                            }
                            if self.start(found, Begin::Usual) {
                                self.launched = self.coming_launched;
                            }
                            first.into_iter().for_each(|line| self.say(line));
                        }
                        Err(line) => {
                            self.open_asked = None;
                            self.say(line);
                        }
                    }
                }
                News::NoBios(ticket, none, again) if self.coming == Some(ticket) => {
                    (self.coming, self.open_asked) = (None, None);
                    self.no_bios(ticket, none, again);
                }
                News::Found(..) | News::NoBios(..) => {}
                News::BiosFolder(done) => self.bios_checked(done),
                News::Synced(done) => self.synced(done),
                News::Said(line) => self.say(line),
                News::Carried(said, taken) => self.carried(said, taken),
                News::Newer(waiting, games) => self.ask_newer(waiting, &games),
                News::Incomplete(place, missing) => self.ask_incomplete(place, &missing),
            }
        }
        self.refresh_menus();
    }

    /// The ticket for opening a cartridge. Answers to earlier tickets are ignored.
    fn new_ticket(&mut self) -> u32 {
        self.end_waiting();
        self.tickets += 1;
        self.coming = Some(self.tickets);
        self.open_asked = mdhost::measured().then(Instant::now);
        self.tickets
    }

    /// Starts a cartridge in place of the current one, once everything of that one is written.
    /// False when the running game stays.
    fn start(&mut self, found: Found, begin: Begin) -> bool {
        // A start again, without a ticket, is timed from here.
        let asked = self.open_asked.take().or_else(|| mdhost::measured().then(Instant::now));
        if self.saves.importing {
            self.say("Wait for the import to finish before playing.");
            return false;
        }
        self.refused = None;
        if self.play.is_some() && !self.leave() {
            self.say("Couldn't save this game or switch games. Check free space.");
            return false;
        }
        self.play = None;
        // Its question closes with the list, so the file there stays.
        self.export_answered(false);
        let holds = self.keeper.store().holds();
        // If this fails, the game's save cannot be read, and the player is asked.
        let recovered = holds && carry::recover(&mut self.keeper.store()).is_ok();
        self.buttons = None;
        self.roms.plays(Some(&found.copy.id));
        // The program may know this cartridge only since an update. For a disc the ROM is the shared BIOS.
        if found.disc.is_none() {
            let (old, game) = (mdprogram::rom::unknown_id(&found.rom), &found.copy.id);
            self.desk.settings.become_known(&old, game, || library::has_other_states(&self.keeper.store(), &old, game));
            // Before any state: with one in the slot, a start after an interruption would take nothing over.
            self.keep_settings();
        }
        let start = Start {
            copy: &found.copy,
            rom: &found.rom,
            disc: found.disc.as_ref(),
            keeper: &self.keeper,
            settings: &self.desk.settings,
            device: self.desk.facts.device.starting,
            version: &self.version,
            begin,
        };
        match Play::start(start) {
            Ok(mut play) => {
                play.set_screen(self.sizes[Screen::Main as usize], self.sizes[Screen::Second as usize].is_some());
                self.desk.settings.started(&play.id, now());
                self.record.event(&format!("started: {}", play.title));
                self.first_frame = asked.map(|from| (from, found.disc.is_some()));
                self.play = Some(play);
                self.current = Some(found);
                (self.paused, self.folded) = (false, false);
                self.fresh = true;
                self.fingers = Fingers::default();
                self.settings_changed();
                self.changed = [true; 2];
                self.begin_pages();
                if recovered {
                    self.desk.facts.carry.undo = carry::can_undo(&self.keeper.store());
                    self.say("Restored saves replaced by the import.");
                }
            }
            Err(Unreadable { damaged }) => {
                self.refused = Some(found);
                self.clear_game();
                self.ask_unreadable(damaged);
            }
        }
        true
    }

    fn ask_unreadable(&mut self, damaged: bool) {
        self.show_list();
        let answer = |number, yes, words: &str, detail: &str| Answer { number, yes, words: words.into(), detail: detail.into() };
        let mut answers = vec![answer(ASK_UNREADABLE, true, "Try again", "")];
        if damaged {
            answers.push(answer(ASK_NEW_GAME, true, "Start a new game", "Keeps the damaged save."));
        }
        answers.push(answer(ASK_WITHOUT_SAVING, true, "Play without saving", "Progress will be lost on exit."));
        answers.push(answer(ASK_UNREADABLE, false, "Back to games", ""));
        let title = self.refused.as_ref().map_or(String::new(), |f| f.copy.title.clone());
        if let Some(menus) = &mut self.menus {
            menus.ask_for_one(&title, if damaged { DAMAGED } else { UNREADABLE }, answers, &self.desk);
        }
        self.opened();
    }

    /// Opens the list, unless it is open already.
    fn show_list(&mut self) {
        if let Some(menus) = self.menus.as_mut().filter(|menus| menus.seen() != Seen::List) {
            // The game's menu would stay open over the list.
            menus.close();
            self.open_list(false);
        }
    }

    fn ask(&mut self, title: impl Into<String>, body: &str, yes: &str, no: &str, number: u32) {
        if let Some(menus) = &mut self.menus {
            menus.ask(&title.into(), body, yes, no, number, &self.desk);
        }
        self.bios.over_game = number == ASK_BIOS;
        self.opened();
    }

    /// Saves everything that is not saved yet, the most valuable first. False when something could not be written in
    /// time.
    fn leave(&mut self) -> bool {
        if let Some(play) = &mut self.play {
            play.leave();
        }
        self.count_time(false);
        self.keep_settings();
        self.keeper.flush(PATIENCE)
    }

    /// Leaves the game for `what`. False when the player is asked first; then nothing has changed.
    fn left(&mut self, what: Chosen, anyway: bool) -> bool {
        if self.play.is_some() {
            let written = self.leave();
            let refused = self.keeper.refused();
            if !anyway && (refused || !written) {
                self.leaving = Some(what);
                let why = if written { "A newer app version created these files. Update MD Companion." } else { "Check free space." };
                self.ask("Leave the game?", &format!("Save incomplete. Leaving may lose progress. {why}"), "Leave without saving", "Stay", ASK_NOT_SAVED);
                return false;
            }
        }
        self.clear_game();
        self.sync_folder();
        self.desk.facts.list.line.clear();
        true
    }

    /// Clears everything about the game that was played, on both screens too.
    fn clear_game(&mut self) {
        self.play = None;
        self.buttons = None;
        self.roms.plays(None);
        self.current = None;
        self.fresh = false;
        self.paused = false;
        self.desk.facts.game = facts::Game::default();
        self.desk.facts.play = facts::Play::default();
        self.desk.facts.states = facts::States::default();
        self.read_buttons();
        self.changed = [true; 2];
        self.begin_pages();
    }

    /// Sets up the pages for the current game, or for none: on the second screen, or over the game.
    fn begin_pages(&mut self) {
        // The new ones begin closed.
        self.pause_finger = None;
        self.close_over();
        let [main, second] = self.sizes;
        let (shortcuts, stays, docked) = (self.shortcuts(), self.pad_on_screen(), self.docked());
        self.apply_room();
        (self.panels, self.over) = match (second, main, &mut self.play) {
            (Some(size), ..) => (self.panels.take().filter(|panels| panels.is_for(size, None)).or_else(|| Some(Panels::new(size, None))), None),
            (None, Some(size), Some(play)) if play.has_pages() => {
                let mut over = Over::new(size, shortcuts, docked, play);
                over.stays = stays;
                (Some(Panels::new(over.room(), Some(over.page))), Some(over))
            }
            _ => (None, None),
        };
        if let Some(panels) = &mut self.panels {
            panels.begin(self.play.as_mut(), second.is_none() && !docked);
        }
        self.beside = match (second, main) {
            (None, Some(size)) if self.over.is_some() && !docked => self.beside.take().filter(|beside| beside.is_for(size)).or_else(|| Some(Beside::new(size))),
            _ => None,
        };
    }

    /// Lays out the pages over the game again if the size of the only screen or the shortcut buttons changed.
    fn lay_out_over(&mut self) {
        let [Some(size), None] = self.sizes else { return };
        let clear = self.play.as_ref().map_or([0.0; 2], |play| play.displays_at_shortcuts(size));
        if !self.over.as_ref().is_some_and(|over| over.is_for(size, &self.shortcuts(), self.docked(), clear)) {
            self.begin_pages();
        }
    }

    /// The setting for opening the pages by touch. The shortcut buttons are off while the on-screen controls are shown, because
    /// they would overlap.
    fn shortcuts(&self) -> String {
        let chosen = self.desk.get("overTabs");
        if chosen == "on" && self.pad_on_screen() { "off".into() } else { chosen }
    }

    /// Whether the player wants the pages in a column beside the game, on a device with one screen.
    fn has_column(&self) -> bool {
        let Some(play) = self.play.as_ref().filter(|play| play.has_pages()) else { return false };
        let layout = self.desk.settings.layout(&play.id, self.desk.facts.device.shape);
        self.sizes[Screen::Second as usize].is_none() && matches!(layout, "beside" | "third")
    }

    fn docked(&self) -> bool {
        self.has_column() && !self.folded
    }

    /// The size of the part of the main screen that the game has.
    fn room(&self) -> Option<Size> {
        self.sizes[Screen::Main as usize].map(|size| if self.docked() { over::beside_game(size).0 } else { size })
    }

    fn apply_room(&mut self) {
        let (room, beside) = (self.room(), self.sizes[Screen::Second as usize].is_some() || self.docked());
        self.play.iter_mut().for_each(|play| play.set_screen(room, beside));
    }

    /// Handles the key for the panels: shows or hides that column, or opens or closes the pages over the game.
    fn turn_panels(&mut self) {
        if self.over_open() {
            self.close_over();
        } else if self.has_column() {
            self.folded = !self.folded;
            self.layout_changed();
        } else {
            self.open_over();
        }
    }

    /// The same for the controller's button: gives the controller to the pages over the game or to the column, which it shows
    /// if it was hidden, or back to the game. It never hides the column, which a controller may have no other way to reach.
    fn hand_to_panels(&mut self) {
        if self.over_open() {
            return self.close_over();
        }
        if self.has_column() && self.folded {
            self.folded = false;
            self.layout_changed();
        }
        self.open_over();
    }

    /// To be called when the layout of the only screen has changed.
    fn layout_changed(&mut self) {
        self.lay_out_over();
        self.update_buttons();
        if let Some(play) = &mut self.play {
            play.redraw();
            self.beneath_changed();
        }
    }

    fn over_open(&self) -> bool {
        self.over.as_ref().is_some_and(|over| over.open)
    }

    /// Opens the pages over the game, which pauses meanwhile unless the player chose otherwise.
    fn open_over(&mut self) {
        if self.over_open() || self.menus_open() || self.play.is_none() || self.over.is_none() {
            return;
        }
        let holds = self.desk.get("overPause") != "run" && !self.paused;
        if holds {
            self.stop();
        }
        self.release_all();
        let pad = self.pad();
        if let (Some(over), Some(panels)) = (&mut self.over, &mut self.panels) {
            (over.open, over.holds) = (true, holds);
            over.navigator.reset(&pad);
            panels.invalidate();
        }
        self.changed[0] = true;
    }

    fn close_over(&mut self) {
        let Some(over) = self.over.as_mut().filter(|over| over.open) else { return };
        (over.open, over.holds) = (false, false);
        // A shortcut still held when the controller closes the pages must not reopen them.
        over.beside.clear();
        if let Some(play) = &mut self.play {
            play.pages().nav().list = false;
            // The press that closed them must not reach the game.
            play.await_release();
        }
        self.use_up_panel_buttons();
        self.changed[0] = true;
    }

    /// Handles a press on a shortcut button or on the single button. The shortcut of the page already shown closes the pages.
    fn press_over(&mut self, what: Pressed) {
        let (open, now) = (self.over_open(), self.seconds());
        self.open_over();
        let Some(play) = self.play.as_mut().filter(|_| self.over.as_ref().is_some_and(|over| over.open)) else { return };
        let nav = play.pages().nav();
        let close = match what {
            Pressed::Page(page) if open && nav.shown() == page && !nav.list => true,
            Pressed::Page(page) => {
                nav.open(page, now);
                false
            }
            Pressed::All => {
                nav.list = !(open && nav.back(now));
                false
            }
            Pressed::One => false,
        };
        if close {
            return self.close_over();
        }
        self.refresh_pages();
        self.changed[0] = true;
    }

    /// Handles a touch on the only screen for the pages over the game. False when the touch is for the game.
    fn touched_over(&mut self, finger: i32, touch: Touch, x: f32, y: f32) -> bool {
        let now = self.seconds();
        let (Some(over), Some(panels), Some(play)) = (&mut self.over, &mut self.panels, &mut self.play) else { return false };
        over.touched(now);
        if touch == Touch::Down && !over.on_page(x, y) {
            if !over.open && over.at(x, y).is_none() {
                return false;
            }
            over.beside.push(finger);
            return true;
        }
        if let Some(n) = over.beside.iter().position(|f| *f == finger) {
            if matches!(touch, Touch::Up | Touch::Cancel) {
                over.beside.remove(n);
            }
            if touch == Touch::Up {
                match over.at(x, y) {
                    Some(what) => self.press_over(what),
                    // The game beside the page was touched.
                    None => self.close_over(),
                }
            }
            return true;
        }
        if !over.shows() {
            return false;
        }
        let at = [x - over.page.x as f32, y - over.page.y as f32];
        if panels.touch(finger, touch, at, now, play, &mut self.desk) {
            self.close_over();
        }
        self.act();
        true
    }

    /// Moves the on-screen controls if the picture has moved.
    fn follow_picture(&mut self) {
        let (Some(play), Some(room)) = (&self.play, self.room()) else { return };
        if !self.buttons.as_ref().is_some_and(|buttons| buttons.is_by(play.area(room))) {
            self.update_buttons();
        }
        self.show_buttons();
    }

    /// Passes the controller to the pages over the game.
    fn work_over(&mut self) {
        let (pad, ms, now) = (self.pad(), self.now(), self.seconds());
        let Some(over) = &mut self.over else { return };
        for nav in over.navigator.update(&pad, ms) {
            let (Some(panels), Some(play)) = (&mut self.panels, &mut self.play) else { return };
            if panels.press(nav, now, play, &mut self.desk) {
                return self.close_over();
            }
            self.act();
            if !self.over_open() {
                return;
            }
        }
    }

    /// Has the pages laid out again, because something they may show changed outside the game.
    fn refresh_pages(&mut self) {
        if let Some(panels) = &mut self.panels {
            panels.invalidate();
        }
    }

    fn count_time(&mut self, visible: bool) {
        let seconds = self.clock.tick(self.now(), visible);
        if let Some(play) = self.play.as_ref().filter(|_| seconds > 0.0) {
            self.desk.settings.add_played(&play.id, seconds);
        }
    }

    fn menus_open(&self) -> bool {
        self.menus.as_ref().is_some_and(|menus| menus.seen() != Seen::Nothing)
    }

    fn running(&self) -> bool {
        let held = self.paused || self.fresh || self.over.as_ref().is_some_and(|over| over.holds);
        self.awake && self.play.is_some() && !held && !self.menus_open()
    }

    /// To be called whenever the game stops running: autosaves, and saves the settings and the time played.
    fn stop(&mut self) {
        self.release_all();
        if let Some(play) = &mut self.play {
            play.pause();
        }
        self.report.rate.last = None;
        self.count_time(false);
        self.keep_settings();
        self.changed[0] = true;
    }

    fn open_menu(&mut self) {
        if self.play.is_none() || self.menus_open() {
            return;
        }
        self.close_over();
        self.release_all();
        if !self.paused {
            self.stop();
        }
        self.sync();
        // What the game's pages say may have changed in play.
        self.read_game();
        if let Some(menus) = &mut self.menus {
            menus.open_menu();
        }
        self.bios.over_game = false;
        self.opened();
    }

    fn pause(&mut self, on: bool) {
        if on && !self.paused {
            self.stop();
        }
        if !on {
            if let Some(menus) = self.menus.as_mut().filter(|menus| menus.seen() == Seen::Menu) {
                menus.close();
            }
        }
        self.pause_finger = None;
        self.paused = on;
        self.use_up_panel_buttons();
        self.changed[0] = true;
    }

    fn settings_changed(&mut self) {
        let look = Look {
            filter: match self.desk.get("filter").as_str() {
                "sharp-bilinear" => Filter::SharpBilinear,
                "bilinear" => Filter::Bilinear,
                "scale2x" => Filter::Scale2x,
                "xbr" => Filter::Xbr,
                _ => Filter::Sharp,
            },
            effect: match self.desk.get("effect").as_str() {
                "scanlines" => Effect::Scanlines,
                "crt" => Effect::Crt,
                _ => Effect::None,
            },
            strong: self.desk.get("strength") == "strong",
        };
        if look != self.look {
            self.look = look;
            self.beneath_changed();
        }
        if self.desk.get("fps") != "on" {
            self.report.rated.clear();
        }
        self.report.tells_input = self.desk.get("input") == "on";
        self.report.tells_log = self.desk.get("log") == "on";
        self.report.logged = u64::MAX;
        self.tell_info();
        let held = !self.running();
        if let Some(play) = &mut self.play {
            // A game that runs shows its pages the choice with the next frames.
            if play.settings_changed(&self.desk.settings, self.desk.facts.device.starting) && held {
                play.reread_pages();
            }
        }
        self.read_game();
        self.refresh_pages();
        self.lay_out_over();
        self.update_buttons();
    }

    /// Reads the game's facts and button layouts again. The Tweaks that are on can change both.
    fn read_game(&mut self) {
        self.desk.facts.game = self.play.as_mut().map(Play::game).unwrap_or_default();
        self.read_buttons();
        self.refresh_menus();
    }

    fn read_buttons(&mut self) {
        self.desk.read_buttons(&self.play.as_ref().map(Play::own_places).unwrap_or_default());
        self.name_buttons();
    }

    /// The still picture under the menu has changed.
    fn beneath_changed(&mut self) {
        self.brush.forget();
        self.changed[0] = true;
    }

    /// Does what was chosen in the menus and on the second screen, in order.
    fn act(&mut self) {
        while let Some(what) = self.desk.queue.pop_front() {
            self.carry_out(what);
        }
        self.keep_settings();
    }

    fn carry_out(&mut self, what: Chosen) {
        match what {
            Chosen::Setting("secondScreen" | "refreshRate" | "screenSleep") => self.tell_device(),
            Chosen::Layout => {
                self.tell_device();
                self.folded = false;
                self.layout_changed();
            }
            Chosen::Setting("console") => {
                // The console of another region is another machine: the game starts again.
                if !self.leave() {
                    return self.say("Couldn't save or restart the game. Check free space.");
                }
                if let Some(found) = self.current.take() {
                    self.start(found, Begin::OtherRegion);
                }
            }
            Chosen::Setting(_) | Chosen::Own(_) => {
                self.record.event(&match &what {
                    Chosen::Setting(key) => format!("setting {key} = {}", self.desk.get(key)),
                    Chosen::Own(name) => format!("setting {name} = {}", self.desk.settings.raw(name).unwrap_or("off")),
                    _ => String::new(),
                });
                if matches!(what, Chosen::Setting("overTabs")) {
                    self.lay_out_over();
                }
                self.settings_changed();
                if let Some(play) = &mut self.play {
                    play.redraw();
                    self.beneath_changed();
                }
            }
            Chosen::Buttons => self.settings_changed(),
            Chosen::FullScreen(_) => {}
            Chosen::Type(text) => {
                self.typing = true;
                self.shell.ask(Ask::Type(Some(text)));
            }
            Chosen::Resume => self.paused = false,
            Chosen::Pause(on) => {
                // The player decided: closing the pages no longer changes it.
                self.over.iter_mut().for_each(|over| over.holds = false);
                self.pause(on);
            }
            Chosen::ChangeGame if self.left(Chosen::ChangeGame, false) => self.open_list(false),
            Chosen::CarrySaves if self.left(Chosen::CarrySaves, false) => self.open_list(true),
            Chosen::Quit if self.left(Chosen::Quit, false) => self.quit(),
            Chosen::ChangeGame | Chosen::CarrySaves | Chosen::Quit => {}
            Chosen::Play(game, copy) => {
                let title = self.desk.facts.list.games.iter().find(|g| g.id == game).map_or("", |g| &g.title);
                self.desk.facts.list.line = format!("Starting {title}");
                self.first.clear();
                self.refresh_menus();
                self.coming_launched = false;
                let ticket = self.new_ticket();
                self.roms.open(ticket, &game, copy);
            }
            Chosen::Remove { .. } if self.saves.importing => self.say("Wait for the import to finish before removing games."),
            Chosen::Remove { game, saves_too } => {
                self.roms.remove(game, saves_too);
                self.list_games();
                self.refresh_menus();
            }
            Chosen::ChooseFolder => self.shell.ask(Ask::PickFolder { tag: PICK_ROMS, write: false }),
            #[cfg(windows)]
            Chosen::CopyOlder => self.choose_older(),
            Chosen::BiosFolder => self.add_bios_folder(),
            Chosen::PlayOnce => self.shell.ask(Ask::PickFile { tag: PICK_ONCE }),
            Chosen::Add(files) => self.roms.add(files),
            Chosen::StopAdding => self.roms.stop_adding(),
            Chosen::ExportSaves if !self.desk.facts.carry.working => {
                let name = carry::backup_name(&clock::date(now()));
                self.shell.ask(Ask::SaveAs { tag: PICK_EXPORT, name, kind: "application/json".into() });
            }
            Chosen::ImportSaves if !self.desk.facts.carry.working => self.shell.ask(Ask::PickFile { tag: PICK_IMPORT }),
            Chosen::UndoImport if !self.desk.facts.carry.working => self.undo_import(),
            Chosen::ExportSaves | Chosen::ImportSaves | Chosen::UndoImport => {}
            Chosen::Answer(number, yes) => self.answered(number, yes),
            Chosen::Mark => self.mark(),
            Chosen::SaveReport => {
                self.report.text = self.record.text(&self.about(), &clock::iso(now()));
                self.shell.ask(Ask::SaveAs { tag: PICK_REPORT, name: record::file_name(now()), kind: "text/plain".into() });
            }
            Chosen::SavesFolder(true) => self.shell.ask(Ask::PickFolder { tag: PICK_SAVES, write: true }),
            Chosen::SavesFolder(false) => {
                self.share(None);
                self.refresh_menus();
            }
            Chosen::CheckUpdates => self.check_updates(),
            Chosen::MovePlace(_) | Chosen::OpenPlaces => {}
            state => {
                let slot = self.play.as_ref().map_or(0, Play::slot);
                let Some(play) = &mut self.play else { return };
                match state {
                    Chosen::SaveState => play.save(),
                    Chosen::LoadState => play.load(Place::Slot(slot)),
                    Chosen::LoadAuto(n) => play.load(Place::Auto(n)),
                    Chosen::LoadExit => play.load(Place::Exit),
                    Chosen::UndoLoad => play.undo_load(),
                    Chosen::UndoSave => play.undo_save(),
                    Chosen::ResetGame => play.reset(),
                    _ => return,
                }
                self.show_still();
            }
        }
    }

    /// A paused game needs a new picture and new pages of the moment it is at now.
    fn show_still(&mut self) {
        if !self.running() {
            self.play.iter_mut().for_each(Play::redraw);
            self.beneath_changed();
            self.refresh_pages();
        }
    }

    fn answered(&mut self, number: u32, yes: bool) {
        match number {
            #[cfg(windows)]
            windows::COPY | windows::RETRY | windows::FINISHED => self.older_answer(number, yes),
            ASK_OTHER_COPY => {
                if let Some(play) = &mut self.play {
                    play.answer(yes);
                }
                self.show_still();
            }
            ASK_UNREADABLE | ASK_NEW_GAME | ASK_WITHOUT_SAVING => {
                let begin = match number {
                    ASK_NEW_GAME => Begin::NewGame,
                    ASK_WITHOUT_SAVING => Begin::WithoutSaving,
                    _ => Begin::Usual,
                };
                if let Some(found) = self.refused.take().filter(|_| yes) {
                    self.start(found, begin);
                }
            }
            ASK_NOT_SAVED => match self.leaving.take().filter(|_| yes) {
                Some(Chosen::Quit) if self.left(Chosen::Quit, true) => self.quit(),
                Some(what) if self.left(what.clone(), true) => self.open_list(what == Chosen::CarrySaves),
                _ => {}
            },
            ASK_NEWER => self.import_answered(yes),
            ASK_NO_IMPORT => self.import_dropped(),
            ASK_INCOMPLETE => self.export_answered(yes),
            ASK_UPDATE => self.update_answered(yes),
            ASK_BIOS => self.bios_answered(yes),
            _ => {}
        }
    }

    fn quit(&mut self) {
        if let Some(menus) = &mut self.menus {
            menus.close();
        }
        self.shell.ask(Ask::Quit);
    }

    fn picked(&mut self, tag: u16, place: Option<String>) {
        #[cfg(windows)]
        if tag == windows::PICK {
            if let Some(root) = place { self.look_older(Some(root.into())); }
            return;
        }
        if [PICK_BIOS, PICK_BIOS_ADD].contains(&tag) {
            self.bios_picked(tag == PICK_BIOS, place);
            return self.refresh_menus();
        }
        let Some(place) = place else {
            // The player cancelled the picker.
            if tag == PICK_REPORT {
                self.say("Report not saved.");
            }
            return;
        };
        match tag {
            PICK_ROMS => {
                let roots = rom_folders(&self.desk.settings);
                let multiple = cfg!(target_os = "android") || place.starts_with("content://") || std::path::Path::new(&place).is_absolute();
                let append = multiple && !roots.contains(&place);
                if self.desk.settings.locked(mdprogram::settings::FILE) || (append && !self.roms.slot_free(roots.len())) {
                    self.desk.facts.folder.report = vec![("Can't save the folder selection. Check storage and try again.".into(), false)];
                    return self.refresh_menus();
                }
                if append || !multiple {
                    let key = if append && !roots.is_empty() { format!("{ROM_FOLDER}.{}", roots.len()) } else { ROM_FOLDER.into() };
                    let old = self.desk.settings.raw(&key).map(String::from);
                    self.desk.settings.set_raw(&key, Some(&place));
                    self.keep_settings();
                    // Imports can outlive a queued or refused settings write. Read
                    // the actual store before making the new paths available.
                    if !self.keeper.flush(PATIENCE) || Settings::load(&self.keeper.store()).0.raw(&key) != Some(place.as_str()) {
                        self.desk.settings.set_raw(&key, old.as_deref());
                        self.keep_settings();
                        self.desk.facts.folder.report = vec![("Can't save the folder selection. Check storage and try again.".into(), false)];
                        return self.refresh_menus();
                    }
                }
                if !multiple {
                    // Hosts with a single opaque folder handle replace it.
                    roots.iter().for_each(|old| self.forget(old));
                    self.roms.reset_pick();
                }
                self.name_folder();
                self.desk.facts.folder.report.clear();
                self.roms.pick(place);
                self.folder_pick += 1;
                self.desk.facts.folder.reading = true;
                self.roms.scan(Some(self.folder_pick));
            }
            PICK_SAVES => self.share(Some(&place)),
            PICK_REPORT => self.roms.write_text(place, std::mem::take(&mut self.report.text)),
            PICK_ONCE => {
                self.coming_launched = false;
                let ticket = self.new_ticket();
                self.roms.open_place(ticket, place);
            }
            // Another app may have opened a file here, or a cartridge be on its way, while the picker was open.
            PICK_EXPORT | PICK_IMPORT if self.desk.facts.carry.working => {}
            PICK_IMPORT => self.import(place),
            PICK_EXPORT => self.export(place),
            _ => {}
        }
        self.refresh_menus();
    }

    /// All controllers merged into one, as the menus take it.
    fn pad(&self) -> Pad {
        pads::common(self.held.iter().fold(0, |all, (_, bits)| all | bits))
    }

    /// Whether the buttons for the previous and the next tab are held.
    fn panel_buttons_held(&self) -> (bool, bool) {
        let pad = self.pad();
        (pad.holds("panelPrev", &self.desk.pad), pad.holds("panelNext", &self.desk.pad))
    }

    /// Those that are held now were meant for what is closing or opening: their release does nothing.
    fn use_up_panel_buttons(&mut self) {
        let (left, right) = self.panel_buttons_held();
        self.panel_buttons.use_up(left, right);
    }

    /// The system let go of one controller, or of everything (`Event::LetGo`). Nothing is done for it.
    fn let_go(&mut self, pad: Option<i32>) {
        self.held.iter_mut().filter(|(device, _)| pad.is_none_or(|pad| pad == *device)).for_each(|(_, bits)| *bits = 0);
        let (left, right) = self.panel_buttons_held();
        self.panel_buttons.let_go(left, right);
        let held = self.pad().buttons;
        if pad.is_none() {
            // Focus loss can arrive without a cancellation for each finger.
            self.release_keys_and_touches();
            self.stick_rested = false;
        }
        if let Some(play) = &mut self.play {
            play.let_go(held);
            if pad.is_none() {
                // Even if nothing is held now: what the player really holds may come back with the focus.
                play.await_release();
            }
        }
        self.show_pad();
    }

    /// Has the menus or the pages over the game see the controller as it is now, so that nothing repeats any more.
    fn show_pad(&mut self) {
        if self.menus_open() {
            self.work_menus();
        } else if self.over_open() {
            self.work_over();
        }
    }

    /// Releases all keys, on-screen controls and touches, so that a menu that opens now does not react to their release.
    fn release_all(&mut self) {
        self.use_up_panel_buttons();
        self.release_keys_and_touches();
    }

    fn release_keys_and_touches(&mut self) {
        self.keys.release();
        self.pause_finger = None;
        if let Some(over) = &mut self.over {
            over.beside.clear();
        }
        self.buttons.iter_mut().for_each(Buttons::release);
        if let Some(play) = &mut self.play {
            self.fingers.let_go(&mut |touch| play.touch(touch));
        }
    }

    /// Notes whether the player uses a controller or keyboard, or touches the screen.
    fn hold(&mut self, in_hand: bool) {
        if self.in_hand != in_hand {
            self.in_hand = in_hand;
            self.lay_out_over();
            self.update_buttons();
        }
    }

    fn pad_on_screen(&self) -> bool {
        match self.desk.get("touch").as_str() {
            "on" => true,
            "off" => false,
            _ => !self.desk.facts.device.own_pad && !self.in_hand,
        }
    }

    /// Updates the on-screen controls for the game's picture and the settings.
    fn update_buttons(&mut self) {
        let (Some(play), Some(screen)) = (&self.play, self.room()) else { return };
        let game = &self.desk.facts.game;
        let setup = buttons::Setup {
            screen,
            picture: play.area(screen),
            six_button: game.six_button,
            pad: self.pad_on_screen(),
            mark: self.desk.get("markbutton") == "on",
            touches: play.takes_touches(),
            words: game.button_names.clone(),
        };
        self.over.iter_mut().for_each(|over| over.stays = setup.pad);
        self.notes.iter_mut().for_each(|notes| notes.aside(setup.pad));
        match &mut self.buttons {
            Some(buttons) => buttons.update(setup),
            None => self.buttons = Some(Buttons::new(setup)),
        }
    }

    /// Tells the game's pages the names of the console's buttons on the controller or keyboard in use. The on-screen controls
    /// have the console's own names, X, Y and Z only on the larger pad.
    fn name_buttons(&mut self) {
        let Some(play) = &mut self.play else { return };
        let (keys, pad) = mdmenus::Program::maps(&self.desk);
        let on_screen = if self.desk.facts.game.six_button { 7 } else { 4 };
        let name = |button: &str| {
            let own = match self.controllers.other() {
                Some("Screen") => BUTTONS[..on_screen].contains(&button).then(|| button.to_string()),
                Some(_) => keys.codes(button).next().map(key_name),
                None => pad.codes(button).next().map(|code| pad_name(code, self.desk.facts.device.duo_letters)),
            };
            own.filter(|own| !own.is_empty()).unwrap_or_else(|| UNASSIGNED.into())
        };
        play.name_buttons(&BUTTONS.map(name).join("|"));
    }

    /// The player uses another input device now: `other` is the keyboard or the on-screen controls.
    fn now_used(&mut self, other: &'static str) {
        if self.controllers.other() != Some(other) {
            self.controllers.used(other);
            self.name_buttons();
        }
    }

    /// Handles a touch on the on-screen controls. False when it is for the game.
    fn touched_buttons(&mut self, finger: i32, touch: Touch, x: f32, y: f32) -> bool {
        let now = self.seconds();
        let Some(buttons) = &mut self.buttons else { return false };
        let Some(pressed) = buttons.touch(finger, touch, x, y, now) else { return false };
        self.now_used("Screen");
        match pressed {
            Some(buttons::Pressed::Menu) => self.open_menu(),
            Some(buttons::Pressed::Mark) => self.mark(),
            None if self.paused && touch == Touch::Down => self.pause(false),
            None => {}
        }
        true
    }

    fn key(&mut self, name: &'static str, text: Option<char>, [down, alone, again]: [bool; 3]) {
        if !down {
            return self.keys.change(name, false);
        }
        if self.menus_open() {
            if let Some(menus) = &mut self.menus {
                let mut letters = [0; 4];
                menus.key(name, text.map(|sign| &*sign.encode_utf8(&mut letters)), alone, again, &mut self.desk);
            }
            self.busy = true;
            return self.act();
        }
        if self.writes() {
            let key = match (name, text) {
                ("Enter" | "NumpadEnter", _) => Key::Done,
                ("Escape", _) => Key::Cancel,
                ("Backspace", _) => Key::Delete,
                (_, Some(letter)) if alone => Key::Letter(letter),
                _ => return,
            };
            self.play.iter_mut().for_each(|play| play.pages().write(key));
            return self.refresh_pages();
        }
        if again || !alone || self.play.is_none() {
            return;
        }
        self.hold(true);
        self.record.log(&format!("Keyboard: {}", key_name(name)));
        self.now_used("Keyboard");
        let action = mdmenus::Program::maps(&self.desk).0.action(name).map(String::from);
        let shift = self.keys.holds("ShiftLeft") || self.keys.holds("ShiftRight");
        let now = self.seconds();
        if self.over_open() {
            if name == "F9" || action.as_deref() == Some("companion") {
                self.close_over();
            } else if let (Some(nav), Some(panels), Some(play)) = (mdmenus::key_nav(name), &mut self.panels, &mut self.play) {
                if panels.press(nav, now, play, &mut self.desk) {
                    self.close_over();
                }
                self.act();
            }
            return;
        }
        if !shift && !self.paused {
            let digit = name.strip_prefix("Digit").or(name.strip_prefix("Numpad")).and_then(|digit| digit.parse::<u8>().ok());
            let key = match (name, text) {
                ("Enter" | "NumpadEnter", _) => Some(ENTER),
                ("Backspace", _) => Some(BACKSPACE),
                ("NumpadDecimal", _) | (_, Some('.' | ',')) if action.is_none() => Some('.'),
                _ if action.is_none() => digit.map(|digit| (b'0' + digit) as char),
                _ => None,
            };
            if key.is_some_and(|key| self.play.as_mut().is_some_and(|play| play.key(key))) {
                return;
            }
        }
        match (name, action.as_deref()) {
            ("Escape", _) => self.open_menu(),
            ("F9", _) => self.open_over(),
            (_, Some("companion")) => self.turn_panels(),
            (_, Some("pause")) => self.pause(!self.paused),
            (_, Some("save")) => self.carry_out(Chosen::SaveState),
            (_, Some("load")) => self.carry_out(Chosen::LoadState),
            (_, Some(step @ ("panelPrev" | "panelNext"))) => {
                if !self.docked() {
                    self.open_over();
                }
                if let (Some(panels), Some(play)) = (&mut self.panels, &mut self.play) {
                    panels.step(if step == "panelNext" { 1 } else { -1 }, play, now);
                }
            }
            (_, Some("fast")) if shift => self.play.iter_mut().for_each(Play::keep_fast),
            ("F6", None) => self.mark(),
            ("F7", None) => {
                let step = if shift { -1 } else { 1 };
                self.play.iter_mut().for_each(|play| play.change_slot(step, &mut self.desk.settings));
            }
            (_, action) => {
                if self.paused && matches!(action, Some("A" | "B" | "C" | "Start")) {
                    self.pause(false);
                }
                self.keys.change(name, true);
            }
        }
    }

    /// Follows the text box that the pages may have open.
    fn update_text_box(&mut self) {
        let types = self.desk.facts.device.types;
        let Some(play) = &mut self.play else {
            self.typing_pages = false;
            return;
        };
        let pages = play.pages();
        pages.has_system_keyboard(types);
        let writes = pages.writes().map(|(text, program, _)| (text.to_string(), program));
        let wanted = pages.wants_system_keyboard();
        match &writes {
            Some((text, _)) if wanted && types => {
                (self.typing, self.typing_pages) = (true, true);
                self.shell.ask(Ask::Type(Some(text.clone())));
            }
            Some(_) => {}
            None => self.typing_pages = false,
        }
        let name = writes.is_some_and(|(_, program)| program);
        if std::mem::replace(&mut self.asked_name, name) != name {
            self.refresh_pages();
            match &self.over {
                Some(over) if name && !over.shows() => self.say("Open the panels to type."),
                // The game enters it with its own buttons, and has to run for that.
                Some(over) if !name && over.open => self.close_over(),
                _ => {}
            }
        }
    }

    /// Whether a keyboard writes into that text box now, and not into the game.
    fn writes(&mut self) -> bool {
        let over = self.over.as_ref().filter(|over| over.open || !over.docked).map(|over| over.open);
        let writes = self.play.as_mut().and_then(|play| play.pages().writes().map(|(_, _, begun)| begun));
        match over {
            Some(true) => writes.is_some(),
            _ => writes == Some(true),
        }
    }

    /// Closes the system's on-screen keyboard once no text box needs it.
    fn update_keyboard(&mut self) {
        self.update_text_box();
        if self.typing && !self.typing_pages && !self.menus.as_ref().is_some_and(Menus::types) {
            self.typing = false;
            self.shell.ask(Ask::Type(None));
        }
    }

    fn button(&mut self, device: i32, button: u32, down: bool) {
        if down {
            self.hold(true);
        }
        let rests = self.held.iter().all(|(_, bits)| bits & RIGHT_STICK * 0b1111 == 0);
        let at = self.held.iter().position(|(d, _)| *d == device).unwrap_or_else(|| {
            self.held.push((device, 0));
            self.held.len() - 1
        });
        if !down && self.held[at].1 & button == 0 {
            // The system let go of it before, or it was held before the app knew of it.
            return self.show_pad();
        }
        let other = self.controllers.other().is_some();
        self.record.log(&self.controllers.press(device, button, down));
        if other {
            self.name_buttons();
        }
        let bits = &mut self.held[at].1;
        *bits = if down { *bits | button } else { *bits & !button };
        // A push of the right stick counts once, until the stick was near the middle. Without frames only its release tells.
        let side = pads::right_side(button).filter(|_| down);
        let pushed = side.filter(|_| rests && (self.stick_rested || !self.running()));
        self.stick_rested &= side.is_none();
        if self.menus_open() {
            self.use_up_panel_buttons();
            return self.work_menus();
        }
        if self.play.is_none() {
            return;
        }
        let pad = self.pad();
        let (left, right) = self.panel_buttons_held();
        let step = self.panel_buttons.update(left, right);
        let both = [L2, R2].iter().all(|n| pad.down(*n));
        let own = |n: u32| self.desk.pad.action(&n.to_string()) == Some("companion");
        let fresh = pads::common(button);
        let own = !pad.down(SELECT) && (0..16).any(|n| fresh.down(n) && own(n));
        if down && own {
            self.hand_to_panels();
        } else if down && both && self.desk.pad.triggers_open_panels() && [L2, R2].iter().any(|n| fresh.down(*n)) {
            // L2 and R2 together open and close the pages over the game, or hand the controller to the column and back.
            if self.over_open() { self.close_over() } else { self.open_over() }
        }
        let shown = self.over.as_ref().is_none_or(Over::shows);
        let step = match (pushed, self.over_open()) {
            _ if !shown => step,
            // While the pages have the controller, the stick is theirs in every game.
            (Some("left"), true) => step - 1,
            (Some("right"), true) => step + 1,
            (Some(side), false) => step + self.play.as_ref().map_or(0, |play| play.stick_tab(side)),
            _ => step,
        };
        if step != 0 && !shown {
            // The button for the previous or the next page opens them too.
            self.open_over();
        } else if let (true, Some(panels), Some(play)) = (step != 0, &mut self.panels, &mut self.play) {
            panels.step(step as isize, play, self.begun.elapsed().as_secs_f64());
        }
        if self.over_open() {
            return self.work_over();
        }
        // While the game runs, `Play::frame` reads the console's buttons and the combinations with Select.
        let pressed = pads::common(button).buttons;
        if !down || pressed == 0 || pad.down(SELECT) && !self.paused {
            return;
        }
        let number = pressed.trailing_zeros();
        match self.desk.pad.action(&number.to_string()) {
            Some("pause") => self.pause(!self.paused),
            Some("menu") if number != SELECT || self.paused => self.open_menu(),
            // A button of the game ends the pause.
            Some("A" | "B" | "C" | "Start") if self.paused => self.pause(false),
            _ => {}
        }
    }

    /// Passes the controller to the menus and carries out what was chosen.
    fn work_menus(&mut self) {
        let (pad, now) = (self.pad(), self.now());
        if let Some(menus) = &mut self.menus {
            menus.pad(&pad, now, &mut self.desk);
        }
        self.busy = true;
        self.act();
    }

    fn touched(&mut self, finger: i32, touch: Touch, x: f32, y: f32) {
        let seconds = self.seconds();
        if self.menus_open() {
            let Some(menus) = &mut self.menus else { return };
            match touch {
                Touch::Down if self.finger.is_none() => {
                    self.finger = Some(finger);
                    menus.down(x, y, seconds, false, &mut self.desk);
                }
                _ if self.finger != Some(finger) => {}
                Touch::Down => {}
                Touch::Move => menus.moves(x, y, seconds),
                Touch::Up => {
                    self.finger = None;
                    menus.up(x, y, seconds, &mut self.desk);
                }
                Touch::Cancel => {
                    self.finger = None;
                    menus.cancel();
                }
            }
            self.busy = true;
            return self.act();
        }
        if touch == Touch::Down && self.play.is_some() {
            self.hold(false);
        }
        if !self.over_open() && self.touched_buttons(finger, touch, x, y) || self.touched_over(finger, touch, x, y) {
            return;
        }
        if self.paused {
            match touch {
                Touch::Down if self.pause_finger.is_none() => self.pause_finger = Some(finger),
                Touch::Up if self.pause_finger == Some(finger) => self.pause(false),
                Touch::Cancel if self.pause_finger == Some(finger) => self.pause_finger = None,
                _ => {}
            }
            return;
        }
        let (now, size) = (self.now(), self.sizes[Screen::Main as usize]);
        let (Some(play), Some(size)) = (&mut self.play, size) else { return };
        let Some((pixel, inside)) = play.pixel_at(x, y) else { return };
        if touch == Touch::Down && !inside {
            return;
        }
        let (at, spot) = ((x / size.per_mm, y / size.per_mm), play.spot(pixel.0, pixel.1));
        let event = match touch {
            Touch::Down => Finger::Down(at, spot),
            Touch::Move => Finger::Move(at, spot),
            Touch::Up => Finger::Up(at, spot),
            Touch::Cancel => Finger::Cancel,
        };
        self.fingers.event(finger, event, now, &mut |touch| play.touch(touch));
    }

    /// Handles `Event::Time`, which comes while no frames run: held buttons repeat, and flung lists scroll.
    fn tick(&mut self) {
        let clock = self.seconds();
        let since = std::mem::replace(&mut self.ticked, Instant::now()).elapsed().as_secs_f32().min(0.05);
        if !self.menus_open() {
            self.busy = false;
            if self.over_open() {
                self.work_over();
            }
            return;
        }
        self.work_menus();
        if let Some(menus) = &mut self.menus {
            self.busy = menus.tick(since, clock, &mut self.desk);
        }
        self.act();
    }

    /// Updates the facts for the menus and the lines over the game. Runs every frame, so it does little when nothing
    /// changed.
    fn sync(&mut self) {
        let paused = !self.running();
        let mut shown = Shown::default();
        if let Some(play) = &mut self.play {
            if let Some(notes) = &mut self.notes {
                for line in play.news() {
                    self.record.event(&line);
                    notes.say(line);
                }
            }
            shown = Shown { playing: true, saved: play.saved(), slot: play.slot(), paused };
            if self.menus.as_ref().is_some_and(|menus| menus.seen() == Seen::Menu) || shown != self.shown {
                self.desk.facts.play = facts::Play { paused, launched: self.launched, marks: self.record.marked(), ..play.moment_of_play() };
            }
            if let Some(notes) = &mut self.notes {
                notes.badge(if self.paused { "Paused".into() } else { play.badge() });
            }
        }
        if self.play.as_ref().is_some_and(|play| play.refused() != self.desk.facts.game.refused.len()) {
            self.read_game();
            self.refresh_pages();
        }
        if shown != self.shown {
            if shown.saved != self.shown.saved || shown.playing != self.shown.playing {
                self.desk.facts.states = self.play.as_ref().map(Play::states).unwrap_or_default();
            }
            self.shown = shown;
            self.refresh_menus();
            self.refresh_pages();
        }
        if let Some([title, text, yes, no]) = self.play.as_ref().and_then(Play::question).filter(|_| !self.menus_open()) {
            self.stop();
            self.ask(title, text, yes, no, ASK_OTHER_COPY);
        }
    }

    /// Runs after every event. Opens the list when no game is running or being opened.
    fn settle(&mut self) {
        self.show_bios_question();
        // Before the first scan is done, an empty list does not mean that there are no games.
        let known = self.scanned || !self.desk.facts.list.games.is_empty();
        if self.awake && self.play.is_none() && self.coming.is_none() && known && !self.menus_open() {
            self.open_list(false);
        }
        #[cfg(windows)]
        self.older_poll();
        self.update_keyboard();
        self.sync();
        if !self.running() {
            self.advance_pages(false);
            self.follow_status();
            self.show_buttons();
        }
        self.update_over();
        self.tick_notes();
    }

    /// Updates the pages, after a frame or while the game is paused.
    fn advance_pages(&mut self, frame: bool) {
        let now = self.seconds();
        let since = std::mem::replace(&mut self.pages_updated, Instant::now()).elapsed().as_secs_f32().min(0.05);
        self.gliding = false;
        let closed = self.over.as_ref().is_some_and(|over| !over.shows());
        let (false, Some(panels), Some(play)) = (closed, &mut self.panels, &mut self.play) else { return };
        if frame {
            panels.frame(play, &self.desk, now, since);
        } else {
            self.gliding = panels.idle_frame(play, &self.desk, now, since);
        }
    }

    /// While the game stands still: draws its picture again when the second screen began or ceased to show its status.
    fn follow_status(&mut self) {
        let drawn = self.panels.as_ref().map_or(0, Panels::status_drawn);
        let Some(play) = self.play.as_mut().filter(|_| self.awake) else { return };
        play.status_on_second(drawn);
        if play.status_moved() {
            play.redraw();
            self.beneath_changed();
        }
    }

    fn update_over(&mut self) {
        let now = self.seconds();
        if let (Some(over), Some(play)) = (&mut self.over, &mut self.play) {
            over.update(play, now);
        }
        // What can be pressed on the picture now: nothing is drawn over it.
        let (over, buttons) = (&mut self.over, &self.buttons);
        let mut targets = || {
            let mut targets = over.as_mut().map_or(Vec::new(), Over::targets);
            targets.extend(buttons.iter().flat_map(Buttons::targets));
            targets
        };
        if let (Some(beside), Some(play)) = (&mut self.beside, &mut self.play) {
            beside.update(play, now, targets());
        }
        self.own_sized.update(self.play.as_ref(), targets);
    }

    /// Shows or hides the on-screen menu button, by the time since the last touch.
    fn show_buttons(&mut self) {
        let now = self.seconds();
        self.buttons.iter_mut().for_each(|buttons| buttons.show(now));
    }

    /// Removes expired lines over the game. Returns when the next one expires, in milliseconds. A line's time begins only
    /// when the game is on the screen.
    fn tick_notes(&mut self) -> Option<u64> {
        let (now, seen) = (self.now(), self.awake && !self.fresh && self.play.is_some() && !self.menus_open());
        self.notes.as_mut().filter(|_| seen).and_then(|notes| notes.tick(now))
    }

    fn screen(&mut self, screen: Screen, size: Option<Size>) {
        self.sizes[screen as usize] = size;
        self.changed[screen as usize] = true;
        if screen == Screen::Second {
            return self.begin_pages();
        }
        self.uploaded_to = None;
        self.apply_room();
        let Some(size) = size else { return };
        self.lay_out_over();
        self.update_buttons();
        let view = screen_size(size);
        if self.laid_out.replace(size) == Some(size) {
            return;
        }
        let made = match &mut self.menus {
            Some(menus) => menus.resize(view, &self.desk),
            None => Menus::new(view, &self.desk).map(|menus| self.menus = Some(menus)),
        };
        made.expect("the styles are our own");
        match &mut self.notes {
            Some(notes) => notes.resize(view),
            None => self.notes = Some(Notes::new(view)),
        }
    }

    /// Prepares textures, shaders, glyphs and pages before a game's first frame, so that they do not delay it.
    fn make_ready(&mut self, canvas: &mut dyn Canvas) {
        self.fresh = false;
        self.sync();
        if let Some(play) = &self.play {
            let (width, height) = play.picture_size();
            canvas.prepare(width, height);
        }
        self.uploaded_to = None;
        if let Some(menus) = &mut self.menus {
            // Laid out once now, the menu opens without delay later. `close` also closes the list.
            if menus.seen() != Seen::Menu {
                menus.open_menu();
                menus.show(&self.desk);
                menus.close();
            }
            self.brush.ready(menus.drawn().1, canvas);
        }
        if let Some(notes) = &mut self.notes {
            notes.ready(canvas);
        }
        self.update_buttons();
        if let Some(buttons) = &mut self.buttons {
            buttons.ready(canvas);
        }
        let now = self.seconds();
        if let (Some(panels), Some(play)) = (&mut self.panels, &mut self.play) {
            panels.ready(play, &self.desk, now, canvas);
        }
        self.update_over();
        if let Some(screen) = self.play.as_ref().filter(|play| play.own_sizes().is_some()).and_then(Play::room) {
            self.own_sized.ready(screen, canvas);
        }
        if let Some(over) = &mut self.over {
            over.ready(canvas);
        }
        self.changed[0] = true;
    }

    /// The shapes of a screen's page, for drawing without a GPU, and whether the console's picture shows
    /// beneath them. None on the main screen while the game has it: then `layers` lie over it.
    pub fn shapes(&mut self, screen: Screen) -> Option<(&mdui::List, &mut mdui::Atlas, bool)> {
        if screen == Screen::Second {
            let play = self.play.as_mut();
            return self.panels.as_mut().map(|panels| panels.drawn(play)).map(|(list, atlas)| (list, atlas, false));
        }
        match self.menus.as_ref()?.seen() {
            Seen::Nothing => None,
            seen => self.menus.as_mut().map(|menus| menus.drawn()).map(|(list, atlas)| (list, atlas, seen == Seen::Menu)),
        }
    }

    /// The rows of Enhancements for the game being played, for the tables of the players' guides. None before there is a menu.
    pub fn enhancements(&self) -> Vec<mdmenus::Feature> {
        self.menus.as_ref().map_or(Vec::new(), |menus| menus.enhancements(&self.desk))
    }

    /// Draws what lies over the running game, the lowest layer first.
    pub fn layers(&mut self, draw: &mut dyn FnMut(&mdui::List, &mut mdui::Atlas)) {
        let open = self.over_open();
        if let Some((list, atlas)) = self.own_sized.drawn() {
            draw(list, atlas);
        }
        let notes = self.notes.as_mut().map(Notes::drawn);
        let buttons = self.buttons.as_mut().filter(|_| !open).map(Buttons::drawn);
        let over = self.over.as_mut().map(Over::drawn);
        let beside = self.beside.as_mut().filter(|_| !open).map(Beside::drawn);
        for (list, atlas) in if open { [over, notes, None, None] } else { [notes, over, beside, buttons] }.into_iter().flatten() {
            draw(list, atlas);
        }
    }

    /// The page over the game or beside it, and its area. None under the menus.
    pub fn page_over(&mut self) -> Option<(&mdui::List, &mut mdui::Atlas, Area)> {
        if self.menus_open() {
            return None;
        }
        if !self.over.as_ref().is_some_and(Over::shows) {
            return self.beside.as_mut()?.strip.drawn(self.play.as_mut()?);
        }
        let at = self.over.as_ref()?.page;
        let (list, atlas) = self.panels.as_mut()?.drawn(self.play.as_mut());
        Some((list, atlas, at))
    }

    fn draw_main(&mut self, canvas: &mut dyn Canvas) {
        canvas.look(self.look);
        if self.fresh {
            self.make_ready(canvas);
        }
        let now = self.seconds();
        let room = self.room();
        let App { play, menus, brush, notes, uploaded_to, desk, over, beside, own_sized, panels, buttons, .. } = self;
        if *uploaded_to != Some(canvas.context()) {
            *uploaded_to = None;
        }
        let mut game = |canvas: &mut dyn Canvas| {
            canvas.clear();
            let Some(play) = play.as_mut().filter(|play| play.has_picture()) else { return };
            let new = play.picture_changed() || uploaded_to.is_none();
            let (picture, area) = play.picture(room.unwrap_or(canvas.size()));
            if new {
                canvas.picture(&picture);
                *uploaded_to = Some(canvas.context());
            }
            canvas.show(area);
            own_sized.draw(canvas);
        };
        match menus.as_mut().map(|menus| (menus.seen(), menus)) {
            Some((seen, menus)) if seen != Seen::Nothing => {
                if menus.stale() {
                    menus.show(desk);
                }
                if seen == Seen::List { brush.page(menus.drawn(), canvas) } else { brush.over_still(menus.drawn(), canvas, game) }
            }
            _ => {
                brush.forget();
                game(canvas);
                let open = over.as_ref().is_some_and(|over| over.open);
                let mut notes = notes.as_mut().filter(|_| play.is_some());
                if !open {
                    // The log lies under the on-screen controls.
                    notes.take().into_iter().for_each(|notes| notes.draw(canvas));
                }
                if let Some(over) = over {
                    over.draw(canvas);
                    if let Some(panels) = panels.as_mut().filter(|_| over.shows()) {
                        panels.draw(play.as_mut(), desk, now, canvas);
                    }
                }
                if !open {
                    beside.iter_mut().for_each(|beside| beside.draw(play.as_mut(), canvas));
                    buttons.iter_mut().for_each(|buttons| buttons.draw(canvas));
                }
                if let Some(notes) = notes {
                    notes.draw(canvas);
                }
            }
        }
    }
}

impl Program for App {
    fn next(&mut self) -> Next {
        if !self.awake {
            return Next::Event;
        }
        #[cfg(windows)]
        if self.windows.busy() {
            return Next::After(Duration::from_millis(100));
        }
        if let Some(play) = self.play.as_ref().filter(|_| self.running()) {
            return Next::Frames(play.rate());
        }
        let mut wait: Option<Duration> = None;
        let mut sooner = |other: Duration| wait = Some(wait.map_or(other, |wait| wait.min(other)));
        if self.fresh && self.sizes[Screen::Main as usize].is_some() {
            sooner(Duration::ZERO);
        }
        if self.menus_open() {
            if self.busy {
                sooner(GLIDE);
            }
            if self.finger.is_some() || self.held.iter().any(|(_, bits)| *bits != 0) {
                sooner(HOLD);
            }
        }
        if self.gliding {
            sooner(GLIDE);
        }
        if self.over_open() && self.held.iter().any(|(_, bits)| *bits != 0) {
            sooner(HOLD);
        }
        if self.play.as_ref().is_some_and(Play::writing) {
            sooner(LOOK);
        }
        if let Some(until) = self.buttons.as_ref().filter(|_| self.paused).and_then(Buttons::until) {
            sooner(Duration::from_secs_f64((until - self.seconds()).max(0.001)));
        }
        if let Some(until) = self.tick_notes() {
            sooner(Duration::from_millis(until.saturating_sub(self.now()).max(1)));
        }
        wait.map_or(Next::Event, Next::After)
    }

    fn event(&mut self, event: Event) {
        #[cfg(windows)]
        if self.windows.busy() && !matches!(event, Event::Screen { .. } | Event::LetGo(_) | Event::Controller { .. } | Event::Woken) {
            self.settle();
            return;
        }
        match event {
            Event::Button { pad, button, down } => self.button(pad, button, down),
            Event::LetGo(pad) => self.let_go(pad),
            // The host reports any device that is gone, a keyboard or a mouse too.
            Event::Controller { pad, name: None } if !self.controllers.knows(pad) => {}
            Event::Controller { pad, name } => {
                let line = name.as_ref().map_or("a controller is gone".into(), |name| format!("controller: {name}"));
                self.record.event(&line);
                self.controllers.name(pad, name);
                self.hold(self.controllers.is_there());
            }
            Event::Key { name, text, down, alone, again } => self.key(name, text, [down, alone, again]),
            Event::Typed { text, done } => {
                self.typing &= !done;
                if self.typing_pages {
                    self.typing_pages = !done;
                    self.play.iter_mut().for_each(|play| play.pages().set_text(&text));
                    self.refresh_pages();
                } else if let Some(menus) = &mut self.menus {
                    menus.typed(&text, done);
                }
                self.busy = true;
            }
            Event::Touch { screen: Screen::Main, finger, touch, x, y } => self.touched(finger, touch, x, y),
            Event::Touch { finger, touch, x, y, .. } => {
                let seconds = self.seconds();
                if let (Some(panels), Some(play)) = (&mut self.panels, &mut self.play) {
                    panels.touch(finger, touch, [x, y], seconds, play, &mut self.desk);
                }
                self.act();
                // A choice made on a page while the menu is open.
                if touch == Touch::Up && self.menus_open() {
                    self.read_game();
                }
            }
            Event::Back if self.over_open() => {
                let now = self.seconds();
                if let (Some(panels), Some(play)) = (&mut self.panels, &mut self.play) {
                    if panels.press(Nav::Back, now, play, &mut self.desk) {
                        self.close_over();
                    }
                }
            }
            Event::Back if self.menus_open() => {
                if let Some(menus) = &mut self.menus {
                    menus.back(&mut self.desk);
                }
                self.busy = true;
                self.act();
            }
            // Interrupted: the headphones were unplugged, or another app took over the sound.
            Event::Back | Event::Interrupted => self.open_menu(),
            Event::Screen { screen, size } => self.screen(screen, size),
            Event::Named(name) => {
                self.coming_launched = false;
                let ticket = self.new_ticket();
                self.roms.open_file(ticket, Wanted::Name(name));
            }
            Event::Opened { name, file: Some(file) } => {
                self.coming_launched = true;
                let ticket = self.new_ticket();
                self.roms.open_file(ticket, Wanted::File { name, file });
            }
            Event::Opened { name, file: None } => self.say(format!("{name} could not be opened.")),
            Event::Picked { tag, place } => self.picked(tag, place),
            Event::Woken => {
                self.take_news();
                self.take_update_news();
            }
            Event::Time => self.tick(),
            // Files may have come meanwhile. After a game the list that opens looks for them.
            Event::Front if self.play.is_none() && self.coming.is_none() => self.roms.scan(None),
            Event::Front => {}
        }
        self.settle();
    }

    fn frame(&mut self, step: &Step, sound: &mut Vec<[i16; 2]>) {
        // The host may run several frames at once, and one of them may have opened the menu.
        if !self.running() {
            return;
        }
        let now = self.now();
        let begun = Instant::now();
        self.stick_rested |= pads::right_sticks_rest(step.pads);
        let Some(play) = &mut self.play else { return };
        self.fingers.time(now, &mut |touch| play.touch(touch));
        // While the pages are open over the game, the controller is for them.
        let pads = if self.over.as_ref().is_some_and(|over| over.open) { &[] } else { step.pads };
        let screen = Held { console: self.buttons.as_ref().map_or(0, Buttons::held), ..Held::default() };
        let more = self.keys.read(mdmenus::Program::maps(&self.desk).0).and(screen);
        play.status_on_second(self.panels.as_ref().map_or(0, Panels::status_drawn));
        let asked = play.frame(pads, more, step.seen, now, sound);
        if let Some((from, disc)) = self.first_frame.take() {
            let kind = if disc { "disc" } else { "cartridge" };
            log(&format!("{kind}: first frame {} ms after opening began", from.elapsed().as_millis()));
        }
        self.report.rate.frame(begun, play.picture_changed());
        match asked {
            Some(System::Menu) => self.open_menu(),
            Some(System::SlotBack) => play.change_slot(-1, &mut self.desk.settings),
            Some(System::SlotOn) => play.change_slot(1, &mut self.desk.settings),
            Some(System::Mark) => self.mark(),
            _ => {}
        }
        self.report.frames += 1;
        if let Some(second) = self.report.rate.second() {
            self.count_second(&second);
        }
        self.tell_info();
        if self.report.frames % COUNT_EVERY == 0 {
            self.count_time(true);
            self.keep_settings();
        }
        self.sync();
        self.advance_pages(true);
        self.update_over();
        self.follow_picture();
        if self.over_open() {
            self.work_over();
        }
        self.tick_notes();
    }

    fn changed(&mut self, screen: Screen) -> bool {
        if self.changed[screen as usize] {
            return true;
        }
        if screen == Screen::Second {
            return self.over.is_none() && self.panels.as_ref().is_some_and(Panels::stale);
        }
        let over = self.own_sized.stale() || self.buttons.as_ref().is_some_and(Buttons::stale) || self.beside.as_ref().is_some_and(Beside::stale);
        let over = over || self.over.as_ref().is_some_and(|over| over.stale() || over.shows() && self.panels.as_ref().is_some_and(Panels::stale));
        match self.menus.as_ref().map(|menus| (menus.seen(), menus.stale())) {
            Some((Seen::Nothing, _)) | None => {
                self.play.as_ref().is_some_and(|play| play.has_picture() && play.picture_changed())
                    || self.play.is_some() && (over || self.notes.as_ref().is_some_and(Notes::stale))
            }
            Some((_, stale)) => stale,
        }
    }

    fn draw(&mut self, screen: Screen, canvas: &mut dyn Canvas) {
        self.changed[screen as usize] = false;
        if screen == Screen::Main {
            return self.draw_main(canvas);
        }
        let now = self.seconds();
        if let Some(panels) = &mut self.panels {
            panels.draw(self.play.as_mut(), &self.desk, now, canvas);
        }
    }

    fn sleep(&mut self) {
        self.awake = false;
        #[cfg(windows)]
        if self.windows.busy() { self.older_join(); }
        self.held.clear();
        self.release_all();
        self.finger = None;
        if let Some(menus) = &mut self.menus {
            menus.cancel();
        }
        if !self.leave() {
            log("not everything was written before the app went to the back");
        }
        // Other devices get the saves from there. An update would end the app in the middle of it; but a game that another
        // app started meanwhile has saves of its own to bring there.
        if self.play.is_some() || !self.update.installing() {
            self.sync_folder();
        }
    }

    fn wake(&mut self) {
        self.awake = true;
        self.sync_folder();
        if self.play.is_none() {
            // Files may have come while the app was away.
            self.roms.scan(None);
        }
        self.update_goes_on();
        self.settle();
    }
}

impl Drop for App {
    fn drop(&mut self) {
        self.leave();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::games::FACTS;
    use crate::play::tests::{cartridge, cartridge_that_saves, give_page, give_stick};
    use crate::roms::tests::{image, zip, SHEET};
    use mdhost::pad;
    use mdprogram::keys::{Keymap, Places};
    use mdprogram::rom;
    use mdprogram::settings::LayoutKeys;
    use std::path::{Path, PathBuf};
    use std::sync::Mutex;

    struct Host;

    impl Shell for Host {
        fn ask(&self, _: Ask) {}
        fn wake(&self) {}
        fn give_way(&self) {}
    }

    const STOPPED: &str = "The app closed by itself last time. Error code: 0/A/CRASH";

    /// A device on which a fault ended the app last time.
    struct AfterFault;

    impl Shell for AfterFault {
        fn ask(&self, _: Ask) {}
        fn wake(&self) {}
        fn give_way(&self) {}
        fn stopped(&self, _: &str) -> Option<String> {
            Some(STOPPED.into())
        }
    }

    /// The program with both screens, and its folder.
    fn app(name: &str) -> (App, PathBuf) {
        app_on(name, Arc::new(Host))
    }

    fn app_on(name: &str, shell: Arc<dyn Shell>) -> (App, PathBuf) {
        let data = std::env::temp_dir().join(format!("mdcompanion-{name}-{}", std::process::id()));
        let (model, system) = ("Test".into(), "Test".into());
        let about = About { data: data.clone(), files: None, model, system, version: "0".into(), two_screens: true, roms: Vec::new(), handheld: false, pickers: true };
        let mut app = App::new(about, shell);
        for screen in [Screen::Main, Screen::Second] {
            app.event(Event::Screen { screen, size: Some(Size { width: 1280, height: 960, per_mm: 14.0 }) });
        }
        (app, data)
    }

    fn found(rom: Vec<u8>) -> Found {
        Found { copy: rom::classify(&FACTS, &rom).unwrap(), rom: Arc::new(rom), disc: None }
    }

    /// A cartridge whose save is no save.
    fn damaged(data: &Path) -> Found {
        let found = found(cartridge_that_saves());
        let folder = data.join("saves/save").join(&found.copy.id);
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join("battery.bin"), [1; 100]).unwrap();
        found
    }

    fn seen(app: &App) -> Seen {
        app.menus.as_ref().unwrap().seen()
    }

    /// A device with folders. It keeps what it is asked, and with each access given up the settings on the disk.
    struct Folders {
        settings: PathBuf,
        picks: Mutex<Vec<Ask>>,
        forgotten: Mutex<Vec<(String, String)>>,
    }

    impl Shell for Folders {
        fn ask(&self, ask: Ask) {
            match ask {
                Ask::Forget { folder } => {
                    // The store keeps the file as two copies, which are not text at both ends.
                    let copies = ["json.kept1", "json.kept2"].map(|end| std::fs::read(self.settings.with_extension(end)).unwrap_or_default());
                    self.forgotten.lock().unwrap().push((folder, String::from_utf8_lossy(&copies.concat()).into_owned()));
                }
                Ask::PickFolder { .. } => self.picks.lock().unwrap().push(ask),
                _ => {}
            }
        }
        fn wake(&self) {}
        fn give_way(&self) {}
        fn list(&self, place: &str) -> std::io::Result<Vec<mdhost::Entry>> {
            crate::tree::folder::list(place)
        }
        fn open(&self, place: &str, how: mdhost::How) -> std::io::Result<std::fs::File> {
            crate::tree::folder::open(place, how)
        }
    }

    impl Folders {
        fn forgotten(&self) -> Vec<String> {
            self.forgotten.lock().unwrap().iter().map(|(folder, _)| folder.clone()).collect()
        }
    }

    fn app_with_folders(name: &str) -> (App, PathBuf, Arc<Folders>) {
        let settings = std::env::temp_dir().join(format!("mdcompanion-{name}-{}", std::process::id())).join("own/settings.json");
        let shell = Arc::new(Folders { settings, picks: Mutex::default(), forgotten: Mutex::default() });
        let (app, data) = app_on(name, shell.clone());
        (app, data, shell)
    }

    fn bios(region: u8) -> Vec<u8> {
        crate::roms::tests::bios(region)
    }

    /// A folder with a made-up BIOS of each of these regions.
    fn bios_folder(data: &Path, name: &str, regions: &[u8]) -> String {
        let folder = data.join(name);
        std::fs::create_dir_all(&folder).unwrap();
        for region in regions {
            std::fs::write(folder.join(format!("{region}.bin")), bios(*region)).unwrap();
        }
        folder.to_string_lossy().into_owned()
    }

    fn wait_for(app: &mut App, what: &str, there: impl Fn(&mut App) -> bool) {
        let begun = Instant::now();
        while !there(app) {
            assert!(begun.elapsed() < Duration::from_secs(30), "no {what}");
            std::thread::sleep(Duration::from_millis(5));
            app.event(Event::Woken);
        }
    }

    /// The text of the question about the BIOS, or nothing.
    fn bios_question(app: &mut App) -> String {
        let asking = app.menus.as_mut().unwrap().asking();
        asking.filter(|(number, _)| *number == ASK_BIOS).map_or(String::new(), |(_, text)| text.clone())
    }

    fn pick_bios(app: &mut App, shell: &Folders, place: Option<&str>) {
        app.carry_out(Chosen::Answer(ASK_BIOS, true));
        assert_eq!(shell.picks.lock().unwrap().pop(), Some(Ask::PickFolder { tag: PICK_BIOS, write: false }));
        app.event(Event::Picked { tag: PICK_BIOS, place: place.map(String::from) });
    }

    fn open_zipped_disc(app: &mut App, data: &Path) {
        std::fs::write(data.join("disc.zip"), zip(&[("game.cue", SHEET.as_bytes()), ("game.iso", &image())])).unwrap();
        let file = std::fs::File::open(data.join("disc.zip")).ok();
        app.event(Event::Opened { name: "disc.zip".into(), file });
        wait_for(app, "question", |app| bios_question(app).ends_with("No matching BIOS found."));
    }

    /// A game with three pages that runs on a device with one screen.
    fn app_with_pages(name: &str) -> App {
        use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};

        struct Three;
        impl shared::pages::Follows for Three {}
        impl Game for Three {
            type Ask = ();
            const STYLE: Style = Style { sheets: &[], letters: [4.5, 4.5], look: &[] };
            fn after_frame(&mut self, _: &Console, _: &mut Kept) {}
            fn entries(&self) -> Vec<Entry> {
                ["one", "two", "three"].map(|id| Entry::new(id, id)).into()
            }
            fn page<'a>(&'a self, _: &str, _: Room<'a>, _: &mut mdpages::ui::Page<'a, Act<()>>) {}
            fn ask(&mut self, _: (), _: &mut Kept) -> Option<&'static str> {
                None
            }
        }

        let (mut app, _) = app(name);
        app.event(Event::Screen { screen: Screen::Second, size: None });
        app.desk.facts.device.starting.second_display = false;
        app.start(found(cartridge()), Begin::Usual);
        (app.awake, app.fresh) = (true, false);
        give_page(app.play.as_mut().unwrap(), Three);
        app.read_game();
        app.begin_pages();
        assert!(app.running() && app.over.is_some());
        app
    }

    fn buttons(app: &mut App, all: &[(u32, bool)]) {
        for &(button, down) in all {
            app.event(Event::Button { pad: 1, button, down });
        }
    }

    /// Clicks the right stick, and tells whether the pages are open then.
    fn click(app: &mut App) -> bool {
        buttons(app, &[(pad::R3, true), (pad::R3, false)]);
        app.over_open()
    }

    /// Pushes the right stick and lets it go, and tells which page is shown then.
    fn push(app: &mut App, way: u32) -> &'static str {
        buttons(app, &[(RIGHT_STICK * way, true), (RIGHT_STICK * way, false)]);
        app.play.as_mut().unwrap().pages().nav().shown()
    }

    /// Runs a frame with the right stick this far to the right, and tells which buttons the game gets.
    fn frame(app: &mut App, x: f32) -> u32 {
        let pads = [mdhost::Pad { sticks: [0.0, 0.0, x, 0.0], ..Default::default() }];
        app.frame(&Step { pads: &pads, seen: false }, &mut Vec::new());
        app.play.as_ref().unwrap().received()
    }

    /// The layout of a game that has L2 and R2 as buttons of its own.
    fn triggers_in_play(app: &mut App) {
        let game = [("X", "6"), ("Z", "7"), ("panelPrev", ""), ("panelNext", "")];
        let game: Places = game.map(|(action, code)| (action.to_string(), vec![code.to_string()])).into();
        app.desk.pad = Keymap::pad_on(app.desk.facts.device.starting, &game);
    }

    #[test]
    fn a_push_of_the_right_stick_is_one_tab_while_the_pages_are_open() {
        let mut app = app_with_pages("stick-tabs");
        assert_eq!(push(&mut app, pad::LEFT), "one");
        assert!(!app.over_open() && click(&mut app) && !app.running());
        assert_eq!([pad::LEFT, pad::LEFT, pad::RIGHT, pad::RIGHT].map(|way| push(&mut app, way)), ["three", "two", "three", "one"]);
        // Round the edge and back, without the middle in between.
        buttons(&mut app, &[(RIGHT_STICK * pad::UP, true), (RIGHT_STICK * pad::LEFT, true), (RIGHT_STICK * pad::LEFT, false)]);
        buttons(&mut app, &[(RIGHT_STICK * pad::UP, false)]);
        assert_eq!(push(&mut app, pad::LEFT), "three");
        assert!(!click(&mut app));

        // While the game goes on behind them, the stick has to be near its middle first.
        app.desk.settings.set("overPause", "run", &Default::default());
        assert!(click(&mut app) && app.running());
        frame(&mut app, 0.0);
        assert_eq!([push(&mut app, pad::LEFT), push(&mut app, pad::LEFT)], ["two"; 2]);
        frame(&mut app, 0.4);
        assert_eq!(push(&mut app, pad::LEFT), "two");
        frame(&mut app, 0.0);
        assert_eq!(push(&mut app, pad::LEFT), "one");
    }

    #[test]
    fn a_click_gives_the_controller_to_the_column_and_back() {
        let mut app = app_with_pages("column");
        let keys = LayoutKeys::of(&app.play.as_ref().unwrap().id, app.desk.facts.device.shape);
        app.desk.settings.set_raw(&keys.layout, Some("beside"));
        app.desk.settings.set("overPause", "run", &Default::default());
        app.layout_changed();
        triggers_in_play(&mut app);
        give_stick(app.play.as_mut().unwrap(), &[("left", "X")]);
        assert!(app.docked());
        assert_eq!(push(&mut app, pad::LEFT), "one", "the stick is the game's");
        assert!(click(&mut app) && app.docked());
        frame(&mut app, 0.0);
        assert_eq!(push(&mut app, pad::LEFT), "three");
        assert!(!click(&mut app) && app.docked());
        assert_eq!([-1.0, 0.0, -1.0].map(|x| frame(&mut app, x)), [0, 0, 1 << 10]);
        // A hidden column comes back with it.
        app.turn_panels();
        assert!(!app.docked() && click(&mut app) && app.docked());
    }

    #[test]
    fn the_triggers_open_the_pages_only_when_the_player_means_it() {
        let mut app = app_with_pages("triggers");
        let both = [(pad::L2, true), (pad::R2, true), (pad::L2, false), (pad::R2, false)];
        triggers_in_play(&mut app);
        buttons(&mut app, &both);
        assert!(!app.over_open(), "both are buttons of the game");
        app.read_buttons();
        buttons(&mut app, &both);
        assert!(app.over_open());

        // Held as the pages close.
        buttons(&mut app, &[(pad::L2, true), (pad::B, true), (pad::B, false)]);
        assert!(!app.over_open());
        buttons(&mut app, &[(pad::L2, false)]);
        assert!(!app.over_open(), "a release opens them again");
        // Let go by the system, and then another controller while this one is held.
        for (gone, opens) in [(None, false), (Some(2), true)] {
            buttons(&mut app, &[(pad::L2, true)]);
            app.event(Event::LetGo(gone));
            buttons(&mut app, &[(pad::L2, false)]);
            assert_eq!(app.over_open(), opens);
        }
    }

    #[test]
    fn losing_focus_ends_a_drag_and_releases_the_on_screen_pad() {
        let mut app = app_with_pages("focus-drag");
        app.desk.settings.set("touch", "on", &Default::default());
        app.update_buttons();
        let buttons = app.buttons.as_mut().unwrap();
        let [x, y, w, h] = buttons.targets().last().unwrap();
        assert!(buttons.touch(2, Touch::Down, x + w / 2.0, y + h / 2.0, 0.0).is_some());
        assert_ne!(buttons.held(), 0);

        // Accept the picture drag without needing a particular game's disc.
        let play = app.play.as_ref().unwrap();
        let down = Finger::Down((0.0, 0.0), play.spot(0, 0));
        let moved = Finger::Move((4.0, 0.0), play.spot(12, 0));
        let up = Finger::Up((4.0, 0.0), play.spot(12, 0));
        let sent = |app: &mut App, event| {
            let mut seen = false;
            app.fingers.event(1, event, 0, &mut |_| {
                seen = true;
                true
            });
            seen
        };
        assert!(!sent(&mut app, down));
        assert!(sent(&mut app, moved));
        app.event(Event::LetGo(Some(2)));
        assert_ne!(app.buttons.as_ref().unwrap().held(), 0);
        assert!(sent(&mut app, moved));
        app.event(Event::LetGo(None));
        assert_eq!(app.buttons.as_ref().unwrap().held(), 0);
        assert!(!sent(&mut app, moved));
        assert!(!sent(&mut app, up));
        assert!(!sent(&mut app, down));
        assert!(sent(&mut app, moved));
    }

    #[test]
    fn a_new_layout_of_open_pages_gives_the_game_nothing_that_is_held() {
        let mut app = app_with_pages("held-layout");
        app.desk.settings.set("overPause", "run", &Default::default());
        app.desk.settings.set_raw(mdprogram::keys::KEPT_PAD, Some(r#"{"save":["2"]}"#));
        app.settings_changed();
        let play = app.play.as_ref().unwrap();
        let slot = format!("save/{}/state{}.bin", play.id, play.slot());
        let saved = |app: &mut App, held: u32| {
            app.frame(&Step { pads: &[mdhost::Pad { held, ..Default::default() }], seen: false }, &mut Vec::new());
            assert!(app.keeper.flush(PATIENCE));
            app.keeper.get(&slot, None).unwrap().map(|kept| kept.number)
        };
        assert!(click(&mut app) && app.running());
        assert_eq!([0, pad::X].map(|held| saved(&mut app, held)), [None; 2]);
        app.event(Event::Screen { screen: Screen::Main, size: Some(Size { width: 960, height: 1280, per_mm: 14.0 }) });
        assert!(!app.over_open() && app.running());
        assert_eq!([pad::X, pad::X, 0].map(|held| saved(&mut app, held)), [None; 3]);
        let first = saved(&mut app, pad::X);
        assert!(first.is_some() && saved(&mut app, pad::X) == first);
    }

    #[test]
    fn a_folder_for_one_console_never_costs_the_player_the_bios_of_another() {
        let (mut app, data, shell) = app_with_folders("bios-regions");
        for (name, region) in [("us", b'U'), ("eu", b'E')] {
            let mut disc = image();
            (disc[0x150], disc[0x1f0]) = (region, region);
            std::fs::write(data.join(format!("roms/{name}.iso")), disc).unwrap();
            std::fs::write(data.join(format!("roms/{name} (1993).cue")), SHEET.replace("game", name)).unwrap();
        }
        let [us, japan, europe] = [("a", b"U"), ("b", b"J"), ("c", b"E")].map(|(name, regions)| bios_folder(&data, name, regions));
        app.event(Event::Picked { tag: PICK_BIOS_ADD, place: Some(us.clone()) });
        wait_for(&mut app, "BIOS", |app| app.desk.facts.folder.bios_notice.as_slice() == [("Found the US BIOS.".to_string(), true)]);
        assert_eq!(app.desk.facts.folder.bios.as_deref(), Some("a · Choose again"));

        app.event(Event::Front);
        wait_for(&mut app, "list", |app| app.desk.facts.list.games.len() == 2);
        let game = app.desk.facts.list.games.iter().find(|game| game.title == "eu").unwrap().id.clone();
        app.carry_out(Chosen::Play(game, 0));
        wait_for(&mut app, "question", |app| bios_question(app).contains("needs the European BIOS"));
        assert_eq!(app.desk.facts.list.line, "");

        pick_bios(&mut app, &shell, Some(&japan));
        wait_for(&mut app, "answer", |app| bios_question(app).ends_with("Found the Japanese BIOS instead. Previous folder kept."));
        assert_eq!(app.bios_folders(), [(Console::Overseas, us.clone())]);
        assert_eq!(shell.forgotten(), [japan.clone()]);

        pick_bios(&mut app, &shell, Some(&europe));
        wait_for(&mut app, "game", |app| app.play.is_some());
        assert!(*app.current.as_ref().unwrap().rom == bios(b'E'));
        assert_eq!(app.bios_folders(), [(Console::Overseas, us), (Console::Europe, europe)]);
        assert_eq!(app.desk.facts.folder.bios.as_deref(), Some("a, c · Choose again"));

        app.event(Event::Named("us (1993).cue".into()));
        wait_for(&mut app, "US game", |app| app.current.as_ref().is_some_and(|found| found.copy.version == "US"));
        assert!(*app.current.as_ref().unwrap().rom == bios(b'U'));
        assert_eq!(shell.forgotten(), [japan]);
    }

    #[test]
    fn a_disc_from_another_app_goes_on_after_the_choice() {
        let (mut app, data, shell) = app_with_folders("bios-opened");
        let both = bios_folder(&data, "both", b"UJ");
        open_zipped_disc(&mut app, &data);
        pick_bios(&mut app, &shell, None);
        assert!(bios_question(&mut app).ends_with("No folder selected."));
        pick_bios(&mut app, &shell, Some(&both));
        wait_for(&mut app, "game", |app| app.play.is_some());
        assert!(app.launched && *app.current.as_ref().unwrap().rom == bios(b'U'));
        assert_eq!(app.bios_folders(), [(Console::Overseas, both.clone()), (Console::Japan, both)]);

        // It is no ROM folder, and no export takes it along.
        assert!(app.desk.settings.raw(ROM_FOLDER).is_none() && app.desk.facts.folder.files.is_empty());
        let mut exported = Settings::default();
        exported.take_in(app.desk.settings.all());
        assert!(BIOS_FOLDERS.iter().all(|(_, key)| exported.raw(key).is_none()));
    }

    #[test]
    fn a_disc_from_another_app_that_does_not_start_leaves_change_game_to_the_running_game() {
        let (mut app, data, shell) = app_with_folders("bios-running");
        let us = bios_folder(&data, "us", b"U");
        app.start(found(cartridge()), Begin::Usual);
        // Over a game the question is in the game's menu, which nothing else opens here.
        let open_disc = |app: &mut App| {
            std::fs::write(data.join("disc.zip"), zip(&[("game.cue", SHEET.as_bytes()), ("game.iso", &image())])).unwrap();
            app.event(Event::Opened { name: "disc.zip".into(), file: std::fs::File::open(data.join("disc.zip")).ok() });
            wait_for(app, "question", |app| seen(app) == Seen::Menu);
        };
        open_disc(&mut app);
        // Back is Cancel.
        app.event(Event::Back);
        assert!(seen(&app) == Seen::Nothing && app.play.is_some() && !app.launched);
        // The menu shows Change game unless these facts say that another app started the game.
        app.event(Event::Back);
        assert!(seen(&app) == Seen::Menu && !app.desk.facts.play.launched);
        app.event(Event::Back);
        assert!(seen(&app) == Seen::Nothing);

        open_disc(&mut app);
        pick_bios(&mut app, &shell, Some(&us));
        wait_for(&mut app, "disc", |app| app.current.as_ref().is_some_and(|found| found.disc.is_some()));
        app.event(Event::Back);
        assert!(seen(&app) == Seen::Menu && app.desk.facts.play.launched);
    }

    #[test]
    fn a_question_over_a_game_closes_only_when_its_disc_waits_no_more() {
        let (mut app, data, shell) = app_with_folders("bios-stale");
        let us = bios_folder(&data, "us", b"U");
        std::fs::write(data.join("disc.zip"), zip(&[("game.cue", SHEET.as_bytes()), ("game.iso", &image())])).unwrap();
        std::fs::write(data.join("broken.md"), "no game").unwrap();
        let open = |app: &mut App, name: &str| app.event(Event::Opened { name: name.into(), file: std::fs::File::open(data.join(name)).ok() });
        let open_disc = |app: &mut App| {
            open(app, "disc.zip");
            wait_for(app, "question", |app| seen(app) == Seen::Menu);
        };
        app.start(found(cartridge()), Begin::Usual);
        app.pause(true);
        open_disc(&mut app);
        open(&mut app, "broken.md");
        wait_for(&mut app, "refusal", |app| app.coming.is_none());
        assert!(app.record.text(&[], "").contains("broken.md: not a Mega Drive ROM"));
        assert!(seen(&app) == Seen::Nothing && app.paused);
        assert!(app.play.is_some() && app.current.as_ref().unwrap().disc.is_none());
        app.event(Event::Back);
        assert!(seen(&app) == Seen::Menu && !app.desk.facts.play.launched);
        app.event(Event::Back);
        assert!(seen(&app) == Seen::Nothing);

        // Another question in its place stays.
        open_disc(&mut app);
        app.ask("", "", "", "", ASK_INCOMPLETE);
        open(&mut app, "broken.md");
        wait_for(&mut app, "refusal", |app| app.coming.is_none());
        assert!(seen(&app) == Seen::Menu);
        app.event(Event::Back);
        assert!(seen(&app) == Seen::Nothing);

        // A file that was not even handed over leaves the disc waiting.
        open_disc(&mut app);
        app.event(Event::Opened { name: "gone.md".into(), file: None });
        assert!(seen(&app) == Seen::Menu);
        pick_bios(&mut app, &shell, Some(&us));
        wait_for(&mut app, "disc", |app| app.current.as_ref().is_some_and(|found| found.disc.is_some()));
    }

    #[test]
    fn a_cancelled_disc_does_not_start_when_the_answer_comes_late() {
        let (mut app, data, shell) = app_with_folders("bios-late");
        let us = bios_folder(&data, "us", b"U");
        open_zipped_disc(&mut app, &data);
        pick_bios(&mut app, &shell, Some(&us));
        assert_eq!(bios_question(&mut app), crate::bios::CHECKING);
        app.event(Event::Back);
        assert_eq!((bios_question(&mut app).as_str(), app.desk.facts.list.line.as_str()), ("", ""));
        wait_for(&mut app, "answer", |_| shell.forgotten() == [us.clone()]);
        assert!(app.play.is_none() && app.coming.is_none() && app.bios_folders().is_empty());
    }

    #[test]
    fn a_disc_without_its_bios_leaves_the_question_of_an_import_open() {
        let (mut app, data, _shell) = app_with_folders("bios-import");
        let (key, backup) = ("save/dune/state0.bin", data.join("backup.json"));
        let place = backup.to_string_lossy().into_owned();
        std::fs::write(&backup, "").unwrap();
        app.keeper.store().set(key, &[1; 64]).unwrap();
        app.export(place.clone());
        wait_for(&mut app, "backup", |app| !app.desk.facts.carry.working);
        app.keeper.store().set(key, &[2; 64]).unwrap();
        app.event(Event::Picked { tag: PICK_IMPORT, place: Some(place) });
        let asked = |app: &mut App| app.menus.as_mut().unwrap().asking().is_some_and(|(number, _)| number == ASK_NO_IMPORT);
        wait_for(&mut app, "question", asked);

        std::fs::write(data.join("disc.zip"), zip(&[("game.cue", SHEET.as_bytes()), ("game.iso", &image())])).unwrap();
        app.event(Event::Opened { name: "disc.zip".into(), file: std::fs::File::open(data.join("disc.zip")).ok() });
        wait_for(&mut app, "refusal", |app| app.desk.facts.list.line.ends_with("Wait for the import to finish before playing."));
        assert!(asked(&mut app) && app.saves.importing);
        app.carry_out(Chosen::Answer(ASK_NEWER, true));
        wait_for(&mut app, "import", |app| !app.saves.importing);
        assert_eq!(app.keeper.get(key, None).unwrap().unwrap().bytes, [1; 64]);
    }

    /// The system ended the app behind the folder picker, so this one never asked.
    #[test]
    fn a_folder_for_a_forgotten_disc_changes_nothing() {
        let (mut app, data, shell) = app_with_folders("bios-ended");
        let both = bios_folder(&data, "both", b"EU");
        app.desk.settings.set_raw(BIOS_FOLDERS[0].1, Some("us"));
        app.event(Event::Picked { tag: PICK_BIOS, place: Some(both.clone()) });
        assert_eq!(app.bios_folders(), [(Console::Overseas, "us".to_string())]);
        assert_eq!(shell.forgotten(), [both]);
        assert_eq!(app.desk.facts.list.line, "Start the disc again to choose its BIOS folder.");
    }

    /// Another app started the disc, and it was found before the system gave the app a screen.
    #[test]
    fn a_line_said_before_there_is_a_screen_is_shown_over_the_game() {
        let (mut app, _) = app("early-line");
        (app.menus, app.notes, app.laid_out, app.sizes) = (None, None, None, [None; 2]);
        let (send, news) = channel();
        app.news = news;
        let ticket = app.new_ticket();
        send.send(News::Found(ticket, Ok(found(cartridge())))).unwrap();
        send.send(News::Said(mdprogram::saves::OTHER_BIOS.into())).unwrap();
        app.event(Event::Woken);
        assert!(app.play.is_some() && app.desk.facts.list.line.is_empty());
        app.event(Event::Screen { screen: Screen::Main, size: Some(Size { width: 1280, height: 960, per_mm: 14.0 }) });
        assert_eq!(app.tick_notes(), None, "the app is not in front");
        app.awake = true;
        assert_eq!(app.tick_notes(), None, "nothing is drawn yet");
        app.fresh = false;
        assert!(app.tick_notes().is_some_and(|until| until > app.now() + 5000));
    }

    #[test]
    fn android_rom_grants_are_additive() {
        let (mut app, _, shell) = app_with_folders("rom-trees");
        let a = "content://provider/tree/card%3AA";
        let b = "content://provider/tree/card%3AB";
        for root in [a, b, a] {
            app.event(Event::Picked { tag: PICK_ROMS, place: Some(root.into()) });
        }
        app.forget(b);
        assert!(shell.forgotten().is_empty());
        assert!(app.keeper.flush(PATIENCE));
        let (saved, _) = Settings::load(&app.keeper.store());
        assert_eq!(rom_folders(&saved), [a, b]);
    }

    #[test]
    fn a_failed_folder_write_never_exposes_its_slot_to_imports() {
        let (mut app, data, shell) = app_with_folders("folder-write");
        let [a, b, c] = ["first", "failed", "second"].map(|name| {
            let root = data.join(name);
            std::fs::create_dir_all(&root).unwrap();
            std::fs::write(root.join("Game.md"), cartridge()).unwrap();
            root.to_string_lossy().into_owned()
        });
        let import = |app: &mut App, root: &str| {
            app.picked(PICK_ROMS, Some(root.into()));
            wait_for(app, "folder scan", |app| !app.desk.facts.folder.reading);
            let file = app.desk.facts.folder.files.iter().find(|f| f.fresh).unwrap();
            app.roms.add(vec![file.path.clone()]);
            wait_for(app, "import report", |app| !app.desk.facts.folder.report.is_empty());
            assert!(app.keeper.flush(PATIENCE));
        };
        import(&mut app, &a);
        assert!(app.desk.facts.folder.report[0].1);
        // Block only the temporary settings file. Library writes can still succeed.
        let blocked = shell.settings.with_extension(format!("json.{}.tmp", std::process::id()));
        std::fs::create_dir(&blocked).unwrap();
        app.picked(PICK_ROMS, Some(b));
        assert!(!app.desk.facts.folder.reading);
        assert!(!app.desk.facts.folder.report[0].1);
        assert_eq!(rom_folders(&app.desk.settings), [a.clone()]);
        std::fs::rename(&blocked, data.join("unblocked")).unwrap();
        import(&mut app, &c);
        assert_eq!(app.desk.facts.folder.report[0].0, "No games added.");
        let store = app.keeper.store();
        assert_eq!(rom_folders(&Settings::load(&store).0), [a, c]);
        let saved = library::Library::load(&store);
        assert_eq!(saved.games().len(), 1);
        assert!(saved.holds("picked:Game.md") && saved.holds("picked:/1/Game.md"));
    }

    #[test]
    fn a_folder_is_given_up_only_when_no_setting_names_it() {
        let (mut app, _, shell) = app_with_folders("bios-forget");
        for key in [ROM_FOLDER, SAVES_FOLDER, BIOS_FOLDERS[0].1] {
            app.desk.settings.set_raw(key, Some("one"));
        }
        let bios_in = |app: &mut App, place: &str| {
            let (number, looked) = (app.bios.checks, Default::default());
            app.bios_checked(crate::roms::Checked { number, place: place.into(), console: None, looked, sets: vec![Console::Overseas] });
        };
        app.share(None);
        app.event(Event::Picked { tag: PICK_ROMS, place: Some("two".into()) });
        assert!(shell.forgotten().is_empty());
        bios_in(&mut app, "three");
        assert_eq!(shell.forgotten(), ["one"]);
        assert!(shell.forgotten.lock().unwrap()[0].1.contains("three"), "given up before the new choice was written");
        app.event(Event::Picked { tag: PICK_ROMS, place: Some("three".into()) });
        bios_in(&mut app, "four");
        assert_eq!(shell.forgotten(), ["one", "two"]);
    }

    #[test]
    fn without_a_picker_the_question_names_the_folder() {
        let (mut app, _) = app("bios-no-picker");
        app.bios.offered = false;
        app.name_folder();
        assert!(app.desk.facts.folder.bios.is_none());
        app.desk.facts.folder.name = "MD Companion/roms".into();
        let none = crate::bios::NoBios { console: Console::Europe, title: "Disc".into(), roms_unread: false, looked: Default::default() };
        app.no_bios(1, none, crate::roms::Again::File(Wanted::Name("Disc.cue".into())));
        app.settle();
        let text = "This disc needs the European BIOS (128 KB .bin, unzipped). No matching BIOS found. Put it in MD Companion/roms, then start the game again.";
        assert_eq!(bios_question(&mut app), text);
    }

    #[test]
    fn a_save_left_alone_in_the_folder_is_not_called_up_to_date() {
        let (mut app, _) = app("differ");
        app.synced(Ok(mdprogram::shared_folder::Synced { failed: 1, differ: 2, ..Default::default() }));
        let said = "Couldn't sync 1 save. Check folder access and free space. 2 saves not copied to the folder: it holds different saves for those games. Nothing was replaced.";
        assert_eq!(app.desk.facts.carry.said, said);
        app.synced(Ok(mdprogram::shared_folder::Synced { differ: 1, ..Default::default() }));
        let said = "1 save not copied to the folder: it holds a different save for that game. Nothing was replaced.";
        assert_eq!(app.desk.facts.carry.said, said);
        app.synced(Ok(mdprogram::shared_folder::Synced { taken: 1, sent: 1, sizes: true, ..Default::default() }));
        let said = "Synced 1 from the folder and 1 to it. In-game saves of different sizes are kept side by side.";
        assert_eq!(app.desk.facts.carry.said, said);
    }

    #[test]
    fn only_the_latest_folder_selection_ends_the_wait_for_its_list() {
        let (mut app, _) = app("picked-folder");
        let (send, news) = channel();
        app.news = news;
        app.folder_pick = 2;
        app.desk.facts.folder.reading = true;
        send.send(News::Files(vec![])).unwrap();
        send.send(News::Games(String::new())).unwrap();
        send.send(News::FolderRead(1)).unwrap();
        app.take_news();
        assert!(app.desk.facts.folder.reading);

        send.send(News::Files(vec![])).unwrap();
        send.send(News::Games("Can't read the folder.".into())).unwrap();
        send.send(News::FolderRead(2)).unwrap();
        app.take_news();
        assert!(!app.desk.facts.folder.reading);
        assert_eq!(app.desk.facts.list.line, "Can't read the folder.");
    }

    #[test]
    fn a_game_known_since_an_update_starts_with_the_slot_the_player_had() {
        let (mut app, _) = app("new-known");
        let mut found = found(cartridge());
        app.desk.settings.set_raw(&format!("sfp.{}.slot", found.copy.id), Some("5"));
        found.copy.id = "made-up".into();
        app.start(found, Begin::Usual);
        assert_eq!((app.play.as_ref().unwrap().slot(), app.desk.get("slot").as_str()), (5, "5"));
    }

    #[test]
    fn scan_progress_leaves_hidden_rows_alone_until_the_list_opens() {
        let (mut app, _) = app("scan-progress");
        app.start(found(cartridge()), Begin::Usual);
        app.awake = true;
        app.fresh = false;
        let (send, news) = channel();
        app.news = news;
        app.desk.facts.list.copies.push(("old".into(), vec![]));
        send.send(News::Games("Reading games".into())).unwrap();
        app.take_news();
        assert_eq!(app.desk.facts.list.line, "Reading games");
        assert_eq!(app.desk.facts.list.copies.len(), 1);

        app.open_list(true);
        assert!(app.desk.facts.list.copies.is_empty());
        app.desk.facts.list.copies.push(("old".into(), vec![]));
        send.send(News::Games("Reading more games".into())).unwrap();
        app.take_news();
        assert!(app.desk.facts.list.copies.is_empty());
    }

    #[test]
    fn coming_back_to_the_window_finds_new_files_but_not_during_a_game() {
        let (mut app, data) = app("front");
        let put = |name: &str| std::fs::write(data.join("roms").join(name), cartridge()).unwrap();
        put("a.md");
        app.event(Event::Front);
        let begun = Instant::now();
        while app.desk.facts.list.games.is_empty() {
            assert!(begun.elapsed() < Duration::from_secs(30), "the file is not found");
            std::thread::sleep(Duration::from_millis(5));
            app.event(Event::Woken);
        }

        app.start(found(cartridge()), Begin::Usual);
        put("b.md");
        app.event(Event::Front);
        std::thread::sleep(Duration::from_millis(300));
        app.event(Event::Woken);
        assert_eq!(app.desk.facts.folder.files.len(), 1);
    }

    #[test]
    fn the_line_about_a_fault_goes_with_the_first_game_and_about_keeps_it() {
        let (mut app, _) = app_on("fault", Arc::new(AfterFault));
        let (send, news) = channel();
        app.news = news;
        send.send(News::Games("Reading games".into())).unwrap();
        app.take_news();
        assert_eq!(app.desk.facts.list.line, STOPPED);
        app.carry_out(Chosen::Play("any".into(), 0));
        assert_eq!(app.desk.facts.list.line, "Starting ");
        send.send(News::Found(app.coming.unwrap(), Ok(found(cartridge())))).unwrap();
        app.take_news();
        assert!(app.play.is_some() && app.desk.facts.list.line.is_empty());
        assert_eq!(app.desk.facts.device.stopped, STOPPED);
    }

    #[test]
    fn trouble_with_a_sync_or_a_file_joins_the_line_of_the_start() {
        let (mut app, _) = app_on("fault-sync", Arc::new(AfterFault));
        let failed = || Ok(mdprogram::shared_folder::Synced { failed: 1, ..Default::default() });
        let both = format!("{STOPPED} Couldn't sync 1 save. Check folder access and free space.");
        app.synced(failed());
        assert_eq!(app.desk.facts.list.line, both);
        // The same trouble again is not told twice.
        app.synced(Ok(Default::default()));
        app.synced(failed());
        assert_eq!(app.desk.facts.list.line, both);

        let (send, news) = channel();
        app.news = news;
        let ticket = app.new_ticket();
        send.send(News::Found(ticket, Err("Not a game.".into()))).unwrap();
        app.take_news();
        assert_eq!(app.desk.facts.list.line, format!("{STOPPED} Not a game."));

        // The player who picks a game has seen it.
        app.carry_out(Chosen::Play("any".into(), 0));
        app.say("Later.");
        assert_eq!(app.desk.facts.list.line, "Later.");
    }

    #[test]
    fn a_start_that_fails_leaves_nothing_of_the_game_before() {
        let (mut app, data) = app("fails");
        app.start(found(cartridge()), Begin::Usual);
        assert!(app.play.is_some() && !app.desk.facts.game.title.is_empty());
        app.start(damaged(&data), Begin::Usual);
        assert!(app.refused.is_some() && app.play.is_none() && app.current.is_none());
        assert!(app.desk.facts.game.title.is_empty() && seen(&app) == Seen::List);
    }

    #[test]
    fn another_region_asks_again_about_a_damaged_save() {
        let (mut app, data) = app("asks");
        app.start(damaged(&data), Begin::WithoutSaving);
        assert!(app.play.is_some());
        app.open_menu();
        app.carry_out(Chosen::Setting("console"));
        assert!(app.refused.is_some() && app.play.is_none() && seen(&app) == Seen::List);
    }

    #[test]
    fn a_new_game_puts_a_damaged_save_aside_and_saves_again() {
        let (mut app, data) = app("anew");
        let found = damaged(&data);
        let (folder, key) = (data.join("saves/save").join(&found.copy.id), format!("save/{}/battery.bin", found.copy.id));
        // No copy is of use: one is cut short, the other damaged.
        std::fs::write(folder.join("battery.bin.kept1"), b"torn").unwrap();
        app.start(found, Begin::Usual);
        assert!(app.refused.is_some() && app.play.is_none());
        app.answered(ASK_NEW_GAME, true);
        assert!(app.play.is_some() && app.refused.is_none());
        assert_eq!(std::fs::read(folder.join("battery.bin.kept1.damaged")).unwrap(), b"torn");
        assert_eq!(std::fs::read(folder.join("battery.bin.damaged")).unwrap(), [1; 100]);
        app.keeper.store().set(&key, &[7; 0x2000]).unwrap();
        assert_eq!(app.keeper.store().get(&key).unwrap().unwrap().bytes, [7; 0x2000]);
    }

    #[test]
    fn a_game_that_starts_ends_the_question_of_an_export() {
        let (mut app, _) = app("export");
        app.carry("Exporting", false);
        app.saves.export = Some("backup.json".into());
        app.start(found(cartridge()), Begin::Usual);
        assert!(app.play.is_some() && app.saves.export.is_none() && !app.desk.facts.carry.working);
    }
}
