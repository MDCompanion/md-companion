// SPDX-License-Identifier: GPL-3.0-only
//! The pages of the game being played, its saved states and its Tweaks: on the second screen, or over the game where
//! there is one screen.
//!
//! Reading the game, laying a page out and drawing it are never done in the same frame. The pages read the game after
//! every fourth frame. The frame after that lays the page out again if something on it may have changed, and the next
//! one draws it if it looks different. What moves by itself, such as a map that scrolls with the player, moves every
//! second frame.

use crate::desk::Desk;
use crate::page::{screen_size, Brush};
use crate::play::{Play, SAVES};
use mdhost::{Area, Canvas, Size, Touch};
use mdmenus::shelf::{self, Pictures, Press};
use mdpages::ui::{Album, Atlas, Colour, List, Page, Screen, Shape, Ui, Way};
use mdpages::{Came, Extra, Finger, Key, Room};
use mdprogram::keys::Nav;
use mdprogram::saves::Place;
use std::cell::{Cell, RefCell};

const NO_GAME: &str = "Choose a game on the main screen.";
/// The number of a press on the cross, which closes pages over the game.
const CLOSE: u32 = u32::MAX;
const IDLE: &str = "
.idle { box-sizing: border-box; width: 100%; height: 100%; padding: calc(var(--mm) * 1.6); background: #10131a; font-size: calc(var(--mm) * 5.8); line-height: 1.3; color: #e6e9f2; }
";

/// The pages Saves and Tweaks, which every game has.
struct Shelf {
    pictures: Pictures,
    /// Which part of a long list of Tweaks is shown.
    turn: Cell<usize>,
    /// The actions the pages have used so far. They name one by its index, so none is removed while the program runs.
    presses: RefCell<Vec<Press>>,
    unit: f32,
}

/// The shelf with the data it shows.
struct Filled<'a>(&'a mut Shelf, &'a Desk, bool);

impl Extra for Filled<'_> {
    fn pictures(&mut self, page: &str, album: &mut dyn Album, anew: bool) {
        let Filled(shelf, desk, _) = self;
        if anew {
            shelf.pictures = Pictures::new(34.0 * shelf.unit, 24.0 * shelf.unit);
        }
        if page == SAVES {
            let current = desk.get("slot").parse().unwrap_or(0);
            for slot in desk.facts.states.gallery(current) {
                shelf.pictures.ready(Place::Slot(slot), &desk.facts, album);
            }
        }
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut Page<'a, u32>) {
        let Filled(shelf, desk, shared_only) = self;
        let ask = |press: Press| {
            let mut all = shelf.presses.borrow_mut();
            let at = all.iter().position(|p| *p == press);
            at.unwrap_or_else(|| {
                all.push(press);
                all.len() - 1
            }) as u32
        };
        let shared_look = *shared_only && room.look.is_some();
        let room = shelf::Room { width: room.width, height: room.height, unit: room.unit };
        if id == SAVES {
            return shelf::saves_with_layout(p, *desk, room, shared_look, &|n| shelf.pictures.of(Place::Slot(n)), ask);
        }
        let mut turn = shelf.turn.get();
        shelf::tweaks(p, *desk, room, &mut turn, ask);
        shelf.turn.set(turn);
    }
}

pub struct Panels {
    screen: Screen,
    shelf: Shelf,
    brush: Brush,
    /// The page that is shown without a game.
    idle: Option<Ui<()>>,
    /// Its place on the main screen, for pages over the game.
    over: Option<Area>,
    /// The background and shapes of the last layout, to compare the next one with.
    before: (Colour, Vec<Shape>),
    /// `write`: the page must be laid out again. `differs`: it looks different and is drawn after the next frame.
    /// `draw`: it must be drawn now.
    write: bool,
    differs: bool,
    draw: bool,
    /// The number of the last read of the game, of which there is one in four frames.
    last_read: u64,
    /// Seconds since flung lists were last advanced.
    glided: f32,
    status: Status,
}

/// Which parts of the game's status display (`mdpages::Game::status_shown`) are on the page last laid out, and which
/// of them that screen has shown since: a page is drawn only some frames after it changed.
#[derive(Default)]
struct Status {
    laid_out: u8,
    drawn: u8,
}

impl Status {
    fn lay_out(&mut self, parts: u8) {
        self.laid_out = parts;
        self.drawn &= parts;
    }

    fn draw(&mut self) {
        self.drawn = self.laid_out;
    }
}

/// A layout unit in millimetres, for text as large as that of the menu on the main screen.
const UNIT: f32 = 0.58;

