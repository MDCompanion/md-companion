// SPDX-License-Identifier: GPL-3.0-only
//! What the pages read, every few frames.

use crate::area::{AreaReader, AreaView, Spot};
use crate::status::*;
use crate::story::{Search, StoryView, WayView};
use crate::wideview::ROOM;
use crate::world::{area_of, World};
use mdpages::say::{named, Say};
use shared::{Bytes, View};
use std::rc::Rc;

/// What the player has opened with a tap. All of it waits for the first one.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Guide {
    /// The way to the next goal and what to do there.
    pub how: bool,
    /// The answer of a puzzle.
    pub answer: bool,
    /// Chests, keys, switches and locks on the map of the place.
    pub marks: bool,
    /// Where gear lies.
    pub gear: bool,
    /// Where Life Stocks lie.
    pub life: bool,
}
mdpages::say::fields!(Guide { how, answer, marks, gear, life });

/// The next step of the story, and the way there once it is found.
#[derive(Clone)]
pub struct Story {
    pub now: Rc<StoryView>,
    pub way: Option<WayView>,
    /// A word on the key the way leads to.
    pub key: Option<&'static str>,
}

impl Say for Story {
    fn say(&self, at: &str, out: &mut String) {
        let StoryView { aim, how, help, done, total } = &*self.now;
        let none = WayView::default();
        let WayView { way, whole, path } = self.way.as_ref().unwrap_or(&none);
        let fields: [(&str, &dyn Say); 9] = [
            ("aim", aim), ("how", how), ("help", help), ("done", done), ("total", total), ("way", way), ("whole", whole),
            ("path", path), ("key", &self.key),
        ];
        named(fields.into_iter().map(|(name, field)| (name.into(), field)).collect(), at, out);
    }
}

/// Everything beside the room itself is only there for a cartridge whose tables are known.
#[derive(Clone, Default)]
pub struct LandViews {
    pub room: Option<RoomView>,
    pub guide: Option<Guide>,
    pub eke: Option<Eke>,
    pub foes: Option<Vec<FoeRow>>,
    pub gear: Option<GearView>,
    pub life: Option<StocksView>,
    /// The place Nigel is in, by name, and the way to the nearest Life Stock in it.
    pub place: Option<&'static str>,
    pub life_way: Option<WayView>,
    pub area: Option<Rc<AreaView>>,
    pub story: Option<Story>,
    pub shop: Option<Shop>,
}

impl Say for LandViews {
    fn say(&self, at: &str, out: &mut String) {
        let LandViews { room, guide, eke, foes, gear, life, place, life_way, area, story, shop } = self;
        let area = area.as_deref();
        let fields: [(&str, &dyn Say); 11] = [
            ("room", room), ("guide", guide), ("eke", eke), ("foes", foes), ("gear", gear), ("life", life), ("place", place),
            ("life_way", life_way), ("area", &area), ("story", story), ("shop", shop),
        ];
        named(fields.into_iter().map(|(name, field)| (name.into(), field)).collect(), at, out);
    }
}

/// The game's flags, the bag and the chests opened, on which every way depends, and with them the rooms seen.
const DEEDS: std::ops::Range<usize> = 0x1000..0x10c0;
const DEEDS_AND_ROOMS: std::ops::Range<usize> = 0x1000..0x1124;
/// Rooms that a search goes through in one look.
const ROOMS_A_LOOK: u32 = 100;

/// A search for a way; its answer stays until what it was asked for changes.
#[derive(Default)]
struct Finder {
    asked: Option<(i32, Vec<u8>)>,
    /// The search, and work RAM as it was when it began.
    search: Option<(Search, Vec<u8>)>,
    found: Option<(WayView, Option<&'static str>)>,
}

impl Finder {
    fn ask(&mut self, w: &World, ram: &[u8], room: i32, begin: impl FnOnce() -> Search) -> Option<(WayView, Option<&'static str>)> {
        if self.asked.as_ref().is_none_or(|(r, deeds)| *r != room || deeds[..] != ram[DEEDS]) {
            *self = Finder { asked: Some((room, ram[DEEDS].to_vec())), search: Some((begin(), ram.to_vec())), found: None };
        }
        if let Some((search, ram)) = &mut self.search {
            if let Some(found) = search.run(w, ram, &mut ROOMS_A_LOOK.clone()) {
                (self.found, self.search) = (Some(found), None);
            }
        }
        self.found.clone()
    }
}

/// What the area's map was drawn from: the room, the cell, the deeds, and what is marked on it.
#[derive(PartialEq)]
struct Known {
    room: i32,
    at: [i32; 2],
    deeds: Vec<u8>,
    guide: Guide,
    path: Vec<crate::area::Hop>,
}

struct Atlas {
    world: World,
    stocks: Vec<Stock>,
    areas: AreaReader,
    area: Option<(Known, Option<Rc<AreaView>>)>,
    story: Option<(i32, Vec<u8>, Rc<StoryView>)>,
    way: Finder,
    life: Finder,
    /// The room, and where Nigel came into it.
    entry: (i32, [i32; 2]),
}

impl Atlas {
    fn new(world: World) -> Atlas {
        Atlas {
            stocks: stocks(&world),
            world,
            areas: AreaReader::default(),
            area: None,
            story: None,
            way: Finder::default(),
            life: Finder::default(),
            entry: (-1, [0, 0]),
        }
    }

