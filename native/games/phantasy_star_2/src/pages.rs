// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Phantasy Star II: Map, Party and Guide, and for a while the technique or the thing for sale under
//! the game's cursor. `read` reads what they show from memory, `draw` draws them.

pub mod draw;
pub mod read;
mod tables;

use crate::land;
use crate::wideview::LAYOUT;
use draw::trail::{Step, Trail};
use mdpages::artmap::{Builder, Pace};
use mdpages::explored::Cells;
use mdpages::gamestyle::{StyleFacts, StyleWatch};
use mdpages::ui::{Gesture, Land, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wanted};
use read::{Chosen, Hint, Reader, Views};
use shared::blockmap;
use shared::pages::{Follows, PictureShown};
use shared::seenland::{self, SaveSlots, SeenLand};
use shared::serde_json::{self, Value};
use shared::starpages::{cards, look, map, Scene};
use shared::Bytes;
use std::sync::Arc;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map(map::Ask),
    Trail(Step),
    /// In a dungeon: the whole floor, or the near map.
    Whole(bool),
    /// The help on the whole floor.
    Ways,
    /// A floor; none for the party's.
    Show(Option<i32>),
    /// The chest to go to.
    Chest(Option<i32>),
    Hint(Hint),
}

/// Frames between two looks at the memory.
const EVERY: u64 = 4;

/// Names in `Kept`.
const EXPLORED: &str = "explored";
const WHOLE: &str = "whole-floor";
const WAYS: &str = "ways";
const GUIDE: &str = "guide";
const GUIDANCE: &str = "guidance";

const FACTS: StyleFacts = StyleFacts {
    text: 1,
    back: 11,
    frame: Some([0x5b8, 0x5b9, 0x5ba, 0x5bb, 0x526, 0x5bc, 0x5bd, 0x5be, 0x5bf]),
    ..StyleFacts::new(0x500, 0xa0, |code| {
        Some(match code {
            0x27..=0x40 => (code as u8 + 26) as char,
            0x41..=0x5a => (code as u8 + 32) as char,
            0x5b => ',',
            0x5c => '.',
            0x5d => ';',
            0x5e => '"',
            0x5f => '?',
            0x60 => '!',
            0x61 => '\'',
            0x64 => '/',
            0x96 => '-',
            0x97..=0xa0 => (b'0' + (code - 0x97) as u8) as char,
            _ => return None,
        })
    })
};

/// The window sheet loaded at $73c0. Each repeated byte has a mask of its positions
/// in the tile, most significant bit first. The uncovered positions follow literally.
fn window(rom: &[u8]) -> Option<Look> {
    let mut packed = rom.get(0x29eb8..0x2ac66)?.iter().copied();
    let mut tiles = vec![0; 0xc0 * 32];
    for tile in tiles.chunks_exact_mut(32) {
        let count = packed.next()?;
        if count > 32 {
            return None;
        }
        let mut filled = 0u32;
        for _ in 0..count {
            let value = packed.next()?;
            let mask = u32::from_be_bytes([packed.next()?, packed.next()?, packed.next()?, packed.next()?]);
            filled |= mask;
            for (i, byte) in tile.iter_mut().enumerate() {
                if mask & (0x8000_0000 >> i) != 0 {
                    *byte = value;
                }
            }
        }
        for (i, byte) in tile.iter_mut().enumerate() {
            if filled & (0x8000_0000 >> i) == 0 {
                *byte = packed.next()?;
            }
        }
    }
    // Include the eight frame pieces beyond the last digit, using the field palette.
    let facts = StyleFacts { last_code: 0xbf, frame_line: Some(0), ..FACTS };
    let palette = tiles.len();
    tiles.extend_from_slice(rom.get(0x11c64..0x11c84)?);
    mdpages::gamestyle::from_rom(&facts, &tiles, 0, palette)
}

