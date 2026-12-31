// SPDX-License-Identifier: GPL-3.0-only
//! The pages of the three Golden Axe games, and the data they show: the enemies on the screen and their health, the magic
//! held, and the progress through the stages.

mod draw;

use crate::pages::Row;
use crate::watched::Watched;
use crate::View;
use mdpages::sheet::Sheet;
use mdpages::ui::{Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};

#[derive(Default)]
pub struct AxeHero {
    pub number: i32,
    pub name: String,
    /// `x` across the screen, `z` how deep into the ground, in the game's own pixels.
    pub x: i32,
    pub z: i32,
    pub lives: i32,
    pub health: i32,
    pub magic: i32,
    /// The most the hero can hold, where the cartridge says.
    pub most: Option<i32>,
    /// The damage a cast does to each foe on screen, by the number held, from 0.
    pub harm: Option<&'static [i32]>,
    /// How many of those held the cast uses up, where it is not all of them.
    pub spends: Option<&'static [i32]>,
}
say::fields!(AxeHero { number, name, x, z, lives, health, magic, most, harm, spends });

#[derive(Default)]
pub struct AxeFoe {
    pub x: i32,
    pub z: i32,
    pub left: i32,
    /// Its strength when unhurt, where known.
    pub full: Option<i32>,
    /// Which fighter it is, for a game that does not store the full health.
    pub id: Option<String>,
}
say::fields!(AxeFoe { x, z, left, full, id });

#[derive(Default)]
pub struct AxeView {
    pub players: Vec<AxeHero>,
    pub foes: Vec<AxeFoe>,
    pub stage: i32,
    pub stages: i32,
    /// The stage as the game names it, where a number is not enough.
    pub stage_name: Option<&'static str>,
    pub continues: Option<i32>,
    /// What the game counts a player's health in, such as "life bars".
    pub health_word: Option<&'static str>,
}
say::fields!(AxeView { players, foes, stage, stages, stage_name, continues, health_word });

/// For a game that stores each foe's full health.
pub struct AxeReader(pub fn(&[u8]) -> Option<AxeView>);

impl View for AxeReader {
    type Seen = Option<AxeView>;

    fn read(&mut self, _rom: &[u8], ram: &[u8], _frame: u64) -> Option<AxeView> {
        (self.0)(ram)
    }
}

/// Golden Axe II and III replace just the hint to explain how each game spends magic.
pub const FORECAST: Row = Row {
    name: "magic-forecast",
    label: "Magic forecast",
    choices: &[("off", "Off"), ("on", "On")],
    normal: "off",
    hint: "When damage is known, Magic shows it per foe and when more pots help. Unverified copies may differ.",
};

/// The numbers of the foes on the Fight page.
pub const FOE_MARKS: Row = Row {
    name: "foe-marks",
    label: "Foe marks",
    choices: &[("on", "On"), ("off", "Off")],
    normal: "on",
    hint: "On the Fight page, number the foes from the nearest, both on the ground and in their rows.",
};

/// What is shown of the two things a game may let the player choose.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Shows {
    forecast: bool,
    marks: bool,
}

impl Shows {
    fn chosen(kept: &Kept) -> Self {
        Shows { forecast: kept.is_on(FORECAST.name, false), marks: kept.is_on(FOE_MARKS.name, true) }
    }
}

/// The pages Fight, Magic and Journey. They have no buttons.
pub struct AxePages<V: View<Seen = Option<AxeView>>> {
    pub watched: Watched<V>,
    /// What the game's magic is counted in, such as "Magic books".
    word: &'static str,
    look: Option<Look>,
    /// The game lists `FORECAST` and `FOE_MARKS` among its rows.
    choices: bool,
    shows: Shows,
}

impl<V: View<Seen = Option<AxeView>>> AxePages<V> {
    pub fn new(view: V, word: &'static str) -> Self {
        AxePages { watched: Watched::new(view), word, look: None, choices: false, shows: Shows { forecast: true, marks: true } }
    }

    /// For a game that lists `FORECAST` and `FOE_MARKS`: what is chosen is followed. Without this both are shown.
    pub fn with_choices(mut self, kept: &Kept) -> Self {
        self.choices = true;
        self.shows = Shows::chosen(kept);
        self
    }

    /// The game's look from its cartridge, so that already the first words wear it.
    pub fn with_look(mut self, look: Option<Look>) -> Self {
        self.look = look;
        self
    }
}

impl<V: View<Seen = Option<AxeView>>> crate::pages::Follows for AxePages<V> {}

impl<V: View<Seen = Option<AxeView>>> Game for AxePages<V> {
    type Ask = ();

    const STYLE: Style = Style {
        sheets: &[".axe-page { width: 100%; height: 100%; } .axe-note { font-size: calc(4.5 * var(--mm)); }"],
        letters: [5.2, 5.2],
        look: &[],
    };

    // `changed` stays at its usual "perhaps", so a new choice shows at once.
    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.watched.after_frame(c);
        if self.choices {
            self.shows = Shows::chosen(kept);
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("fight", "Fight"), Entry::new("magic", "Magic"), Entry::new("journey", "Journey")]
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut Page<'a, Act<()>>) {
        let Some(view) = self.watched.seen().and_then(Option::as_ref) else {
            return p.say("div", &["axe-note"], "Enter a stage.");
        };
        let (magic, journey) = (id == "magic", id == "journey");
        p.drawing(&["axe-page"], move |pen| {
            let themed = room.look.is_some();
            let s = &mut Sheet::inked(pen, draw::OWN, &draw::MEANT, room.look);
            if magic {
                draw::magic(s, view, room.unit, self.word, self.shows.forecast, themed);
            } else if journey {
                draw::journey(s, view, room.unit);
            } else {
                draw::fight(s, view, room.unit, self.shows.marks, themed);
            }
        });
    }

    fn ask(&mut self, _ask: (), _kept: &mut Kept) -> Option<&'static str> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_choice_counts_alone_and_only_where_it_is_listed() {
        let pages = || AxePages::new(AxeReader(|_| None), "Magic pots");
        let shows = |forecast, marks| Shows { forecast, marks };
        let mut kept = Kept::default();
        assert_eq!(pages().with_choices(&kept).shows, shows(false, true));
        kept.turn(FORECAST.name, true);
        assert_eq!(pages().with_choices(&kept).shows, shows(true, true));
        kept.turn(FORECAST.name, false);
        kept.turn(FOE_MARKS.name, false);
        assert_eq!(pages().with_choices(&kept).shows, shows(false, false));
        kept.turn(FORECAST.name, true);
        assert_eq!(pages().with_choices(&kept).shows, shows(true, false));
        // A game that does not list them.
        kept.turn(FORECAST.name, false);
        assert_eq!(pages().shows, shows(true, true));
    }
}
