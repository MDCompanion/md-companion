// SPDX-License-Identifier: GPL-3.0-only
//! The pages of the game being played: what is passed to them, what they ask of the game, and what they store.
//!
//! What they keep between plays is one record among the game's notes, `RECORD`, apart from every save. A record that
//! cannot be read stays as it is and is never overwritten. Explored-map data is part of each saved state
//! (`Moment::view`), in the same format as in older versions.

use super::Play;
use crate::beside::Shown;
use mdcd::disc::{self, Disc};
use mdhost::{Area, Size};
use mdpages::beside::Rect;
use mdpages::ui::{contrast, Look, Page, Screen};
use mdpages::{Act, Console, Entry, Extras, Game, Kept, Kind, Question, Room, Shown as Pages, Style};
use mdprogram::saves::{Notebook, Saves};
use mdprogram::settings::{OwnSetting, Settings};
use shared::follow::Follow;
use shared::list::{page_ram, PageRam};
use shared::nameentry::Prompt;
use shared::pages::{Follows, PictureShown, Row, Second, Sectors, Squares, With, THEME};
use shared::{LiveLook, Module, Said};
use std::cell::{Cell, RefCell};
use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher, Hasher};

const RECORD: &str = "pages.txt";
/// Frames between two checks for a naming screen.
const LOOK_FOR_NAMES: u64 = 12;
/// Sectors of the disc that a game's pages may read as they open, all together.
const MOST_OF_DISC: usize = 8;
/// Assumed until the real screen is known.
const SCREEN: Screen = Screen { width: 1280.0, height: 960.0, unit: 8.13, ratio: 2.23 };

/// The two pages that every game has. Their names among the pages and in the settings.
pub const SAVES: &str = "saves";
const TWEAKS: &str = "tweaks";

/// The rows that a game's status displays take at the edge with the shortcut buttons, from its top and from its bottom.
const DISPLAYS_AT_SHORTCUTS: [(&str, [i32; 2]); 6] = [
    ("alien-3", [48, 41]),
    ("asterix-and-the-great-rescue", [36, 43]),
    ("rocket-knight-adventures", [32, 0]),
    ("rolo-to-the-rescue", [0, 24]),
    ("shining-force-2", [43, 0]),
    ("starflight", [84, 0]),
];

/// Games whose pages may read a moment that was loaded while the game is paused (`show_loaded`). Any other game waits for the
/// next frame that is played, and so does a new one until somebody has judged it.
///
/// To judge a game, read its pages' `after_frame` and `set_state`, and the `View` they read from. It may be named when a load
/// that is undone at once, with a reading after each, leaves everything it keeps of the play as it was:
/// - It writes nothing in `after_frame` or `read`: no `Kept::set`, no `Records::keep`. Explored land is fine when it goes into
///   `Game::state` and comes back whole by `set_state`.
/// - It remembers nothing that the console cannot tell again, unless `set_state` forgets that anyway: a trail, the strength a
///   foe began with, the room behind an open menu. What only lasts for seconds, such as a page coming forward, does not count.
/// - It shows nothing that only `Follow::after_frame` brings up to date, which is called as play goes on.
///
/// In doubt it stays out: then its pages are late, but never wrong.
const READ_WHILE_PAUSED: &[&str] = &[
    "aladdin", "alex-kidd-enchanted-castle", "alien-soldier", "alisia-dragoon", "asterix-and-the-great-rescue",
    "bart-vs-the-space-mutants", "battletech", "blackthorne", "bram-stokers-dracula", "bubsy", "bubsy-2",
    "cannon-fodder", "castle-of-illusion", "castlevania-bloodlines", "chakan", "chuck-rock", "chuck-rock-2",
    "contra-hard-corps", "cosmic-carnage-32x", "crack-down", "ecco-jr", "ecco-the-dolphin", "faery-tale-adventure",
    "fantasia", "fantastic-dizzy", "gauntlet-4", "ghouls-n-ghosts", "gods", "golden-axe", "golden-axe-3",
    "great-holes-32x", "greendog", "herzog-zwei", "hook", "james-pond-2", "jurassic-park", "kid-chameleon",
    "knuckles-chaotix", "kolibri", "lemmings", "lemmings-2", "micro-machines", "new-zealand-story",
    "primal-rage-32x", "quackshot", "ranger-x", "revenge-of-shinobi", "risky-woods", "ristar",
    "robocop-versus-the-terminator", "rolo-to-the-rescue", "shadow-dancer", "shining-force",
    "shining-in-the-darkness", "sonic-1", "sonic-2", "sonic-3-and-knuckles", "sonic-spinball", "space-harrier-2",
    "space-harrier-32x", "speedball-2", "streets-of-rage", "streets-of-rage-2", "streets-of-rage-3", "strider",
    "taz-mania", "the-humans", "the-lost-vikings", "the-terminator", "theme-park", "thunder-force-2",
    "thunder-force-3", "tiny-toon-busters-hidden-treasure", "toughman-contest-32x", "vectorman", "virtua-fighter",
    "virtua-racing-deluxe", "wonder-boy-3-monster-lair", "world-of-illusion", "wwf-wrestlemania-32x", "x-men-2",
    "ys-3",
    // The discs, which have numbers for names.
    "cd-050de24a", // Silpheed
    "cd-244c50f1", // Shining Force CD
    "cd-4348fb51", // Sonic CD
    "cd-55df7a38", // Eternal Champions
    "cd-6725b5b7", // Lunar
    "cd-740da267", // Final Fight CD
    "cd-f0bcc900", // Ecco the Dolphin
    "cd-f5b26c7d", // Ecco: The Tides of Time
    "cd-fc15f303", // Batman Returns
];