/// The pixels a millimetre at which a unit has this many pixels.
pub fn per_mm(unit: f32) -> f32 {
    unit / UNIT
}

/// How the pages of a second screen are laid out in so much room.
pub fn screen(room: Size) -> Screen {
    let view = screen_size(room);
    // Never too small for a finger.
    let unit = room.per_mm.min((3.0 * view.ratio).max(room.per_mm * UNIT));
    Screen { width: view.width, height: view.height, unit, ratio: view.ratio }
}

impl Panels {
    /// For a screen of their own with this room, or for the area `over` on the main screen.
    pub fn new(room: Size, over: Option<Area>) -> Panels {
        let screen = screen(room);
        let shelf = Shelf { pictures: Pictures::new(1.0, 1.0), turn: Cell::new(0), presses: RefCell::default(), unit: screen.unit };
        Panels { screen, shelf, brush: Brush::default(), idle: None, over, before: Default::default(), write: true, differs: false, draw: true, last_read: 0, glided: 0.0, status: Status::default() }
    }

    /// The parts of the game's status display that stand on a second screen; 0 for pages over or beside the game.
    pub fn status_drawn(&self) -> u8 {
        if self.over.is_none() { self.status.drawn } else { 0 }
    }

    pub fn is_for(&self, room: Size, over: Option<Area>) -> bool {
        self.over == over && (self.screen.width, self.screen.height) == (room.width as f32, room.height as f32)
    }

    /// Has the page laid out and drawn again: something it may show changed outside the game, a setting or a saved state.
    pub fn invalidate(&mut self) {
        (self.write, self.draw) = (true, true);
    }

    /// Starts over for another game, or for none. `closes`: the page has a cross that takes it away.
    pub fn begin(&mut self, play: Option<&mut Play>, closes: bool) {
        self.shelf.turn.set(0);
        self.before.1.clear();
        self.status = Status::default();
        self.invalidate();
        if let Some(play) = play {
            play.pages().resize(self.screen);
            play.pages().closes(closes.then_some(CLOSE));
        }
    }

    /// To be called after every frame, with the seconds since the last time.
    pub fn frame(&mut self, play: &mut Play, desk: &Desk, now: f64, since: f32) {
        self.draw |= std::mem::take(&mut self.differs);
        let (number, several) = play.frame_number();
        let read = (number + 1) / 4;
        if read != self.last_read && ((number + 1) % 4 != 0 || several) {
            self.last_read = read;
            self.write |= play.pages().changed();
        }
        self.glided += since;
        if number % 2 == 0 || several {
            self.write |= play.pages().moving(now) | play.pages().glide(std::mem::take(&mut self.glided));
        }
        if self.write {
            self.differs = self.lay_out(play, desk, now);
        }
    }

    /// The same while the game is paused; true when it must be called again soon.
    pub fn idle_frame(&mut self, play: &mut Play, desk: &Desk, now: f64, since: f32) -> bool {
        let busy = play.pages().moving(now) | play.pages().glide(since);
        self.write |= busy;
        self.settle(play, desk, now);
        busy
    }

    /// Lays the page out if it must be, and marks it to be drawn at once.
    fn settle(&mut self, play: &mut Play, desk: &Desk, now: f64) {
        if self.write {
            self.differs |= self.lay_out(play, desk, now);
        }
        self.draw |= std::mem::take(&mut self.differs);
    }

    /// Lays the page out. True when it looks different now.
    fn lay_out(&mut self, play: &mut Play, desk: &Desk, now: f64) -> bool {
        self.write = false;
        let shared_only = !play.has_pages();
        let pages = play.pages();
        shelf::included(desk).clone_into(&mut pages.nav().included);
        pages.show(now, &mut Filled(&mut self.shelf, desk, shared_only));
        self.status.lay_out(pages.status_shown());
        let (list, _) = pages.drawn();
        let same = list.ground == self.before.0 && list.shapes == self.before.1;
        if !same {
            self.before.0 = list.ground;
            list.shapes.clone_into(&mut self.before.1);
        }
        !same
    }

    pub fn stale(&self) -> bool {
        self.draw
    }

    /// To the next page at 1, or the one before at -1.
    pub fn step(&mut self, by: isize, play: &mut Play, now: f64) {
        play.pages().nav().step(by, now);
        self.write = true;
    }

