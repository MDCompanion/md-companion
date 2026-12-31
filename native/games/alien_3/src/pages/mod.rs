// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Alien 3: the level's map with what is still to be found, and the figures.

mod look;
mod style;

use crate::level::{Kind, Level, Sightings, Status, ENERGY_FULL, KINDS, WEAPONS};
use crate::status::{Ground, Reader, Seen};
use crate::wideview::{matches, playing};
use look::LookWatch;
use mdpages::artmap::{brightness, Builder, Facts, Pace, Picture};
use mdpages::explored::Explored;
use mdpages::map::{Follow, Map, MapView, Open};
use mdpages::ui::{when, Colour, Gesture, Land, Look, Page, Unseen};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style};
use shared::marks::{self, mark, Shape};
use shared::pages::PictureShown;
use shared::serde_json::{self, Value};
use shared::watched::Watched;
use shared::Bytes;
use std::sync::Arc;
use widescreen::Machine;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// Hides or shows the ground not seen yet.
    Unexplored,
    /// Turns one kind of mark on or off.
    Kind(Kind),
    /// Opens or shuts the Key.
    Key,
}

/// Names in `Kept`: whether the unexplored is shown, the kinds turned off, and the ground seen.
const SHOWN: &str = "unexplored-shown";
const OFF: &str = "off";
const SEEN: &str = "seen";

/// Frames between two records of the ground seen.
const RECORD: u64 = 60;
/// Seconds until the map goes back to Ripley.
const HOLD: f64 = 4.0;
/// A page under this many units wide puts the Key under the map.
const NARROW: f32 = 100.0;
/// And one under this many shows the figures in one column.
const ONE_COLUMN: f32 = 124.0;

const RIPLEY: Colour = [0xff, 0xdf, 0x76, 255];
const EDGE: Colour = [0x18, 0x13, 0x0b, 255];

type P<'a> = Page<'a, Act<Ask>>;

fn kinds_off(words: &str) -> Vec<Kind> {
    KINDS.into_iter().filter(|k| words.split_whitespace().any(|w| w == k.id())).collect()
}

fn words_of(off: &[Kind]) -> String {
    off.iter().map(|k| k.id()).collect::<Vec<_>>().join(" ")
}

pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    let Some(saved) = record("rescue-map.json").and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok()) else { return };
    kept.fill(SHOWN, if saved["hidden"] == false { "on" } else { "off" });
    if let Some(off) = saved["off"].as_array() {
        kept.fill(OFF, &off.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(" "));
    }
    if let Some(seen) = saved["seen"].as_str() {
        kept.fill(SEEN, seen);
    }
}

/// The cartridge's blocks of a level, 16 by 16 of them, each of four cells.
#[derive(Default)]
struct Atlas {
    front: i32,
}

impl Facts for Atlas {
    fn key(&mut self, c: &Console) -> String {
        c.ram.u16(0x812).to_string()
    }

    fn size(&mut self, _c: &Console) -> Option<[usize; 2]> {
        Some([256, 256])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        let level = Level::read(c.rom, c.ram).filter(|l| playing(&machine(c), l));
        self.front = level.map_or(0, |l| l.front);
        level.is_some()
    }

    /// Entry seven pulses in levels 13 to 16 even while standing still.
    fn colours(&self, c: &Console) -> u32 {
        brightness(&c.vdp.cram[..7])
    }

    fn prepare(&mut self, c: &Console) -> bool {
        Level::read(c.rom, c.ram).is_some_and(|l| matches(&machine(c), &l, 0))
    }

    /// One entry for both layers.
    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        c.rom.u16(self.front + ((y >> 1) * 16 + (x >> 1)) * 8 + (y & 1) * 4 + (x & 1) * 2) as u16
    }
}

fn machine<'a>(c: &Console<'a>) -> Machine<'a> {
    Machine { rom: c.rom, ram: c.ram, vdp: c.vdp }
}