fn extras() -> Extras {
    let page = |id, title| Entry::new(id, title).kind(Kind::Player);
    Extras { entries: vec![page(SAVES, "Saves"), page(TWEAKS, "Tweaks")], sheet: mdmenus::shelf::STYLE, look: mdmenus::shelf::LOOK }
}

/// A game without pages of its own.
struct Bare {
    look: Option<Look>,
    /// Reads the look from the player's console, for a game that shows it only during play.
    live: Option<LiveLook>,
    /// A look was taken since `changed` was asked last.
    fresh: bool,
}

impl Follows for Bare {}

impl Game for Bare {
    type Ask = ();

    // The sizes and rules count only with a look. At 5.2 units, letters sixteen dots wide are drawn twice their size on
    // the usual second screen.
    const STYLE: Style = Style {
        sheets: &[],
        letters: [5.2, 5.2],
        look: &["
            .look .push, .look .slot { border: 1px solid var(--gs-text); }
            .look .push.go, .look .slot.go { border: 4px solid var(--gs-text); }
            .look .said { white-space: normal; line-clamp: 3; }
        "],
    };

    fn after_frame(&mut self, console: &Console, _: &mut Kept) {
        // About twice a second. The first look is taken, and later only a clearer one.
        let Some(read) = self.live.filter(|_| console.frame % 32 == 0) else { return };
        let Some(look) = read(console.vdp) else { return };
        let clear = |look: &Look| contrast(look.text, look.back);
        if self.look.as_ref().is_none_or(|old| clear(&look) > clear(old)) {
            self.look = Some(look);
            self.fresh = true;
        }
    }
    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }
    fn entries(&self) -> Vec<Entry> {
        Vec::new()
    }
    fn page<'a>(&'a self, _: &str, _: Room<'a>, _: &mut Page<'a, Act<()>>) {}
    fn ask(&mut self, _: (), _: &mut Kept) -> Option<&'static str> {
        None
    }
    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.fresh)
    }
}

/// The theme of a game without pages of its own, whose letters are read while it runs.
const READ_IN_PLAY: Row = Row {
    hint: "Game uses the game's own letters once the app has read them in play. Until then, and in Standard, the letters are the app's.",
    ..THEME
};

/// The line of a record that holds the last look, and none of its other lines.
fn look_only(text: &str) -> String {
    text.lines().filter(|line| line.starts_with("look ")).map(|line| format!("{line}\n")).collect()
}

/// Looks of other copies that a record holds at most, besides the one whose copy is not known.
const ASIDE: usize = 4;