/// Four slots, each with a copy behind all four.
const SLOTS: SaveSlots = SaveSlots {
    count: 4,
    bytes: 0x400,
    pieces: &[[0xc000, 0, 0x200], [0xc700, 0x200, 0x100], [0xc600, 0x300, 0x100]],
    // In use, and the sum of the bytes before it.
    finished: |slot| slot[0x39c] != 0 && slot.u16(0x39e) == slot[..0x39e].iter().fold(0, |sum, &b| sum + i32::from(b)) & 0xffff,
    near: 0,
    rewritten: |_| false,
    chosen: |ram| Some(ram.u16(0xdebc) as usize),
    // Where the leader stands is not in a slot.
    numbered: true,
};

/// Which of the cartridge's tables are where the pages expect them.
#[derive(Clone, Copy, Default)]
struct Known {
    floors: bool,
    fight: bool,
    shop: bool,
    technique: bool,
}

pub struct Pages {
    known: Known,
    art: Builder<blockmap::Land<land::Land>>,
    look: StyleWatch,
    reader: Reader,
    seen: SeenLand,
    chosen: Chosen,
    views: Option<Views>,
    frame: u64,
    map: map::MapPage,
    trail: Trail,
    /// The whole floor's picture, with the digits it was made from.
    floor: Option<(String, Arc<Land>)>,
    /// Something the pages show has changed since the last call of `changed`.
    changed: bool,
    /// The look, and the map in the game's own tiles, at the last call of `changed`.
    worn: Option<Look>,
    laid: Option<Arc<Land>>,
}

/// Takes over what earlier versions kept: the choices on the map and the whole floor, and the floors seen.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    let mut read = |name: &str| serde_json::from_slice::<Value>(&record(name)?).ok();
    if let Some(chosen) = read("settings.json") {
        if chosen["mapStyle"] == "simple" {
            kept.fill(map::MAP_STYLE, "simple");
        }
        if chosen["unexplored"] == "hidden" {
            kept.fill(map::HIDDEN, "on");
        }
    }
    if let Some(chosen) = read("plan.json") {
        if chosen["whole"] == false {
            kept.fill(WHOLE, "off");
        }
        if chosen["ways"] == true {
            kept.fill(WAYS, "on");
        }
        if let Some(hint) = chosen["guide"].as_str().and_then(Hint::named) {
            kept.fill(GUIDE, hint.name());
        }
    }
    if let Some(floors) = read("explored.json") {
        kept.fill(EXPLORED, &floors.to_string());
    }
    if let Some(seen) = read("view-cartridge.json") {
        seenland::earlier(&seen, kept);
    }
}

impl Pages {
    pub(crate) fn with_rom(mut self, rom: &[u8]) -> Self {
        self.known = Known {
            floors: read::atlas::reads(rom),
            fight: read::battle::reads(rom),
            shop: read::shop::reads(rom),
            technique: read::arts::reads(rom),
        };
        if let Some(first) = window(rom) {
            self.look.start_with(first);
        }
        self
    }