/// The level drawn from its blocks, made anew only when they change.
struct Drawn {
    key: String,
    blocks: Vec<u8>,
    land: Arc<Land>,
    seen: Option<Vec<bool>>,
    unseen: Option<Arc<Unseen>>,
}

/// A level in the tiles of its atlas, which has 32 cells in a row.
fn lay(atlas: &Land, ground: &Ground) -> Option<Land> {
    let cell = |n: usize, block: u8| {
        let (x, y, block) = (n % ground.columns, n / ground.columns, block as usize);
        (((block >> 4) * 2 + (y & 1)) * 32 + (block & 15) * 2 + (x & 1)) as u16
    };
    let grid = ground.blocks.iter().enumerate().map(|(n, &block)| cell(n, block)).collect();
    let dot = |n: usize| atlas.pixel(n / 64 % 32 * 8 + n % 8, n / 64 / 32 * 8 + n % 64 / 8);
    Land::new(ground.columns, grid, (0..1024 * 64).map(dot).collect())
}

pub struct Pages {
    pub watched: Watched<Reader>,
    sightings: Sightings,
    look: LookWatch,
    atlas: Builder<Atlas>,
    drawn: Option<Drawn>,
    view: MapView,
    /// The Key is open.
    key: bool,
}

/// Each kind of mark: its name in the Key and how the map draws it.
fn about(kind: Kind) -> (&'static str, marks::Look) {
    let look = |shape, [r, g, b]: [u8; 3], size| marks::Look { shape, colour: [r, g, b, 255], size };
    match kind {
        Kind::Prisoner => ("Prisoners", look(Shape::Square, [0x57, 0xcc, 0x99], 1.2)),
        Kind::Exit => ("Exit", look(Shape::Diamond, [0xff, 0x5a, 0x4d], 1.4)),
        Kind::Rifle => ("Rifle ammo", look(Shape::Circle, [0xff, 0xd5, 0x81], 1.0)),
        Kind::Flame => ("Flame fuel", look(Shape::Circle, [0xff, 0x9f, 0x1a], 1.0)),
        Kind::Launcher => ("Grenade rounds", look(Shape::Circle, [0xc7, 0x7d, 0xff], 1.0)),
        Kind::Grenades => ("Hand grenades", look(Shape::Circle, [0x6f, 0xb7, 0xff], 1.0)),
        Kind::Aid => ("First aid", look(Shape::Cross, [255; 3], 1.1)),
        Kind::Battery => ("Tracker battery", look(Shape::Triangle, [0x7c, 0xf0, 0xff], 1.0)),
    }
}

/// The largest of the sizes above, which fills a swatch of the Key.
const LARGEST: f32 = 1.4;

