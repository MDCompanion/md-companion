// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Phantasy Star III: Map, Party, Family and Worlds, and for a while a table of what the choice on the
//! console's screen changes. `read` reads what they show from memory, `draw` draws them.

pub mod draw;
mod look;
pub mod read;
mod tables;

use crate::japanese::is_japanese;
use crate::land;
use crate::ram::GENERATION;
use crate::wideview::LAYOUT;
use look::Looks;
use mdpages::artmap::{Builder, Pace};
use mdpages::beside::Helper;
use mdpages::compare::Scales;
use mdpages::explored::Cells;
use mdpages::ui::{Gesture, Land, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wanted};
use read::compare::Compare;
use read::{Asked, Reader, Views};
use shared::blockmap;
use shared::pages::{Follows, PictureShown};
use shared::seenland::{self, SaveSlots, SeenLand};
use shared::serde_json::{self, Value};
use shared::starpages::{cards, map, Scene};
use shared::Bytes;
use std::sync::Arc;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map(map::Ask),
    /// What the Family page shows more.
    Brings,
    Endings,
    /// A world on the Worlds page, its chests or its tunnels, and what is shown more.
    World(usize),
    Chests(bool),
    Gates,
    Insides,
    /// The table of a level gained was seen.
    Seen,
}

/// Frames between two looks at the memory.
const EVERY: u64 = 4;
/// Frames between two texts of what was explored, which is much to write.
const WRITES: u64 = 180;

/// Names in `Kept`.
const EXPLORED: &str = "explored";
const BRINGS: &str = "marriage-brings";
const ENDINGS: &str = "marriage-endings";
const GATES: &str = "tunnel-keys";
const INSIDES: &str = "chest-insides";

/// Two slots, each with a copy behind both. The pieces are the game's own table of what a save holds, at $14A4A.
const SLOTS: SaveSlots = SaveSlots {
    count: 2,
    bytes: 0x800,
    pieces: &[
        [0xd01e, 0x1c, 2],
        [0xd02a, 0x1e, 2],
        [0xd026, 0x20, 2],
        [0xd11f, 0x22, 1],
        [0xc000, 0x300, 0x300],
        [0xd380, 0x600, 0x40],
        [0xde80, 0x640, 0xa0],
        [0xdf20, 0x6e0, 0xa0],
        [0xd280, 0x780, 0x80],
        [0xd04a, 0x23, 6],
        [0xd200, 0x280, 0x80],
        [0xd050, 0x29, 0x14],
        [0xbf00, 0x180, 0x100],
        [0xc0ad, 0x3d, 1],
        [0xc0a7, 0x14, 8],
        [0xd11c, 0x3e, 1],
        [0xbca0, 0x120, 0x60],
    ],
    // Byte 1 is set while a save is under way; then come fourteen that are always the same.
    finished: |slot| slot[1] == 0 && slot[2..16] == *b"PHANTASY STAR3",
    // A few bytes move on in the frame in which a save or a load ends.
    near: 64,
    rewritten: |at| (0xc004..0xc008).contains(&at) || (0xc080..0xc300).contains(&at) && (4..12).contains(&(at & 0x7f)),
    chosen: |_| None,
    numbered: false,
};

pub struct Pages {
    art: Builder<blockmap::Land<land::Land>>,
    looks: Looks,
    reader: Reader,
    seen: SeenLand,
    views: Option<Views>,
    hero: Option<&'static str>,
    asked: Asked,
    frame: u64,
    written: u64,
    map: map::MapPage,
    /// The world last seen, the one picked since, and whether its chests are listed.
    here: i32,
    world: usize,
    chests: bool,
    /// Something the pages show has changed since the last call of `changed`.
    changed: bool,
    /// The look, and the map in the game's own tiles, at the last call of `changed`.
    worn: Option<Look>,
    laid: Option<Arc<Land>>,
}

/// Takes over what earlier versions kept: the choices on the map and on the pages, and what was explored.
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
    if let Some(asked) = read("story.json") {
        // The old ending switch doesn't say whose story the player asked to see.
        for (old, name) in [("brings", BRINGS), ("gates", GATES), ("insides", INSIDES)] {
            if asked[old] == true {
                kept.fill(name, "on");
            }
        }
    }
    if let Some(explored) = read("explored.json") {
        kept.fill(EXPLORED, &explored.to_string());
    }
    if let Some(seen) = read("view-cartridge.json") {
        seenland::earlier(&seen, kept);
    }
}

