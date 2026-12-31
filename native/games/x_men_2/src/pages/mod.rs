// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of X-Men 2: the status, the whole part of the stage as a map, the heroes side by side, who come forward
//! at the choice, and the moves of the hero in play.

mod art;
mod map;
mod status;
mod style;

use crate::heroes::{choice, compare, in_stage, moves, Choice, STRONG_BARS};
use crate::parts::{guardians, marks, Guardian, Mark, CAMERA_X, CAMERA_Y};
use crate::status::{status, Status, CHARACTERS, HEALTH_BARS, PLAYER};
use art::Land;
use mdpages::artmap::{Builder, Pace};
use mdpages::compare::{draw, Scales};
use mdpages::map::MapView;
use mdpages::ui::{when, Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wanted};
use shared::comparetable::CompareTable;
use shared::pages::button_names;
use shared::watched::Watched;
use shared::{Bytes, View};

/// Where the hero and the console's picture are, in pixels of the part.
#[derive(Clone, Debug, PartialEq)]
pub struct Whereabouts {
    pub stage: &'static str,
    pub x: i32,
    pub y: i32,
    pub screen_x: i32,
    pub screen_y: i32,
}
say::fields!(Whereabouts { stage, x, y, screen_x, screen_y });

/// What the player has asked to see.
#[derive(Clone, Debug, PartialEq)]
pub struct Asked {
    pub marks: bool,
}
say::fields!(Asked { marks });

pub struct Seen {
    pub status: Status,
    pub at: Option<Whereabouts>,
    pub marks: Vec<Mark>,
    pub guardians: Vec<Guardian>,
    pub shown: Asked,
    /// Under the cursor at the choice, otherwise the one in play.
    pub hero: Option<Choice>,
    pub compare: Option<CompareTable>,
    pub wants: Option<&'static str>,
}
say::fields!(Seen { status, at, marks, guardians, shown, hero, compare, wants });

#[derive(Default)]
pub struct Reader {
    marks: bool,
    /// A hero was chosen, and the part has not begun yet.
    chosen: bool,
    /// The frame in which it did.
    began: Option<u64>,
}

/// For so many frames of a new part the map comes forward.
const TO_MAP: u64 = 300;

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> Seen {
        let status = status(ram);
        let asked = if status.on { None } else { choice(ram) };
        let hero = asked.or_else(|| in_stage(ram, &status));
        if asked.is_some() {
            (self.chosen, self.began) = (true, None);
        } else if status.on && std::mem::take(&mut self.chosen) {
            self.began = Some(frame);
        }
        let fresh = status.on && self.began.is_some_and(|began| (began..began + TO_MAP).contains(&frame));
        let middle = |from: i32| (ram.s16(PLAYER + from) + ram.s16(PLAYER + from + 4)) >> 1;
        Seen {
            at: status.on.then(|| Whereabouts {
                stage: status.stage,
                x: middle(0x4e),
                y: middle(0x4c),
                screen_x: ram.s16(CAMERA_X),
                screen_y: ram.s16(CAMERA_Y),
            }),
            marks: marks(ram, rom),
            guardians: guardians(ram),
            shown: Asked { marks: self.marks },
            hero,
            compare: hero.as_ref().map(|at| compare(at, asked.is_some())),
            wants: if asked.is_some() { Some("heroes") } else { fresh.then_some("map") },
            status,
        }
    }
}

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// The whole part, or what is round the hero.
    Whole,
    /// What leads on.
    Ways,
}

/// Its name in `Kept`.
const WAYS: &str = "ways";

pub struct Pages {
    pub watched: Watched<Reader>,
    look: Option<Look>,
    land: Builder<Land>,
    view: MapView,
    whole: bool,
    buttons: [String; 4],
}

type P<'a> = Page<'a, Act<Ask>>;

pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(&[ways, ..]) = record("x-men-2-shown.bin").as_deref() {
        kept.fill(WAYS, if ways != 0 { "on" } else { "off" });
    }
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        Pages {
            watched: Watched::new(Reader { marks: kept.is_on(WAYS, false), ..Reader::default() }),
            look: None,
            land: Builder::new(Land::default(), Pace { rows: 8, ..Pace::default() }, run),
            view: MapView::new(ratio),
            whole: false,
            buttons: button_names(kept),
        }
    }

    /// The game's look from its cartridge, so that already the first words wear it.
    pub fn with_rom(mut self, rom: &[u8]) -> Pages {
        self.look = art::look(rom);
        self
    }
}

fn empty(p: &mut P, words: &str) {
    p.say("div", &["xm-empty"], words);
}

fn heroes<'a>(p: &mut P<'a>, table: &CompareTable, room: Room<'a>) {
    let table = table.table();
    let back = room.look.map_or([0x14, 0x18, 0x21, 255], |l| l.back);
    let scales = Scales::of(room.unit, 5.2, 6.4);
    p.drawing(&["xm-table"], move |pen| draw(&table, scales, pen, back, None, 1.0));
}

impl Pages {
    fn moves(&self, p: &mut P, hero: &Choice, starting: bool) {
        p.el("div", &["xm-moves"], |p| {
            p.el("div", &["head"], |p| {
                p.say("span", &[], CHARACTERS[hero.hero as usize]);
                p.say("span", &[], "Harm");
            });
            if hero.bars == 0 {
                p.say("div", &[], "Harm at 1-7 / 8-9 health bars.");
            } else {
                let when = if starting { "Starting health" } else { "Health now" };
                p.say("div", &[], &format!("{when} {}/{HEALTH_BARS}. Power improves at {STRONG_BARS} bars.", hero.bars));
            }
            for (keys, does, harm) in moves(hero, &self.buttons) {
                p.el("div", &["move"], |p| {
                    p.el("div", &["line"], |p| {
                        p.say("span", &["press"], &keys);
                        p.say("span", &[], &harm);
                    });
                    p.say("div", &[], &does);
                });
            }
        });
    }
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
        let chosen = |on: bool| Now::Chosen(if on { "On" } else { "Off" }.into());
        match key {
            "ways" => chosen(self.watched.view.marks),
            "whole-map" => chosen(self.whole),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        [("status", "Status"), ("map", "Map"), ("heroes", "Heroes"), ("moves", "Moves")].map(|(id, title)| Entry::new(id, title)).into()
    }

    /// The heroes while one is to be chosen, then the new part's map.
    fn wanted(&self) -> Option<Wanted> {
        self.watched.seen()?.wants.map(|page| Wanted { page, scene: "" })
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(v) = self.watched.seen() else { return };
        match id {
            "map" => self.map(p, v, room),
            "heroes" => match &v.compare {
                Some(table) => heroes(p, table, room),
                None => empty(p, "Compare the X-Men on the character select screen."),
            },
            "moves" => match &v.hero {
                Some(hero) => self.moves(p, hero, !v.status.on),
                None => empty(p, "The moves of the X-Man you play."),
            },
            _ => status::status(p, v),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Map => {}
            Ask::Whole => self.whole = !self.whole,
            Ask::Ways => {
                let on = !self.watched.view.marks;
                self.watched.view.marks = on;
                // Shown at once, also while the game stands still.
                if let Some(v) = self.watched.seen_mut() {
                    v.shown.marks = on;
                }
                kept.turn(WAYS, on);
            }
        }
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

/// A button under the map. `on`: what it shows is there.
fn tap(p: &mut P, words: &str, on: bool, ask: Ask) {
    p.button(&["xm-tap", when(on, "on")], Act::Do(ask), |p| p.text(words));
}
