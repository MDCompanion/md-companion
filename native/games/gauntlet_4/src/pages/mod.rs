// SPDX-License-Identifier: GPL-3.0-only
//! Gauntlet IV's second screen: the whole maze as a map, and what the status column shows for each player.
//!
//! In the game's own look the pages have the white capitals of the status column on black. The game draws no boxes, so
//! what can be pressed is outlined in a grey of the same palette line.

mod map;

use crate::maze::{self, MazeView, Status};
use mdpages::artmap::{Builder, Pace};
use mdpages::gamestyle::{StyleFacts, StyleWatch};
use mdpages::map::MapView;
use mdpages::ui::{Gesture, Land, Look};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style};
use std::sync::Arc;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// The map in the game's art, or the simple one.
    Look,
    Track,
    Centre,
    Map,
}

/// Names in `Kept`.
const LOOK_NAME: &str = "map-look";
const TRACK: &str = "snap-to-party";
/// Frames between two looks at the memory.
const EVERY: u64 = 4;

/// The status column's font stays in video memory: tile $601 is a space, and code c is tile $601 + c. The tile after
/// the hyphen is a copyright sign and the next a multiply sign, so neither stands for a character.
const CODES: &[u8] = b" 0123456789:;<=>?/!\"#$%&'()*+,-\0\0ABCDEFGHIJKLMNOPQRSTUVWXYZ";

const LOOK: StyleFacts = StyleFacts {
    text: 2,
    back: 1,
    // No boxes: the space tile nine times, in the words' palette line.
    frame: Some([0x4601; 9]),
    frame_line: Some(2),
    accents: &[("grey", 2, 14)],
    capitals: true,
    accept: |look| look.back == [0, 0, 0, 255] && mdpages::ui::contrast(look.text, look.back) >= 4.5,
    ..StyleFacts::new(0x601, CODES.len() - 1, |code| CODES.get(code).filter(|&&c| code > 0 && c != 0).map(|&c| c as char))
};

