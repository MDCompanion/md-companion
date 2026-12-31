// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: lives, energy and the stage clock, and the stage in the game's own art.

use crate::look;
use crate::status::{delta, stage, status, Reader, Seen};
use crate::wideview::{entry, shows_stage, size};
use mdpages::artmap::Facts;
use mdpages::console::colour;
use mdpages::ui::{contrast, Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::stagemap::{self, StageMap};
use shared::watched::Watched;
use widescreen::Machine;

const STYLE: &str = "
.rescue { overflow: auto; height: 100%; font-size: calc(var(--mm) * 4.5); line-height: 1.6; }
.rescue div { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 1em; }
.rescue b { font-weight: bold; white-space: nowrap; }
";
const LOOK: &str = "
.look .rescue, .look .stagemap { color: var(--gs-text); font-size: var(--gs-body); }
.look .rescue b { font-size: var(--gs-large); }
.themed .pp-nav .pp-name, .themed .pp-list button { frame: none; border: 2px solid var(--gs-text); }
.themed .pp-list button.on { frame: none; color: var(--gs-back); background: var(--gs-text); }
";
const NO_MAP: &str = "Stage maps skip single-screen rooms.";

/// The foreground alone: what is behind it moves at a speed of its own.
struct Land;

impl Facts for Land {
    fn key(&mut self, c: &Console) -> String {
        stage(c.ram)
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        size(c.ram, delta(c.ram)?).map(|cells| cells.map(|n| n as usize * 8))
    }

    fn in_play(&mut self, c: &Console) -> bool {
        let m = Machine { rom: c.rom, ram: c.ram, vdp: c.vdp };
        status(c.ram).is_some() && delta(c.ram).is_some_and(|delta| shows_stage(&m, delta))
    }

    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        delta(c.ram).map_or(0, |delta| entry(c.rom, c.ram, delta, 0, x, y) as u16)
    }
}

pub struct Pages {
    pub watched: Watched<Reader>,
    map: StageMap<Land>,
    look: Option<Look>,
    previous_colours: Option<[u16; 2]>,
}

fn status_page(p: &mut Page<Act<()>>, v: &Seen) {
    p.el("div", &["rescue"], |p| {
        let Some(s) = &v.status else { return p.say("div", &[], "Enter a stage.") };
        let energy = format!("{} / 6", s.energy);
        for (label, value) in [("Lives", s.lives.to_string()), ("Energy", energy), ("Timer", s.timer.clone())] {
            p.el("div", &[], |p| {
                p.say("span", &[], label);
                p.say("b", &[], &value);
            });
        }
    });
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(ratio: f32, run: u32) -> Pages {
        let mut map = StageMap::new(Land, ratio, run);
        map.words = [NO_MAP, NO_MAP];
        Pages { watched: Watched::new(Reader), map, look: None, previous_colours: None }
    }

    pub fn with_rom(mut self, rom: &[u8]) -> Self {
        self.look = look::from_rom(rom);
        self
    }

    /// Opens the page in the colours of the password screen as seen the last time.
    pub(crate) fn recall(&mut self, kept: &Kept) {
        let Some((look, last)) = self.look.as_mut().zip(kept.get("look").and_then(Look::read)) else { return };
        // The letters come with the app's own two colours: kept as they were, they are not the game's.
        if (last.text, last.back) != (look.text, look.back) && contrast(last.text, last.back) >= 4.5 {
            (look.text, look.back) = (last.text, last.back);
        }
    }
}

impl Game for Pages {
    type Ask = ();

    const STYLE: Style = Style { sheets: &[stagemap::STYLE, STYLE], letters: [5.0, 6.0], look: &[LOOK] };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.map.after_frame(c);
        self.watched.after_frame(c);
        if let Some(look) = &mut self.look {
            if c.frame % 30 == 0 {
                let pair = look::editor_colours(c);
                if pair == self.previous_colours {
                    if let Some([ink, paper]) = pair {
                        look.text = colour(ink);
                        look.back = colour(paper);
                    }
                }
                self.previous_colours = pair;
            }
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("status", "Status"), Entry::new("map", "Map")]
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut Page<'a, Act<()>>) {
        let Some(v) = self.watched.seen() else { return };
        if id == "map" {
            self.map.page(p, room, v.at.as_ref(), ());
        } else {
            status_page(p, v);
        }
    }

    fn ask(&mut self, _ask: (), _kept: &mut Kept) -> Option<&'static str> {
        None
    }

    fn moved(&mut self, _ask: (), gesture: Gesture, now: f64) {
        self.map.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.map.reset();
        self.previous_colours = None;
    }

    fn moving(&self, now: f64) -> bool {
        self.map.moving(now)
    }
}