    /// `ratio` is that of the screen; `run` is a different number each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        let mut reader = Reader::default();
        reader.book.read(kept.get(EXPLORED).unwrap_or(""));
        let chosen = Chosen { goal: false, guide: None, whole: true, ways: false, show: None, chest: None, simple: false, hidden: false };
        let mut pages = Pages {
            known: Known::default(),
            art: Builder::new(blockmap::Land::default(), Pace { rows: 64, ..Pace::default() }, run),
            look: StyleWatch::default(),
            reader,
            seen: SeenLand::new(&LAYOUT, &SLOTS, kept),
            chosen,
            views: None,
            frame: 0,
            map: map::MapPage::new(kept, ratio).with_overview(4.0),
            trail: Trail::new(ratio),
            floor: None,
            changed: true,
            worn: None,
            laid: None,
        };
        pages.settings(kept);
        pages
    }

    fn settings(&mut self, kept: &Kept) {
        self.map.settings(kept);
        self.chosen = Chosen {
            goal: kept.get(GUIDANCE) == Some("next"),
            guide: kept.get(GUIDE).and_then(Hint::named),
            whole: kept.is_on(WHOLE, true),
            ways: kept.is_on(WAYS, false),
            simple: self.map.is_simple,
            hidden: self.map.hidden,
            ..self.chosen
        };
    }

    pub fn views(&self) -> Option<&Views> {
        self.views.as_ref()
    }

    /// The page of what is under the game's cursor, with its title.
    fn brief(views: &Views) -> Option<(&'static str, &'static str)> {
        let shop = views.shop.is_some() || views.tools.is_some() || views.clone.is_some();
        if views.technique.is_some() { Some(("technique", "Technique")) } else { shop.then_some(("shop", "Shop")) }
    }

    fn map_page<'a>(&'a self, views: &'a Views, room: Room<'a>, p: &mut Page<'a, Act<Ask>>) {
        if let Some((plan, (_, land))) = views.plan.as_ref().zip(self.floor.as_ref()) {
            return draw::plan::plan(p, plan, land, views.goal.as_deref(), room);
        }
        if let Some(journey) = views.journey.as_ref().filter(|_| self.trail.open) {
            return self.trail.page(p, journey, room);
        }
        let mut own = Vec::new();
        if views.journey.is_some() {
            own.push(("Trail", Ask::Trail(Step::Open(true))));
        }
        if views.near.is_some() {
            own.push(("Floor", Ask::Whole(true)));
        }
        let picture = self.art.picture();
        let loading = views.loading == Some(true);
        self.map.page(p, map::Shown { room, area: &views.area, art: views.art.as_ref(), picture, loading, goal: views.goal.as_deref(), own, means: Ask::Map });
    }
}

