// SPDX-License-Identifier: GPL-3.0-only
//! The two pages. Map: the stage in the game's own art, the player's place and, once asked for, what to do next and
//! where. Weapons: what is in hand, what is left of it, and what each weapon does.

use crate::stage::{
    arms, feared, fighting_guardian, ground, in_play, name_of, opened, part, same_code, stage_number, Place,
};
use crate::status::{Reader, Seen};
use crate::weapons::{draw, pictures, Pictures};
use crate::wideview::shows_stage;
use mdpages::artmap::{Builder, Facts, Pace};
use mdpages::console::is_dark;
use mdpages::map::{At, Folding, Follow, Map, MapView, Open};
use mdpages::ui::{when, Colour, Gesture, Look, Page, Pen};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style, Wanted};
use shared::serde_json;
use shared::watched::Watched;

/// The letters on the map, in layout units.
const LETTER: f32 = 5.2;
/// Seconds until a dragged map goes back to the player.
const HOLD: f64 = 4.0;
/// Its name in `Kept`: whether the way is shown.
pub const SHOW_KEY: &str = "way-shown";

const BLACK: Colour = [0, 0, 0, 255];
const SHADE: Colour = [0, 0, 0, 190];
const YOU: Colour = [0xff, 0x4a, 0x3d, 255];
const GOAL: Colour = [0x6d, 0xff, 0x9a, 255];
const THING: Colour = [0xff, 0xe2, 0x5b, 255];