fn status(p: &mut P, seen: &Seen, room: &Room) {
    let two = when(room.width >= ONE_COLUMN * room.unit, "two");
    p.el("div", &["a3 status", two], |p| {
        let Some(s) = &seen.status else { return p.say("h3", &[], "Start a game.") };
        p.say("h3", &[], &format!("Level {}", s.level));
        let Status { left, lives, energy, .. } = *s;
        let mut row = |name: &str, value: &str, class: &str| {
            p.el("div", &["row", class], |p| {
                p.say("span", &[], name);
                p.say("b", &[], value);
            });
        };
        row("Prisoners left", &left.to_string(), "");
        row("Time left", &s.time, "");
        if seen.exit {
            row("Exit", if left != 0 { "Shut" } else { "Open" }, "");
        }
        row("Lives", &lives.to_string(), "");
        let percent = (200 * energy + ENERGY_FULL) / (2 * ENERGY_FULL);
        row("Energy", &format!("{percent}%"), when(energy * 4 < ENERGY_FULL, "low"));
        for (n, (name, ammo)) in (0..).zip(WEAPONS.iter().zip(s.ammo)) {
            row(name, &ammo.to_string(), when(n == s.weapon, "held"));
        }
    });
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        let reader = Reader {
            hidden: !kept.is_on(SHOWN, false),
            off: kinds_off(kept.get(OFF).unwrap_or_default()),
            explored: Explored::read(kept.get(SEEN).unwrap_or_default()),
            ..Reader::default()
        };
        Pages {
            watched: Watched::new(reader),
            sightings: Sightings::default(),
            look: LookWatch::default(),
            atlas: Builder::new(Atlas::default(), Pace { rows: 32, ..Pace::default() }, run),
            drawn: None,
            view: MapView::new(ratio),
            key: true,
        }
    }

    /// The game's look from its cartridge, so that already the first words wear it.
    pub fn with_rom(mut self, rom: &[u8]) -> Pages {
        self.look.start_with(rom);
        self
    }

    /// Makes the map anew where the blocks or the ground seen have changed.
    fn draw(&mut self) {
        let Some(seen) = self.watched.seen() else { return };
        let (Some(status), Some(Picture { key, land })) = (&seen.status, self.atlas.picture()) else { return };
        let ground = &seen.cells;
        if key.split('#').next() != Some(&status.level.to_string()) || ground.blocks.is_empty() {
            return;
        }
        let kept = self.drawn.take().filter(|d| d.key == *key && d.blocks == ground.blocks);
        let same = kept.is_some();
        let drawn = kept.or_else(|| {
            let land = Arc::new(lay(land, ground)?);
            Some(Drawn { key: key.clone(), blocks: ground.blocks.clone(), land, seen: None, unseen: None })
        });
        let Some(mut drawn) = drawn else { return };
        if !same || drawn.seen != ground.seen {
            drawn.seen.clone_from(&ground.seen);
            let mask = ground.seen.as_ref().and_then(|seen| Unseen::new(ground.columns, seen.iter().copied()));
            drawn.unseen = mask.map(Arc::new);
        }
        self.drawn = Some(drawn);
    }

    fn map<'a>(&'a self, p: &mut P<'a>, seen: &'a Seen, room: Room<'a>) {
        let Some(s) = &seen.status else { return p.say("div", &["a3"], "Start a game.") };
        p.el("div", &["a3"], |p| {
            p.el("div", &["head"], |p| {
                p.say("span", &["level"], &format!("Level {}", s.level));
                p.el("div", &["tools"], |p| {
                    p.button(&[when(self.key, "on")], Act::Do(Ask::Key), |p| p.text("Key"));
                    let state = if seen.hidden { "Hidden" } else { "Shown" };
                    p.button(&[], Act::Do(Ask::Unexplored), |p| p.text(&format!("Unexplored: {state}")));
                });
            });
            let level = s.level.to_string();
            let drawn = self.drawn.as_ref().filter(|d| d.key.split('#').next() == Some(&level));
            if drawn.is_some() && (s.left > 0 || seen.exit) {
                // The game counts every prisoner. The Key counts only those on uncovered ground,
                // even when the player has switched their squares off.
                p.el("div", &["rescue"], |p| {
                    p.say("span", &[], "Prisoners");
                    p.say("span", &[], &format!("{} left", s.left));
                    if seen.off.contains(&Kind::Prisoner) {
                        p.say("span", &[], "Marks off");
                    } else {
                        let marked = seen.counts.0[Kind::Prisoner as usize];
                        p.say("span", &[], &format!("{marked} marked"));
                    }
                });
            }
            let under = when(self.key && room.width < NARROW * room.unit, "under");
            p.el("div", &["body", under], |p| {
                match drawn {
                    Some(drawn) => self.board(p, seen, s, drawn, room),
                    None => p.say("div", &["map"], "Drawing the map\u{2026}"),
                }
                if self.key {
                    key(p, seen);
                }
            });
        });
    }

    fn board<'a>(&'a self, p: &mut P<'a>, seen: &'a Seen, s: &'a Status, drawn: &'a Drawn, room: Room<'a>) {
        p.grip(&["map"], Act::Do(Ask::Map), move |pen| {
            let ripley = [s.x as f32, s.y as f32];
            let whole = Map::new(&drawn.key, &drawn.land, Some(ripley), Open::Fit);
            let map = Map { follow: Follow::After(HOLD), unseen: drawn.unseen.as_ref(), ..whole };
            self.view.draw(pen, room.now, &map, |pen, at| {
                for m in &seen.marks {
                    let look = about(m.kind).1;
                    let across = (look.size * 1.6 * room.unit).round().max(6.0);
                    mark(pen, look, at.to([m.x as f32, m.y as f32]).map(f32::round), across, false);
                }
                // Showing unexplored ground can add squares, but never grants a sighting.
                let reader = &self.watched.view;
                let arrows = !reader.off.contains(&Kind::Prisoner) && reader.hidden == seen.hidden;
                for m in seen.marks.iter().filter(|m| arrows && self.sightings.knows(m)) {
                    let look = about(m.kind).1;
                    let across = (look.size * 1.6 * room.unit).round().max(6.0);
                    let edge = (across / 7.0).round().max(1.0);
                    let place = at.to([m.x as f32, m.y as f32]);
                    let Some(([x, y], [dx, dy])) = beyond([pen.width, pen.height], place, across, edge) else { continue };
                    let half = across / 2.0;
                    let [bx, by] = [x - dx * across, y - dy * across];
                    let corners = [[x, y], [bx - dy * half, by + dx * half], [bx + dy * half, by - dx * half]];
                    pen.polygon(&corners, look.colour);
                    for (i, &from) in corners.iter().enumerate() {
                        pen.line(from, corners[(i + 1) % corners.len()], edge, EDGE);
                    }
                }
                let [x, y] = at.to(at.target.unwrap_or(ripley));
                pen.circle(x, y, 7.0 * room.ratio, 0.0, EDGE);
                pen.circle(x, y, 5.0 * room.ratio, 0.0, RIPLEY);
            });
        });
    }
}