/// Tells the copies of a game apart by the cartridge's header: serial, checksum and region. None where it is short or
/// blank.
fn header_mark(rom: &[u8]) -> Option<String> {
    let (serial, region) = (rom.get(0x180..0x190)?, rom.get(0x1f0..0x1f3)?);
    let written = |bytes: &[u8]| bytes.iter().any(u8::is_ascii_alphanumeric);
    (written(&serial[3..14]) && written(region)).then(|| serial.iter().chain(region).map(|b| format!("{b:02x}")).collect())
}

/// The copies of a game share their notes, but each has its own "look". `look.of` names the copy it belongs to; another
/// copy's waits under `look@` and that copy's mark, and `look.aside` lists those, the oldest first. A look from before
/// copies were named may be any copy's: it waits under `look@unknown` and is given to none.
fn own_look(kept: &mut Kept, mark: &str) {
    let owner = kept.get("look.of").map(str::to_string);
    if owner.as_deref() == Some(mark) {
        return;
    }
    let mut aside: Vec<String> = kept.get("look.aside").unwrap_or("").split_whitespace().map(String::from).collect();
    if let Some(look) = kept.get("look").map(str::to_string) {
        match owner {
            Some(other) => {
                kept.set(&format!("look@{other}"), &look);
                aside.push(other);
            }
            None => kept.fill("look@unknown", &look),
        }
        kept.remove("look");
    }
    let own = format!("look@{mark}");
    if let Some(look) = kept.get(&own).map(str::to_string) {
        kept.set("look", &look);
        kept.remove(&own);
    }
    aside.retain(|other| other != mark);
    while aside.len() > ASIDE {
        kept.remove(&format!("look@{}", aside.remove(0)));
    }
    if !aside.is_empty() || kept.get("look.aside").is_some() {
        kept.set("look.aside", &aside.join(" "));
    }
    kept.set("look.of", mark);
}

pub struct Paged {
    pub second: Box<dyn Second>,
    ram: PageRam,
    /// Where `RECORD` is kept; none for a game without pages or a look read during play, or if it cannot be read.
    book: Option<Notebook>,
    /// The game has pages of its own.
    pub own: bool,
    /// The shared pages alone read the player's console for their look.
    live: bool,
    /// The settings of the pages that opened, including a theme for shared pages alone.
    rows: &'static [Row],
    /// Something a page asked for is under way.
    waits: bool,
}

impl Paged {
    /// `disc` is the one in the drive. Every read of it finds its own place, so the console's reads are not disturbed.
    pub fn open(
        module: Option<&'static Module>, rom: &[u8], disc: Option<&Disc>, saves: &Saves, settings: &Settings,
    ) -> (Paged, Option<Box<dyn Said>>) {
        let pages = module.and_then(|m| m.pages);
        let book = saves.notebook();
        let (mut kept, readable) = match pages.map(|_| book.note(RECORD)) {
            Some(Ok(bytes)) => (Kept::read(&String::from_utf8_lossy(&bytes.unwrap_or_default())), true),
            _ => (Kept::default(), false),
        };
        if readable {
            earlier(module, &book, saves, settings, &mut kept);
            // With a disc the cartridge is the console's BIOS, which tells no copy.
            if let Some(mark) = header_mark(rom).filter(|_| disc.is_none()) {
                own_look(&mut kept, &mark);
            }
        }
        let run = RandomState::new().build_hasher().finish() as u32;
        let disc = disc.map(|disc| RefCell::new(disc.clone()));
        let left = Cell::new(MOST_OF_DISC);
        let sectors = |first: i32, count: usize| {
            left.set(left.get().checked_sub(count)?);
            let mut disc = disc.as_ref()?.borrow_mut();
            let (mut sector, mut data) = ([0; disc::SECTOR], Vec::new());
            for sector_number in (first..).take(count) {
                let disc::Kind::Data(1) = disc.read(sector_number, &mut sector).ok()? else { return None };
                data.extend_from_slice(&sector[16..16 + 2048]);
            }
            Some(data)
        };
        let from_disc = disc.is_some().then_some(&sectors as &Sectors);
        let with = |kept| With { rom, disc: from_disc, kept, screen: SCREEN, run, extras: extras() };
        if let Some(pages) = pages {
            if let Some(second) = (pages.open)(with(kept)) {
                let ram = module.map_or(PageRam::Work, |m| page_ram(m.game.id));
                return (Paged { second, ram, book: readable.then_some(book), own: true, live: false, rows: pages.rows, waits: false }, None);
            }
            crate::log("this game's pages have a style that cannot be read");
        }
        let view = module.map(|m| (m.view)());
        let look = match (pages, &view, from_disc) {
            (None, Some(view), Some(disc)) => view.shared_look(disc),
            _ => None,
        };
        let live = view.as_ref().filter(|_| pages.is_none()).and_then(|view| view.live_look());
        let rows: &'static [Row] = if look.is_some() || live.is_some() { &[READ_IN_PLAY] } else { &[] };
        // A look read during play is all that such a game keeps, so that its next start opens in it.
        let (kept, book) = match live.map(|_| book.note(RECORD)) {
            Some(Ok(bytes)) => (Kept::read(&look_only(&String::from_utf8_lossy(&bytes.unwrap_or_default()))), Some(book)),
            _ => (Kept::default(), None),
        };
        let second = with(kept).show(Bare { look, live, fresh: false }).expect("the styles are our own");
        (Paged { second, ram: PageRam::Work, book, own: false, live: live.is_some(), rows, waits: false }, view)
    }
}

