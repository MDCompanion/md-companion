// SPDX-License-Identifier: GPL-3.0-only
//! What the pages read, every few frames.

use crate::compare::{self, CastWatch, Compared, Facts, GainWatch, MagicView};
use crate::dungeon::Dungeon;
use crate::floormap::{visited, FloorMapView, Floors, Spot};
use crate::jump::{room_map, JumpView};
use crate::names::{Names, LANGUAGE};
use crate::status::*;
use crate::story::{room_help, StoryView};
use mdpages::say::{named, Say};
use shared::{Bytes, View};
use std::rc::Rc;

/// What the player has opened with a tap.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Guide {
    /// How to reach the next goal.
    pub how: bool,
    /// A puzzle's answer.
    pub answer: bool,
    /// Chests, switches and shut doors on the map.
    pub marks: bool,
    /// The mixes of elements not tried yet.
    pub spells: bool,
}
mdpages::say::fields!(Guide { how, answer, marks, spells });

/// None in all but `on` before play.
#[derive(Clone, Default)]
pub struct Views {
    pub on: bool,
    pub guide: Option<Guide>,
    pub story: Option<StoryView>,
    pub magic: Option<MagicView>,
    /// The heights of the room.
    pub map: Option<Vec<i32>>,
    pub floor_map: Option<FloorMapView>,
    pub goal: Option<&'static str>,
    pub jump: Option<JumpView>,
    pub status: Option<StatusView>,
    /// What the choice now open changes.
    pub compare: Option<Compared>,
}

impl Say for Views {
    fn say(&self, at: &str, out: &mut String) {
        let Views { on, guide, story, magic, map, floor_map, goal, jump, status, compare } = self;
        let fields: [(&str, &dyn Say); 10] = [
            ("on", on), ("guide", guide), ("story", story), ("magic", magic), ("map", map), ("floor_map", floor_map), ("goal", goal),
            ("jump", jump), ("status", status), ("compare", compare),
        ];
        named(fields.into_iter().map(|(name, field)| (name.into(), field)).collect(), at, out);
    }
}

/// Only for the opening: seen in the throne room and the shop, and done on the dungeon's side.
fn opening_goal(ram: &[u8]) -> &'static str {
    let opening = ram.u8(ROOM) == 0 && ram.u8(STORY) == 2;
    if opening { "Find the graveyard. Push the gravestone south to reveal the stairs." } else { "" }
}

/// What the cartridge says. A part is missing for a cartridge that does not keep it where it is looked for.
struct Known {
    dungeon: Option<Dungeon>,
    floors: Option<Floors>,
    facts: Option<Facts>,
    /// In the language that this record in the cartridge stands for.
    names: Names,
    language: u32,
}

/// All that the story hangs on: the room, the language, how far the story is, the things carried, the rooms seen and the
/// events.
fn story_key(ram: &[u8]) -> Vec<u8> {
    let parts = [ROOM..ROOM + 2, LANGUAGE..LANGUAGE + 4, STORY..STORY + 1, 0xf100..0xf140, 0xf180..0xf1c0, 0xf200..0xf220];
    parts.into_iter().flat_map(|part| ram[part.start as usize..part.end as usize].iter().copied()).collect()
}

/// A look at the game comes at most this many frames after the last, unless another moment was loaded.
const LOOKS_APART: u64 = 60;

#[derive(Default)]
pub struct Reader {
    pub guide: Guide,
    /// The mixes cast so far, a bit each.
    pub tried: i32,
    pub gains: GainWatch,
    casts: CastWatch,
    known: Option<Known>,
    story: Option<(Vec<u8>, Option<StoryView>)>,
    frame: u64,
    last: Option<Rc<Views>>,
}

impl Reader {
    pub fn new(guide: Guide, tried: i32) -> Reader {
        Reader { guide, tried, ..Reader::default() }
    }

