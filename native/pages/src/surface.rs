// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of a game: its pages, the row at the bottom with the page's name, and the list of all pages. A
//! game supplies the trait `Game`; everything else is here.

use crate::beside::Helper;
use crate::console::Console;
use crate::explored::Cells;
use crate::gamestyle;
use crate::keep::Kept;
use crate::nav::{Entry, Kind, Nav, Wanted};
use crate::textbox::{self, Key, Question, TextBox};
use mdui::{when, Album, Colour, Did, Gesture, List, Look, Page, PictureId, Screen, SheetError, Tap, Ui};
use std::collections::HashMap;
use std::sync::OnceLock;

/// What pressing something asks for.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Act<A> {
    /// Something of the game's own pages.
    Do(A),
    Open(&'static str),
    /// To the next page or the one before.
    Step(isize),
    /// The list of all pages, or back.
    List,
    /// Something of a page that every game has, by the number `Extra` gave it.
    Extra(u32),
    /// A key of the text box.
    Write(Key),
}

/// What a page wants done in the running game. The program passes it on as a touch, between two frames.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Wish {
    /// A place on the game's map was tapped, in its pixels.
    Map { x: i32, y: i32 },
    /// Something was pressed, in the game's own words.
    Press { what: &'static str, numbers: [i32; 2] },
}

/// The style of a game's pages, in CSS.
pub struct Style {
    pub sheets: &'static [&'static str],
    /// The font sizes of plain text and of headings in the game's own look, in layout units.
    pub letters: [f32; 2],
    /// Rules for the game's own look, which go before all others. The page is inside an element of the style `look`.
    pub look: &'static [&'static str],
}

/// What the pages can say now of something a game does by itself.
#[derive(Clone, Debug, Default, PartialEq)]
pub enum Now {
    /// Only when it happens can be told.
    #[default]
    Unknown,
    /// This copy does not have it.
    Absent,
    /// What is chosen, from the field that the page draws by.
    Chosen(String),
}

pub trait Game {
    /// What can be pressed on them.
    type Ask: Clone + PartialEq;

    const STYLE: Style;

    /// The game offers to hide land that the player has not seen in the widescreen picture; `seen` says what they have.
    const HIDES_UNSEEN: bool = false;

    /// The page a new game begins with, where it is not the first of `entries`.
    const FIRST: &'static str = "";

    /// The page for the empty space at the left of the picture on a device with one screen, if there is one. It is not
    /// one of `entries`.
    const STRIP: &'static str = "";

    /// Called after every frame.
    fn after_frame(&mut self, console: &Console, kept: &mut Kept);

    /// Called before `after_frame` with what that very frame's picture shows in widescreen: how many columns to the left
    /// and to the right of the console's own picture hold a scene, 0 for black and wherever it is not known, and the
    /// figures drawn, by the addresses of the game's records in work RAM.
    fn beside(&mut self, _sides: [i32; 2], _figures: &[i32]) {}

    /// Called before `after_frame` when the game wrote to its battery RAM in that frame.
    fn save_written(&mut self) {}

    /// The player changed a choice of the pages while no frame is played; `console` is as it stands. Nothing may be taken
    /// as played or loaded. True when what the pages show was made anew.
    fn choices_changed(&mut self, _console: &Console, _kept: &mut Kept) -> bool {
        false
    }

    /// What the player has seen of the map that is up, in cells of 8 pixels; None: nothing yet.
    fn seen(&self) -> Option<&Cells> {
        None
    }

    /// The parts of the game's own status display that page `id` shows now, with values just read: a bit each, as the
    /// game's picture numbers them. While they stand on a second screen, the picture leaves them out. In doubt 0.
    fn status_shown(&self, _id: &str) -> u8 {
        0
    }

    /// Of the entry `key` in the game's list of what it does by itself.
    fn added_now(&self, _key: &str) -> Now {
        Now::Unknown
    }

    /// The game's own look, once it has shown it. It may change at any time.
    fn look(&self) -> Option<&Look> {
        None
    }

    /// The pages that can be opened now, in their order.
    fn entries(&self) -> Vec<Entry>;

    fn wanted(&self) -> Option<Wanted> {
        None
    }

    /// For the small box beside the game on a device with one screen; None while there is no choice to help with.
    fn helper(&self) -> Option<Helper> {
        None
    }