// Borrow the current frame's bank. A missing or incomplete bank must not alias the console's work RAM.
fn bank(mem: &mdengine::genesis::Mem, ram: PageRam) -> Option<&[u8]> {
    let addon = || Some(mem.addon()? as &dyn std::any::Any);
    match ram {
        PageRam::Work | PageRam::WorkAndCdWord => Some(&mem.ram[..]),
        #[cfg(not(feature = "mars"))]
        PageRam::Mars => None,
        #[cfg(feature = "mars")]
        PageRam::Mars => Some(&addon()?.downcast_ref::<md32x::Mars>()?.bus.sdram[..]),
        PageRam::CdWord | PageRam::CdBoth => addon()?.downcast_ref::<mdcd::Cd>()?.unit.word.get(..mdcd::unit::WORD_BYTES),
        PageRam::CdProgram => addon()?.downcast_ref::<mdcd::Cd>()?.unit.program.get(..mdcd::unit::PROGRAM_BYTES),
    }
}

/// Adds what the pages of older versions kept, in records of their own and in the settings.
fn earlier(module: Option<&'static Module>, book: &Notebook, saves: &Saves, settings: &Settings, kept: &mut Kept) {
    let Some((module, pages)) = module.and_then(|m| Some((m, m.pages?))) else { return };
    if let Some(page) = settings.raw(&format!("psc.panel.{}", module.game.id)) {
        kept.fill("page", page);
    }
    let own = format!("sfp.{}.", module.game.id);
    for (name, value) in settings.all().iter().filter_map(|(name, value)| Some((name.strip_prefix(&own)?, value))) {
        if !name.contains(['.', ' ']) {
            kept.fill(name, value);
        }
    }
    let Some(add) = pages.earlier else { return };
    let mut record = |name: &str| {
        let read = match name {
            "view-cartridge.json" => saves.seen_with_cartridge().map(|seen| seen.map(String::into_bytes)),
            _ => book.note(name),
        };
        // It is read again at the next start.
        read.unwrap_or_else(|why| {
            crate::log(&format!("what the pages kept in {name} {why}"));
            None
        })
    };
    add(&mut record, kept);
}

/// What follows the play: the pages, or the view of a game without them.
pub(super) fn following<'a>(paged: &'a mut Paged, view: &'a mut Option<Box<dyn Said>>) -> Option<&'a mut dyn Follow> {
    if paged.own { paged.second.follow() } else { view.as_mut()?.follow() }
}

/// The game's rows on the menu's page for the second screen.
fn rows(module: Option<&'static Module>, rows: &'static [Row]) -> impl Iterator<Item = (&'static str, OwnSetting)> {
    module.into_iter().flat_map(move |m| rows.iter().map(move |row| (m.game.id, row))).map(|(game, row)| {
        let words = |(value, words): &(&str, &str)| (value.to_string(), words.to_string());
        let own = OwnSetting {
            // The one row that earlier versions kept under another name for its game.
            kept: match (game, row.name) {
                ("ecco-tides-of-time", "map-marks") => "sfp.ecco2.map-marks".into(),
                _ => format!("sfp.{game}.{}", row.name),
            },
            label: row.label.into(),
            choices: row.choices.iter().map(words).collect(),
            normal: row.normal.into(),
            hint: row.hint.into(),
        };
        (row.name, own)
    })
}