    fn story(&mut self, rom: &[u8], ram: &[u8]) -> Option<StoryView> {
        let Known { dungeon, names, .. } = self.known.as_ref()?;
        let dungeon = dungeon.as_ref()?;
        let key = story_key(ram);
        if self.story.as_ref().is_none_or(|(was, _)| *was != key) {
            self.story = Some((key, StoryView::read(dungeon, ram, names)));
        }
        // A puzzle's answer changes while it runs.
        let story = self.story.as_ref()?.1.clone()?;
        Some(StoryView { help: room_help(dungeon, rom, ram, story.room, names), ..story })
    }

    /// The map with what the taps add: marks in the rooms seen, and the way to the goal.
    fn floor_map(&self, ram: &[u8], story: Option<&StoryView>) -> Option<FloorMapView> {
        let Known { dungeon, floors, .. } = self.known.as_ref()?;
        let floors = floors.as_ref()?;
        let room = ram.u16(ROOM);
        let mut map = floors.map(ram, room, ram.u16(HERO_X), ram.u16(HERO_Y))?;
        let Some(dungeon) = dungeon else { return Some(map) };
        if self.guide.marks {
            let rooms = dungeon.rooms(room >> 8).filter(|&r| visited(ram, r));
            let marks = rooms.flat_map(|r| dungeon.marks(ram, r).into_iter().map(move |mark| (r, mark)));
            let spot = |(r, (kind, at))| floors.place(r, at).map(|[x, y]| Spot { kind, x, y });
            map.things = Some(marks.filter_map(spot).collect());
        }
        if let (true, Some(story), Some(here)) = (self.guide.how, story, &map.here) {
            let doors = story.path.iter().filter_map(|stop| floors.place(stop.room, [stop.x, stop.y]));
            let start = (story.path.len() > 1).then_some([here.x, here.y]);
            map.path = Some(start.into_iter().chain(doors).collect());
        }
        Some(map)
    }
}

impl View for Reader {
    type Seen = Rc<Views>;

    fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> Rc<Views> {
        if frame <= self.frame || frame > self.frame + LOOKS_APART {
            (self.gains, self.casts) = Default::default();
        }
        self.frame = frame;
        if !in_play(ram) {
            // The last page stays through the short fade at a door, but not at the title.
            if let Some(last) = self.last.as_mut().filter(|_| ram.u16(GAME_STATE) != BOOT && ram.u8(MOST_LIFE) > 0) {
                // A button tapped meanwhile keeps its new words.
                Rc::make_mut(last).guide = Some(self.guide);
                return last.clone();
            }
            self.last = None;
            (self.gains, self.casts) = Default::default();
            return Rc::default();
        }
        let known = self.known.get_or_insert_with(|| Known {
            dungeon: Dungeon::read(rom),
            floors: Floors::read(rom),
            facts: Facts::read(rom),
            names: Names::plain(rom),
            language: 0,
        });
        if ram.u32(LANGUAGE) != known.language {
            known.language = ram.u32(LANGUAGE);
            known.names = Names::shown(rom, ram).unwrap_or_else(|| Names::plain(rom));
        }
        let Known { facts, names, .. } = known;
        // Looked at whatever else shows, so that the gear before a gain is always known.
        let gain = facts.as_ref().and_then(|facts| self.gains.look(frame, ram, facts, names));
        let compare = facts.as_ref().and_then(|facts| compare::read(ram, facts, names)).or(gain);
        if let Some(cast) = self.casts.look(ram) {
            self.tried |= 1 << cast;
        }
        let magic = facts.as_ref().map(|facts| MagicView::read(ram, facts, names, self.tried));
        let status = StatusView::read(ram, names);
        let story = self.story(rom, ram);
        let floor_map = self.floor_map(ram, story.as_ref());
        let views = Views {
            on: true,
            guide: Some(self.guide),
            story,
            magic,
            map: Some(room_map(ram)),
            floor_map,
            goal: Some(opening_goal(ram)),
            jump: Some(JumpView::read(ram)),
            status: Some(status),
            compare,
        };
        let views = Rc::new(views);
        self.last = Some(views.clone());
        views
    }
}