    /// Asks the shelf for the pictures the pages need now. Called before every showing; the shelf makes each only once.
    fn pictures(&self, _shelf: &mut Shelf<Self::Ask>) {}

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut Page<'a, Act<Self::Ask>>);

    /// Something was pressed. Returns the page to open, if it leads to one.
    fn ask(&mut self, ask: Self::Ask, kept: &mut Kept) -> Option<&'static str>;

    /// The same for something that can be dragged and pinched, where the place of the tap may matter.
    fn tapped(&mut self, ask: Self::Ask, _tap: Tap, kept: &mut Kept) -> Option<&'static str> {
        self.ask(ask, kept)
    }

    /// Something the player is to write, asked for by what they pressed. Called after every press; each once.
    fn question(&mut self) -> Option<Question> {
        None
    }

    /// What they wrote. It is not called when they gave up.
    fn answered(&mut self, _text: &str, _kept: &mut Kept) {}

    /// The next thing the pages want of the running game, the oldest first, each once. Called before every frame until
    /// there is none.
    fn wish(&mut self) -> Option<Wish> {
        None
    }

    /// The answer, after every frame: the lines for the player, and whether the game is still being operated.
    fn came(&mut self, _said: &[String], _busy: bool) {}

    /// Whether the pages may look different since this was called last. A game that does not tell has its page written
    /// every fourth frame to see.
    fn changed(&mut self) -> bool {
        true
    }

    /// Something was dragged or pinched, at a time in seconds.
    fn moved(&mut self, _ask: Self::Ask, _gesture: Gesture, _now: f64) {}

    /// What goes into a saved state with the pages, such as the explored parts of the maps. A rewind does not call
    /// `set_state`: the frame number drops instead.
    fn state(&mut self) -> String {
        String::new()
    }

    /// The same from a state just loaded; `frame` is the next one played. Empty for a state without it.
    fn set_state(&mut self, _state: &str, _frame: u64) {}

    /// Whether the pages want a copy of the whole console to run out of sight, for example to read a screen of the game that
    /// the player has not opened. Asked after every frame.
    fn wants_copy(&self) -> bool {
        false
    }

    /// That copy, made between two frames: `state` is what `Genesis::save_state` gives and `load_state` takes.
    fn take_copy(&mut self, _rom: &[u8], _state: &[u8]) {}

    /// Whether a page looks different a moment later though the game did nothing, for example while a map returns to the
    /// player.
    fn moving(&self, _now: f64) -> bool {
        false
    }
}

/// Pictures by name, made once.
pub struct Shelf<'u, A> {
    ui: &'u mut Ui<Act<A>>,
    all: &'u mut HashMap<String, PictureId>,
}

impl<A: Clone + PartialEq> Shelf<'_, A> {
    /// Makes the picture unless it exists. Whatever changes a picture must be part of its name.
    pub fn add(&mut self, name: &str, width: usize, height: usize, pixel: impl Fn(usize, usize) -> Colour) {
        if !self.all.contains_key(name) {
            self.all.insert(name.to_string(), self.ui.add_picture(width, height, pixel));
        }
    }
}

/// The pages that every game has beside its own, which the program writes: its saved states, its Tweaks.
pub trait Extra {
    /// Makes the pictures of the page about to be shown. `anew`: those made before are gone.
    fn pictures(&mut self, _page: &str, _album: &mut dyn Album, _anew: bool) {}

    /// Describes one of them. What is pressed on it comes back by its number.
    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut Page<'a, u32>);
}

/// Those pages, and their style in CSS.
#[derive(Clone, Default)]
pub struct Extras {
    pub entries: Vec<Entry>,
    pub sheet: &'static str,
    /// Rules for a game's own look.
    pub look: &'static str,
}

/// For a surface without such pages.
struct Without;

impl Extra for Without {
    fn page<'a>(&'a self, _: &str, _: Room<'a>, _: &mut Page<'a, u32>) {}
}

/// The room a page has, in pixels of the screen, and what else it may need to know.
#[derive(Clone, Copy)]
pub struct Room<'a> {
    pub width: f32,
    pub height: f32,
    /// Pixels to a layout unit, `var(--mm)` and `var(--u)` in the styles, and to a pixel of the styles, `px`.
    pub unit: f32,
    pub ratio: f32,
    /// In seconds.
    pub now: f64,
    /// The game's own look, while it is worn.
    pub look: Option<&'a Look>,
    pictures: &'a HashMap<String, PictureId>,
}

