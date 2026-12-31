// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Chuck Rock II: the ground of the whole stage in the game's own tiles, and Chuck Junior's place on
//! it. In the dark cave the map is shown once the player asks for it. All of it is read from work RAM and video memory.

use crate::map::{same_code, signed, word, Ground, CAMERA_X, CAMERA_Y, DARK, EDGE, FAR_SHIFT};
use mdpages::artmap::Facts;
use mdpages::ui::{contrast, Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::stagemap::{self, StageMap};
use shared::watched::Watched;
use shared::View;

const WORLD: i32 = 0x048a;
const STAGE: i32 = 0x048c;
/// Chuck Junior, counted from the first corner of what the game keeps round the camera.
const PLAYER_X: i32 = 0x0c94;
const PLAYER_Y: i32 = 0x0c98;
/// 1 from the first stage's start until the title.
const PLAYING: i32 = 0x0b74;

/// The name of the setting that the button of the dark cave keeps.
const LIT: &str = "cave-lit";

const STYLE: &str = "
.cr2 { display: flex; flex-direction: column; height: 100%; font-size: calc(5.4 * var(--mm)); line-height: 1.15; color: #ffffff; }
.cr2 .room { flex: 1; min-height: 0; }
.cr2 .cave { flex: none; height: calc(15 * var(--mm)); padding: calc(1 * var(--mm)) .3em; }
.cr2 button { height: calc(13 * var(--mm)); padding: 0 1em; font-weight: bold; color: #ffffff; background: #6b3a12; border: 2px solid #ffcf8a; border-radius: .4em; }
.cr2 .wait { padding: 1em; }
";

fn key(ram: &[u8]) -> String {
    format!("stage {}-{}", word(ram, WORLD), word(ram, STAGE))
}

pub struct Place {
    pub world: i32,
    pub stage: i32,
    /// The middle of Chuck Junior, and the console's picture, in pixels of the stage.
    pub x: i32,
    pub y: i32,
    pub screen_x: i32,
    pub screen_y: i32,
    /// The cave where the game shows only what is round Chuck Junior.
    pub dark: bool,
}
say::fields!(Place { world, stage, x, y, screen_x, screen_y, dark });

fn place(ram: &[u8]) -> Option<Place> {
    if word(ram, PLAYING) != 1 {
        return None;
    }
    let (screen_x, screen_y) = (word(ram, CAMERA_X), signed(ram, CAMERA_Y));
    let from_corner = |at: i32, screen: i32| signed(ram, at) + (screen & !15) - EDGE * 16 + 16;
    Some(Place {
        world: word(ram, WORLD),
        stage: word(ram, STAGE),
        x: from_corner(PLAYER_X, screen_x),
        y: from_corner(PLAYER_Y, screen_y),
        screen_x,
        screen_y,
        dark: signed(ram, FAR_SHIFT) == DARK,
    })
}

pub struct Seen {
    pub at: Option<Place>,
    /// The player asked for the map of the dark cave.
    pub lit: bool,
    /// The same place as the stage map takes it.
    shown: Option<stagemap::Place>,
}
say::fields!(Seen { at, lit });

#[derive(Default)]
pub struct Reader {
    lit: bool,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, _rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let at = place(ram);
        let shown = at.as_ref().map(|at| {
            let &Place { x, y, screen_x, screen_y, .. } = at;
            stagemap::Place { key: key(ram), x, y, screen_x, screen_y }
        });
        Seen { at, lit: self.lit, shown }
    }
}

/// The ground alone: what is behind it moves at a speed of its own.
#[derive(Default)]
struct Land {
    ground: Option<Ground>,
}

impl Facts for Land {
    /// Asked first in every frame.
    fn key(&mut self, c: &Console) -> String {
        self.ground = Ground::read(c.ram);
        key(c.ram)
    }

    fn size(&mut self, _c: &Console) -> Option<[usize; 2]> {
        self.ground.map(|g| [g.width as usize, g.height as usize])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        let camera = [word(c.ram, CAMERA_X), signed(c.ram, CAMERA_Y)];
        same_code(c.rom) && word(c.ram, PLAYING) == 1 && self.ground.is_some_and(|g| g.shown(c.vdp, c.ram, c.rom, camera))
    }

    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        self.ground.map_or(0, |g| g.entry(c.ram, c.rom, x, y)) as u16
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// Drag or pinch to look around, tap to return to Junior.
    Map,
    /// Shows and hides the map of the dark cave.
    Cave,
}

type P<'a> = Page<'a, Act<Ask>>;

fn lamp(p: &mut P, lit: bool) {
    let words = if lit { "Hide the map of this cave" } else { "Show the map of this cave" };
    p.button(&[], Act::Do(Ask::Cave), |p| p.text(words));
}

pub struct Pages {
    pub watched: Watched<Reader>,
    pub(crate) code_matches: bool,
    map: StageMap<Land>,
    look: Option<Look>,
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        let reader = Reader { lit: kept.is_on(LIT, false) };
        Pages { watched: Watched::new(reader), code_matches: false, map: StageMap::new(Land::default(), ratio, run), look: None }
    }
}

/// What earlier versions kept: the button as the player left it, one byte.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(&[lit, ..]) = record(LIT).as_deref() {
        kept.fill(LIT, if lit == 1 { "on" } else { "off" });
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[stagemap::STYLE, STYLE], letters: [5.2, 6.4], look: &[crate::look::STYLE] };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.map.after_frame(c);
        self.watched.after_frame(c);
        // The card fades in and out: the clearest reading of it stays.
        if let Some(new) = self.code_matches.then(|| crate::look::card(c.vdp, c.rom)).flatten() {
            if self.look.as_ref().is_none_or(|old| contrast(new.text, new.back) > contrast(old.text, old.back)) {
                self.look = Some(new);
            }
        }
    }

    fn added_now(&self, key: &str) -> mdpages::Now {
        if !self.code_matches {
            return mdpages::Now::Absent;
        }
        match key {
            "dark-cave" => mdpages::Now::Chosen(if self.watched.view.lit { "On" } else { "Off" }.into()),
            _ => mdpages::Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map")]
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(seen) = self.watched.seen() else { return };
        p.el("div", &["cr2"], |p| {
            let Some(at) = &seen.shown else { return p.say("div", &["wait"], "Enter a stage.") };
            if self.map.picture(&at.key).is_none() {
                return p.say("div", &["wait"], "Drawing the stage…");
            }
            let dark = seen.at.as_ref().is_some_and(|at| at.dark);
            if dark && !seen.lit {
                return p.el("div", &["wait"], |p| {
                    p.say("p", &[], "Dark cave. Only the area around Chuck Junior is visible.");
                    lamp(p, false);
                });
            }
            p.el("div", &["room"], |p| self.map.page(p, room, Some(at), Ask::Map));
            if dark {
                p.el("div", &["cave"], |p| lamp(p, true));
            }
        });
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Map => self.map.view().centre(),
            Ask::Cave => {
                let lit = !self.watched.view.lit;
                self.watched.view.lit = lit;
                if let Some(seen) = self.watched.seen_mut() {
                    seen.lit = lit;
                }
                kept.turn(LIT, lit);
            }
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.map.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.map.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.map.moving(now)
    }
}