const SHEET: &str = "
.g4s { display: flex; flex-direction: column; gap: calc(var(--mm) * 2); width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #dfe4ec; }
.g4s .cards { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--mm) * 2); }
.g4s .card { display: flex; flex-direction: column; padding-left: calc(var(--mm) * 2); min-width: 0; }
.g4s .p1 { border-left: calc(var(--mm) * 1.2) solid #ff5050; }
.g4s .p2 { border-left: calc(var(--mm) * 1.2) solid #50a0ff; }
.g4s .p3 { border-left: calc(var(--mm) * 1.2) solid #ffe060; }
.g4s .p4 { border-left: calc(var(--mm) * 1.2) solid #60e080; }
.g4s .hero { font-weight: 650; }
.g4s .health { display: flex; flex-direction: row; align-items: baseline; gap: calc(var(--mm) * 2); font-size: calc(var(--mm) * 6); line-height: calc(var(--mm) * 7.5); color: #f2d488; }
.g4s .health span { font-size: calc(var(--mm) * 4); color: #9aa3b5; }
.g4s .note { color: #9aa3b5; }
";

const LOOK_SHEET: &str = "
.look .g4, .look .g4s { color: var(--gs-text); font-size: calc(var(--mm) * 5.2); line-height: 1.35; }
.look .g4 .key, .look .g4 .who, .look .g4 .note { color: var(--gs-text); font-size: calc(var(--mm) * 4); line-height: 1.35; }
.look .g4 button { background: var(--gs-back); color: var(--gs-text); border: 2px solid var(--gs-grey); border-radius: 0; font-size: calc(var(--mm) * 5.2); }
.look .g4 .check { border-color: var(--gs-grey); }
.look .g4 .key { grid-template-columns: 1fr; }
.look .g4s .level, .look .g4s .health { color: var(--gs-text); font-size: calc(var(--mm) * 6.4); }
.look .g4s .health span { color: var(--gs-text); font-size: calc(var(--mm) * 5.2); }
";

type P<'a> = mdpages::ui::Page<'a, Act<Ask>>;

/// What the pages show.
pub struct Views {
    pub maze: MazeView,
    pub status: Option<Status>,
}
say::fields!(Views { maze, status });

impl Views {
    pub fn read(ram: &[u8]) -> Views {
        Views { maze: maze::read(ram), status: maze::status(ram) }
    }
}

pub struct Pages {
    views: Option<Views>,
    look: StyleWatch,
    frame: u64,
    art: Builder<map::Art>,
    /// The simple map's picture, with the squares it was made of.
    flat: Option<(String, Arc<Land>)>,
    /// The name of the art picture that fits the maze as it stands.
    stamp: String,
    wraps: [bool; 2],
    map: MapView,
    simple: bool,
    track: bool,
}

impl Pages {
    /// `ratio` is that of the screen; `run` differs each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        Pages {
            views: None,
            look: StyleWatch::default(),
            frame: 0,
            art: Builder::new(map::Art, Pace { rows: 16, ..Pace::default() }, run),
            flat: None,
            stamp: String::new(),
            wraps: [false; 2],
            map: MapView::new(ratio),
            simple: kept.get(LOOK_NAME) == Some("simple"),
            track: kept.is_on(TRACK, true),
        }
    }

    /// The status tiles are stored consecutively from the blank through Z.
    /// Start in the colours of the last time, or else in white on black with grey controls, until the live palette settles.
    pub(crate) fn with_rom(mut self, rom: &[u8], kept: &Kept) -> Self {
        const FONT: usize = 0x46d76;
        if let Some(sheet) = rom.get(FONT..FONT + CODES.len() * 32) {
            let line = sheet.len();
            let mut source = sheet.to_vec();
            source.resize(line + 32, 0);
            source[line + 4..line + 6].copy_from_slice(&0x0eeeu16.to_be_bytes());
            source[line + 28..line + 30].copy_from_slice(&0x0888u16.to_be_bytes());
            if let Some(mut look) = mdpages::gamestyle::from_rom(&LOOK, &source, 0, line) {
                if let Some(last) = kept.get("look").and_then(Look::read).filter(LOOK.accept) {
                    (look.text, look.back, look.palette, look.accents) = (last.text, last.back, last.palette, last.accents);
                }
                self.look.start_with(look);
            }
        }
        self
    }

    pub fn views(&self) -> Option<&Views> {
        self.views.as_ref()
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[SHEET, map::SHEET], letters: [5.2, 6.4], look: &[LOOK_SHEET] };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        if crate::wideview::in_maze(c.vdp, c.ram) {
            self.look.after_frame(&LOOK, c);
        }
        self.art.after_frame(c);
        let jumped = c.frame != self.frame + 1;
        self.frame = c.frame;
        if self.views.is_some() && !jumped && c.frame % EVERY != EVERY - 1 {
            return;
        }
        let views = Views::read(c.ram);
        if views.maze.on {
            self.stamp = map::name(c.ram);
            let wraps = maze::wraps(c.ram);
            if self.wraps != wraps || self.flat.as_ref().is_none_or(|f| f.0 != views.maze.squares) {
                self.wraps = wraps;
                self.flat = map::flat(&views.maze, wraps).map(|land| (views.maze.squares.clone(), Arc::new(land)));
            }
        }
        self.views = Some(views);
    }

    fn look(&self) -> Option<&Look> {
        self.look.look()
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            "look" => Now::Chosen(if self.simple { "Simple" } else { "Game art" }.into()),
            "track" => Now::Chosen(if self.track { "On" } else { "Off" }.into()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("maze", "Map"), Entry::new("status", "Status")]
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(views) = &self.views else {
            return p.say("div", &["g4s"], "Waiting for a maze.");
        };
        match id {
            "status" => status(p, views.status.as_ref()),
            _ => map::page(p, self, &views.maze, room),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Look => self.simple = !self.simple,
            Ask::Track => {
                self.track = !self.track;
                if self.track {
                    self.map.centre();
                }
            }
            Ask::Centre => self.map.centre(),
            Ask::Map => {}
        }
        kept.set(LOOK_NAME, if self.simple { "simple" } else { "art" });
        kept.turn(TRACK, self.track);
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.map.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.art.reset();
        self.views = None;
    }

    fn moving(&self, now: f64) -> bool {
        self.map.moving(now)
    }
}

const HEROES: [&str; 4] = ["Warrior", "Valkyrie", "Wizard", "Elf"];
const CARDS: [&str; 4] = ["p1", "p2", "p3", "p4"];

fn status<'a>(p: &mut P<'a>, status: Option<&Status>) {
    p.el("div", &["g4s"], |p| {
        let Some(status) = status else { return p.say("div", &["note"], "Not in a maze: the cards fill once one starts.") };
        p.say("div", &["level"], &format!("Level {}", status.level));
        p.el("div", &["cards"], |p| {
            for (n, (player, card)) in status.players.iter().zip(CARDS).enumerate() {
                p.el("div", &["card", card], |p| {
                    p.say("div", &["hero"], &format!("{} {}", n + 1, HEROES[player.hero as usize & 3]));
                    p.el("div", &["health"], |p| {
                        p.say("span", &[], "Health");
                        p.say("b", &[], &player.health.to_string());
                    });
                    p.say("div", &[], &format!("Score {}", player.score));
                    p.say("div", &[], &format!("Keys {} · Potions {}", player.keys, player.potions));
                });
            }
        });
    });
}