/// For a mark `across` pixels wide that lies wholly outside the page: where the tip of its arrow goes and which way it
/// points, on the line from the page's middle to the mark. The whole arrow and its edge stay on the page.
fn beyond([w, h]: [f32; 2], [x, y]: [f32; 2], across: f32, edge: f32) -> Option<([f32; 2], [f32; 2])> {
    let half = across / 2.0;
    if x + half >= 0.0 && x - half <= w && y + half >= 0.0 && y - half <= h {
        return None;
    }
    let [cx, cy] = [w / 2.0, h / 2.0];
    let [dx, dy] = [x - cx, y - cy];
    // How much of the way to the mark there is room for, across or down.
    let reach = |way: f32, room: f32| if way == 0.0 { f32::INFINITY } else { (room - half - edge).max(0.0) / way.abs() };
    let part = reach(dx, cx).min(reach(dy, cy));
    let far = dx.hypot(dy);
    let [ux, uy] = [dx / far, dy / far];
    // The arrow's middle is held that far in, and its tip lies half its length further on.
    Some(([cx + dx * part + ux * half, cy + dy * part + uy * half], [ux, uy]))
}

/// Counts on uncovered ground. A tap turns the marks off or on without changing these counts.
fn key(p: &mut P, seen: &Seen) {
    p.el("div", &["key"], |p| {
        for (kind, left) in KINDS.into_iter().zip(seen.counts.0).filter(|k| k.1 > 0) {
            p.button(&[when(seen.off.contains(&kind), "off")], Act::Do(Ask::Kind(kind)), |p| {
                let (name, look) = about(kind);
                p.drawing(&["swatch"], move |pen| {
                    let across = ((pen.width - 2.0) * look.size / LARGEST).round();
                    mark(pen, look, [pen.width / 2.0, pen.height / 2.0], across, false);
                });
                p.say("span", &["name"], name);
                p.say("span", &[], &left.to_string());
            });
        }
    });
}