impl Follows for Pages {}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style {
        sheets: &[
            look::STYLE,
            cards::STYLE,
            map::STYLE,
            draw::STYLE,
            draw::fight::STYLE,
            draw::art::STYLE,
            draw::shop::STYLE,
            draw::guide::STYLE,
            draw::plan::STYLE,
            draw::trail::STYLE,
        ],
        letters: [5.2, 6.4],
        look: &[draw::LOOK, cards::LOOK, map::LOOK],
    };

    const HIDES_UNSEEN: bool = true;

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        if c.frame != self.frame + 1 {
            // Another moment was loaded, or frames were skipped.
            self.art.reset();
            self.reader.reset();
        }
        self.frame = c.frame;
        self.seen.after_frame(c, kept);
        self.art.after_frame(c);
        self.look.after_frame(&FACTS, c);
        if c.frame % EVERY != EVERY - 1 {
            return;
        }
        self.settings(kept);
        self.reader.picture = PictureShown::of(kept);
        let views = self.reader.look(c.rom, c.ram, c.frame, &mut self.chosen, self.art.picture());
        if std::mem::take(&mut self.reader.book.changed) {
            kept.set(EXPLORED, &self.reader.book.write());
        }
        self.map.lay_out(&views.area);
        self.trail.follow(views.journey.as_ref());
        if let Some(plan) = views.plan.as_ref().filter(|plan| self.floor.as_ref().is_none_or(|f| f.0 != plan.cells)) {
            self.floor = draw::plan::picture(plan).map(|land| (plan.cells.clone(), land));
        }
        self.changed |= self.views.as_ref() != Some(&views);
        self.views = Some(views);
    }

    fn look(&self) -> Option<&Look> {
        self.look.look()
    }

    fn added_now(&self, key: &str) -> Now {
        let chosen = |value: &str| Now::Chosen(value.into());
        let switch = |on: bool| chosen(if on { "On" } else { "Off" });
        let Chosen { whole, ways, guide, simple, hidden, .. } = self.chosen;
        match key {
            "ways" | "floor-view" | "treasure" if !self.known.floors => Now::Absent,
            "blows" | "sure" | "foes" if !self.known.fight => Now::Absent,
            "panel-shop" if !self.known.shop => Now::Absent,
            "panel-technique" if !self.known.technique => Now::Absent,
            "ways" => switch(ways),
            "floor-view" => chosen(if whole { "Whole floor" } else { "Near" }),
            // The treasure list is not drawn without the floors' tables.
            "guide-hint" => chosen(guide.filter(|&h| h != Hint::Treasure || self.known.floors).map_or("None", |h| Hint::ALL[h as usize].2)),
            "trail" => switch(self.trail.open),
            "map-track" => switch(self.map.track),
            "map-style" => chosen(if simple { "Simple" } else { "Game art" }),
            "map-unexplored" => chosen(if hidden { "Hidden" } else { "Shown" }),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        let place = self.views.as_ref().filter(|v| v.area.on).map(|v| v.area_title.clone());
        let mut all = vec![Entry::new("map", "Map").label(place), Entry::new("party", "Party"), Entry::new("guide", "Guide")];
        if let Some((id, title)) = self.views.as_ref().and_then(Pages::brief) {
            all.push(Entry::new(id, title));
        }
        all
    }

    fn wanted(&self) -> Option<Wanted> {
        let views = self.views.as_ref()?;
        let page = match (Pages::brief(views), views.scene) {
            (Some((id, _)), _) => id,
            (None, Scene::Battle) => "party",
            (None, Scene::Walking) => "map",
            (None, Scene::Other) => return Some(Wanted::STAY),
        };
        Some(Wanted { page, scene: "" })
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut Page<'a, Act<Ask>>) {
        let Some(v) = &self.views else { return };
        let (units, narrow) = (room.units(), room.units() < 110.0);
        match id {
            "party" => match (&v.fight, &v.enemies) {
                (Some(fight), _) => draw::fight::fight(p, fight, units),
                (None, Some(enemies)) => cards::battle(p, &v.party, enemies, units < 60.0),
                (None, None) => cards::party(p, &v.party, units < 60.0),
            },
            "guide" => draw::guide::guide(p, v.guide.as_ref().unwrap_or(&read::Guide::default()), narrow),
            "technique" => v.technique.iter().for_each(|art| draw::art::art(p, art)),
            "shop" => match (&v.tools, &v.clone, &v.shop) {
                (Some(tool), ..) => draw::shop::tool(p, tool, narrow),
                (_, Some(clones), _) => draw::shop::clones(p, clones, narrow),
                (.., Some(shop)) => draw::shop::shop(p, shop, narrow),
                _ => {}
            },
            _ => self.map_page(v, room, p),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        if !matches!(ask, Ask::Map(_)) {
            self.map.close_menu();
        }
        match ask {
            Ask::Map(ask) => self.map.ask(ask, kept),
            Ask::Trail(step) => self.trail.ask(step),
            Ask::Whole(on) => kept.turn(WHOLE, on),
            Ask::Ways => kept.turn(WAYS, !self.chosen.ways),
            Ask::Show(map) => self.chosen.show = map,
            Ask::Chest(id) => self.chosen.chest = id,
            Ask::Hint(hint) => kept.set(GUIDE, if self.chosen.guide == Some(hint) { "" } else { hint.name() }),
        }
        self.settings(kept);
        self.changed = true;
        None
    }

    fn changed(&mut self) -> bool {
        // The game's look was read for the first time, or its colours changed.
        if self.worn.as_ref() != self.look.look() {
            self.worn = self.look.look().cloned();
            self.changed = true;
        }
        let land = self.art.picture().map(|p| &p.land);
        if land.map(Arc::as_ptr) != self.laid.as_ref().map(Arc::as_ptr) {
            self.laid = land.cloned();
            self.changed = true;
        }
        std::mem::take(&mut self.changed)
    }

    fn moved(&mut self, ask: Ask, gesture: Gesture, now: f64) {
        match ask {
            Ask::Map(_) => self.map.moved(gesture, now),
            Ask::Trail(_) => self.trail.moved(gesture, now),
            _ => {}
        }
    }

    fn save_written(&mut self) {
        self.seen.save_written();
    }

    fn seen(&self) -> Option<&Cells> {
        self.seen.seen()
    }

    fn state(&mut self) -> String {
        self.seen.state()
    }

    fn set_state(&mut self, state: &str, frame: u64) {
        self.seen.set_state(state, frame);
        self.reader.reset();
        self.art.reset();
        self.changed = true;
    }

    fn moving(&self, now: f64) -> bool {
        self.map.moving(now) || self.trail.moving(now)
    }
}
