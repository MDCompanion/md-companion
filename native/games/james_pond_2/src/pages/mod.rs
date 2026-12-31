// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: the whole level in the game's own art with the player's place; on a tap, the penguins and the ways
//! out. Outside the factory, the doors.

mod art;
mod draw;

use crate::level::same_code;
use crate::view::{refills, refills_known, Door, Place, Reader};
use art::Art;
use mdpages::artmap::{Builder, Pace};
use mdpages::map::{Folding, Follow, Map, MapView, Open, Point};
use mdpages::ui::{Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wanted};
use shared::watched::Watched;

/// The name under which the button is kept.
const SHOW: &str = "waysOutShown";
/// Between two pieces of a folded level.
const SEAM: [u8; 4] = [0x4a, 0x5a, 0xa8, 0xff];

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Show,
    Energy,
    /// The map: dragged and pinched.
    Map,
}

type P<'a> = Page<'a, Act<Ask>>;

/// The record of the button in earlier versions: one byte.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(&shown) = record("ways-out-shown").as_deref().and_then(<[u8]>::first) {
        kept.fill(SHOW, if shown == 1 { "on" } else { "off" });
    }
}

pub struct Pages {
    pub watched: Watched<Reader>,
    look: Option<Look>,
    art: Builder<Art>,
    view: MapView,
    show: bool,
    show_energy: bool,
    refills: Vec<Point>,
    /// Whether the copy has the code the map reads by, and the energy pickups.
    tables: Option<(bool, bool)>,
}

impl Pages {
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        Pages {
            watched: Watched::new(Reader),
            look: None,
            art: Builder::new(Art::default(), Pace::default(), run),
            view: MapView::new(ratio),
            show: kept.is_on(SHOW, false),
            show_energy: false,
            refills: Vec::new(),
            tables: None,
        }
    }

    /// The opening letters are already available for the first draw, even on a saved level.
    pub fn with_rom(mut self, rom: &[u8]) -> Self {
        self.look = art::look(rom);
        self
    }

    /// The words beside the map: what is left to do, the button, and once asked for the key to the marks. Outside the
    /// factory, the doors.
    fn words<'a>(&'a self, p: &mut P<'a>, at: &'a Place) {
        if !at.doors.is_empty() {
            p.el("div", &["jp2-doors"], |p| {
                for door in at.doors.iter().filter(|d| d.mark != "G") {
                    p.el("div", &["jp2-line"], |p| {
                        p.say("div", &["jp2-mark", door.is], &door.mark);
                        p.say("div", &["jp2-name"], door.name);
                        p.say("div", &[if door.is == "open" { "jp2-open" } else { "jp2-is" }], door.is);
                    });
                }
                p.el("div", &["jp2-line"], |p| {
                    p.say("div", &["jp2-mark", "guard"], "G");
                    p.say("div", &["jp2-name"], "Guardian");
                });
            });
        }
        let row: &[&str] = if self.refills.is_empty() { &["jp2-row"] } else { &["jp2-row", "pickups"] };
        p.el("div", row, |p| {
            let left = draw::count(at);
            if at.doors.is_empty() && !left.is_empty() {
                p.say("div", &["jp2-count"], &left);
            }
            if !at.spots.is_empty() {
                let what = match () {
                    _ if !at.doors.is_empty() => "the hidden door",
                    _ if at.penguins > 0 => "exits and penguins",
                    _ => "the exits",
                };
                let (names, verb): (&[&str], _) = if self.show { (&["jp2-button", "on"], "Hide") } else { (&["jp2-button"], "Show") };
                p.button(names, Act::Do(Ask::Show), |p| p.text(&format!("{verb} {what}")));
            }
            if !self.refills.is_empty() {
                let (names, words): (&[&str], _) = if self.show_energy {
                    (&["jp2-button", "energy"], "Hide energy pickups")
                } else {
                    (&["jp2-button"], "Show energy pickups")
                };
                p.button(names, Act::Do(Ask::Energy), |p| p.text(words));
            }
        });
        if !self.show {
            return;
        }
        for (kind, line) in draw::key(at) {
            p.el("div", &["jp2-line"], |p| {
                p.say("div", &["jp2-mark", kind], draw::letter(kind));
                p.say("div", &["jp2-name"], &line);
            });
        }
    }
}

/// The doors of the factory, for `Door::is` and the marks on the map.
pub fn door_colour(door: &Door) -> [[u8; 4]; 2] {
    match door.is {
        "done" => [[0x8f, 0x8f, 0x9c, 0xff], [0, 0, 0, 0xff]],
        "open" => [[0x5d, 0xff, 0x8a, 0xff], [0, 0, 0, 0xff]],
        _ => [[0xd8, 0x41, 0x3a, 0xff], [0xff, 0xff, 0xff, 0xff]],
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[draw::STYLE], letters: [5.2, 6.4], look: &[draw::LOOK] };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.tables.get_or_insert_with(|| (same_code(c.rom), refills_known(c.rom)));
        self.art.after_frame(c);
        if self.watched.after_frame(c) {
            if self.watched.seen().is_some_and(|s| s.at.is_some()) {
                refills(c.rom, c.ram, &mut self.refills);
            } else {
                self.refills.clear();
            }
        }
    }

    fn added_now(&self, key: &str) -> Now {
        let chosen = |on: bool| Now::Chosen(if on { "On" } else { "Off" }.into());
        let (map, energy) = self.tables.unwrap_or_default();
        match key {
            "energy" if !energy => Now::Absent,
            _ if !map => Now::Absent,
            "exits" | "hidden-door" => chosen(self.show),
            "energy" => chosen(self.show_energy),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map")]
    }

    fn wanted(&self) -> Option<Wanted> {
        self.watched.seen()?.at.as_ref()?;
        Some(Wanted { page: "map", scene: "" })
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut P<'a>) {
        let wait = |p: &mut P<'a>, words| p.el("div", &["jp2"], |p| p.say("div", &["jp2-wait"], words));
        let Some(at) = self.watched.seen().and_then(|v| v.at.as_ref()) else { return wait(p, "Enter a level.") };
        let level = format!("level {}#", at.level);
        let Some(made) = self.art.picture().filter(|made| made.key.starts_with(&level)) else {
            return wait(p, if room.look.is_some() { "Drawing the level..." } else { "Drawing the level…" });
        };
        // The doors stand beside the factory where the page is wide enough for both.
        let beside = !at.doors.is_empty() && room.width > room.height;
        let names: &[&str] = if beside { &["jp2", "beside"] } else { &["jp2"] };
        p.el("div", names, |p| {
            p.el("div", &["jp2-room"], |p| {
                p.grip(&["jp2-map"], Act::Do(Ask::Map), move |pen| {
                    // The level is shown whole, folded where that makes it much larger. A pinch or the wheel changes that
                    // until the next level.
                    let target = [at.x as f32, at.y as f32];
                    let map = Map {
                        follow: Follow::After(4.0),
                        fold: Folding::Far,
                        seam: SEAM,
                        ..Map::new(&made.key, &made.land, Some(target), Open::Fit)
                    };
                    let energy = if self.show_energy { self.refills.as_slice() } else { &[] };
                    self.view.draw(pen, room.now, &map, |pen, on| draw::marks(pen, on, room, at, self.show, energy, &map));
                });
            });
            p.el("div", &["jp2-words"], |p| self.words(p, at));
        });
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        if ask == Ask::Show {
            self.show ^= true;
            kept.turn(SHOW, self.show);
        } else if ask == Ask::Energy {
            self.show_energy ^= true;
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.refills.clear();
        self.art.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