const STYLE: &str = "
.bsd { display: flex; flex-direction: column; height: 100%; font-size: calc(var(--mm) * 5.2); line-height: 1.2; color: #ffffff; }
.bsd .room { flex: 1; min-height: 0; font-family: plain; font-weight: bold; }
.bsd .wait { padding: 1em; }
.bsd .row { flex: none; box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; gap: 0.6em; min-height: calc(var(--mm) * 15); padding: calc(var(--mm)) 0.3em; }
.bsd .task { color: #6dff9a; font-weight: bold; }
.bsd button { flex: none; min-height: calc(var(--mm) * 12); padding: 0 0.8em; font-weight: bold; color: #ffffff; background: #7a1f1a; border: 2px solid #ffb9a8; border-radius: 0.4em; }
.bsd button.on { background: #1c4a2c; border-color: #6dff9a; }
.bsw { height: 100%; background: #120d12; color: #ffffff; }
.bsw .room { height: 100%; }
.bsw .wait { padding: 1em; font-size: calc(var(--mm) * 5.2); }
";

const THEMED: &str = "
.look .bsd, .look .bsw { background: var(--gs-back); color: var(--gs-text); }
.look .bsd .room, .look .bsw .room { font-family: game; }
.look .bsd .wait, .look .bsw .wait { height: 100%; box-sizing: border-box; display: flex; align-items: center; justify-content: center; text-align: center; font-size: var(--gs-head); color: var(--gs-red); }
.look .bsd .row { border-top: 2px solid var(--gs-red); }
.look .bsd .message { flex: 1; min-width: 0; }
.look .bsd button, .themed .pp-nav .pp-name, .themed .pp-list button { color: var(--gs-text); background: var(--gs-back); border: 2px solid var(--gs-red); border-radius: 0; frame: none; }
.look .bsd button.on { color: var(--gs-back); background: var(--gs-gold); border-color: var(--gs-gold); }
.themed .pp-list button.on { color: var(--gs-gold); border-color: var(--gs-gold); }
";

fn area_key(ram: &[u8]) -> String {
    format!("stage {}, {}", stage_number(ram), opened(ram))
}

/// The ground of the stage, as one picture: what is behind it repeats and moves at a speed of its own.
struct Art;

impl Facts for Art {
    /// Asked first in every frame.
    fn key(&mut self, c: &Console) -> String {
        if same_code(c.rom) && stage_number(c.ram) >= 0 { area_key(c.ram) } else { String::new() }
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        let stage = stage_number(c.ram);
        (stage >= 0).then(|| {
            let [_, _, width, height] = part(stage);
            [width as usize, height as usize]
        })
    }

    fn in_play(&mut self, c: &Console) -> bool {
        same_code(c.rom) && in_play(c.ram) && shows_stage(c.rom, c.ram, c.vdp)
    }

    /// A door that opened: another picture without a dark screen between them.
    fn layout(&mut self, c: &Console) -> Option<u32> {
        Some((stage_number(c.ram) * 4 + opened(c.ram)) as u32)
    }

    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        let [left, top, ..] = part(stage_number(c.ram));
        ground(c.rom, c.ram, x + left / 8, y + top / 8) as u16
    }
}

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    Show,
}

pub struct Pages {
    look: Option<Look>,
    pub watched: Watched<Reader>,
    land: Builder<Art>,
    view: MapView,
    show: bool,
    /// The stage is on the screen.
    playing: bool,
    fighting: bool,
    pictures: Option<Pictures>,
}

type P<'a> = Page<'a, Act<Ask>>;

pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(bytes) = record(SHOW_KEY) {
        let on = bytes.first() == Some(&1) || serde_json::from_slice::<bool>(&bytes).unwrap_or(false);
        kept.fill(SHOW_KEY, if on { "on" } else { "off" });
    }
}

/// A name on the map, where its mark is and how wide the words are drawn.
struct Label {
    x: f32,
    y: f32,
    text: &'static str,
    width: f32,
    colour: Colour,
}

/// Where the names of the marks go: over the mark, or the nearest free line above or below it, inside the map.
fn labels(marks: Vec<Label>, size: f32, wide: f32, high: f32, you: Option<[f32; 2]>) -> Vec<Label> {
    let mut taken: Vec<[f32; 3]> = you.map(|[x, y]| [x, y, size * 0.8]).into_iter().collect();
    marks
        .into_iter()
        .map(|m| {
            let half = m.width / 2.0 + size * 0.15;
            let x = m.x.min(wide - half).max(half);
            let places = || {
                [-0.95, 0.95, -1.95, 1.95, -2.95, 2.95]
                    .map(|line| m.y + line * size)
                    .into_iter()
                    .filter(|&y| y >= size * 0.6 && y <= high - size * 0.6)
            };
            let free =
                places().find(|&y| taken.iter().all(|t| (t[1] - y).abs() >= size * 0.95 || (t[0] - x).abs() >= t[2] + half));
            let y = free.or_else(|| places().next()).unwrap_or(m.y);
            taken.push([x, y, half]);
            Label { x, y, ..m }
        })
        .collect()
}

fn marks(pen: &mut Pen, to: &At, place: &Place, show: bool, letter: f32, ratio: f32) {
    let [left, top, ..] = part(place.stage);
    let dot = letter * 0.36;
    let mut spots = Vec::new();
    if show {
        let goal = place.goal.iter().map(|spot| (GOAL, spot));
        for (colour, spot) in goal.chain(place.things.iter().map(|spot| (THING, spot))) {
            let [x, y] = to.mark([(spot.x - left) as f32, (spot.y - top) as f32], dot);
            spots.push(Label { x, y, text: spot.name, width: pen.width_of(spot.name, letter), colour });
        }
    }
    for s in &spots {
        pen.circle(s.x, s.y, dot, dot, s.colour);
        pen.circle(s.x, s.y, dot + ratio, 2.0 * ratio, BLACK);
    }
    // The player: a ring, so that nothing under it is lost.
    let you = to.target.map(|at| to.mark(at, letter));
    if let Some([x, y]) = you {
        let radius = letter * 0.75;
        pen.circle(x, y, radius + 3.5 * ratio, 7.0 * ratio, BLACK);
        pen.circle(x, y, radius + 2.0 * ratio, 4.0 * ratio, YOU);
    }
    for l in labels(spots, letter, pen.width, pen.height, you) {
        let (x, y) = (l.x - l.width / 2.0, l.y + letter * 0.36);
        // A dark ground under the word, so that it reads on any part of the stage.
        pen.fill(x - letter * 0.15, l.y - letter * 0.55, l.width + letter * 0.3, letter * 1.1, SHADE);
        pen.text(l.text, x, y, letter, l.colour);
    }
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        Pages {
            look: None,
            watched: Watched::new(Reader),
            land: Builder::new(Art, Pace::default(), run),
            view: MapView::new(ratio),
            show: kept.is_on(SHOW_KEY, false),
            playing: false,
            fighting: false,
            pictures: None,
        }
    }

    /// Read the prompt once, before the first page or tab is drawn.
    pub fn with_rom(mut self, rom: &[u8]) -> Self {
        self.look = crate::look::read(rom);
        self
    }

    /// What the pages are told: the player's place and arms only while the stage is on the screen.
    pub fn told(&self) -> Option<Seen> {
        let seen = self.watched.seen()?;
        let up = self.playing && seen.at.is_some();
        Some(Seen {
            at: seen.at.clone().filter(|_| up),
            show: self.show,
            arms: seen.arms.clone().filter(|_| up),
            feared: seen.feared,
            guardian: up && seen.guardian,
        })
    }

    fn map_page<'a>(&'a self, p: &mut P<'a>, room: Room<'a>) {
        let at = self.watched.seen().and_then(|seen| seen.at.as_ref()).filter(|_| self.playing);
        let here = |key: &str| at.is_some_and(|at| key.split(&[',', '#'][..]).next() == Some(&format!("stage {}", at.stage)));
        let made = self.land.picture().filter(|made| here(&made.key));
        let themed = room.look.is_some();
        let (Some(place), Some(made)) = (at, made) else {
            let words = if at.is_some() { "Drawing the stage…" } else { "Enter a stage." };
            let words = if themed { words.trim_end_matches(['…', '.']) } else { words };
            return p.el("div", &["bsd"], |p| p.say("div", &["wait"], words));
        };
        let (show, letter) = (self.show, LETTER * room.unit);
        p.el("div", &["bsd"], |p| {
            p.grip(&["room"], Act::Do(Ask::Map), move |pen| {
                // The stage is shown whole, a long low one in rows. A pinch or the wheel changes that until the next.
                let [left, top, ..] = part(place.stage);
                let target = Some([(place.x - left) as f32, (place.y - top) as f32]);
                let map = Map {
                    follow: Follow::After(HOLD),
                    fold: Folding::Always,
                    ..Map::new(&made.key, &made.land, target, Open::Fit)
                };
                self.view.draw(pen, room.now, &map, |pen, to| marks(pen, to, place, show, letter, room.ratio));
            });
            p.el("div", &["row"], |p| {
                p.el("div", &["message"], |p| {
                    if show {
                        p.say("div", &["task"], &place.task);
                        if !place.more.is_empty() {
                            // The sprites cover letters and figures but no punctuation.
                            if !themed {
                                p.say("div", &[], &place.more);
                            } else {
                                let detail = place.more.trim_end_matches('.');
                                if let Some((weapon, benefit)) = detail.split_once(": ") {
                                    p.say("div", &[], &format!("{benefit} with {weapon}"));
                                } else {
                                    p.say("div", &[], detail);
                                }
                            }
                        }
                    } else {
                        let arms = self.watched.seen().and_then(|seen| seen.arms.as_ref()).filter(|arms| arms.missile > 0);
                        let sep = if themed { "" } else { ":" };
                        let carried = arms.map_or("No missiles".to_string(), |a| format!("{}{sep} {} left", name_of(a.missile), a.left));
                        p.say("div", &[], &carried);
                    }
                });
                p.button(&[when(show, "on")], Act::Do(Ask::Show), |p| {
                    p.text(if show { "Hide the way" } else { "Show the way" })
                });
            });
        });
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 7.5], look: &[THEMED] };
    const FIRST: &'static str = "map";

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        let known = same_code(c.rom);
        self.playing = known && !is_dark(c.vdp) && self.land.facts.in_play(c);
        if known {
            self.land.after_frame(c);
            if self.pictures.is_none() {
                self.pictures = Some(pictures(c.rom));
            }
        }
        let sampled = self.watched.after_frame(c);
        let fighting = self.playing && fighting_guardian(c.rom, c.ram);
        // The last shot can go between map updates. Keep the usual page switching cadence.
        if !sampled && self.playing && (fighting || self.fighting) {
            if let Some(seen) = self.watched.seen_mut() {
                seen.arms = Some(arms(c.rom, c.ram));
                seen.feared = feared(c.rom, c.ram);
            }
        }
        self.fighting = fighting;
    }

    fn added_now(&self, key: &str) -> mdpages::Now {
        use mdpages::Now;
        // Only a matching cartridge passes same_code and supplies the weapon pictures.
        if self.pictures.is_none() {
            return Now::Absent;
        }
        match key {
            "way" => Now::Chosen(if self.show { "On" } else { "Off" }.into()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map"), Entry::new("weapons", "Weapons")]
    }

    /// With a guardian up there is nowhere to go, but the right weapon counts.
    fn wanted(&self) -> Option<Wanted> {
        let seen = self.told()?;
        let page = if seen.guardian {
            "weapons"
        } else {
            seen.at.as_ref().map(|_| "map")?
        };
        Some(Wanted { page, scene: "" })
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        if id == "map" {
            return self.map_page(p, room);
        }
        let arms = self.watched.seen().and_then(|seen| seen.arms.as_ref().map(|a| (a, seen.feared)));
        let fighting = self.fighting;
        p.el("div", &["bsw"], |p| match (arms.filter(|_| self.playing), &self.pictures) {
            (Some((arms, feared)), Some(art)) => {
                p.drawing(&["room"], move |pen| draw(pen, arms, feared, fighting, art, room.unit, room.look));
            }
            _ => p.say("div", &["wait"], if room.look.is_some() { "Enter a stage" } else { "Enter a stage." }),
        });
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        if ask == Ask::Show {
            self.show = !self.show;
            kept.turn(SHOW_KEY, self.show);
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