    /// Handles a finger. The player's choice goes to the desk. True when the pages are to be closed.
    pub fn touch(&mut self, finger: i32, touch: Touch, [x, y]: [f32; 2], now: f64, play: &mut Play, desk: &mut Desk) -> bool {
        let what = match touch {
            Touch::Down => Finger::Down([x, y]),
            Touch::Move => Finger::Move([x, y]),
            Touch::Up => Finger::Up([x, y]),
            Touch::Cancel => Finger::Cancel,
        };
        let came = play.pages().finger(finger as u32, what, now);
        self.came(came, desk)
    }

    /// The same for a button of the controller.
    pub fn press(&mut self, nav: Nav, now: f64, play: &mut Play, desk: &mut Desk) -> bool {
        let pages = play.pages();
        if pages.writes().is_some() {
            match nav {
                Nav::Back => {
                    pages.write(Key::Cancel);
                    self.write = true;
                    return false;
                }
                Nav::PreviousTab | Nav::NextTab => return false,
                _ => {}
            }
        }
        let way = match nav {
            Nav::Up => Way::Up,
            Nav::Down => Way::Down,
            Nav::Left => Way::Left,
            Nav::Right => Way::Right,
            Nav::Choose => {
                let came = pages.choose(now);
                return self.came(came, desk);
            }
            Nav::Back => {
                self.write = true;
                return !pages.nav().back(now);
            }
            Nav::Close => return true,
            Nav::PreviousTab | Nav::NextTab => {
                self.step(if nav == Nav::NextTab { 1 } else { -1 }, play, now);
                return false;
            }
            Nav::Clear => return false,
        };
        self.write |= pages.way(way, now);
        false
    }

    fn came(&mut self, came: Came, desk: &mut Desk) -> bool {
        self.write |= came.again;
        let press = came.extra.and_then(|n| self.shelf.presses.get_mut().get(n as usize).copied());
        if let Some(press) = press {
            shelf::press(press, self.shelf.turn.get_mut(), desk);
        }
        came.extra == Some(CLOSE)
    }

    pub fn drawn<'a>(&'a mut self, play: Option<&'a mut Play>) -> (&'a List, &'a mut Atlas) {
        match play {
            Some(play) => play.pages().drawn(),
            None => self.idle.get_or_insert_with(|| {
                let mut idle = Ui::new(self.screen, None, &[IDLE], (0.0, 0.0, "")).expect("the styles are our own");
                idle.show(|p| p.say("div", &["idle"], NO_GAME));
                idle
            }).drawn(),
        }
    }

    /// Uploads what the first page needs to the GPU, before the game's first frame.
    pub fn ready(&mut self, play: &mut Play, desk: &Desk, now: f64, canvas: &dyn Canvas) {
        self.lay_out(play, desk, now);
        self.brush.ready(play.pages().drawn().1, canvas);
        self.draw = true;
    }

    pub fn draw(&mut self, play: Option<&mut Play>, desk: &Desk, now: f64, canvas: &mut dyn Canvas) {
        self.draw = false;
        let mut brush = std::mem::take(&mut self.brush);
        if let Some(play) = play {
            if self.write || self.before.1.is_empty() {
                self.lay_out(play, desk, now);
            }
            match self.over {
                Some(at) => brush.inside(play.pages().drawn(), at, canvas),
                None => brush.page(play.pages().drawn(), canvas),
            }
            self.status.draw();
        } else {
            brush.page(self.drawn(None), canvas);
        }
        self.brush = brush;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_status_counts_only_once_its_page_was_drawn() {
        let mut panels = Panels::new(Size { width: 1280, height: 960, per_mm: 14.02 }, None);
        panels.status.lay_out(1);
        assert_eq!(panels.status_drawn(), 0);
        panels.status.draw();
        assert_eq!(panels.status_drawn(), 1);
        // A part more is there from the next drawing on, and one that goes ends at once.
        panels.status.lay_out(3);
        assert_eq!(panels.status_drawn(), 1);
        panels.status.draw();
        assert_eq!(panels.status_drawn(), 3);
        panels.status.lay_out(2);
        assert_eq!(panels.status_drawn(), 2);
        // Another page and back again before it was drawn.
        panels.status.lay_out(0);
        panels.status.lay_out(2);
        assert_eq!(panels.status_drawn(), 0);
        panels.status.draw();
        assert_eq!(panels.status_drawn(), 2);
        // The same page over the game or beside it.
        panels.over = Some(Area { x: 0, y: 0, width: 640, height: 480 });
        assert_eq!(panels.status_drawn(), 0);
        panels.over = None;
        panels.begin(None, false);
        assert_eq!(panels.status_drawn(), 0);
    }
}