impl Pages {
    /// `ratio` is that of the screen; `run` is a different number each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        let mut reader = Reader::default();
        reader.ground.read(kept.get(EXPLORED).unwrap_or(""));
        let mut pages = Pages {
            art: Builder::new(blockmap::Land::default(), Pace { rows: 64, ..Pace::default() }, run),
            looks: Looks::default(),
            reader,
            seen: SeenLand::new(&LAYOUT, &SLOTS, kept),
            views: None,
            hero: None,
            asked: Asked::default(),
            frame: 0,
            written: 0,
            map: map::MapPage::new(kept, ratio),
            here: -2,
            world: 0,
            chests: false,
            changed: true,
            worn: None,
            laid: None,
        };
        pages.settings(kept);
        pages
    }

    pub(crate) fn with_rom(mut self, rom: &[u8]) -> Self {
        self.looks.start(rom, is_japanese(rom));
        self
    }

    fn settings(&mut self, kept: &Kept) {
        self.map.settings(kept);
        let on = |name: &str| kept.is_on(name, false);
        // Asking what follows one marriage mustn't reveal a different hero's ending.
        let endings = self.hero.is_some_and(|hero| kept.get(ENDINGS) == Some(hero));
        self.asked = Asked { brings: on(BRINGS), endings, gates: on(GATES), insides: on(INSIDES) };
    }

    fn forget_party(&mut self) {
        self.views = None;
        self.hero = None;
        self.here = -2;
        self.reader.reset();
        self.art.reset();
        self.changed = true;
    }

    pub fn views(&self) -> Option<&Views> {
        self.views.as_ref()
    }

    fn compare<'a>(&'a self, p: &mut Page<'a, Act<Ask>>, v: &Compare, room: Room<'a>) {
        let table = v.table.table();
        let back = room.look.map_or([0x14, 0x18, 0x21, 255], |l| l.back);
        let [body, head] = Pages::STYLE.letters;
        let scales = Scales::of(room.unit, body, head);
        let drawing = move |p: &mut Page<'a, Act<Ask>>| p.drawing(&[], move |pen| mdpages::compare::draw(&table, scales, pen, back, None, 0.8));
        // A tap puts the table of a level away; a choice stays as long as the game asks for it.
        if v.kind == "level" {
            p.press("div", &["ps3-compare"], Act::Do(Ask::Seen), drawing);
        } else {
            p.el("div", &["ps3-compare"], drawing);
        }
    }
}

