// SPDX-License-Identifier: GPL-3.0-only
//! The pages of any game, for a program that does not know which: `Surface` without its type parameter.

use crate::beside::Helper;
use crate::explored::Cells;
use crate::nav::Nav;
use crate::surface::{Act, Extra, Game, Now, Surface, Wish, HELPER, THEME};
use crate::textbox::{Key, Question, TextBox};
use crate::{Console, Kept};
use mdui::{Atlas, Did, List, Look, Screen, Way};

/// A finger on the pages, in pixels of their screen.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Finger {
    Down([f32; 2]),
    Move([f32; 2]),
    Up([f32; 2]),
    /// The system took it away.
    Cancel,
}

/// The result of a touch or a button.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Came {
    /// The page must be shown again.
    pub again: bool,
    /// The number of what was pressed on a page that every game has.
    pub extra: Option<u32>,
}

pub trait Shown {
    /// Called after every frame that is played; `now` is in seconds.
    fn after_frame(&mut self, console: &Console, now: f64);
    /// As `Game::beside`.
    fn beside(&mut self, sides: [i32; 2], figures: &[i32]);
    /// As `Game::save_written`, `Game::HIDES_UNSEEN` and `Game::seen`.
    fn save_written(&mut self);
    /// As `Game::choices_changed`; `now` is in seconds.
    fn choices_changed(&mut self, console: &Console, now: f64);
    fn hides_unseen(&self) -> bool;
    fn seen(&self) -> Option<&Cells>;
    /// As `Surface::status_shown`.
    fn status_shown(&self) -> u8;
    /// As `Game::added_now`.
    fn added_now(&self, key: &str) -> Now;
    /// Whether the pages may look different since the last call.
    fn changed(&mut self) -> bool;
    /// Whether they look different a moment later though the game does nothing.
    fn moving(&self, now: f64) -> bool;
    /// Lays out the page as it is now.
    fn show(&mut self, now: f64, extra: &mut dyn Extra);
    /// The page as it was shown last.
    fn drawn(&mut self) -> (&List, &mut Atlas);
    /// The game's own look, while it is worn.
    fn look(&self) -> Option<&Look>;
    /// The small box beside the game, unless the player does not want it, and its look.
    fn helper(&self) -> Option<(Helper, Option<&Look>)>;
    /// Whether there is a page for the space at the left of the picture (`Game::STRIP`); the same page laid out.
    fn has_strip(&self) -> bool;
    fn strip(&mut self, room: [f32; 2], em: f32, now: f64);
    fn strip_drawn(&mut self) -> Option<(&List, &mut Atlas)>;
    /// Whether the row at the bottom ends in a button that takes the pages away; pressing it gives `by` as
    /// `Came::extra`.
    fn closes(&mut self, by: Option<u32>);
    fn resize(&mut self, screen: Screen);

    fn finger(&mut self, number: u32, finger: Finger, now: f64) -> Came;
    /// Moves the controller's focus.
    fn way(&mut self, way: Way, now: f64) -> bool;
    /// Presses what has the focus; where nothing has it yet, sets it.
    fn choose(&mut self, now: f64) -> Came;
    /// Advances flung lists; true while the page must be shown again.
    fn glide(&mut self, seconds: f32) -> bool;

    /// Opens a box to write in for the program, or closes it. `system`: the system has a keyboard of its own.
    fn ask_for(&mut self, question: Option<Question>);
    fn has_system_keyboard(&mut self, system: bool);
    /// The text in the open box, whether it is the program's, and whether a keyboard writes into it.
    fn writes(&self) -> Option<(&str, bool, bool)>;
    fn write(&mut self, key: Key);
    /// The whole text, from the system's keyboard.
    fn set_text(&mut self, text: &str);
    /// The player asked for the system's keyboard; told once.
    fn wants_system_keyboard(&mut self) -> bool;
    /// What was written for the program; told once.
    fn written(&mut self) -> Option<String>;

    fn nav(&mut self) -> &mut Nav;
    fn kept(&mut self) -> &mut Kept;
    /// As `Game::wish` and `Game::came`.
    fn wish(&mut self) -> Option<Wish>;
    fn told(&mut self, said: &[String], busy: bool);
    /// As `Game::wants_copy` and `Game::take_copy`.
    fn wants_copy(&self) -> bool;
    fn take_copy(&mut self, rom: &[u8], state: &[u8]);
    /// What goes into a saved state, and the same back from a state just loaded; `frame` is the next one played.
    fn state(&mut self) -> String;
    fn set_state(&mut self, state: &str, frame: u64);
}

impl<G: Game> Surface<G> {
    fn came(&mut self, did: Did<Act<G::Ask>>, now: f64) -> Came {
        let extra = match &did {
            Did::Pressed(Act::Extra(number)) => Some(*number),
            _ => None,
        };
        Came { again: self.did(did, now), extra }
    }
}

