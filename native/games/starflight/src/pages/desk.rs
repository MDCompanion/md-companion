// SPDX-License-Identifier: GPL-3.0-only
//! What the player has opened or picked on the pages: one for all of them, so that a place picked in Mission is the one the
//! Map shows.

use crate::point::Point;
use crate::recap::Recap;
use crate::state::Class;
use std::cell::Cell;
use std::collections::BTreeSet;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Chart {
    Galaxy,
    System,
    Planet,
    Surface,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum ShipPage {
    Choice,
    Ship,
    Hold,
    Crew,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum MissionPage {
    #[default]
    Next,
    Leads,
    Route,
}

/// The destination: a star or any place, and the lead it was picked by.
#[derive(Clone, Debug, PartialEq)]
pub struct Picked {
    pub at: Point,
    pub lead: Option<String>,
}

/// What the galaxy map shows: its middle, and pixels of the smaller screen of a Retroid Pocket Duo to a map unit; 0 for as
/// much as the fuel reaches.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Camera {
    pub at: [f32; 2],
    pub zoom: f32,
    /// It keeps to the ship.
    pub follows: bool,
}

impl Default for Camera {
    fn default() -> Camera {
        Camera { at: [125.0, 110.0], zoom: 0.0, follows: true }
    }
}

#[derive(Debug, Default)]
pub struct Desk {
    /// The map the player turned to; none to follow the game.
    pub chart: Option<Chart>,
    /// The planet picked in the system on show, by its record.
    pub planet: Option<i32>,
    pub picked: Option<Picked>,
    pub camera: Cell<Camera>,
    /// A place was picked on another page: the map moves to show it and the ship.
    pub show: Cell<bool>,
    /// Elements switched off on the surface map.
    pub ore_off: BTreeSet<i32>,
    /// The surface map shows the whole planet.
    pub whole: bool,
    pub ship: Option<ShipPage>,
    /// Another thing of the open list that the player looks at, for as long as the game's own highlight, the key, stays.
    pub look: Option<(String, usize)>,
    /// The Fight page shows the Bridge.
    pub orders: bool,
    pub mission: MissionPage,
    pub goal: Option<String>,
    pub lead: Option<String>,
    pub done_leads: bool,
    /// The goal whose message is open, and the one whose hint was asked for and not yet confirmed.
    pub said: Option<String>,
    pub hint: Option<String>,
    /// The Planets page shows where ore is.
    pub ore: bool,
    /// The system that is open there, by its key.
    pub system: Option<String>,
    /// The Log page keeps only messages that name a place.
    pub with_places: bool,
    /// How many newer messages it has turned past.
    pub older: usize,
    /// One line of answer to the last tap, and the time it was first shown.
    pub say: String,
    pub said_at: Cell<Option<f64>>,
    /// The Last time card while it is open: the session it is of, none while there was no earlier one.
    pub recap: Option<Option<Recap>>,
    /// The page the card came up on: it closes when the player goes to another.
    pub recap_on: Cell<&'static str>,
    pub recap_left: Cell<bool>,
    /// The size of the map as it was drawn last, and pixels to one of the Duo's.
    pub drawn: Cell<[f32; 3]>,
    /// The ship's last heading.
    pub heading: Cell<f64>,
    ended: Cell<bool>,
    scene: String,
    pilot: String,
}

/// Seconds that an answer takes the place of where the ship is.
const SAY: f64 = 5.0;

impl Desk {
    pub fn answer(&mut self, words: impl Into<String>) {
        self.say = words.into();
        self.said_at.set(None);
        self.ended.set(false);
    }

    /// The answer, until it has been on show long enough.
    pub fn answer_at(&self, now: f64) -> &str {
        if self.said_at.get().is_none() {
            self.said_at.set(Some(now));
        }
        if self.is_over(now) { "" } else { &self.say }
    }

    fn is_over(&self, now: f64) -> bool {
        self.said_at.get().is_some_and(|since| now >= since + SAY)
    }

    /// True once when the answer has been on show long enough.
    pub fn ends(&self, now: f64) -> bool {
        !self.say.is_empty() && self.is_over(now) && !self.ended.replace(true)
    }

    pub fn open_recap(&mut self, recap: Option<Recap>) {
        self.recap = Some(recap);
        self.recap_on.set("");
        self.recap_left.set(false);
    }

    /// The card, unless the player has gone to another page than the one it came up on.
    pub fn recap_over(&self, page: &'static str) -> Option<Option<&Recap>> {
        let card = self.recap.as_ref()?;
        if self.recap_on.get().is_empty() {
            self.recap_on.set(page);
        }
        if self.recap_on.get() != page {
            self.recap_left.set(true);
        }
        (!self.recap_left.get()).then_some(card.as_ref())
    }

    /// A new place in the game, or a jump in time: what the player had turned to there is let go. `pilot`: how its last job
    /// ended, which is said once.
    pub fn note_scene(&mut self, scene: String, pilot: &str) {
        if pilot != self.pilot {
            self.pilot = pilot.into();
            self.answer(pilot);
        }
        if scene == self.scene {
            return;
        }
        if !std::mem::replace(&mut self.scene, scene).is_empty() {
            (self.chart, self.planet, self.ship, self.look, self.orders) = (None, None, None, None, false);
            self.camera.set(Camera { follows: true, ..self.camera.get() });
            self.answer("");
        }
    }

    /// Another playthrough: nothing of the last one stays open.
    pub fn forget(&mut self) {
        (self.goal, self.lead, self.hint, self.system, self.picked) = (None, None, None, None, None);
        (self.recap, self.older) = (None, 0);
    }

    /// Makes a place the destination and brings it into sight on the galaxy map.
    pub fn pick(&mut self, at: Point, lead: Option<String>) {
        self.picked = Some(Picked { at, lead });
        self.chart = Some(Chart::Galaxy);
        self.show.set(true);
    }
}

/// The maps there is something to show on now, the one that suits the moment first.
pub fn charts(seen: &super::sight::Seen) -> Vec<Chart> {
    let mut out = Vec::new();
    if let Some(t) = &seen.state {
        let l = &t.now.location;
        let is_down = l.class == Class::Surface;
        if is_down && seen.surface.is_some() {
            out.push(Chart::Surface);
        }
        if (is_down || l.in_orbit) && (t.planet.is_some() || t.last_planet.is_some()) {
            out.push(Chart::Planet);
        }
        if l.class == Class::System && !l.system_objects.is_empty() {
            out.push(Chart::System);
        }
    }
    out.push(Chart::Galaxy);
    out
}
