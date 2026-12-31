// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show: the room the hero is in and what of it has been seen, where the story goes on, and the animals.

use crate::animals::{combos, Partners, Tried};
use crate::places::{self, Room, Tables, Thing, Way};
use crate::story::{self, Line};
use mdengine::vdp::Vdp;
use mdpages::explored::{Cells, Explored, Rect};
use shared::pages::PictureShown;
use shared::{Bytes, View};
use widescreen::Machine;

/// The land seen is kept for each hero, by the name's letters; the oldest goes first.
const HEROES: usize = 8;
/// Looks without an area (a door, a scene) before the map goes.
const PATIENCE: u32 = 40;

#[derive(Clone, Debug, PartialEq)]
pub struct MapView {
    pub title: String,
    pub room: Room,
    /// What has been seen of the area, in blocks of 16 pixels.
    pub seen: Option<Cells>,
    /// The hero's place, from the room's own corner, as all the places below.
    pub hero: [i32; 2],
    /// The ways out already seen, and the one the story takes, seen or not.
    pub ways: Vec<Way>,
    /// What lies hidden here: how many, and once asked for where.
    pub hidden: usize,
    pub things: Vec<Thing>,
    /// The story's next place, when it is in this room.
    pub goal: Option<[i32; 2]>,
    /// The two switches as the player left them.
    pub show_things: bool,
    pub show_way: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct NextView {
    /// Whether the player asked for the way.
    pub show: bool,
    pub now: Option<(Line, &'static str)>,
    pub beside: Vec<Line>,
    pub at: usize,
    pub of: usize,
    /// Found and all of them.
    pub apples: (usize, usize),
    pub bags: (usize, usize),
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Views {
    pub partners: Partners,
    pub small_room: bool,
    pub all_pairs: bool,
    pub map: Option<MapView>,
    pub next: Option<NextView>,
}

struct Spot {
    x: i32,
    y: i32,
}
say::fields!(Spot { x, y });
struct Now {
    title: &'static str,
    text: String,
    place: &'static str,
}

impl say::Say for Now {
    fn say(&self, at: &str, out: &mut String) {
        say::named(vec![("title".into(), &self.title as &dyn say::Say), ("text".into(), &self.text), ("where".into(), &self.place)], at, out);
    }
}

impl say::Say for MapView {
    fn say(&self, at: &str, out: &mut String) {
        let r = &self.room;
        let room = format!("{}/{}/{}/{}", r.area, r.x, r.y, r.width);
        let spot = |[x, y]: [i32; 2]| Spot { x, y };
        let (columns, rows, hero, goal) = (r.width >> 4, r.height >> 4, spot(self.hero), self.goal.map(spot));
        let fields: [(&str, &dyn say::Say); 11] = [
            ("title", &self.title), ("room", &room), ("columns", &columns), ("rows", &rows), ("hero", &hero), ("ways", &self.ways),
            ("hidden", &self.hidden), ("things", &self.things), ("goal", &goal), ("show_things", &self.show_things),
            ("show_way", &self.show_way),
        ];
        say::named(fields.into_iter().map(|(name, field)| (name.into(), field)).collect(), at, out);
    }
}

impl say::Say for NextView {
    fn say(&self, at: &str, out: &mut String) {
        let now = self.now.as_ref().map(|(line, place)| Now { title: line.title, text: line.text.clone(), place });
        let of = |(found, all): (usize, usize)| format!("{found} of {all}");
        let (apples, bags) = (of(self.apples), of(self.bags));
        let fields: [(&str, &dyn say::Say); 7] = [
            ("show", &self.show), ("now", &now), ("beside", &self.beside), ("at", &self.at), ("of", &self.of),
            ("apples", &apples), ("bags", &bags),
        ];
        say::named(fields.into_iter().map(|(name, field)| (name.into(), field)).collect(), at, out);
    }
}

impl say::Say for Views {
    fn say(&self, at: &str, out: &mut String) {
        let p = &self.partners;
        let fields: [(&str, &dyn say::Say); 9] = [
            ("current", &p.current), ("choices", &p.choices), ("selected", &p.selected), ("swap", &p.swap),
            ("animals", &p.animals), ("menu", &p.menu), ("all_pairs", &self.all_pairs), ("map", &self.map), ("next", &self.next),
        ];
        say::named(fields.into_iter().map(|(name, field)| (name.into(), field)).collect(), at, out);
    }
}

#[derive(Default)]
pub struct Reader {
    /// From the cartridge, found at the first look.
    tables: Option<Option<Tables>>,
    pub tried: Tried,
    /// The land seen, by the hero's name, the one played last at the end.
    pub heroes: Vec<(String, Explored)>,
    /// What has been seen has grown since it was last kept.
    pub grown: bool,
    /// Asked for on the pages: the untried pairs, the hidden things and the way.
    pub pairs: bool,
    pub things: bool,
    pub way: bool,
    pub picture: PictureShown,
    /// From the video chip: the game's animal menu is open; the screen is black.
    menu: bool,
    dark: bool,
    misses: u32,
    map: Option<MapView>,
    last: Views,
}

impl Reader {
    /// Another moment was loaded.
    pub fn jumped(&mut self) {
        self.tried.forget();
        (self.menu, self.dark, self.map) = (false, false, None);
    }

    /// After every frame: whether the animal menu's frame stands in video memory, and whether the screen is black.
    pub fn watch(&mut self, ram: &[u8], vdp: &Vdp) {
        let at = |address: i32| vdp.vram[..].u16(address);
        self.menu = ram.u16(0xac00) == 0 && at(0x2a80) == 0xc0c2 && at(0x2d00) == 0xc0d3;
        self.dark = vdp.cram.iter().all(|&c| c == 0);
    }

    fn hero(&mut self, ram: &[u8]) -> &mut Explored {
        let letters = (0..8).map(|i| ram.u8(0xfe4a + i)).take_while(|&c| c != 0xff);
        let name: String = letters.map(|c| format!("{c:02x}")).collect();
        let name = if name.is_empty() { "-".into() } else { name };
        if self.heroes.last().is_none_or(|(last, _)| *last != name) {
            let at = self.heroes.iter().position(|(other, _)| *other == name);
            let entry = at.map_or_else(|| (name, Explored::default()), |at| self.heroes.remove(at));
            self.heroes.push(entry);
            let extra = self.heroes.len().saturating_sub(HEROES);
            self.heroes.drain(..extra);
        }
        &mut self.heroes.last_mut().expect("just put there").1
    }

    fn look(&mut self, rom: &[u8], ram: &[u8], room: Room) {
        // A new game under an old hero's name starts its map over.
        let fresh = room.area == 6 && ![0, 1, 6].into_iter().any(|f| places::flag(ram, f));
        let PictureShown { left, top, width, height, .. } = self.picture;
        let seen = self.hero(ram);
        let restarted = fresh && [0, 6].into_iter().any(|map| seen.map(map).is_some());
        if restarted {
            *seen = Explored::default();
        }
        let area = places::canon(room.area);
        let (x, y) = (ram.s16(0xa4f2) - left, ram.s16(0xa4f6) - top);
        let shows = Rect { x0: x >> 4, y0: y >> 4, x1: (x + width - 1) >> 4, y1: (y + height - 1) >> 4 };
        let grown = seen.mark(area, room.columns as usize, room.rows as usize, shows);
        let cells = seen.map(area).cloned();
        self.grown |= grown || restarted;
        let has = |x: i32, y: i32| cells.as_ref().is_some_and(|c| c.has(x, y));

        let tables = self.tables.get_or_insert_with(|| places::tables(rom));
        let step = self.way.then(|| story::story(ram).now).flatten().map(|(step, _)| step);
        let (mut goal, mut go) = (None, None);
        if let (Some(step), Some(tables)) = (&step, tables.as_ref()) {
            if room.area == 0 {
                goal = places::on_world(step.area).map(|(_, x, y)| [x, y]);
            } else {
                let here = places::region_of(room.area);
                // A hero still in the land before it goes to the one way out that leads there first.
                let aim = match step.via {
                    Some((area, x, y)) if here != places::region_of(step.area) && here == places::region_of(area) => (area, x, y),
                    _ => (step.area, step.x, step.y),
                };
                if places::canon(aim.0) == area {
                    let at = [aim.1 + 8 - room.x, aim.2 + 8 - room.y];
                    goal = Some(at).filter(|&[x, y]| x >= 0 && y >= 0 && x < room.width && y < room.height);
                } else {
                    // From today to long ago and back there is no door.
                    let first = places::first_step(rom, tables, ram.u16(0xfe76), aim.0);
                    go = first.filter(|&to| to == 0 || places::long_ago(aim.0) == places::long_ago(room.area));
                }
            }
        }
        let hidden = tables.as_ref().map_or_else(Vec::new, |t| places::things(rom, ram, t, &room));
        let ways = match tables {
            _ if room.area == 0 => places::world_names(ram, has),
            Some(tables) => {
                let mut all = places::ways(rom, ram, tables, &room);
                all.retain_mut(|w| {
                    w.go = go == Some(w.to);
                    w.go || has((room.x + w.x).min(room.columns * 16 - 1) >> 4, (room.y + w.y).min(room.rows * 16 - 1) >> 4)
                });
                all
            }
            None => Vec::new(),
        };
        self.map = Some(MapView {
            title: places::title_of(room.area),
            room,
            seen: cells,
            hero: [ram.s16(0xac12) + 8 - room.x, ram.s16(0xac16) + 8 - room.y],
            ways,
            hidden: hidden.len(),
            things: if self.things { hidden } else { Vec::new() },
            goal,
            show_things: self.things,
            show_way: self.way,
        });
    }

    fn next(&self, ram: &[u8]) -> NextView {
        let story = story::story(ram);
        let [apples, bags] = places::found(ram);
        let now = story.now.filter(|_| self.way).map(|(step, line)| (line, places::on_world(step.area).map_or("", |p| p.0)));
        let beside = if self.way { story.beside } else { Vec::new() };
        NextView { show: self.way, now, beside, at: story.at, of: story.of, apples, bags }
    }
}

impl View for Reader {
    type Seen = Views;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Views {
        // A retained map during a transition must not inherit the new party.
        let room = places::room_now(ram);
        let small_room = !self.dark && !self.menu
            && room.is_some_and(|r| r.area != 0 && r.width == 320 && r.height == 224);
        match room {
            // On a black screen the camera of the next area still stands at its corner, land the hero has not seen:
            // nothing is marked, and the last map stays up.
            Some(room) if !self.dark => {
                self.misses = 0;
                self.look(rom, ram, room);
            }
            Some(_) => {}
            // A door, a scene or the menu: the last map stays up for them.
            None => {
                if !self.menu {
                    self.misses += 1;
                    if self.misses > PATIENCE {
                        self.map = None;
                    }
                }
            }
        }
        let next = self.map.is_some().then(|| self.next(ram));
        let partners = self.tried.look(combos(rom), ram, self.menu, self.pairs);
        self.last = Views { partners, small_room, all_pairs: self.pairs, map: self.map.clone(), next };
        self.last.clone()
    }

    fn after_frame(&mut self, m: &Machine) {
        self.watch(m.ram, m.vdp);
    }
}