impl Play {
    /// Games without their own pages only show Saves and Tweaks on a second display.
    pub fn rows(&self) -> Vec<OwnSetting> {
        if !self.paged.own && !self.pages_beside {
            return Vec::new();
        }
        rows(self.module, self.paged.rows).map(|(_, own)| own).collect()
    }

    /// The layout of the shortcut buttons; None for a game without them.
    pub fn squares(&self) -> Option<Squares> {
        let pages = self.module?.pages.filter(|_| self.paged.own && self.traits.squares)?;
        Some(pages.squares)
    }

    /// How far the game's status displays reach into the edge with those buttons, from its top and from its bottom,
    /// in pixels of the screen.
    pub fn displays_at_shortcuts(&self, screen: Size) -> [f32; 2] {
        let rows = DISPLAYS_AT_SHORTCUTS.iter().find(|(id, _)| *id == self.id).map_or([0; 2], |(_, rows)| *rows);
        let (own, view) = (self.console_size(), self.picture_settings());
        let (width, height) = view.widescreen(screen, own).filter(|_| self.traits.wide).unwrap_or((own.width, own.height));
        // The console's own picture, as in a menu, may be drawn larger than the bigger one.
        let dot = (view.area(screen, own, width as usize, height as usize).height as f32 / height as f32).max(screen.height as f32 / own.height as f32);
        rows.map(|rows| rows as f32 * dot)
    }

    /// The empty space at the left of the picture, for a game with a page to show there. It may be too narrow for one.
    pub fn strip(&mut self) -> Option<Area> {
        let (screen, (width, height)) = (self.screen?, self.shown_size());
        if !(self.choices.strip && self.paged.second.pages().has_strip() && width > 0) {
            return None;
        }
        let left = self.picture_settings().area(screen, self.console_size(), width, height).x;
        let gap = (left as f32 * 0.06).round() as i32;
        Some(Area { x: gap, y: gap, width: left - 2 * gap, height: screen.height - 2 * gap })
    }

    /// The small box beside a list of the game's own; None while there is nothing to help with.
    pub fn helper(&mut self) -> Option<Shown> {
        let (width, height) = self.shown_size();
        let (screen, own) = (self.screen.filter(|_| self.paged.own && width > 0 && height > 0)?, self.console_size());
        let area = self.picture_settings().area(screen, own, width, height);
        let corner = self.console.game.picture.spot(0, 0);
        let dots = [area.width as f32 / width as f32, area.height as f32 / height as f32];
        let on_screen = |r: Rect| {
            let [across, down] = [r.x - corner.x, r.y - corner.y].map(|at| at as f32);
            [area.x as f32 + across * dots[0], area.y as f32 + down * dots[1], r.width as f32 * dots[0], r.height as f32 * dots[1]]
        };
        let (helper, look) = self.paged.second.pages().helper()?;
        Some(Shown::new(helper, look, on_screen))
    }

    pub fn has_pages(&self) -> bool {
        self.paged.own
    }

    /// The name and title of each page that the buttons for the previous and the next page lead to.
    pub fn panels(&mut self) -> Vec<(String, String)> {
        let entries = self.paged.second.pages().nav().entries();
        entries.iter().filter(|e| e.kind == Kind::Page).map(|e| (e.id.into(), e.title.clone())).collect()
    }

    pub fn pages(&mut self) -> &mut dyn Pages {
        self.paged.second.pages()
    }

    /// Passes the player's choices in the menu on to the pages; true when one of them changed.
    pub(super) fn tell_pages(&mut self, settings: &Settings) -> bool {
        let kept = self.paged.second.pages().kept();
        let mut changed = false;
        for (name, own) in rows(self.module, self.paged.rows) {
            let value = settings.get_own(&own);
            let key = if name == THEME.name { "theme" } else { name };
            let before = kept.get(key).map(str::to_string);
            if name == THEME.name { kept.turn(key, value != "standard") } else { kept.set(key, &value) }
            changed |= kept.get(key) != before.as_deref();
        }
        changed
    }