impl<G: Game> Shown for Surface<G> {
    fn after_frame(&mut self, console: &Console, now: f64) {
        self.after_frame(console, now);
    }
    fn beside(&mut self, sides: [i32; 2], figures: &[i32]) {
        self.game.beside(sides, figures);
    }
    fn save_written(&mut self) {
        self.game.save_written();
    }
    fn choices_changed(&mut self, console: &Console, now: f64) {
        self.choices_changed(console, now);
    }
    fn hides_unseen(&self) -> bool {
        G::HIDES_UNSEEN
    }
    fn seen(&self) -> Option<&Cells> {
        self.game.seen()
    }
    fn status_shown(&self) -> u8 {
        self.status_shown()
    }
    fn added_now(&self, key: &str) -> Now {
        self.game.added_now(key)
    }
    fn changed(&mut self) -> bool {
        self.changed()
    }
    fn moving(&self, now: f64) -> bool {
        self.moving(now)
    }
    fn show(&mut self, now: f64, extra: &mut dyn Extra) {
        self.show_with(now, extra);
    }
    fn drawn(&mut self) -> (&List, &mut Atlas) {
        self.ui().drawn()
    }
    fn look(&self) -> Option<&Look> {
        self.look()
    }
    fn helper(&self) -> Option<(Helper, Option<&Look>)> {
        let helper = self.game.helper().filter(|_| self.kept.get(HELPER) != Some("off"))?;
        // The pages take on a new look only when they are shown.
        Some((helper, self.game.look().or(self.look()).filter(|_| self.kept.is_on(THEME, true))))
    }
    fn has_strip(&self) -> bool {
        !G::STRIP.is_empty()
    }
    fn strip(&mut self, room: [f32; 2], em: f32, now: f64) {
        self.strip(room, em, now);
    }
    fn strip_drawn(&mut self) -> Option<(&List, &mut Atlas)> {
        self.strip.as_mut().map(|ui| ui.drawn())
    }
    fn closes(&mut self, by: Option<u32>) {
        self.closes = by;
    }
    fn resize(&mut self, screen: Screen) {
        // The styles were read once already: another size cannot make them unreadable.
        let _ = self.resize(screen);
    }

    fn finger(&mut self, number: u32, finger: Finger, now: f64) -> Came {
        let ui = self.ui();
        let did = match finger {
            Finger::Down([x, y]) => {
                ui.finger_down(number, x, y, now);
                Did::Nothing
            }
            Finger::Move([x, y]) => ui.finger_move(number, x, y, now),
            Finger::Up([x, y]) => ui.finger_up(number, x, y, now),
            Finger::Cancel => {
                ui.touch_cancel();
                Did::Nothing
            }
        };
        self.came(did, now)
    }
    fn way(&mut self, way: Way, now: f64) -> bool {
        self.nav.touch(now);
        self.ui().step(way)
    }
    fn choose(&mut self, now: f64) -> Came {
        match self.ui().focused() {
            Some(act) => self.came(Did::Pressed(act), now),
            None => Came { again: self.way(Way::Down, now), extra: None },
        }
    }
    fn glide(&mut self, seconds: f32) -> bool {
        self.ui().tick(seconds)
    }

    fn ask_for(&mut self, question: Option<Question>) {
        if question.is_some() || self.writing.as_ref().is_some_and(|w| w.program) {
            self.writing = question.map(|question| TextBox::new(question, true));
        }
    }
    fn has_system_keyboard(&mut self, system: bool) {
        self.system.0 = system;
    }
    fn writes(&self) -> Option<(&str, bool, bool)> {
        self.writing.as_ref().map(|w| (w.text.as_str(), w.program, w.begun))
    }
    fn write(&mut self, key: Key) {
        self.write(key);
    }
    fn set_text(&mut self, text: &str) {
        if let Some(writing) = &mut self.writing {
            writing.set(text);
        }
    }
    fn wants_system_keyboard(&mut self) -> bool {
        std::mem::take(&mut self.system.1)
    }
    fn written(&mut self) -> Option<String> {
        self.written.take()
    }

    fn nav(&mut self) -> &mut Nav {
        &mut self.nav
    }
    fn kept(&mut self) -> &mut Kept {
        &mut self.kept
    }
    fn wish(&mut self) -> Option<Wish> {
        self.game.wish()
    }
    fn told(&mut self, said: &[String], busy: bool) {
        self.game.came(said, busy);
    }
    fn wants_copy(&self) -> bool {
        self.game.wants_copy()
    }
    fn take_copy(&mut self, rom: &[u8], state: &[u8]) {
        self.game.take_copy(rom, state);
    }
    fn state(&mut self) -> String {
        self.game.state()
    }
    fn set_state(&mut self, state: &str, frame: u64) {
        self.game.set_state(state, frame);
    }
}