impl shared::pages::Follows for Pages {}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[style::STYLE], letters: [5.2, 6.4], look: &[style::LOOK] };

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.look.after_frame(c);
        self.atlas.after_frame(c);
        if let Some(level) = self.watched.view.observe(&machine(c)) {
            self.sightings.update(&level, c.ram, c.frame);
        } else {
            self.sightings = Sightings::default();
        }
        self.watched.view.picture = PictureShown::of(kept);
        if self.watched.after_frame(c) {
            self.draw();
        }
        let reader = &mut self.watched.view;
        if c.frame % RECORD == 0 && std::mem::take(&mut reader.new) {
            kept.set(SEEN, &reader.explored.write());
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.look()
    }

    fn added_now(&self, key: &str) -> Now {
        let reader = &self.watched.view;
        let chosen = |value: &str| Now::Chosen(value.into());
        match key {
            "unexplored" => chosen(if reader.hidden { "Hidden" } else { "Shown" }),
            "key" => chosen(if self.key { "Open" } else { "Shut" }),
            "marks" if reader.off.is_empty() => chosen("All shown"),
            "marks" => Now::Chosen(format!("{} hidden", reader.off.len())),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        [("map", "Map"), ("status", "Status")].map(|(id, title)| Entry::new(id, title)).into()
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(seen) = self.watched.seen() else { return };
        match id {
            "status" => status(p, seen, &room),
            _ => self.map(p, seen, room),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        let reader = &mut self.watched.view;
        match ask {
            Ask::Map => {}
            Ask::Key => self.key = !self.key,
            Ask::Unexplored => {
                reader.hidden = !reader.hidden;
                kept.turn(SHOWN, !reader.hidden);
            }
            Ask::Kind(kind) => {
                if !reader.off.contains(&kind) {
                    reader.off.push(kind);
                } else {
                    reader.off.retain(|&k| k != kind);
                }
                kept.set(OFF, &words_of(&reader.off));
            }
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.atlas.reset();
        self.sightings = Sightings::default();
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_level_is_laid_from_the_cells_of_its_atlas() {
        // Each cell of the atlas has its own number as its colour.
        let atlas = Land::from_picture(256, 256, |x, y| [(x / 8) as u8, (y / 8) as u8, 0, 255]).unwrap();
        let ground = Ground { columns: 4, rows: 2, blocks: vec![0x21, 0x21, 3, 3, 0x21, 0x21, 3, 3], seen: None };
        let land = lay(&atlas, &ground).unwrap();
        assert_eq!([land.pixel(0, 0), land.pixel(8, 8), land.pixel(31, 0)], [[2, 4, 0, 255], [3, 5, 0, 255], [7, 0, 0, 255]]);
    }

    #[test]
    fn only_a_mark_off_the_page_has_an_arrow() {
        assert_eq!(beyond([100.0, 80.0], [50.0, 40.0], 10.0, 1.0), None);
        assert_eq!(beyond([100.0, 80.0], [-4.0, 40.0], 10.0, 1.0), None);
        assert_eq!(beyond([100.0, 80.0], [250.0, 40.0], 10.0, 1.0), Some(([99.0, 40.0], [1.0, 0.0])));
        assert_eq!(beyond([100.0, 80.0], [50.0, -60.0], 10.0, 1.0), Some(([50.0, 1.0], [0.0, -1.0])));
    }

    #[test]
    fn what_an_earlier_version_kept_is_taken_over() {
        let mut kept = Kept::default();
        let record = br#"{"hidden":false,"off":["aid","nothing"],"seen":"1"}"#;
        earlier(&mut |name| (name == "rescue-map.json").then(|| record.to_vec()), &mut kept);
        assert!(kept.is_on(SHOWN, false));
        assert_eq!(kinds_off(kept.get(OFF).unwrap()), [Kind::Aid]);
    }
}