    /// Lets the pages make what they show anew after a changed choice, while no frame is played.
    pub fn reread_pages(&mut self) {
        self.read_pages(self.console.frame, true);
    }

    /// The player's names for the console's buttons, for pages that say what to press (`shared::pages::button_names`).
    pub fn name_buttons(&mut self, names: &str) {
        self.paged.second.pages().kept().set("buttons", names);
    }

    /// The size of the picture just drawn, for pages that mark on a map what it shows.
    pub(super) fn tell_picture(&mut self) {
        let corner = self.console.game.picture.spot(0, 0);
        let (width, height) = (self.shown.width as i32, self.shown.height as i32);
        let aspect = self.choices.view.aspect(self.console_size());
        let now = PictureShown { left: -corner.x, top: -corner.y, width, height, aspect };
        if width > 0 && self.told_picture != Some(now) {
            self.told_picture = Some(now);
            self.paged.second.pages().kept().set("picture", &now.write());
        }
    }

    /// Opens the box for a name while the game asks for one, and passes on what the player wrote.
    pub(super) fn update_name_box(&mut self) {
        let console = &mut *self.console;
        if let Some(name) = self.paged.second.pages().written() {
            let left = console.game.typed(&console.cpu, &console.board, &name);
            if !console.game.busy() {
                // The game cannot take it: the box opens again.
                self.names = None;
            }
            if !left.is_empty() {
                self.said.push(format!("Couldn't enter {left}. Check length and characters."));
            }
        }
        if console.frame % LOOK_FOR_NAMES != 0 {
            return;
        }
        match console.game.prompt(&console.cpu, &console.board).filter(|_| self.choices.types) {
            Some(prompt) if self.names.is_none() => {
                let Prompt { label, hint, letters, longest, text } = prompt;
                self.paged.second.pages().ask_for(Some(Question { title: label.into(), hint, text, longest, letters }));
                self.names = Some(0);
            }
            Some(_) => self.names = Some(0),
            // While the game redraws its screen, one check may miss it.
            None => match &mut self.names {
                Some(looks) if *looks < 3 => *looks += 1,
                Some(_) => {
                    self.names = None;
                    self.paged.second.pages().ask_for(None);
                }
                None => {}
            },
        }
    }

    pub(super) fn follow(&mut self) -> Option<&mut dyn Follow> {
        following(&mut self.paged, &mut self.view)
    }

    /// After every frame that is played, and for the moment a rewind ended at.
    pub(super) fn show_pages(&mut self) {
        self.read_pages(self.console.frame, false);
        if self.paged.second.pages().wants_copy() {
            let state = self.console.save_state();
            self.paged.second.pages().take_copy(self.console.board.mem.rom(), &state);
        }
    }

    /// Shows the pages the moment just loaded, while no frame is played. `view` is what its state holds for them.
    pub(super) fn show_loaded(&mut self, view: &str) {
        if !self.module.is_some_and(|module| READ_WHILE_PAUSED.contains(&module.game.id)) {
            return;
        }
        let next = self.console.frame + 1;
        // Most games read in every fourth frame only, and some first need a frame to let go of the moment before.
        for number in next..=(next + 3) | 3 {
            self.read_pages(number, false);
        }
        // What was explored by that is taken back: those frames are still to be played.
        let pages = self.paged.second.pages();
        if !pages.state().is_empty() {
            pages.set_state(view, next);
        }
    }

