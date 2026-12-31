// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of RoboCop Versus The Terminator: health, lives and the guns.

mod draw;
mod look;

use crate::status::{gun, mark_pixels, Gun, Reader, KINDS};
use mdpages::ui::{Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wanted};
use shared::watched::Watched;

const STYLE: &str = "
.board { width: 100%; height: 100%; }
.rvt-wait { display: flex; align-items: center; justify-content: center; height: 100%; text-align: center; font-size: calc(var(--mm) * 5.2); line-height: 1.4; color: #fff; }
.look .rvt-wait { font-family: game; font-size: var(--gs-body); color: var(--gs-text); }
";

/// The one button: all the guns, or the two.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    All,
}

pub struct Pages {
    pub watched: Watched<Reader>,
    /// Every gun and its mark, once the cartridge has been read.
    guns: Vec<Gun>,
    marks: Vec<Vec<Option<u32>>>,
    all: bool,
    /// The game's own letters, from a cartridge they are known in.
    look: Option<Look>,
}

type P<'a> = Page<'a, Act<Ask>>;

/// What the program before this one kept: whether the list was open.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(all) = record("guns.json") {
        kept.fill("all", if all == b"true" { "on" } else { "off" });
    }
}

impl Pages {
    pub fn new(kept: &Kept) -> Pages {
        Pages { watched: Watched::new(Reader::default()), guns: Vec::new(), marks: Vec::new(), all: kept.is_on("all", false), look: None }
    }

    pub fn with_rom(mut self, rom: &[u8]) -> Pages {
        self.look = look::read(rom);
        self
    }

    /// Opens the page in the colours of the last time, on this copy's own letters.
    pub(crate) fn recall(&mut self, kept: &Kept) {
        if let Some(look) = &mut self.look {
            look::recall(look, kept);
        }
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[] };
    const FIRST: &'static str = "weapons";

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        if let Some(look) = self.look.as_mut().filter(|_| c.frame % 16 == 0) {
            look::ink(c, look);
        }
        if !self.watched.after_frame(c) {
            if let Some(seen) = self.watched.seen_mut() {
                seen.expire_offer(c.ram, &self.guns);
            }
        }
        if self.guns.is_empty() && self.watched.seen().is_some_and(|seen| seen.game.is_some()) {
            let ids = 0..KINDS.len() as i32;
            self.guns = ids.clone().map(|id| gun(c.rom, id)).collect();
            self.marks = ids.map(|id| mark_pixels(c.rom, id)).collect();
        }
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        if let Some(game) = self.watched.seen_mut().and_then(|seen| seen.game.as_mut()) {
            game.near = None;
            game.switch_choice = false;
        }
    }

    fn added_now(&self, key: &str) -> Now {
        // The page draws only for a copy whose code it knows.
        if self.watched.view.known != Some(true) {
            return Now::Absent;
        }
        match key {
            "all-guns" => Now::Chosen(if self.all { "On" } else { "Off" }.into()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("weapons", "Weapons")]
    }

    fn wanted(&self) -> Option<Wanted> {
        self.watched.seen()?.game.as_ref().map(|_| Wanted { page: "weapons", scene: "" })
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(seen) = self.watched.seen() else { return };
        let Some(game) = seen.game.as_ref().filter(|_| !self.guns.is_empty()) else {
            return p.say("div", &["rvt-wait"], "Enter a level.");
        };
        let (unit, look) = (room.unit, room.look);
        let all = self.all.then_some(&self.guns[..]);
        p.board(&["board"], [Act::Do(Ask::All)], move |pen| draw::weapons(pen, unit, look, game, all, &self.marks));
    }

    fn ask(&mut self, Ask::All: Ask, kept: &mut Kept) -> Option<&'static str> {
        self.all = !self.all;
        kept.turn("all", self.all);
        None
    }
}
