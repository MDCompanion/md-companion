// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: a map of the level with what Ecco has met, his air and health, and the messages he has heard.

mod clues;
mod map;

use crate::glyphs::is_known;
use crate::guide::{Do, Guide, GuideView};
use crate::level::Tides;
use crate::status::status;
use map::Show;
use mdpages::map::MapView;
use mdpages::ui::{Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style};
use shared::ecco::chart::{Swim, Views};
use shared::ecco::look;
use shared::ecco::pages::{self as common, Sheet};
use shared::follow::Follow;
use shared::watched::Watched;
use shared::View;
use widescreen::Machine;

/// The name of the menu's row "Map marks".
pub const MARKS: &str = "map-marks";
/// The name in `Kept` of the optional "Show the way" toggle on the Map page.
pub const SHOW_WAY: &str = "show-way";

/// The font in the cartridge, and the colours of the password screen.
const FONT: usize = 0xec5f4;
const COLOURS: usize = 0x1ca02e;

#[derive(Clone, Debug, Default)]
pub struct TidesViews {
    pub swim: Views,
    pub guide: GuideView,
}

impl say::Say for TidesViews {
    fn say(&self, at: &str, out: &mut String) {
        let all: [(&str, &dyn say::Say); 3] = [("map", &self.swim.map), ("status", &self.swim.status), ("guide", &self.guide)];
        say::named(all.map(|(name, value)| (name.to_string(), value)).into(), at, out);
    }
}

pub struct Reader {
    pub swim: Swim<Tides>,
    pub guide: Guide,
}

impl Default for Reader {
    fn default() -> Self {
        Reader { swim: Swim::new(status), guide: Guide::default() }
    }
}

impl View for Reader {
    type Seen = TidesViews;

    fn after_frame(&mut self, m: &Machine) {
        self.swim.after_frame(m);
    }

    fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> TidesViews {
        TidesViews { swim: self.swim.read(rom, ram, frame), guide: self.guide.view(rom, ram) }
    }

    fn follow(&mut self) -> Option<&mut dyn Follow> {
        Some(&mut self.guide)
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// Turns optional "Show the way" guidance on or off.
    Way,
    /// Shows or hides the map's key.
    Key,
    /// Sets or clears the player's mark.
    Pin,
    Unpin,
    /// Pressed twice, it forgets what is kept of the level.
    Forget,
}

pub struct Pages {
    pub watched: Watched<Reader>,
    look: Option<Look>,
    /// The cartridge has the tables the marks and clues are read from.
    known: bool,
    sheet: Sheet,
    view: MapView,
    show: Show,
    /// Optional objective and destination guidance on the Map page (off by default).
    show_way: bool,
    /// The map's key lies over the map.
    key_open: bool,
    /// The button to forget the level was pressed once, while the page said this.
    forgets: Option<String>,
}

impl Pages {
    /// `ratio` is that of the screen.
    pub fn new(kept: &Kept, ratio: f32) -> Pages {
        Pages {
            watched: Watched::new(Reader::default()),
            look: None,
            known: false,
            sheet: Sheet::new(1),
            view: MapView::new(ratio),
            show: Show::default(),
            show_way: kept.is_on(SHOW_WAY, false),
            key_open: false,
            forgets: None,
        }
    }

