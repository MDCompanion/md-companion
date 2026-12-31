// SPDX-License-Identifier: GPL-3.0-only
//! What the pages read, every few frames.

use crate::atlas::{room_id, AreaView, Atlas};
use crate::builds::{Build, Confirm};
use crate::ear;
use crate::guide::{all_gems, ArmsView, FoesView, Gem, GemsView, Guide, WayView};
use crate::inventory::InventoryView;
use crate::status::*;
use crate::story::next_step;
use mdpages::say::{named, Say};
use shared::{Bytes, View};
use std::collections::HashSet;
use std::rc::Rc;

/// Out of play only the rooms visited are known. Status and room need no known cartridge, the others do.
#[derive(Clone, Default)]
pub struct Views {
    pub on: bool,
    pub status: Option<StatusView>,
    pub room: Option<RoomView>,
    /// The rooms seen in this game, in the order they were first seen.
    pub visited: Rc<Vec<i32>>,
    pub inventory: Option<InventoryView>,
    pub guide: Option<Guide>,
    pub area: Option<AreaView>,
    pub way: Option<WayView>,
    pub foes: Option<FoesView>,
    pub arms: Option<ArmsView>,
    pub gems: Option<GemsView>,
}

impl Say for Views {
    fn say(&self, at: &str, out: &mut String) {
        let Views { on, status, room, visited, inventory, guide, area, way, foes, arms, gems } = self;
        let fields: [(&str, &dyn Say); 11] = [
            ("on", on), ("status", status), ("room", room), ("visited", visited), ("inventory", inventory), ("guide", guide),
            ("area", area), ("way", way), ("foes", foes), ("arms", arms), ("gems", gems),
        ];
        named(fields.into_iter().map(|(name, field)| (name.into(), field)).collect(), at, out);
    }
}

/// What the cartridge says.
struct Known {
    names: Names,
    /// Which button chooses in the menus; none for a cartridge that is not known.
    confirm: Option<Confirm>,
    /// Rows of cells on the console's screen.
    rows: i32,
    atlas: Option<Atlas>,
    gems: Vec<Gem>,
    /// The US copy.
    us: bool,
}

impl Known {
    fn read(rom: &[u8]) -> Known {
        let build = Build::of(rom);
        let names = Names::read(rom, build);
        let atlas = build.and_then(|_| Atlas::read(rom));
        Known {
            confirm: build.filter(|_| !names.is_empty()).map(|build| build.confirm),
            names,
            rows: build.map_or(28, |build| build.lines / 8),
            gems: atlas.as_ref().map_or(Vec::new(), all_gems),
            us: build.is_some_and(|build| build.version == "US"),
            atlas,
        }
    }
}

/// A look at the game comes at most this many frames after the last, unless another moment was loaded.
const LOOKS_APART: u64 = 60;

#[derive(Default)]
pub struct Reader {
    pub guide: Guide,
    pub visited: Rc<Vec<i32>>,
    /// The player opened something: the pages are read anew even while the menu hides Ali.
    pub tapped: bool,
    known: Option<Known>,
    last: Option<Rc<Views>>,
    frame: u64,
}

impl Reader {
    pub fn new(guide: Guide, visited: Vec<i32>) -> Reader {
        Reader { guide, visited: Rc::new(visited), ..Reader::default() }
    }

    /// Whether the cartridge's menus are known. False before the first look at the game.
    pub fn knows_menus(&self) -> bool {
        self.known.as_ref().is_some_and(|known| known.confirm.is_some())
    }

    /// The same for its rooms and tables, without which there is no area, foes, weapons or gems.
    pub fn knows_rooms(&self) -> bool {
        self.known.as_ref().is_some_and(|known| known.atlas.is_some())
    }

    /// The map, the way, the foes, weapons and gems. `ali` is the place in the room.
    fn guided(&mut self, rom: &[u8], ram: &[u8], ali: Option<Spot>, views: &mut Views) {
        self.tapped = false;
        let guide = self.guide;
        views.guide = Some(guide);
        let Some(Known { names, atlas: Some(atlas), gems, us, .. }) = &mut self.known else { return };
        let here = room_id(ram.u16(ROOM));
        let step = next_step(ram);
        let ways = (guide.way || guide.gems).then(|| atlas.ways(ram, here));
        let way = ways.as_ref().filter(|_| guide.way).and_then(|ways| atlas.way(ram, ways, step.room?));
        let visited: HashSet<i32> = self.visited.iter().map(|&room| room_id(room)).collect();
        views.area = atlas.area(rom, ram, here, ali, &visited, guide.signs, way.as_ref());
        views.way = guide.way.then(|| WayView::read(atlas, ram, names, here, step, way.as_ref()));
        views.foes = Some(FoesView::read(ram, names, here));
        views.arms = Some(ArmsView::read(ram, names));
        views.gems = Some(GemsView::read(atlas, gems, ram, names, here, ways.as_ref().filter(|_| guide.gems), *us));
    }

    /// The pause menu, and the change from one room to the next, clear Ali's record for a moment: the last pages stay.
    fn stay(&mut self, rom: &[u8], ram: &[u8], last: Rc<Views>) -> Rc<Views> {
        let mut views = last;
        let menu_was_open = views.inventory.as_ref().is_some_and(|inventory| inventory.menu.is_some());
        if let (true, Some(Known { names, confirm: Some(confirm), .. })) = (menu_was_open, &self.known) {
            Rc::make_mut(&mut views).inventory = Some(InventoryView::read(ram, names, None, *confirm));
        }
        if self.tapped {
            let ali = views.room.as_ref().map(|room| room.ali);
            self.guided(rom, ram, ali, Rc::make_mut(&mut views));
        }
        views
    }
}

impl View for Reader {
    type Seen = Rc<Views>;

    fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> Rc<Views> {
        if frame <= self.frame || frame > self.frame + LOOKS_APART {
            self.last = None;
        }
        self.frame = frame;
        let known = self.known.get_or_insert_with(|| Known::read(rom));
        let playing = in_play(ram);
        let menu = ear::menu().filter(|_| !playing && known.confirm.is_some());
        if !playing && !(menu.is_some() && ram.u16(HP_MAX) > 0 && ram.u16(ROOM) != 0) {
            let here = |views: &Rc<Views>| views.room.as_ref().is_some_and(|room| room.room == ram.u16(ROOM));
            let last = self.last.take().filter(here);
            self.last = last.map(|last| self.stay(rom, ram, last));
            return self.last.clone().unwrap_or_else(|| Rc::new(Views { visited: self.visited.clone(), ..Views::default() }));
        }
        let room = RoomView::read(ram, known.rows);
        let Known { names, confirm, .. } = known;
        let mut views = Views {
            on: true,
            status: Some(StatusView::read(rom, ram, names, next_step(ram).goal)),
            inventory: confirm.map(|confirm| InventoryView::read(ram, names, menu, confirm)),
            ..Views::default()
        };
        if let Some(new) = room.as_ref().map(|room| room.room).filter(|room| !self.visited.contains(room)) {
            Rc::make_mut(&mut self.visited).push(new);
        }
        // In the pause menu Ali's record is empty: the place stays.
        let before = self.last.as_ref().and_then(|last| last.room.as_ref());
        let ali = if playing { room.as_ref() } else { before }.map(|room| room.ali);
        (views.room, views.visited) = (room, self.visited.clone());
        self.guided(rom, ram, ali, &mut views);
        self.last = Some(Rc::new(views));
        self.last.clone().unwrap_or_default()
    }
}
