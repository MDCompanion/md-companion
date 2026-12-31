// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: Map (a sheet that fills in as the team walks, or the whole floor where that was asked for),
//! Journal, Team, Gear (the team before and after a purchase or a swap), Fight (on foot and between ships), Skills and
//! Goals.

mod advice;
mod font;
mod map;
mod records;
mod style;

use crate::companion::{BuckViews, Choices, Reader};
use crate::guide::Level;
use mdpages::crawl::CrawlView;
use mdpages::gamestyle::StyleWatch;
use mdpages::ui::{Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style, Wanted};
use shared::pages::Row;

/// What can be pressed.
#[derive(Clone, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// The map goes back to the team at its next step, or stays.
    Track,
    /// North up, or the way the team faces.
    Heading,
    /// Looks at another floor; none for the team's own.
    Floor(Option<String>),
    /// What Goals tells only when asked: the way, and what is easily missed.
    Way,
    Missed,
}

type P<'a> = Page<'a, Act<Ask>>;

pub const MAP: Row = Row {
    name: "map",
    label: "Map",
    choices: &[("explored", "Explored"), ("full", "Full layout")],
    normal: "explored",
    hint: "Explored tracks your steps. Full layout reveals the current floor where available, without marking it visited.",
};
pub const NOTES: Row = Row {
    name: "notes",
    label: "Guide notes",
    choices: &[("off", "Off"), ("seen", "Seen"), ("hints", "Hints"), ("full", "Full (spoilers)")],
    normal: "off",
    hint: "Seen covers places you visited. Choose Hints for clues elsewhere or Full for locations and solutions.",
};

/// Names in `Kept`: what the player chose on the pages.
const TRACK: &str = "track";
const FACING: &str = "facing-up";
const WAY: &str = "goals.way";
const MISSED: &str = "goals.missed";

/// Frames between two readings of work RAM.
const EVERY: u64 = 4;

pub struct Pages {
    pub reader: Reader,
    views: Option<BuckViews>,
    look: StyleWatch,
    /// The look the page was laid out in last.
    worn: Option<Look>,
    changed: bool,
    chart: CrawlView,
    track: bool,
    facing: bool,
    way: bool,
    missed: bool,
}

impl Pages {
    pub fn new(kept: &Kept) -> Pages {
        Pages {
            reader: Reader::default(),
            views: None,
            look: StyleWatch::default(),
            worn: None,
            changed: true,
            chart: CrawlView::default(),
            track: kept.is_on(TRACK, true),
            facing: kept.is_on(FACING, false),
            way: kept.is_on(WAY, false),
            missed: kept.is_on(MISSED, false),
        }
    }

    /// Wears the cartridge's own letters and frame until the running game shows them.
    pub fn with_rom(mut self, rom: &[u8]) -> Pages {
        if let Some(look) = font::from_rom(rom) {
            self.look.start_with(look);
        }
        self
    }

    pub fn views(&self) -> Option<&BuckViews> {
        self.views.as_ref()
    }
}

fn choices(kept: &Kept) -> Choices {
    let notes = match kept.get(NOTES.name) {
        Some("seen") => Level::Seen,
        Some("hints") => Level::Hints,
        Some("full") => Level::Full,
        _ => Level::Off,
    };
    Choices { full: kept.get(MAP.name) == Some("full"), notes }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = style::STYLE;

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.look.after_frame(&style::FACTS, c);
        if c.frame % EVERY != EVERY - 1 {
            return;
        }
        let Some(companion) = &mut self.reader.0 else { return };
        companion.choices = choices(kept);
        let views = Some(companion.views(c.ram));
        self.changed |= views != self.views;
        self.views = views;
    }

    fn look(&self) -> Option<&Look> {
        self.look.look()
    }

    fn added_now(&self, key: &str) -> mdpages::Now {
        use mdpages::Now;
        let chosen = |on: bool| Now::Chosen(if on { "On" } else { "Off" }.into());
        match key {
            "track" => chosen(self.track),
            "heading" => Now::Chosen(if self.facing { "Facing up" } else { "North up" }.into()),
            "floors" => self.views.as_ref().and_then(|v| v.map.as_ref())
                .filter(|m| !m.title.is_empty())
                .map_or(Now::Unknown, |m| Now::Chosen(m.title.clone())),
            "way" => chosen(self.way),
            "missed" => chosen(self.missed),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        let all = [
            ("map", "Map"),
            ("journal", "Journal"),
            ("team", "Team"),
            ("gear", "Gear"),
            ("fight", "Fight"),
            ("skills", "Skills"),
            ("goals", "Goals"),
        ];
        all.map(|(id, title)| Entry::new(id, title)).into()
    }

    /// The page of the moment: a fight, a choice of gear or of skills, then the map again.
    fn wanted(&self) -> Option<Wanted> {
        // The map comes back with the walk.
        Some(self.views.as_ref()?.moment.map_or(Wanted::STAY, |page| Wanted { page, scene: "" }))
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(v) = &self.views else { return };
        match id {
            "journal" => records::journal(p, v),
            "team" => records::team(p, v),
            "gear" => advice::gear(p, v, room),
            "fight" => advice::fight(p, v),
            "skills" => advice::skills(p, v),
            "goals" => records::goals(p, v, self.way, self.missed),
            _ => map::map(p, self, v, room),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Map => {}
            Ask::Track => self.track = !self.track,
            Ask::Heading => self.facing = !self.facing,
            Ask::Way => self.way = !self.way,
            Ask::Missed => self.missed = !self.missed,
            Ask::Floor(plan) => {
                if let Some(companion) = &mut self.reader.0 {
                    companion.look_at(plan.as_deref());
                }
            }
        }
        for (name, on) in [(TRACK, self.track), (FACING, self.facing), (WAY, self.way), (MISSED, self.missed)] {
            kept.turn(name, on);
        }
        self.changed = true;
        None
    }

    fn changed(&mut self) -> bool {
        if self.worn.as_ref() != self.look.look() {
            self.worn = self.look.look().cloned();
            self.changed = true;
        }
        std::mem::take(&mut self.changed)
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, _now: f64) {
        self.chart.moved(gesture);
        self.changed = true;
    }
}