    /// Has the pages read the console under this frame number. `choices`: not after a frame, but after a changed choice.
    fn read_pages(&mut self, frame: u64, choices: bool) {
        if !self.paged.own && !self.paged.live {
            return;
        }
        let mem = &self.console.board.mem;
        let console = Console {
            rom: mem.rom(),
            ram: bank(mem, self.paged.ram).unwrap_or_default(),
            more: match self.paged.ram {
                PageRam::CdBoth => bank(mem, PageRam::CdProgram).unwrap_or_default(),
                PageRam::WorkAndCdWord => bank(mem, PageRam::CdWord).unwrap_or_default(),
                _ => &[],
            },
            vdp: &self.console.board.vdp,
            battery: &mem.battery,
            frame,
        };
        if choices {
            return self.paged.second.pages().choices_changed(&console, self.last as f64 / 1000.0);
        }
        let picture = &self.console.game.picture;
        // A frame that is not drawn, as most of fast forward, leaves the picture of an earlier one.
        let sides = if self.console.draw { picture.sides() } else { [0; 2] };
        self.paged.second.pages().beside(sides, picture.figures());
        self.paged.second.pages().after_frame(&console, self.last as f64 / 1000.0);
    }

    /// Writes what the pages keep to its record when that is due: seldom while the game runs, and at the end.
    pub(super) fn keep_pages(&mut self, now: f64) {
        let Some(book) = &self.paged.book else { return };
        if let Some(text) = self.paged.second.pages().kept().due(now) {
            let text = if self.paged.own { text } else { look_only(&text) };
            book.keep_note(RECORD, text.into_bytes());
        }
    }

    /// Before a frame: passes what was asked for on a page to the game's touch controls.
    pub(super) fn pass_wishes(&mut self) {
        while let Some(wish) = self.paged.second.pages().wish() {
            self.paged.waits = true;
            self.touch(wish.into());
        }
    }

    /// Passes the messages of the game's touch controls to the page that asked, or shows them over the picture if none
    /// did.
    pub(super) fn pass_answers(&mut self) {
        let game = &mut self.console.game;
        let (lines, busy) = (std::iter::from_fn(|| game.said()).collect::<Vec<_>>(), game.busy());
        self.paged.second.pages().told(&lines, busy);
        if !self.paged.waits {
            self.said.extend(lines);
        }
        self.paged.waits &= busy;
    }

    /// The console's own number of the last frame, and whether several are run for each picture.
    pub fn frame_number(&self) -> (u64, bool) {
        (self.console.frame, self.speed() > 1.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Some of the games named are for the 32X.
    #[cfg(feature = "mars")]
    #[test]
    fn the_games_read_while_paused_are_known() {
        for id in READ_WHILE_PAUSED {
            assert!(crate::games::GAMES.iter().any(|module| module.game.id == *id && module.pages.is_some()), "{id}");
        }
    }

    #[test]
    fn a_look_belongs_to_the_copy_that_taught_it() {
        let mut rom = vec![b' '; 0x200];
        assert!(header_mark(&rom).is_none() && header_mark(&rom[..0x100]).is_none());
        rom[0x180..0x18e].copy_from_slice(b"GM 00000000-00");
        rom[0x1f0] = b'U';
        assert!(header_mark(&rom).is_some_and(|mark| !mark.contains(' ')));

        let mut kept = Kept::read("look old\npage map\n");
        own_look(&mut kept, "a");
        assert_eq!((kept.get("look"), kept.get("look@unknown"), kept.get("page")), (None, Some("old"), Some("map")));
        kept.set("look", "of a");
        own_look(&mut kept, "b");
        assert_eq!(kept.get("look"), None);
        kept.set("look", "of b");
        own_look(&mut kept, "a");
        assert_eq!(kept.get("look"), Some("of a"));
        own_look(&mut kept, "b");
        assert_eq!(kept.get("look"), Some("of b"));

        for mark in ["c", "d", "e", "f", "g"] {
            own_look(&mut kept, mark);
            kept.set("look", mark);
        }
        // Six copies before this one: the four last used wait, and the unknown one stays besides them.
        assert_eq!(kept.get("look.aside"), Some("c d e f"));
        assert_eq!((kept.get("look@a"), kept.get("look@b"), kept.get("look@c")), (None, None, Some("c")));
        assert_eq!((kept.get("look@unknown"), kept.get("page")), (Some("old"), Some("map")));
    }

    #[test]
    fn a_game_without_pages_keeps_its_look_alone() {
        assert_eq!(look_only("page saves\nlook 1 2\\n3\ntheme on\n"), "look 1 2\\n3\n");
        assert_eq!(look_only("page saves\n"), "");
    }
}
