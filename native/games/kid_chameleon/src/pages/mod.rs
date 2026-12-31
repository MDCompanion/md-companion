// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Kid Chameleon: Status, the helmet worn, what its buttons do and what diamonds buy; Map, the level
//! in the game's own art, with signs after a tap; and Levels, a chart of the levels, with the ways between them after a tap.

mod art;
mod levels;
mod map;
mod status;
mod style;

use crate::marks::Kind;
use crate::player::{Asked, Reader};
use art::Land;
use mdpages::artmap::{Builder, Pace};
use mdpages::map::MapView;
use mdpages::ui::{when, Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style};
use shared::pages::button_names;
use shared::watched::Watched;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// The whole level, or what is round Kid.
    Whole(bool),
    Signs,
    Ways,
    /// Another level's ways on the chart.
    Pick(i32),
    Hint,
}

/// Names in `Kept`: what the player chose to see.
const SIGNS: &str = "signs";
const WAYS: &str = "ways";
const WHOLE: &str = "whole";

pub struct Pages {
    pub watched: Watched<Reader>,
    look: Option<Look>,
    land: Builder<Land>,
    view: MapView,
    /// The goal whose hint is shown, by its number in the views.
    hint: Option<i32>,
    buttons: [String; 4],
}

type P<'a> = Page<'a, Act<Ask>>;

pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(&[signs, ways, whole]) = record("asked-to-see").as_deref() {
        for (name, on) in [(SIGNS, signs), (WAYS, ways), (WHOLE, whole)] {
            kept.fill(name, if on == 1 { "on" } else { "off" });
        }
    }
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        let asked = Asked { signs: kept.is_on(SIGNS, false), ways: kept.is_on(WAYS, false), whole: kept.is_on(WHOLE, true) };
        Pages {
            watched: Watched::new(Reader::new(asked)),
            look: None,
            land: Builder::new(Land::default(), Pace { rows: 12, ..Pace::default() }, run),
            view: MapView::new(ratio),
            hint: None,
            buttons: button_names(kept),
        }
    }

    /// The game's look from its cartridge, so that already the first words wear it.
    pub fn with_rom(mut self, rom: &[u8]) -> Pages {
        self.look = art::look(rom);
        self
    }
}

fn tap(p: &mut P, words: &str, on: bool, ask: Ask) {
    p.button(&["kid-tap", when(on, "on")], Act::Do(ask), |p| p.text(words));
}

fn badge(p: &mut P, kind: Kind, sign: &str) {
    p.say("span", &["badge", kind.name()], sign);
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[style::STYLE], letters: [5.2, 6.4], look: &[style::LOOK] };
    const STRIP: &'static str = "status";
    const FIRST: &'static str = "map";

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.land.after_frame(c);
        if self.watched.after_frame(c) {
            self.buttons = button_names(kept);
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        let on = |on: bool| Now::Chosen(if on { "On" } else { "Off" }.into());
        let asked = self.watched.view.asked;
        match key {
            "map-signs" => on(asked.signs),
            "ways" => on(asked.ways),
            "map-whole" => Now::Chosen(if asked.whole { "Level" } else { "Kid" }.into()),
            // Shown only where the place has a goal.
            "hint" => on(self.watched.seen().is_some_and(|v| {
                self.hint == Some(v.hint_revision) && v.player.as_ref().is_some_and(|p| !p.goal.is_empty())
            })),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        [("status", "Status"), ("map", "Map"), ("levels", "Levels")].map(|(id, title)| Entry::new(id, title)).into()
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(v) = self.watched.seen() else { return };
        match id {
            "map" => self.map(p, v, room),
            "levels" => levels::levels(p, v),
            _ => status::status(p, v, self.hint == Some(v.hint_revision), &self.buttons, room.units()),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        let mut asked = self.watched.view.asked;
        match ask {
            Ask::Map => {}
            Ask::Whole(whole) => asked.whole = whole,
            Ask::Signs => asked.signs = !asked.signs,
            Ask::Ways => asked.ways = !asked.ways,
            Ask::Pick(level) => self.watched.view.picked = level,
            Ask::Hint => {
                let now = self.watched.seen().map(|v| v.hint_revision);
                self.hint = if self.hint == now { None } else { now };
            }
        }
        self.watched.view.asked = asked;
        // Shown at once, also while the game stands still.
        if let Some(v) = self.watched.seen_mut() {
            v.asked = asked;
        }
        kept.turn(SIGNS, asked.signs);
        kept.turn(WAYS, asked.ways);
        kept.turn(WHOLE, asked.whole);
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.land.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