impl Room<'_> {
    /// A whole screen as the room of a page, without a look and without pictures.
    pub fn plain(screen: Screen, now: f64) -> Room<'static> {
        static NONE: OnceLock<HashMap<String, PictureId>> = OnceLock::new();
        let Screen { width, height, unit, ratio } = screen;
        Room { width, height, unit, ratio, now, look: None, pictures: NONE.get_or_init(HashMap::new) }
    }

    /// Layout units across.
    pub fn units(&self) -> f32 {
        self.width / self.unit
    }

    pub fn picture(&self, name: &str) -> Option<PictureId> {
        self.pictures.get(name).copied()
    }
}

/// The margin round a page and the height of the bottom row, in layout units.
pub const MARGIN: f32 = 1.6;
const ROW: f32 = 9.5;
/// The width, in layout units, from which the row at the bottom has room for all its words.
const ROOMY: f32 = 100.0;
/// A swipe over a page is at least this many units long, and at most half as far up or down.
const SWIPE: f32 = 12.0;
/// The width one button of the list needs at least, in units.
const BUTTON: f32 = 51.0;

const STYLE: &str = "
.pp-surface { width: 100%; height: 100%; display: flex; flex-direction: column; overflow: hidden; background: #10131a; color: #dfe4ec; font-size: calc(var(--mm) * 4.5); line-height: calc(var(--mm) * 6); }
.pp-body { box-sizing: border-box; flex: 1; min-height: 0; padding: calc(var(--mm) * 1.6); overflow: hidden; }
.pp-nav { flex: none; display: flex; align-items: center; gap: calc(var(--mm) * 0.8); height: calc(var(--mm) * 9.5); box-sizing: border-box; padding: calc(var(--mm) * 0.7) calc(var(--mm) * 1); background: #0d1017; border-top: 1px solid #252b38; }
.pp-nav button { flex: none; height: calc(var(--mm) * 8); box-sizing: border-box; border: 1px solid #2b3242; border-radius: calc(var(--mm) * 1.4); background: #171c26; color: #c5cad6; padding: 0; }
.pp-nav .pp-chev { width: calc(var(--mm) * 9); border: none; background: transparent; font-size: calc(var(--mm) * 6); line-height: 1; color: #cfd6e4; align-items: center; }
.pp-nav .pp-name { flex: 1 1 0; min-width: 0; flex-direction: row; align-items: center; justify-content: center; gap: calc(var(--mm) * 1.8); padding: 0 calc(var(--mm) * 2); background: #161b26; border-color: #293040; font-size: calc(var(--mm) * 4.2); }
.pp-title { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: #f3f6fc; font-size: calc(var(--mm) * 4.2); font-weight: 600; line-height: 1.25; }
.pp-action { flex: none; white-space: nowrap; padding-left: calc(var(--mm) * 2); border-left: 1px solid currentColor; }
.pp-arrow { width: calc(var(--mm) * 2); height: calc(var(--mm) * 3.5); }
.pp-cross { width: calc(var(--mm) * 3); height: calc(var(--mm) * 3); }
.pp-list { height: 100%; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.4); overflow: auto; }
.pp-list .line { flex: 1 0 auto; min-height: calc(var(--mm) * 12); max-height: calc(var(--mm) * 34); display: flex; gap: calc(var(--mm) * 1.4); }
.pp-list .part { flex: none; height: 2px; margin: calc(var(--mm) * 0.6) 0; background: currentColor; }
.pp-list button { flex: 1 1 0; min-width: 0; border: 1px solid #2b3242; border-radius: calc(var(--mm) * 1.4); background: #171c26; color: #dfe4ec; padding: calc(var(--mm) * 1.4); line-height: 1.1; text-align: center; }
.pp-list button.on { border-color: #6aa3ff; background: #192a44; color: #fff; font-weight: 600; }
.pp-list button.back { flex: none; min-height: calc(var(--mm) * 12); color: #9aa3b5; background: #121620; }
";

/// The same in a game's own look, for all games.
const LOOK: &str = "
.pp-strip { width: 100%; height: 100%; overflow: hidden; padding: 0; frame: none; background: transparent; }
.pp-strip > * { background: var(--gs-back); }
.themed, .themed .pp-nav { background: var(--gs-back); color: var(--gs-text); font-family: game; }
.themed .pp-nav *, .themed .pp-list * { font-weight: normal; }
.themed .pp-nav .pp-name { font-size: var(--gs-body); background: var(--gs-back); color: var(--gs-text); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); }
.themed .pp-nav .pp-chev { background: transparent; color: var(--gs-text); }
.themed .pp-title { color: var(--gs-text); font-size: var(--gs-body); }
.themed .pp-arrow { width: calc(var(--gs-large) * 0.4); height: calc(var(--gs-large) * 0.7); }
.themed .pp-list button, .themed .pp-list button.on { font-size: var(--gs-large); background: var(--gs-back); color: var(--gs-text); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); }
.themed .pp-list button.on { color: var(--gs-light); }
";

/// Names in `Kept` that every game has: the page last gone to, the look last seen, and whether the
/// player wants it.
const LAST_PAGE: &str = "page";
const LAST_LOOK: &str = "look";
pub(crate) const THEME: &str = "theme";
/// Under this name, "off" when the player does not want the small box beside the game.
pub(crate) const HELPER: &str = "helper";

pub struct Surface<G: Game> {
    pub game: G,
    pub kept: Kept,
    pub nav: Nav,
    ui: Ui<Act<G::Ask>>,
    screen: Screen,
    look: Option<Look>,
    /// The look worn by this surface before the player chose Standard.
    previous_look: Option<Look>,
    pictures: HashMap<String, PictureId>,
    extras: Extras,
    /// The pictures of `Extra` have to be made again.
    anew: bool,
    /// The page `changed` was last asked about, and whether the list of all stood over it.
    asked: (&'static str, bool),
    /// See `Shown::closes`.
    pub(crate) closes: Option<u32>,
    /// The text box, while it is open.
    pub(crate) writing: Option<TextBox>,
    /// What was written for the program.
    pub(crate) written: Option<String>,
    /// Whether the system has an on-screen keyboard, and whether the player asked for it.
    pub(crate) system: (bool, bool),
    /// The page for which the atlas was last emptied because it was full.
    cleared: &'static str,
    /// The page `Game::STRIP`, once it was shown.
    pub(crate) strip: Option<Drawn<G>>,
    strip_look: Option<Look>,
}

pub type Drawn<G> = Ui<Act<<G as Game>::Ask>>;

fn ui<G: Game>(screen: Screen, look: Option<&Look>, extras: &Extras) -> Result<Drawn<G>, SheetError> {
    let style = G::STYLE;
    let sheets: Vec<&str> = [STYLE, textbox::STYLE, extras.sheet].iter().chain(style.sheets).copied().collect();
    let [body, head] = style.letters;
    let dress = format!("{LOOK}{}{}\n.pp-strip {{ fit-word: {}dot; }}", extras.look, style.look.concat(), screen.width);
    Ui::new(screen, look.cloned(), &sheets, (body, head, &dress))
}

impl<G: Game> Surface<G> {
    pub fn new(game: G, screen: Screen, kept: Kept) -> Result<Surface<G>, SheetError> {
        Self::with(game, screen, kept, Extras::default())
    }

    pub fn with(game: G, screen: Screen, kept: Kept, extras: Extras) -> Result<Surface<G>, SheetError> {
        let look = kept.get(LAST_LOOK).filter(|_| kept.is_on(THEME, true)).and_then(Look::read);
        let mut nav = Nav::default();
        nav.start(kept.get(LAST_PAGE).unwrap_or(""), G::FIRST, all(&game, &extras));
        nav.update(all(&game, &extras), None, 0.0);
        let ui = ui::<G>(screen, look.as_ref(), &extras)?;
        Ok(Surface {
            ui,
            game,
            kept,
            nav,
            screen,
            look,
            previous_look: None,
            pictures: HashMap::new(),
            extras,
            anew: true,
            asked: ("", false),
            closes: None,
            writing: None,
            written: None,
            system: (false, false),
            cleared: "",
            strip: None,
            strip_look: None,
        })
    }

    pub fn resize(&mut self, screen: Screen) -> Result<(), SheetError> {
        self.screen = screen;
        self.dress(self.look.clone())
    }

    fn dress(&mut self, look: Option<Look>) -> Result<(), SheetError> {
        self.ui = ui::<G>(self.screen, look.as_ref(), &self.extras)?;
        if look.is_some() {
            self.previous_look = None;
        } else if self.look.is_some() {
            self.previous_look = self.look.take();
        }
        self.look = look;
        self.pictures.clear();
        self.anew = true;
        Ok(())
    }

    /// Called after every frame; `now` is in seconds.
    pub fn after_frame(&mut self, console: &Console, now: f64) {
        self.game.after_frame(console, &mut self.kept);
        if console.frame % 4 == 3 {
            self.update_nav(now);
        }
    }

    /// As `Game::choices_changed`; the pages that can be opened follow at once.
    pub fn choices_changed(&mut self, console: &Console, now: f64) {
        if self.game.choices_changed(console, &mut self.kept) {
            self.update_nav(now);
        }
    }

    /// Whether the page may look different since this was asked last.
    pub fn changed(&mut self) -> bool {
        let page = (self.nav.shown(), self.nav.list);
        self.game.changed() | (std::mem::replace(&mut self.asked, page) != page)
    }

    /// `Game::status_shown` of the page that is up; 0 under the list of all, the text box and a page every game has.
    pub fn status_shown(&self) -> u8 {
        let id = self.nav.shown();
        let covered = self.nav.list || self.writing.is_some() || self.extras.entries.iter().any(|e| e.id == id);
        if covered { 0 } else { self.game.status_shown(id) }
    }

    /// Updates which pages there are, and which one the game calls for.
    fn update_nav(&mut self, now: f64) {
        self.nav.update(all(&self.game, &self.extras), self.game.wanted(), now);
    }

    /// Whether the page must be shown again though the game did nothing.
    pub fn moving(&self, now: f64) -> bool {
        self.game.moving(now)
    }

    /// Takes over the look the game has now. A style that cannot be read leaves the page as it was.
    fn refresh(&mut self) {
        let wanted = self.kept.is_on(THEME, true);
        match self.game.look() {
            _ if !wanted && self.look.is_some() => {
                let _ = self.dress(None);
            }
            Some(look) if wanted && self.look.as_ref() != Some(look) => {
                self.kept.set(LAST_LOOK, &gamestyle::write(look));
                let _ = self.dress(Some(look.clone()));
            }
            // The game may not have shown a window yet. Restore only what this surface wore.
            None if wanted && self.previous_look.is_some() => {
                let _ = self.dress(self.previous_look.clone());
            }
            _ => {}
        }
    }

    /// Describes and lays out the page as it is now.
    pub fn show(&mut self, now: f64) -> &List {
        self.show_with(now, &mut Without)
    }

    /// The same with the pages that every game has.
    pub fn show_with(&mut self, now: f64, extra: &mut dyn Extra) -> &List {
        self.refresh();
        if self.ui.is_full() && self.cleared != self.nav.shown() {
            self.cleared = self.nav.shown();
            let _ = self.dress(self.look.clone());
        }
        extra.pictures(self.nav.shown(), &mut self.ui, std::mem::take(&mut self.anew));
        let extra = &*extra;
        self.game.pictures(&mut Shelf { ui: &mut self.ui, all: &mut self.pictures });
        let Surface { game, nav, ui, screen, look, pictures, extras, closes, writing, system, .. } = self;
        let row = if nav.row() && writing.is_none() { ROW * screen.unit } else { 0.0 };
        let [body, head] = G::STYLE.letters;
        let edge = 2.0 * if look.is_some() && !nav.list { Look::pad(screen.unit, body, head) } else { MARGIN * screen.unit };
        let room = Room {
            width: screen.width - edge,
            height: screen.height - edge - row,
            unit: screen.unit,
            ratio: screen.ratio,
            now,
            look: look.as_ref(),
            pictures,
        };
        let worn = look.is_some();
        ui.show(|p| {
            p.el("div", &["pp-surface", when(worn, "themed")], |p| {
                if let Some(writing) = writing {
                    p.el("div", &["pp-body"], |p| writing.page(p, system.0));
                    return;
                }
                if nav.list {
                    p.el("div", &["pp-body"], |p| list(p, nav, room));
                } else {
                    p.el("div", &["pp-body", when(worn, "look")], |p| match nav.shown() {
                        id if extras.entries.iter().any(|e| e.id == id) => p.part(|p| extra.page(id, room, p), Act::Extra),
                        id => game.page(id, room, p),
                    });
                }
                if nav.row() {
                    bottom(p, nav, *closes, screen.width >= ROOMY * screen.unit);
                }
            });
        });
        ui.list()
    }

    /// Lays out one page alone, without the look: as large as the screen, or as the room inside the look's frame once
    /// the game has shown it.
    pub fn alone(&mut self, id: &str, now: f64) -> Result<Drawn<G>, SheetError> {
        let [body, head] = G::STYLE.letters;
        let frame = if self.game.look().is_some() { 2.0 * Look::pad(self.screen.unit, body, head) } else { 0.0 };
        let Screen { width, height, unit, ratio } = self.screen;
        let screen = Screen { width: width - frame, height: height - frame, unit, ratio };
        let mut alone = ui::<G>(screen, None, &self.extras)?;
        let mut pictures = HashMap::new();
        self.game.pictures(&mut Shelf { ui: &mut alone, all: &mut pictures });
        let Screen { width, height, .. } = screen;
        let room = Room { width, height, unit, ratio, now, look: None, pictures: &pictures };
        alone.show(|p| self.game.page(id, room, p));
        Ok(alone)
    }

    /// Lays out `Game::STRIP` in this much room, with a font size of `em` pixels.
    pub fn strip(&mut self, [width, height]: [f32; 2], em: f32, now: f64) {
        let screen = Screen { width, height, unit: em / G::STYLE.letters[0], ratio: self.screen.ratio };
        // The strip can be visible before the player ever opens a page. Keep its atlas independent.
        let look = self.game.look().or(self.look.as_ref()).or(self.previous_look.as_ref()).filter(|_| self.kept.is_on(THEME, true));
        let same = |ui: &Drawn<G>| {
            let old = ui.screen();
            (old.width, old.height, old.unit, old.ratio) == (width, height, screen.unit, screen.ratio)
        };
        if self.strip_look.as_ref() != look || !self.strip.as_ref().is_some_and(same) {
            self.strip = ui::<G>(screen, look, &self.extras).ok();
            self.strip_look = look.cloned();
        }
        let Some(ui) = &mut self.strip else { return };
        let pictures = HashMap::new();
        let room = Room { width, height, unit: screen.unit, ratio: screen.ratio, now, look, pictures: &pictures };
        ui.show(|p| {
            // The narrow space beside the picture has no allowance for the full page's frame.
            if look.is_some() {
                p.el("div", &["look", "pp-strip"], |p| self.game.page(G::STRIP, room, p));
            } else {
                self.game.page(G::STRIP, room, p);
            }
        });
    }

    pub fn ui(&mut self) -> &mut Ui<Act<G::Ask>> {
        &mut self.ui
    }

    pub(crate) fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    /// Acts on what a finger, the wheel or the controller did; true when the page must be shown again. A press on a page that
    /// every game has is left to the program: `Shown` passes it on.
    pub fn did(&mut self, did: Did<Act<G::Ask>>, now: f64) -> bool {
        match did {
            Did::Nothing => return false,
            Did::Again => self.nav.touch(now),
            Did::Moved(act, gesture) => {
                self.nav.touch(now);
                if let Act::Do(ask) = act {
                    self.game.moved(ask, gesture, now);
                }
            }
            Did::Swept(_) if self.writing.is_some() => return false,
            Did::Swept([x, y]) => {
                if x.abs() < SWIPE * self.screen.unit || y.abs() > x.abs() / 2.0 {
                    return false;
                }
                self.nav.step(if x < 0.0 { 1 } else { -1 }, now);
            }
            Did::Tapped(Act::Do(ask), tap) => {
                self.nav.touch(now);
                let open = self.game.tapped(ask, tap, &mut self.kept);
                self.check_question();
                self.go(open, now);
            }
            Did::Pressed(act) | Did::Tapped(act, _) => self.press(act, now),
        }
        true
    }

    fn press(&mut self, act: Act<G::Ask>, now: f64) {
        self.nav.touch(now);
        let open = match act {
            Act::Do(ask) => {
                let open = self.game.ask(ask, &mut self.kept);
                self.check_question();
                open
            }
            Act::Extra(_) => None,
            Act::Write(key) => {
                self.write(key);
                None
            }
            Act::Open(page) => Some(page),
            Act::Step(by) => {
                self.nav.step(by, now);
                None
            }
            Act::List => {
                if !self.nav.back(now) {
                    self.nav.list = true;
                }
                None
            }
        };
        self.go(open, now);
    }

    /// Opens the text box when the game's pages have a question.
    fn check_question(&mut self) {
        if let Some(question) = self.game.question() {
            self.writing = Some(TextBox::new(question, false));
        }
    }

    pub(crate) fn write(&mut self, key: Key) {
        let Some(writing) = &mut self.writing else { return };
        writing.key(key);
        match key {
            Key::System => self.system.1 = true,
            Key::Done | Key::Cancel => {
                let done = self.writing.take().filter(|_| key == Key::Done);
                match done {
                    Some(done) if done.program => self.written = Some(done.text),
                    Some(done) => self.game.answered(&done.text, &mut self.kept),
                    None => {}
                }
            }
            _ => {}
        }
    }

    /// Opens the page something led to, if any, and remembers the one shown.
    fn go(&mut self, open: Option<&'static str>, now: f64) {
        if let Some(page) = open {
            self.nav.open(page, now);
        }
        if self.nav.entry(self.nav.shown()).is_some_and(|e| e.kind == Kind::Page) {
            self.kept.set(LAST_PAGE, self.nav.shown());
        }
    }
}

/// The game's pages, then those that every game has.
fn all<G: Game>(game: &G, extras: &Extras) -> Vec<Entry> {
    let mut all = game.entries();
    all.extend(extras.entries.iter().cloned());
    all
}

fn bottom<'a, A: 'a>(p: &mut Page<'a, Act<A>>, nav: &Nav, closes: Option<u32>, roomy: bool) {
    let all = if roomy { "All panels" } else { "All" };
    let entry = nav.entry(nav.shown());
    let title = entry.map_or("", |e| e.label.as_ref().unwrap_or(&e.title));
    p.el("nav", &["pp-nav"], |p| {
        if nav.arrows() {
            arrow(p, -1);
        }
        p.button(&["pp-name"], Act::List, |p| {
            p.say("span", &["pp-title"], title);
            p.say("span", &["pp-action"], if nav.returns() || nav.list { "Back" } else { all });
        });
        if nav.arrows() {
            arrow(p, 1);
        }
        if let Some(by) = closes {
            p.button(&["pp-chev"], Act::Extra(by), |p| {
                p.ornament(&["pp-cross"], |pen| {
                    let (side, thick) = (pen.width.min(pen.height), (pen.width / 7.0).round());
                    pen.line([0.0, 0.0], [side, side], thick, pen.colour);
                    pen.line([side, 0.0], [0.0, side], thick, pen.colour);
                });
            });
        }
    });
}

fn arrow<A>(p: &mut Page<Act<A>>, by: isize) {
    p.button(&["pp-chev"], Act::Step(by), |p| p.ornament(&["pp-arrow"], move |pen| pen.arrow(by < 0)));
}

fn list<A>(p: &mut Page<Act<A>>, nav: &Nav, room: Room) {
    p.el("div", &["pp-list"], |p| {
        for (part, entries) in nav.listed().iter().enumerate().filter(|(_, e)| !e.is_empty()) {
            if part > 0 {
                p.el("div", &["part"], |_| {});
            }
            let most = if entries.len() > 6 { 3 } else { 2 };
            let columns = ((room.units() / BUTTON) as usize).clamp(1, most.min(entries.len()));
            for line in entries.chunks(columns) {
                p.el("div", &["line"], |p| {
                    for entry in line {
                        let name = entry.label.as_ref().filter(|_| entry.kind == Kind::Reference).unwrap_or(&entry.title);
                        p.button(&[when(entry.id == nav.shown(), "on")], Act::Open(entry.id), |p| p.text(name));
                    }
                });
            }
        }
        p.button(&["back"], Act::List, |p| p.text("Back"));
    });
}
