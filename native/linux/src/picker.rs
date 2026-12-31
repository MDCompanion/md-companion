// SPDX-License-Identifier: GPL-3.0-only
//! The page on which the player picks a folder or a file, as the system has no dialog for it. `Picker` stands between the
//! host and the app: while the page is open the app sleeps, as it does on Android behind the system's own picker.

use crate::folders;
use mdhost::{pad, About, Area, Ask, Canvas, Entry, Event, How, Look, Next, Picture, Program, Screen, Shell, Size, Step, Touch};
use mdprogram::keys::{Nav, Navigator, Pad};
use mdprogram::library::natural;
use mdui::{when, Did, Own, Page, Ui};
use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// Holds one line while the second memory card is in: the path of its folder `roms`.
const SECOND_CARD: &str = "/run/banana/sd2/roms";
const MOST: usize = 2000;
/// Rows that L1, R1, left and right move.
const FAR: isize = 10;
/// How often the page is asked again while a button is held, and while a flung list scrolls.
const HOLD: Duration = Duration::from_millis(16);
const GLIDE: Duration = Duration::from_millis(8);
const NO_SYNC: &str = "A sync folder isn't available on this device. Copy the folders saves and own instead.";

const STYLE: &str = "
.out { width: 100%; height: 100%; display: flex; flex-direction: column; background: #05070c; color: #e6e9f0; line-height: 1.3; white-space: nowrap; }
.top { flex: none; box-sizing: border-box; height: 2.2em; display: flex; align-items: center; padding: 0 0.95em; border-bottom: 1px solid #2a3040; color: #fff; font-weight: 600; }
.name { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.rows { flex: 1 1 0; min-height: 0; overflow-y: auto; padding: 0 0.3em; }
.row { box-sizing: border-box; display: flex; align-items: center; gap: 0.6em; padding: 0 0.65em; border: 2px solid transparent; border-radius: 8px; color: #fff; }
.row.use { color: #f2c976; font-weight: 600; }
.row.file { color: #9cc8ff; }
.row.on { background: #25385a; border-color: #93baff; color: #fff; font-weight: 600; }
.more { flex: none; color: #bbc9e0; }
.under { flex: none; padding: 0.3em 0.95em; border-top: 1px solid #2a3040; background: #1b1f2a; color: #fff; white-space: normal; }
.foot { flex: none; box-sizing: border-box; height: 2.05em; display: flex; align-items: center; column-gap: 1em; overflow: hidden; padding: 0 0.6em; border-top: 1px solid #2a3040; background: #0d1018; }
.does { flex: none; display: flex; align-items: center; gap: 0.35em; }
.kbd { flex: none; box-sizing: border-box; min-width: 1.5em; padding: 0 0.35em; text-align: center; background: #1b1f2a; border: 1px solid #3a4154; border-radius: 6px; color: #fff; font-weight: 600; }
";

/// The folder that the path in `SECOND_CARD` lies in.
fn second_card(text: &str) -> Option<PathBuf> {
    let card = Path::new(text.lines().next()?.trim()).parent()?;
    (card.has_root() && card.parent().is_some()).then(|| card.into())
}

/// The top folders of the memory cards that are in.
fn cards(first: &Path) -> Vec<PathBuf> {
    let second = fs::read_to_string(SECOND_CARD).ok().and_then(|text| second_card(&text));
    [first.to_path_buf()].into_iter().chain(second.filter(|second| second != first)).collect()
}

#[derive(Clone, PartialEq, Debug)]
enum Line {
    Use,
    Up,
    /// To the choice between the memory cards.
    Cards,
    Cancel,
    /// By its number in `Walk::cards`.
    Card(usize),
    Folder(String),
    File(String),
    /// To other entries of a long folder: the number of that page from 0, and the words of the line.
    Page(usize, String),
}

impl Line {
    fn label(&self) -> &str {
        match self {
            Line::Use => "Use this folder",
            Line::Up => "..",
            Line::Cards => "Memory cards",
            Line::Cancel => "Cancel",
            Line::Card(0) => "First memory card",
            Line::Card(_) => "Second memory card",
            Line::Folder(name) | Line::File(name) | Line::Page(_, name) => name,
        }
    }

    fn does(&self) -> &'static str {
        match self {
            Line::Use | Line::File(_) => "Choose",
            Line::Cancel => "Cancel",
            _ => "Open",
        }
    }
}

/// Every folder and file of a folder.
type Listed = io::Result<Vec<Line>>;

/// Lists a folder by name, the folders first. This can be slow.
fn list(folder: &Path, files: bool) -> Listed {
    let (mut folders, mut others) = (Vec::new(), Vec::new());
    for entry in fs::read_dir(folder)? {
        let entry = entry?;
        let (Ok(kind), Ok(name)) = (entry.file_type(), entry.file_name().into_string()) else { continue };
        if name.starts_with('.') || !(kind.is_dir() || files && kind.is_file()) {
            continue;
        }
        if kind.is_dir() { folders.push(name) } else { others.push(name) }
    }
    folders.sort_by(|a, b| natural(a, b));
    others.sort_by(|a, b| natural(a, b));
    Ok(folders.into_iter().map(Line::Folder).chain(others.into_iter().map(Line::File)).collect())
}

/// What a press leads to.
#[derive(PartialEq, Debug)]
enum Went {
    /// Only the focus may have moved.
    Stayed,
    /// There are other lines.
    Shown,
    /// This folder is to be listed for `found`.
    Read(PathBuf),
    /// The page is done, with the chosen place or without one.
    Done(Option<String>),
}

/// The way through the folders of the memory cards. It does not leave them.
struct Walk {
    cards: Vec<PathBuf>,
    /// Files can be chosen, not folders.
    files: bool,
    /// None for the choice between the cards, and for a page that only tells something.
    at: Option<PathBuf>,
    lines: Vec<Line>,
    /// All of the folder, read once per visit. `lines` shows `most` of them at a time.
    entries: Vec<Line>,
    most: usize,
    focus: usize,
    /// The folder that the player came up from.
    from: Option<String>,
    reading: bool,
    title: &'static str,
    note: String,
}

impl Walk {
    fn new(cards: Vec<PathBuf>, files: bool) -> Walk {
        let (lines, entries, title) = (vec![Line::Cancel], Vec::new(), "Memory cards");
        Walk { cards, files, at: None, lines, entries, most: MOST, focus: 0, from: None, reading: false, title, note: String::new() }
    }

    fn is_inside(&self, folder: &Path) -> bool {
        self.cards.iter().any(|card| folder.starts_with(card))
    }

    fn is_top(&self, folder: &Path) -> bool {
        self.cards.iter().any(|card| card == folder)
    }

    /// To the folder of the last choice, or the top of the first card.
    fn begin(&mut self, last: Option<&PathBuf>) -> Went {
        let to = last.filter(|last| self.is_inside(last)).unwrap_or(&self.cards[0]).clone();
        self.enter(to, None)
    }

    fn enter(&mut self, folder: PathBuf, from: Option<String>) -> Went {
        let back = match self.is_top(&folder) {
            false => Line::Up,
            true if self.cards.len() > 1 => Line::Cards,
            true => Line::Cancel,
        };
        (self.at, self.lines, self.focus, self.from) = (Some(folder.clone()), vec![back], 0, from);
        (self.reading, self.note) = (true, "Reading folder...".into());
        Went::Read(folder)
    }

    fn found(&mut self, listed: Listed) {
        self.reading = false;
        self.entries = match listed {
            Ok(entries) => entries,
            Err(_) => return self.note = "Can't read this folder.".into(),
        };
        self.note = match self.entries.is_empty() {
            true if self.files => "This folder is empty.".into(),
            true => "No folders in this folder.".into(),
            false => String::new(),
        };
        if !self.files {
            self.lines.insert(0, Line::Use);
        }
        let from = self.from.take().map(Line::Folder).and_then(|from| self.entries.iter().position(|line| *line == from));
        self.show_page(from.map_or(0, |at| at / self.most), from);
    }

    /// The lines of one page, the focus on entry `on` of the folder if it is given.
    fn show_page(&mut self, page: usize, on: Option<usize>) {
        let (start, all, most) = (page * self.most, self.entries.len(), self.most);
        let range = |from: usize| format!("{} to {}", from + 1, (from + most).min(all));
        // Keeps the way out, and "Use this folder" where folders are chosen.
        self.lines.truncate(if self.files { 1 } else { 2 });
        if page > 0 {
            self.lines.push(Line::Page(page - 1, format!("Back ({})", range(start - most))));
        }
        let first = self.lines.len();
        self.lines.extend_from_slice(&self.entries[start..(start + most).min(all)]);
        if start + most < all {
            self.lines.push(Line::Page(page + 1, format!("More ({})", range(start + most))));
        }
        // Not on "Use this folder" while there is more to open: an app has no way to give up a ROM folder again.
        self.focus = on.map_or(if self.lines.len() > first { first } else { 0 }, |at| first + at - start);
    }

    fn up(&mut self) -> Went {
        let Some(at) = self.at.clone() else { return Went::Done(None) };
        if self.is_top(&at) {
            if self.cards.len() < 2 {
                return Went::Done(None);
            }
            self.focus = self.cards.iter().position(|card| *card == at).unwrap_or(0);
            self.lines = (0..self.cards.len()).map(Line::Card).chain([Line::Cancel]).collect();
            (self.at, self.reading, self.note) = (None, false, String::new());
            return Went::Shown;
        }
        match at.parent().filter(|above| self.is_inside(above)) {
            Some(above) => self.enter(above.into(), at.file_name().and_then(|name| name.to_str()).map(String::from)),
            // That card was taken out.
            None => self.enter(self.cards[0].clone(), None),
        }
    }

    fn choose(&mut self) -> Went {
        let place = |path: &Path| Went::Done(path.to_str().map(String::from));
        match (self.lines.get(self.focus).cloned(), self.at.clone()) {
            (Some(Line::Use), Some(at)) => place(&at),
            (Some(Line::File(name)), Some(at)) => place(&at.join(name)),
            (Some(Line::Folder(name)), Some(at)) => self.enter(at.join(name), None),
            (Some(Line::Card(n)), _) => self.enter(self.cards[n].clone(), None),
            (Some(Line::Page(page, _)), _) => {
                self.show_page(page, None);
                Went::Shown
            }
            (Some(Line::Up | Line::Cards | Line::Cancel), _) => self.up(),
            _ => Went::Stayed,
        }
    }

    /// Single steps wrap around at the ends, longer ones stop there.
    fn step(&mut self, by: isize) -> Went {
        let (to, count) = (self.focus as isize + by, self.lines.len() as isize);
        self.focus = if by.abs() == 1 { to.rem_euclid(count) } else { to.clamp(0, count - 1) } as usize;
        Went::Stayed
    }
}

/// The end of a path that is too long for its line.
fn tail(path: &str, most: usize) -> String {
    let count = path.chars().count();
    if count <= most { path.into() } else { format!("…{}", path.chars().skip(count + 1 - most).collect::<String>()) }
}

/// How far a list of `rows` is scrolled so that row `at` is in view, with one more row beyond it. In pixels.
fn reveal(top: f32, high: f32, row: f32, rows: usize, at: usize) -> f32 {
    let (y, spare) = (at as f32 * row, if high > 3.0 * row { row } else { 0.0 });
    let near = (y + row + spare - high).max(top.min(y - spare));
    near.clamp(0.0, (rows as f32 * row - high).max(0.0))
}

/// The page on one screen.
struct View {
    size: Size,
    ui: Ui<usize>,
    /// Sizes in pixels of a letter, a row and the room for the rows, which is measured.
    em: f32,
    row: f32,
    high: f32,
    top: f32,
    /// The focus moved last, not the list, so it is kept in view.
    follows: bool,
    stale: bool,
    /// The screen shows other lines than there are now.
    old: bool,
    #[cfg(target_os = "linux")]
    painter: Option<(u32, mdui::gles::Painter)>,
}

impl View {
    fn new(size: Size) -> View {
        // As the app's menus: `page::screen_size` and `notes::new_ui` there.
        let (width, height, ratio) = (size.width as f32, size.height as f32, size.per_mm * 25.4 / 160.0);
        let letters = (height / ratio * 0.0416).clamp(15.0, 24.0);
        let em = letters * ratio;
        let screen = mdui::Screen { width, height, unit: em / 4.5, ratio };
        let ui = Ui::new(screen, None, &[STYLE, &format!(".out {{ font-size: {letters}px; }}")], (0.0, 0.0, "")).expect("the styles are our own");
        View {
            size,
            ui,
            em,
            row: (2.15 * em).round(),
            high: 0.7 * height,
            top: 0.0,
            follows: true,
            stale: true,
            old: true,
            #[cfg(target_os = "linux")]
            painter: None,
        }
    }

    /// The page opens, or has other lines.
    fn anew(&mut self) {
        self.ui.touch_cancel();
        (self.top, self.follows, self.stale, self.old) = (0.0, true, true, true);
    }

    fn scrolled(&mut self) {
        if let Some(list) = self.ui.scrolled(|_| true) {
            self.top = list.at;
        }
        (self.follows, self.stale) = (false, true);
    }

    fn show(&mut self, walk: &Walk) {
        (self.stale, self.old) = (false, false);
        let rows = walk.lines.len();
        for _ in 0..3 {
            if self.follows {
                self.top = reveal(self.top, self.high, self.row, rows, walk.focus);
            }
            self.describe(walk);
            let Some(list) = self.ui.scrolled(|_| true) else { break };
            let room = list.bottom - list.top;
            let measured = (room - self.high).abs() >= 0.5;
            self.high = room;
            // The rows were drawn for `top`, so the list is scrolled to match.
            let to = self.top.clamp(0.0, list.hidden);
            let past = std::mem::replace(&mut self.top, to) != to;
            let moved = (list.at - to).abs() >= 0.5 && self.ui.scroll(|_| true, to - list.at);
            if !(measured || past || moved) {
                break;
            }
        }
        if self.ui.is_full() {
            // By the letters of all the folders before.
            self.ui.empty_atlas();
            self.describe(walk);
        }
    }

    /// Only the rows in view are described, with an empty box for all above and another for all below.
    fn describe(&mut self, walk: &Walk) {
        let (row, rows) = (self.row, walk.lines.len());
        let first = ((self.top / row).floor().max(0.0) as usize).min(rows);
        let last = (first + (self.high / row).ceil() as usize + 1).min(rows);
        let most = (self.size.width as f32 / (0.6 * self.em)) as usize;
        let title = walk.at.as_ref().map_or(walk.title.into(), |at| tail(&at.to_string_lossy(), most));
        let tall = |rows: usize| Own { height: Some(rows as f32 * row), ..Own::default() };
        self.ui.show(|p: &mut Page<usize>| {
            p.el("div", &["out"], |p| {
                p.el("div", &["top"], |p| p.say("div", &["name"], &title));
                p.el("div", &["rows"], |p| {
                    p.sized("div", &["room"], tall(first), |_| {});
                    for (n, line) in walk.lines.iter().enumerate().take(last).skip(first) {
                        let kind = match line {
                            Line::Use => "use",
                            Line::File(_) => "file",
                            _ => "",
                        };
                        p.press_sized("div", &["row", kind, when(n == walk.focus, "on")], tall(1), n, |p| {
                            p.say("div", &["name"], line.label());
                            if matches!(line, Line::Folder(_) | Line::Card(_)) {
                                p.say("div", &["more"], "›");
                            }
                        });
                    }
                    p.sized("div", &["room"], tall(rows - last), |_| {});
                });
                if !walk.note.is_empty() {
                    p.say("div", &["under"], &walk.note);
                }
                p.el("div", &["foot"], |p| {
                    let mut does = |buttons: &[&str], words: &str| {
                        p.el("div", &["does"], |p| {
                            buttons.iter().for_each(|button| p.say("div", &["kbd"], button));
                            p.say("div", &[], words);
                        });
                    };
                    does(&["A"], walk.lines.get(walk.focus).map_or("", Line::does));
                    does(&["B"], if walk.at.as_ref().is_some_and(|at| walk.cards.len() > 1 || !walk.is_top(at)) { "Back" } else { "Cancel" });
                    if rows > FAR as usize {
                        does(&["L1", "R1"], "10 rows");
                    }
                });
            });
        });
    }

    fn draw(&mut self, walk: &Walk, canvas: &mut dyn Canvas) {
        if self.stale {
            self.show(walk);
        }
        #[cfg(target_os = "linux")]
        {
            let (Size { width, height, .. }, context) = (canvas.size(), canvas.context());
            if self.painter.as_ref().is_none_or(|(made, _)| *made != context) {
                // SAFETY: a canvas is only there while its context is current.
                self.painter = match unsafe { mdui::gles::Painter::new(self.ui.drawn().1) } {
                    Ok(painter) => Some((context, painter)),
                    Err(why) => {
                        mdhost::note(&format!("picker: {why}"));
                        None
                    }
                };
            }
            if let Some((_, painter)) = &mut self.painter {
                let (list, atlas) = self.ui.drawn();
                // SAFETY: as above.
                return unsafe { painter.draw(list, atlas, width, height) };
            }
        }
        canvas.clear();
    }
}

/// The host's functions, but for the picking of files and folders.
struct Between {
    shell: Arc<dyn Shell>,
    /// Requests that the page answers.
    asked: Mutex<Vec<Ask>>,
    /// The picked ROM folders. One that is not there, as when its card is out, counts as empty. Otherwise the list of games
    /// would say at every start that a folder cannot be read. If the list has games from it, it says that those are
    /// unavailable. A folder that is there and cannot be read stays an error.
    roms: Vec<String>,
}

impl Shell for Between {
    fn ask(&self, ask: Ask) {
        if matches!(ask, Ask::PickFolder { .. } | Ask::PickFile { .. }) {
            // The app asks only while the host has called it, so `Picker` sees this at once.
            self.asked.lock().unwrap_or_else(|e| e.into_inner()).push(ask);
        } else {
            self.shell.ask(ask);
        }
    }

    fn wake(&self) {
        self.shell.wake();
    }

    fn give_way(&self) {
        self.shell.give_way();
    }

    fn can_pick_bios(&self) -> bool {
        true
    }

    fn list(&self, folder: &str) -> io::Result<Vec<Entry>> {
        match self.shell.list(folder) {
            Err(why) if why.kind() == io::ErrorKind::NotFound && self.roms.iter().any(|rom| rom == folder) => Ok(Vec::new()),
            listed => listed,
        }
    }

    fn open(&self, file: &str, how: How) -> io::Result<File> {
        self.shell.open(file, how)
    }

    fn updates(&self) -> Option<&dyn mdhost::update::Updates> {
        self.shell.updates()
    }

    fn stopped(&self, version: &str) -> Option<String> {
        self.shell.stopped(version)
    }
}

/// The open page.
struct Open {
    tag: u16,
    walk: Walk,
    /// It only tells something, and any button closes it.
    tells: bool,
    /// The buttons pressed since it opened, by controller.
    held: Vec<(i32, u32)>,
    navigator: Navigator,
}

struct Picker {
    program: Box<dyn Program>,
    shell: Arc<Between>,
    /// The top folder of the first memory card.
    card: PathBuf,
    /// The folder of the last choice.
    last: Option<PathBuf>,
    open: Option<Open>,
    sizes: [Option<Size>; 2],
    /// The page is on every screen, because not every one of them takes touches. Kept once made, with what it has on the GPU.
    views: [Option<View>; 2],
    /// The page was drawn over the app's last picture (`Program::draw`).
    covered: [bool; 2],
    /// Fingers that came down on the page. The app never hears of them.
    fingers: Vec<(Screen, i32)>,
    gliding: bool,
    begun: Instant,
    ticked: Instant,
    /// The number of the last folder that was to be listed. Lists of earlier ones are ignored.
    reads: u32,
    tell: Sender<(u32, Listed)>,
    news: Receiver<(u32, Listed)>,
}

/// Makes the app with the page around it, for `mdhost::linux::run`.
pub fn make(about: About, shell: Arc<dyn Shell>) -> Box<dyn Program> {
    // The ROM files are in `<card>/roms/megadrive`.
    let card = about.roms.first().and_then(|roms| roms.parent()?.parent()).unwrap_or(&about.data).to_path_buf();
    let shell = Arc::new(Between { shell, asked: Mutex::default(), roms: folders::enter(&about.data, &about.roms) });
    let (tell, news) = channel();
    Box::new(Picker {
        program: mdcompanion::app::make(about, shell.clone()),
        shell,
        card,
        last: None,
        open: None,
        sizes: [None; 2],
        views: [None, None],
        covered: [false; 2],
        fingers: Vec::new(),
        gliding: false,
        begun: Instant::now(),
        ticked: Instant::now(),
        reads: 0,
        tell,
        news,
    })
}

/// The host's buttons as the menus take them, with the left stick as the D-pad.
fn common(bits: u32) -> Pad {
    const NUMBERS: [(u32, u32); 8] =
        [(pad::A, 0), (pad::B, 1), (pad::L1, 4), (pad::R1, 5), (pad::UP, 12), (pad::DOWN, 13), (pad::LEFT, 14), (pad::RIGHT, 15)];
    let bits = bits | bits / pad::LEFT_STICK & 0b1111;
    Pad { buttons: NUMBERS.iter().filter(|(button, _)| bits & button != 0).fold(0, |all, (_, n)| all | 1 << n), ..Pad::default() }
}

impl Picker {
    /// Opens the page if the app asked for it.
    fn take_asks(&mut self) {
        let asked = std::mem::take(&mut *self.shell.asked.lock().unwrap_or_else(|e| e.into_inner()));
        for ask in asked {
            let (tag, files, tells) = match ask {
                Ask::PickFolder { tag, write } => (tag, false, write),
                Ask::PickFile { tag } => (tag, true, false),
                _ => continue,
            };
            if self.open.is_some() {
                self.program.event(Event::Picked { tag, place: None });
                continue;
            }
            self.program.event(Event::LetGo(None));
            self.program.sleep();
            let mut walk = Walk::new(cards(&self.card), files);
            let went = if tells {
                (walk.title, walk.note) = ("Sync folder", NO_SYNC.into());
                Went::Shown
            } else {
                walk.begin(self.last.as_ref())
            };
            self.open = Some(Open { tag, walk, tells, held: Vec::new(), navigator: Navigator::default() });
            self.fingers.clear();
            self.covered = [true; 2];
            for screen in [Screen::Main, Screen::Second] {
                self.fit(screen);
                #[cfg(target_os = "linux")]
                {
                    let view = self.views[screen as usize].as_mut();
                    if let Some((_, painter)) = view.and_then(|view| view.painter.as_mut()) {
                        painter.forget();
                    }
                }
            }
            self.go(went);
        }
    }

    /// Gives a screen a view of its size.
    fn fit(&mut self, screen: Screen) {
        let Some(size) = self.sizes[screen as usize] else { return };
        let view = &mut self.views[screen as usize];
        if view.as_ref().is_none_or(|view| view.size != size) {
            #[cfg(target_os = "linux")]
            let painter = view.take().and_then(|view| view.painter);
            #[cfg_attr(not(target_os = "linux"), allow(unused_mut))]
            let mut new = View::new(size);
            #[cfg(target_os = "linux")]
            {
                new.painter = painter;
            }
            *view = Some(new);
        }
        view.iter_mut().for_each(View::anew);
    }

    fn go(&mut self, went: Went) {
        match went {
            Went::Stayed => self.views.iter_mut().flatten().for_each(|view| (view.follows, view.stale) = (true, true)),
            Went::Shown => self.views.iter_mut().flatten().for_each(View::anew),
            Went::Read(folder) => {
                self.views.iter_mut().flatten().for_each(View::anew);
                self.reads += 1;
                let files = self.open.as_ref().is_some_and(|open| open.walk.files);
                let (number, tell, shell) = (self.reads, self.tell.clone(), self.shell.clone());
                std::thread::spawn(move || {
                    shell.give_way();
                    let _ = tell.send((number, list(&folder, files)));
                    shell.wake();
                });
            }
            Went::Done(place) => {
                let Some(open) = self.open.take() else { return };
                if place.is_some() {
                    self.last = open.walk.at;
                }
                self.gliding = false;
                self.program.wake();
                // What is held now was meant for the page.
                self.program.event(Event::LetGo(None));
                self.program.event(Event::Picked { tag: open.tag, place });
            }
        }
    }

    fn up(&mut self) {
        if let Some(open) = &mut self.open {
            // A card may have come or gone.
            open.walk.cards = cards(&self.card);
            let went = open.walk.up();
            self.go(went);
        }
    }

    fn choose(&mut self) {
        let Some(open) = &mut self.open else { return };
        if matches!(open.walk.lines.get(open.walk.focus), Some(Line::Up | Line::Cards | Line::Cancel)) {
            return self.up();
        }
        let went = open.walk.choose();
        self.go(went);
    }

    /// Does what the held buttons ask for, again while a direction is held.
    fn work(&mut self) {
        let now = self.begun.elapsed().as_millis() as u64;
        let Some(open) = &mut self.open else { return };
        let pad = common(open.held.iter().fold(0, |all, (_, bits)| all | bits));
        for nav in open.navigator.update(&pad, now) {
            let Some(open) = &mut self.open else { return };
            let by = match nav {
                Nav::Up => -1,
                Nav::Down => 1,
                Nav::Left | Nav::PreviousTab => -FAR,
                Nav::Right | Nav::NextTab => FAR,
                // A second press while a folder is read must not lead out of it.
                Nav::Choose if open.walk.reading => continue,
                // A finger scrolled the list, so the marked line may be out of view. The first press brings it back.
                Nav::Choose if self.views.iter().flatten().any(|view| !view.follows) => {
                    self.go(Went::Stayed);
                    continue;
                }
                Nav::Choose => {
                    self.choose();
                    continue;
                }
                Nav::Back => {
                    self.up();
                    continue;
                }
                _ => continue,
            };
            let went = open.walk.step(by);
            self.go(went);
        }
    }

    fn button(&mut self, pad: i32, button: u32, down: bool) {
        let Some(open) = &mut self.open else { return };
        if open.tells && down {
            return self.go(Went::Done(None));
        }
        let at = open.held.iter().position(|(device, _)| *device == pad).unwrap_or_else(|| {
            open.held.push((pad, 0));
            open.held.len() - 1
        });
        let bits = &mut open.held[at].1;
        *bits = if down { *bits | button } else { *bits & !button };
        self.work();
    }

    /// Notes a finger on the page, or one that was on it when it closed. False for one that the page knows nothing of.
    fn finger(&mut self, screen: Screen, finger: i32, touch: Touch) -> bool {
        let at = self.fingers.iter().position(|known| *known == (screen, finger));
        match (touch, at) {
            (Touch::Down, None) if self.open.is_some() => self.fingers.push((screen, finger)),
            (Touch::Up | Touch::Cancel, Some(at)) => {
                self.fingers.swap_remove(at);
            }
            _ => {}
        }
        at.is_some() || touch == Touch::Down && self.open.is_some()
    }

    fn touch(&mut self, screen: Screen, finger: i32, touch: Touch, x: f32, y: f32) {
        let seconds = self.begun.elapsed().as_secs_f64();
        let (Some(open), Some(view)) = (&mut self.open, &mut self.views[screen as usize]) else { return };
        let number = finger as u32;
        match touch {
            Touch::Down if view.old => {}
            Touch::Down => view.ui.finger_down(number, x, y, seconds),
            Touch::Move => {
                if view.ui.finger_move(number, x, y, seconds) == Did::Again {
                    view.scrolled();
                }
            }
            Touch::Up if open.tells => self.go(Went::Done(None)),
            Touch::Up => {
                (self.gliding, self.ticked) = (true, Instant::now());
                if let Did::Pressed(line) = view.ui.finger_up(number, x, y, seconds) {
                    open.walk.focus = line;
                    self.choose();
                }
            }
            Touch::Cancel => view.ui.touch_cancel(),
        }
    }

    fn tick(&mut self) {
        let since = std::mem::replace(&mut self.ticked, Instant::now()).elapsed().as_secs_f32().min(0.05);
        self.gliding = false;
        for view in self.views.iter_mut().flatten() {
            if view.ui.tick(since) {
                view.scrolled();
                self.gliding = true;
            }
        }
        self.work();
    }

    /// Takes the lists of folders that were read.
    fn hear(&mut self) {
        while let Ok((number, listed)) = self.news.try_recv() {
            let Some(open) = self.open.as_mut().filter(|open| open.walk.reading && number == self.reads) else { continue };
            open.walk.found(listed);
            self.go(Went::Shown);
        }
    }
}

impl Program for Picker {
    fn next(&mut self) -> Next {
        match &self.open {
            None => self.program.next(),
            Some(_) if self.gliding => Next::After(GLIDE),
            Some(open) if open.held.iter().any(|(_, bits)| *bits != 0) => Next::After(HOLD),
            Some(_) => Next::Event,
        }
    }

    fn event(&mut self, event: Event) {
        match event {
            Event::Touch { screen, finger, touch, x, y } => {
                let ours = self.finger(screen, finger, touch);
                if self.open.is_none() {
                    if !ours {
                        self.program.event(event);
                    }
                } else if ours {
                    self.touch(screen, finger, touch, x, y);
                }
            }
            Event::Screen { screen, size } => {
                self.sizes[screen as usize] = size;
                self.program.event(event);
                if self.open.is_some() {
                    self.covered[screen as usize] = true;
                    self.fit(screen);
                }
            }
            _ if self.open.is_none() => self.program.event(event),
            Event::Button { pad, button, down } => self.button(pad, button, down),
            Event::LetGo(pad) => {
                if let Some(open) = &mut self.open {
                    open.held.retain(|(device, _)| pad.is_some_and(|pad| pad != *device));
                }
                // The navigator sees that nothing is held.
                self.work();
            }
            Event::Back => self.up(),
            Event::Key { .. } | Event::Typed { .. } => {}
            Event::Time => self.tick(),
            Event::Woken => {
                self.hear();
                self.program.event(event);
            }
            _ => self.program.event(event),
        }
        self.take_asks();
    }

    fn frame(&mut self, step: &Step, sound: &mut Vec<[i16; 2]>) {
        if self.open.is_none() {
            self.program.frame(step, sound);
            self.take_asks();
        }
    }

    fn changed(&mut self, screen: Screen) -> bool {
        let at = screen as usize;
        match &self.open {
            Some(_) => self.views[at].as_ref().is_some_and(|view| view.stale),
            None => self.program.changed(screen) || self.covered[at],
        }
    }

    fn draw(&mut self, screen: Screen, canvas: &mut dyn Canvas) {
        let at = screen as usize;
        match (&self.open, &mut self.views[at]) {
            (Some(open), Some(view)) => return view.draw(&open.walk, canvas),
            (Some(_), None) => return canvas.clear(),
            _ => {}
        }
        if std::mem::take(&mut self.covered[at]) {
            // The app draws only what changed since its own last picture, unless the size is another one. So it draws once for
            // another size first, and then everything.
            self.program.draw(screen, &mut Lower(&mut *canvas));
        }
        self.program.draw(screen, canvas);
    }

    fn sleep(&mut self) {
        self.program.sleep();
    }

    fn wake(&mut self) {
        // Behind the page the app sleeps on.
        if self.open.is_none() {
            self.program.wake();
            self.take_asks();
        }
    }
}

/// A canvas that says it is one pixel lower than it is.
struct Lower<'a>(&'a mut dyn Canvas);

impl Canvas for Lower<'_> {
    fn size(&self) -> Size {
        let size = self.0.size();
        Size { height: size.height - 1, ..size }
    }

    fn context(&self) -> u32 {
        self.0.context()
    }

    fn picture(&mut self, picture: &Picture) {
        self.0.picture(picture);
    }

    fn show(&mut self, at: Area) {
        self.0.show(at);
    }

    fn clear(&mut self) {
        self.0.clear();
    }

    fn look(&mut self, look: Look) {
        self.0.look(look);
    }

    fn prepare(&mut self, width: usize, height: usize) {
        self.0.prepare(width, height);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folders(names: &[&str]) -> Listed {
        Ok(names.iter().map(|name| Line::Folder(name.to_string())).collect())
    }

    #[test]
    fn a_folder_is_chosen_with_the_buttons() {
        let mut walk = Walk::new(vec!["/data".into()], false);
        assert_eq!(walk.begin(None), Went::Read("/data".into()));
        walk.found(folders(&["bios", "roms"]));
        assert_eq!(walk.lines[..2], [Line::Use, Line::Cancel]);
        assert_eq!(walk.focus, 2);
        walk.step(1);
        assert_eq!(walk.choose(), Went::Read("/data/roms".into()));
        walk.found(folders(&[]));
        assert_eq!((walk.lines.as_slice(), walk.focus), (&[Line::Use, Line::Up][..], 0));
        // Up again, with the focus on the folder before.
        assert_eq!(walk.up(), Went::Read("/data".into()));
        walk.found(folders(&["bios", "roms"]));
        assert_eq!(walk.lines[walk.focus], Line::Folder("roms".into()));
        // From the last line to the first.
        walk.step(1);
        assert_eq!(walk.choose(), Went::Done(Some("/data".into())));
        // Nothing above the card.
        assert_eq!(walk.up(), Went::Done(None));
    }

    #[test]
    fn two_cards_and_one_that_is_taken_out() {
        let mut walk = Walk::new(vec!["/data".into(), "/card".into()], true);
        let last = PathBuf::from("/card/roms");
        assert_eq!(walk.begin(Some(&last)), Went::Read(last.clone()));
        walk.found(Err(io::ErrorKind::PermissionDenied.into()));
        assert_eq!(walk.lines, [Line::Up]);
        assert_eq!(walk.up(), Went::Read("/card".into()));
        assert_eq!(walk.up(), Went::Shown);
        assert_eq!((walk.lines.as_slice(), walk.focus), (&[Line::Card(0), Line::Card(1), Line::Cancel][..], 1));
        assert_eq!(walk.choose(), Went::Read("/card".into()));
        walk.cards.pop();
        assert_eq!(walk.up(), Went::Read("/data".into()));
        // A folder outside the cards is no place to begin.
        assert_eq!(walk.begin(Some(&last)), Went::Read("/data".into()));
        assert_eq!(["/run/sd2/roms\n", "/roms", "roms", ""].map(second_card), [Some(PathBuf::from("/run/sd2")), None, None, None]);
    }

    #[test]
    fn long_lists_move_and_scroll() {
        let mut walk = Walk::new(vec!["/data".into()], true);
        walk.lines = (0..30).map(|n| Line::File(n.to_string())).collect();
        let mut to = |by| {
            walk.step(by);
            walk.focus
        };
        assert_eq!([to(-1), to(1), to(FAR), to(FAR), to(FAR), to(-FAR)], [29, 0, 10, 20, 29, 19]);
        // Ten rows in view: one more beyond the focus, and no further than the ends.
        assert_eq!([0, 8, 9, 29].map(|at| reveal(0.0, 100.0, 10.0, 30, at)), [0.0, 0.0, 10.0, 200.0]);
        assert_eq!(reveal(200.0, 100.0, 10.0, 30, 15), 140.0);
        assert_eq!(reveal(50.0, 100.0, 10.0, 3, 2), 0.0);
        assert_eq!([tail("/data/roms", 10), tail("/data/roms", 6)], ["/data/roms", "…/roms"]);
    }

    #[test]
    fn a_long_folder_has_pages() {
        let mut walk = Walk::new(vec!["/data".into()], false);
        walk.most = 2;
        let page = |to, words: &str| Line::Page(to, words.into());
        let folder = |name: &str| Line::Folder(name.into());
        walk.begin(None);
        walk.found(folders(&["a", "b", "c", "d", "e"]));
        assert_eq!(walk.lines, [Line::Use, Line::Cancel, folder("a"), folder("b"), page(1, "More (3 to 4)")]);
        walk.focus = 4;
        assert_eq!(walk.choose(), Went::Shown);
        assert_eq!(walk.lines[2..], [page(0, "Back (1 to 2)"), folder("c"), folder("d"), page(2, "More (5 to 5)")]);
        assert_eq!((walk.lines[0].clone(), walk.focus), (Line::Use, 3));
        walk.focus = 5;
        walk.choose();
        assert_eq!(walk.lines[2..], [page(1, "Back (3 to 4)"), folder("e")]);
        // Into a folder of the last page and up again: the same page, the same line.
        assert_eq!(walk.choose(), Went::Read("/data/e".into()));
        walk.found(folders(&[]));
        assert_eq!(walk.up(), Went::Read("/data".into()));
        walk.found(folders(&["a", "b", "c", "d", "e"]));
        assert_eq!(walk.lines[walk.focus], folder("e"));
        walk.focus = 2;
        walk.choose();
        assert_eq!(walk.lines[walk.focus], folder("c"));
        walk.focus = 0;
        assert_eq!(walk.choose(), Went::Done(Some("/data".into())));
    }

    #[test]
    fn only_folders_or_files_too() {
        let root = std::env::temp_dir().join(format!("mdlinux-picker-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        for name in ["Disc 10", "disc 2", ".hidden"] {
            fs::create_dir_all(root.join(name)).unwrap();
        }
        fs::write(root.join("a.bin"), b"").unwrap();
        let all = [Line::Folder("disc 2".into()), Line::Folder("Disc 10".into()), Line::File("a.bin".into())];
        assert_eq!(list(&root, false).unwrap(), all[..2]);
        assert_eq!(list(&root, true).unwrap(), all);
        assert!(list(&root.join("gone"), true).is_err());
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn the_styles_are_understood() {
        for (width, height, per_mm) in [(640, 480, 7.9), (1024, 768, 10.0)] {
            let mut view = View::new(Size { width, height, per_mm });
            let mut walk = Walk::new(vec!["/data".into()], false);
            walk.begin(None);
            walk.found(Ok((0..MOST).map(|n| Line::Folder(format!("Folder {n}"))).collect()));
            walk.focus = MOST;
            view.show(&walk);
            assert_eq!(view.ui.faults(), []);
            let [_, top, _, high] = view.ui.rect(&MOST).unwrap();
            assert!(top > 0.0 && top + high <= height as f32);
        }
    }

    #[test]
    fn the_left_stick_is_the_d_pad() {
        assert_eq!(common(pad::LEFT_STICK * pad::DOWN), common(pad::DOWN));
        assert_eq!(common(pad::A | pad::RIGHT_STICK * pad::UP).buttons, 1);
    }
}
