// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Castle of Illusion: the status, and the map of the room in the game's own art, folded into rows
//! where that shows it larger.

use crate::look;
use crate::place::{room, status, Place, Reader, Room as Ground, Seen};
use crate::wideview::{has_map, in_play};
use mdpages::artmap::{Builder, Facts, Pace};
use mdpages::map::{At, Folding, Follow, Map, MapView, Open};
use mdpages::ui::{Gesture, Look, Page, Pen};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::watched::Watched;
use shared::View;
use widescreen::Machine;

const STYLE: &str = "
.castle { overflow: auto; height: 100%; font-size: calc(var(--mm) * 5); line-height: 1.6; }
.castle div { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 1em; }
.castle b { font-weight: bold; white-space: nowrap; }
.castle-map { display: flex; flex-direction: column; height: 100%; font-size: calc(var(--mm) * 5.4); line-height: 1.3; }
.castle-map .room { flex: 1; min-height: 0; }
.castle-map .wait { padding: 1em; }
";

/// Pixels of the room across the page when the map opens.
const ACROSS: f32 = 1024.0;
/// Seconds until a dragged map goes back to Mickey.
const HOLD: f64 = 4.0;
/// Mickey's dot, in layout units.
const DOT: f32 = 2.1;

/// The foreground alone: what is behind it moves at a speed of its own.
#[derive(Default)]
struct Land {
    room: Option<Ground>,
}

impl Facts for Land {
    /// Asked first in every frame.
    fn key(&mut self, c: &Console) -> String {
        let ground = room(c.ram);
        let key = ground.key.clone();
        self.room = has_map(c.ram, 0).then_some(ground);
        key
    }

    fn size(&mut self, _c: &Console) -> Option<[usize; 2]> {
        self.room.as_ref().map(|r| [r.across as usize * 8, r.down as usize * 8])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        status(c.ram).is_some() && in_play(&Machine { rom: c.rom, ram: c.ram, vdp: c.vdp })
    }

    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        self.room.as_ref().filter(|_| layer == 0).map_or(0, |r| r.entry(c.ram, x, y)) as u16
    }
}

/// The map: dragged and pinched.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Ask;

type P<'a> = Page<'a, Act<Ask>>;

pub struct Pages {
    pub watched: Watched<Reader>,
    last_frame: Option<u64>,
    land: Builder<Land>,
    view: MapView,
    look: Option<Look>,
}

fn marks(pen: &mut Pen, at: &At, place: &Place, room: &Room) {
    at.frame(pen, [place.screen_x, place.screen_y, 320, 224].map(|n| n as f32), 1.5 * room.ratio, [255; 4]);
    let radius = DOT * room.unit;
    if let Some([x, y]) = at.target.map(|t| at.mark(t, radius)) {
        pen.circle(x, y, radius + room.ratio / 2.0, radius + room.ratio / 2.0, [0, 0, 0, 255]);
        pen.circle(x, y, radius - room.ratio / 2.0, radius - room.ratio / 2.0, [0xff, 0x4a, 0x3d, 255]);
    }
}

fn status_page(p: &mut P, v: Option<&Seen>) {
    p.el("div", &["castle"], |p| {
        let Some(s) = v.and_then(|v| v.status.as_ref()) else { return p.say("div", &[], "Enter a stage.") };
        p.say("b", &[], &if s.stage == 6 { "Final battle".into() } else { format!("Stage {}", s.stage) });
        let mut row = |name: &str, value: String| {
            p.el("div", &[], |p| {
                p.say("span", &[], name);
                p.say("b", &[], &value);
            });
        };
        row("Lives (tries)", s.lives.to_string());
        row("Power Stars", format!("{} / 5", s.power));
        if let Some(gems) = s.gems {
            row("Gems on route", format!("{gems} / 7"));
        }
    });
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(ratio: f32, run: u32) -> Pages {
        let land = Builder::new(Land::default(), Pace::default(), run);
        Pages { watched: Watched::new(Reader), last_frame: None, land, view: MapView::new(ratio), look: None }
    }

    /// The game's look from its cartridge, so that already the first words wear it.
    pub fn with_rom(mut self, rom: &[u8]) -> Pages {
        self.look = look::from_rom(rom);
        self
    }

    fn map<'a>(&'a self, p: &mut P<'a>, v: Option<&'a Seen>, room: Room<'a>) {
        let wait = |p: &mut P, words: &str| p.el("div", &["castle-map"], |p| p.say("div", &["wait"], words));
        let Some(place) = v.and_then(|v| v.at.as_ref()) else { return wait(p, "Maps appear in scrolling stages.") };
        let made = self.land.picture().filter(|made| made.key.split('#').next() == Some(&place.key));
        let Some(made) = made else { return wait(p, "Drawing the stage") };
        p.el("div", &["castle-map"], |p| {
            p.grip(&["room"], Act::Do(Ask), move |pen| {
                let here = [place.x as f32, place.y as f32];
                let open = Open::At(pen.width / ACROSS);
                let map = Map { follow: Follow::After(HOLD), fold: Folding::Far, ..Map::new(&made.key, &made.land, Some(here), open) };
                self.view.draw(pen, room.now, &map, |pen, at| marks(pen, at, place, &room));
            });
        });
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[] };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.land.after_frame(c);
        // A load or rewind can land between the regular reads. Replace the old status and dot together.
        let jumped = self.last_frame.replace(c.frame).is_none_or(|last| c.frame <= last);
        if !self.watched.after_frame(c) && jumped {
            if let Some(seen) = self.watched.seen_mut() {
                *seen = Reader.read(c.rom, c.ram, c.frame);
            }
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("status", "Status"), Entry::new("map", "Map")]
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let v = self.watched.seen().filter(|_| self.last_frame.is_some());
        if id == "map" { self.map(p, v, room) } else { status_page(p, v) }
    }

    fn ask(&mut self, _ask: Ask, _kept: &mut Kept) -> Option<&'static str> {
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.last_frame = None;
        self.land.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