    /// The game's look from its cartridge, so that already the first words wear it, and whether its tables are known.
    pub fn with_rom(mut self, rom: &[u8]) -> Pages {
        self.look = look::look(rom, FONT, COLOURS);
        self.known = is_known(rom);
        self
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style {
        sheets: &[common::STYLE, map::STYLE, clues::STYLE],
        letters: [5.2, 6.4],
        look: &[common::LOOK, map::LOOK, clues::LOOK],
    };

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.show = Show::of(kept.get(MARKS));
        View::after_frame(&mut self.watched.view, &Machine { rom: c.rom, ram: c.ram, vdp: c.vdp });
        if self.watched.after_frame(c) {
            if let Some(views) = self.watched.seen() {
                self.sheet.update(&views.swim.map);
                self.forgets.take_if(|said| *said != clues::kept_line(&views.guide));
            }
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            "panel-clues" | "glyphs" | "clue-places" | "last-breath" | "pin" | "map-key" | "show-way" | "kept" | "forget" if !self.known => Now::Absent,
            "show-way" => Now::Chosen(if self.show_way { "On" } else { "Off" }.into()),
            "pin" => match self.watched.seen() {
                Some(v) if v.guide.pin.is_some() => Now::Chosen("Set".into()),
                Some(v) if v.swim.map.on => Now::Chosen("Not set".into()),
                _ => Now::Unknown,
            },
            // Beside a narrow level the key stands there without being asked for.
            "map-key" if self.key_open => Now::Chosen("Open".into()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map"), Entry::new("status", "Status"), Entry::new("clues", "Clues")]
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut Page<'a, Act<Ask>>) {
        let views = self.watched.seen();
        match (id, views) {
            ("status", _) => common::status(p, views.map(|v| &v.swim)),
            ("clues", Some(views)) => clues::clues(p, views, self.forgets.is_some()),
            ("map", Some(views)) if views.swim.map.on => self.map(p, views, room),
            ("map", _) => p.el("div", &["eccomap"], |p| p.say("div", &["note"], common::NO_MAP)),
            _ => {}
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Map => {}
            Ask::Way => {
                self.show_way = !self.show_way;
                kept.turn(SHOW_WAY, self.show_way);
            }
            Ask::Key => self.key_open = !self.key_open,
            Ask::Pin => self.change(Do::Pin),
            Ask::Unpin => self.change(Do::Unpin),
            Ask::Forget if self.forgets.take().is_some() => self.change(Do::Forget),
            Ask::Forget => self.forgets = self.watched.seen().map(|v| clues::kept_line(&v.guide)),
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.watched.view.swim.chart.forget();
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}

impl Pages {
    fn change(&mut self, what: Do) {
        self.watched.view.guide.change(what);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mdpages::ui::{Screen, Ui};
    use mdpages::Surface;

    #[test]
    fn show_way_starts_off_persists_and_reports_to_enhancements() {
        let mut kept = Kept::default();
        let mut pages = Pages::new(&kept, 2.0);
        assert!(!pages.show_way);
        let row = crate::added::ADDED.list.iter().find(|a| a.key == "show-way").unwrap();
        assert_eq!(row.needs, shared::added::Needs::Verified);
        // Unknown / unsupported copy hides Show the way from Enhancements.
        assert_eq!(pages.added_now("show-way"), Now::Absent);

        // On a known US copy, Show the way reports Off until toggled On.
        pages.known = true;
        assert_eq!(pages.added_now("show-way"), Now::Chosen("Off".into()));
        pages.ask(Ask::Way, &mut kept);
        assert!(pages.show_way);
        assert_eq!(kept.get(SHOW_WAY), Some("on"));
        assert_eq!(pages.added_now("show-way"), Now::Chosen("On".into()));

        // A new session restores the kept choice.
        let mut restored = Pages::new(&kept, 2.0);
        restored.known = true;
        assert!(restored.show_way);
        assert_eq!(restored.added_now("show-way"), Now::Chosen("On".into()));

        // Turning it off again restores Off.
        restored.ask(Ask::Way, &mut kept);
        assert!(!restored.show_way);
        assert_eq!(kept.get(SHOW_WAY), Some("off"));
        assert_eq!(restored.added_now("show-way"), Now::Chosen("Off".into()));
    }

    #[test]
    fn styles_parse_cleanly() {
        let kept = Kept::default();
        let pages = Pages::new(&kept, 2.0);
        let screen = Screen { width: 640.0, height: 456.0, unit: 4.0, ratio: 2.0 };
        assert!(Surface::new(pages, screen, kept).is_ok());
        // The Game theme's rules are read only where there is a look.
        let accents = ["air", "health", "border", "deep"].map(|name| (name.to_string(), [0, 0, 68, 255])).into();
        let look = Look { text: [238; 4], back: [0, 0, 68, 255], palette: [[0; 4]; 16], frame: vec![0; 24 * 24], accents, letters: Vec::new(), wide: Vec::new(), tall: false, slant: [0; 8] };
        let [body, head] = Pages::STYLE.letters;
        assert!(Ui::<()>::new(screen, Some(look), Pages::STYLE.sheets, (body, head, &Pages::STYLE.look.concat())).is_ok());
    }
}