    fn read(&mut self, ram: &[u8], mut room: RoomView, guide: Guide) -> LandViews {
        let w = &self.world;
        let (number, at) = (room.room, [room.x, room.y]);
        if self.entry.0 != number {
            self.entry = (number, at);
        }
        let entry = self.entry.1;
        let place = area_of(w.base(number));
        let left = self.stocks.iter().filter(|s| s.price.is_none() && area_of(s.room) == place && !s.found(ram));
        let left: Vec<(i32, Spot)> = left.map(|s| (s.room, Spot { x: s.x, y: s.y })).collect();
        let found = guide.how.then(|| self.way.ask(w, ram, number, || Search::story(w, ram, number, entry))).flatten();
        let (way, key) = found.map_or((None, None), |(way, key)| (Some(way), key));
        let rooms = || left.iter().map(|s| s.0).collect::<Vec<_>>();
        let seek = guide.life && !left.is_empty();
        let life_way = seek.then(|| self.life.ask(w, ram, number, || Search::to(w, number, entry, &rooms()))).flatten().map(|f| f.0);
        // The door that leads on, ringed in the room's own plan, where nothing better is known of the room.
        if let Some((way, next)) = way.as_ref().and_then(|way| Some((way, way.path.first()?))).filter(|_| room.guide.is_none()) {
            // A route can use an approximate cell for a missing ladder. Don't infer a surface there.
            room.guide = Some(WayOn { target: diamond(next.to), hint: way.way.clone().unwrap_or_default(), item: None, height: None });
        }
        let path = way.as_ref().map(|way| way.path.clone()).unwrap_or_default();
        let known = Known { room: number, at, deeds: ram[DEEDS_AND_ROOMS].to_vec(), guide, path };
        if self.area.as_ref().is_none_or(|(was, _)| *was != known) {
            let life = if guide.life { &left[..] } else { &[] };
            let area = self.areas.read(w, ram, number, at, guide.marks, life, &known.path).map(Rc::new);
            self.area = Some((known, area));
        }
        let deeds = &ram[DEEDS_AND_ROOMS];
        if self.story.as_ref().is_none_or(|(was, then, _)| *was != number || then != deeds) {
            self.story = Some((number, deeds.to_vec(), Rc::new(StoryView::read(w, ram, number))));
        }
        LandViews {
            room: Some(room),
            guide: Some(guide),
            eke: None,
            gear: None,
            life: None,
            foes: Some(foes(ram)),
            place,
            life_way,
            area: self.area.as_ref().and_then(|a| a.1.clone()),
            story: self.story.as_ref().map(|s| Story { now: s.2.clone(), way, key }),
            shop: shop(w, ram),
        }
    }
}

#[derive(Default)]
pub struct Reader {
    pub guide: Guide,
    /// Some(None) for a cartridge whose tables are at no known place.
    atlas: Option<Option<Atlas>>,
    last: Rc<LandViews>,
}

impl Reader {
    pub fn new(guide: Guide) -> Reader {
        Reader { guide, ..Reader::default() }
    }

    /// Whether the tables in use are the US ones. None before the first look, and where they are at no known place.
    pub fn us_tables(&self) -> Option<bool> {
        self.atlas.as_ref()?.as_ref().map(|a| !a.world.p.french)
    }
}

impl View for Reader {
    type Seen = Rc<LandViews>;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Rc<LandViews> {
        let atlas = self.atlas.get_or_insert_with(|| World::read(rom).map(Atlas::new));
        let room = RoomView::read(ram, atlas.as_ref().is_some_and(|a| !a.world.p.french));
        let guide = Some(self.guide);
        let views = match atlas {
            None => LandViews { room, ..LandViews::default() },
            // At the title nothing is known. In a scene or a menu the last room stays, but the bag is read on.
            Some(_) if room.is_none() && ram.u16(ROOM) == 0 => LandViews { guide, ..LandViews::default() },
            Some(atlas) => {
                let bag = room.is_some() || self.last.gear.is_some();
                let mut views = match room {
                    Some(room) => atlas.read(ram, room, self.guide),
                    None => LandViews { room: None, guide, foes: Some(Vec::new()), shop: None, ..LandViews::clone(&self.last) },
                };
                if bag {
                    views.eke = Some(Eke::read(ram));
                    views.gear = Some(GearView::read(&atlas.world, ram));
                    views.life = Some(StocksView::read(&atlas.stocks, ram));
                }
                views
            }
        };
        self.last = Rc::new(views);
        self.last.clone()
    }
}
