// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Shinobi III: the round's figures, the map of the scene with the way walked and, on asking, its
//! crates and doors, what the weapons do, and the moves.

mod draw;
mod style;

use crate::level;
use crate::status::{Reader, Seen};
use mdpages::artmap::{Builder, Facts, Pace};
use mdpages::map::MapView;
use mdpages::ui::{Gesture, Look, Page};
use mdpages::{gamestyle, Act, Console, Entry, Game, Kept, Now, Room, Style};
use shared::watched::Watched;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// The crates and doors, on the map.
    Show,
}

/// Names in `Kept`: whether the player asked for the crates, and the game's look as last read.
const SHOWN: &str = "crates-shown";
const LOOK: &str = "look";
/// Frames between two looks at the status strip.
const EVERY: u64 = 30;
/// The colour of the open air on the map, as the console keeps colours: the ground in many scenes is black.
const AIR: u16 = 0x0842;

/// The scene's ground as a map. What is behind it moves at a speed of its own and is left out.
#[derive(Default)]
struct Scenery {
    area: Option<level::Area>,
}

impl Facts for Scenery {
    fn key(&mut self, c: &Console) -> String {
        level::scene(c.ram).map_or(String::new(), |scene| format!("scene {scene}"))
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        self.area = level::room(c.ram);
        self.area.map(|a| [a.width as usize, (a.height & !7) as usize])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        level::same_code(c.rom) && c.vdp.reg[1] & 0x40 != 0 && level::room(c.ram).is_some()
    }

    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        self.area.map_or(0, |a| level::entry(c.rom, c.ram, x + a.left / 8, y + a.top / 8) as u16)
    }

    fn behind_all(&self) -> Option<u16> {
        Some(AIR)
    }

    /// Water, lamps and lava go round in the other palettes all the time.
    fn colours(&self, c: &Console) -> u32 {
        mdpages::artmap::brightness(&c.vdp.cram[..16])
    }
}

/// The game's look: taken once two reads in a row agree.
#[derive(Default)]
struct Theme {
    look: Option<Look>,
    last: String,
    done: bool,
}

pub struct Pages {
    pub watched: Watched<Reader>,
    builder: Builder<Scenery>,
    view: MapView,
    theme: Theme,
    show: bool,
    /// The cartridge has the code the map, the crates and the doors are read by.
    known: bool,
}

type P<'a> = Page<'a, Act<Ask>>;

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        Pages {
            watched: Watched::new(Reader::default()),
            builder: Builder::new(Scenery::default(), Pace::default(), run),
            view: MapView::new(ratio),
            theme: Theme { look: kept.get(LOOK).and_then(Look::read), ..Theme::default() },
            show: kept.is_on(SHOWN, false),
            known: false,
        }
    }

    /// A saved strip already includes the frame. On a first visit only the letters and colours are ready.
    pub fn with_rom(mut self, rom: &[u8]) -> Self {
        self.theme.look = self.theme.look.or_else(|| style::from_rom(rom));
        self.known = level::same_code(rom);
        self
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[style::STYLE], letters: [5.2, 6.4], look: &[style::LOOK] };
    const STRIP: &'static str = "status";
    const FIRST: &'static str = "trail";

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.watched.after_frame(c);
        self.builder.after_frame(c);
        if !self.theme.done && c.frame % EVERY == 0 {
            let look = style::strip(c);
            let written = look.as_ref().map_or(String::new(), gamestyle::write);
            if look.is_some() && written == self.theme.last {
                kept.set(LOOK, &written);
                (self.theme.look, self.theme.done) = (look, true);
            }
            self.theme.last = written;
        }
    }

    fn look(&self) -> Option<&Look> {
        self.theme.look.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            "crates" | "way-out" | "map-return" if !self.known => Now::Absent,
            "crates" => Now::Chosen(if self.show { "On" } else { "Off" }.into()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        let all = [("status", "Status"), ("trail", "Trail"), ("weapons", "Weapons"), ("moves", "Moves")];
        all.map(|(id, title)| Entry::new(id, title)).into()
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        // Show the usual waiting text even before the first reading of the console.
        static WAITING: Seen = Seen { arms: None, camera: None, ground: None, stats: None, trail: Vec::new() };
        let seen = self.watched.seen().unwrap_or(&WAITING);
        match id {
            "status" => draw::status(p, seen.stats),
            "weapons" => draw::weapons(p, seen.arms),
            "moves" => draw::moves(p, seen.arms),
            _ => draw::trail(self, seen, room, p),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        if ask == Ask::Show {
            self.show = !self.show;
            kept.turn(SHOWN, self.show);
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.builder.reset();
        (self.theme.done, self.theme.last) = (false, String::new());
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