impl Follows for Pages {}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style {
        sheets: &[cards::STYLE, map::STYLE, draw::STYLE, draw::fight::STYLE, draw::family::STYLE, draw::worlds::STYLE],
        letters: [5.2, 6.4],
        look: &[draw::LOOK, draw::worlds::LOOK, cards::LOOK, map::LOOK],
    };

    const HIDES_UNSEEN: bool = true;

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        let hero = tables::HEROES.get(c.ram.u16(GENERATION) as usize).copied();
        if self.views.is_some() && (c.frame != self.frame + 1 || self.hero != hero) {
            self.forget_party();
        }
        if self.views.is_none() {
            self.written = self.written.min(c.frame);
        }
        self.hero = hero;
        self.frame = c.frame;
        self.seen.after_frame(c, kept);
        self.art.after_frame(c);
        self.looks.after_frame(c, is_japanese(c.rom));
        if self.views.is_some() && c.frame % EVERY != EVERY - 1 {
            return;
        }
        self.settings(kept);
        self.reader.picture = PictureShown::of(kept);
        let worn = self.looks.worn().filter(|_| kept.is_on("theme", true));
        if self.reader.worn.as_ref() != worn {
            self.reader.worn = worn.cloned();
        }
        let views = self.reader.look(c.rom, c.ram, c.frame, self.art.picture(), [self.map.is_simple, self.map.hidden], self.asked);
        if self.reader.ground.changed && c.frame >= self.written + WRITES {
            (self.reader.ground.changed, self.written) = (false, c.frame);
            kept.set(EXPLORED, &self.reader.ground.write());
        }
        self.map.lay_out(&views.area);
        if let Some(worlds) = views.worlds.as_ref().filter(|w| w.here != self.here) {
            (self.here, self.world) = (worlds.here, worlds.here.max(0) as usize);
        }
        self.changed |= self.views.as_ref() != Some(&views);
        self.views = Some(views);
    }

    fn look(&self) -> Option<&Look> {
        self.looks.worn()
    }

    fn added_now(&self, key: &str) -> Now {
        let chosen = |on: bool| Now::Chosen(if on { "On" } else { "Off" }.into());
        let [cart, foes, chests] = self.reader.tables();
        match key {
            "panel-family" | "panel-worlds" | "panel-compare" | "brings" | "endings" | "gates" | "insides" | "wedding" | "full-bag" | "level" | "forward"
                if !cart =>
            {
                Now::Absent
            }
            "blows" | "technique-list" | "run" if !foes => Now::Absent,
            "insides" if !chests => Now::Absent,
            "brings" => chosen(self.asked.brings),
            "endings" => chosen(self.asked.endings),
            "gates" => chosen(self.asked.gates),
            "insides" => chosen(self.asked.insides),
            "map-style" => Now::Chosen(if self.map.is_simple { "Simple" } else { "Game art" }.into()),
            "map-unexplored" => Now::Chosen(if self.map.hidden { "Hidden" } else { "Shown" }.into()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        let views = self.views.as_ref();
        let place = views.filter(|v| v.area.on).map(|v| if v.area.field { "Open field".into() } else { format!("Map {}", v.area.map) });
        let mut all = vec![Entry::new("map", "Map").label(place), Entry::new("party", "Party"), Entry::new("family", "Family"), Entry::new("worlds", "Worlds")];
        if let Some(compare) = views.and_then(|v| v.compare.as_ref()) {
            let title = match compare.kind {
                "equip" => "Equip",
                "found" => "Found",
                "technique" => "Techniques",
                "level" => "Level",
                "idle" => &compare.table.title,
                _ => "Shop",
            };
            all.push(Entry::new("compare", title));
        }
        all
    }

    fn wanted(&self) -> Option<Wanted> {
        let v = self.views.as_ref()?;
        // The question whom to marry brings the family forward.
        let asked = v.family.as_ref().and_then(|f| f.choice.as_ref()).is_some_and(|c| c.asked);
        let page = match v.scene {
            _ if v.compare.is_some() => "compare",
            _ if asked => "family",
            Scene::Battle => "party",
            Scene::Walking => "map",
            Scene::Other => return Some(Wanted::STAY),
        };
        Some(Wanted { page, scene: "" })
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut Page<'a, Act<Ask>>) {
        let Some(v) = &self.views else { return };
        let units = room.units();
        match id {
            "party" => {
                if let Some(fight) = v.fight.as_ref().filter(|_| units >= draw::ROOMY) {
                    return draw::fight::fight(p, fight, units);
                }
                match &v.enemies {
                    Some(enemies) => cards::battle(p, &v.party, enemies, units < 60.0),
                    None => cards::party(p, &v.party, units < 60.0),
                }
            }
            "family" => draw::family::family(p, v.family.as_ref(), self.reader.tables()[0], v.asked, units),
            "worlds" => {
                let worlds = v.worlds.as_ref().ok_or(self.reader.tables()[0]);
                draw::worlds::worlds(p, worlds, v.asked, self.world, self.chests, units, room.unit);
            }
            "compare" => v.compare.iter().for_each(|compare| self.compare(p, compare, room)),
            _ => {
                let (area, art, picture) = (&v.area, Some(&v.art), self.art.picture());
                self.map.page(p, map::Shown { room, area, art, picture, loading: v.loading, goal: v.goal, own: Vec::new(), means: Ask::Map });
            }
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        if !matches!(ask, Ask::Map(_)) {
            self.map.close_menu();
        }
        let asked = self.asked;
        match ask {
            Ask::Map(ask) => self.map.ask(ask, kept),
            // The figures and the story of the two marriages take the same room: one at a time.
            Ask::Brings => {
                kept.turn(BRINGS, !asked.brings);
                kept.turn(ENDINGS, false);
            }
            Ask::Endings => {
                let hero = self.hero?;
                kept.set(ENDINGS, if asked.endings { "off" } else { hero });
                kept.turn(BRINGS, false);
            }
            Ask::Gates => kept.turn(GATES, !asked.gates),
            Ask::Insides => kept.turn(INSIDES, !asked.insides),
            Ask::World(world) => self.world = world,
            Ask::Chests(on) => self.chests = on,
            Ask::Seen => {
                self.reader.levels.dismiss();
                if let Some(views) = &mut self.views {
                    views.compare = None;
                }
            }
        }
        self.settings(kept);
        if let Some(views) = &mut self.views {
            views.asked = self.asked;
        }
        self.changed = true;
        None
    }

    fn helper(&self) -> Option<Helper> {
        self.views.as_ref()?.compare.as_ref()?.helper()
    }

    fn changed(&mut self) -> bool {
        // The game's look was read for the first time, or another window is up.
        if self.worn.as_ref() != self.looks.worn() {
            self.worn = self.looks.worn().cloned();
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
        if matches!(ask, Ask::Map(_)) {
            self.map.moved(gesture, now);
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
        self.forget_party();
    }

    fn moving(&self, now: f64) -> bool {
        self.map.moving(now)
    }
}
