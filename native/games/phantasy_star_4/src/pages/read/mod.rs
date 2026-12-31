// SPDX-License-Identifier: GPL-3.0-only
//! Everything the pages show, read from memory; `draw` has the pages.

pub mod area;
pub mod battle;
pub mod camp;
pub mod doors;
pub mod gear;
pub mod hits;
pub mod japanese;
pub mod land;
pub mod ram;
pub mod rom;
pub mod sheets;
pub mod story;

use super::tables::GOALS;
use area::Area;
use battle::Battle;
use camp::Camp;
use doors::{Doors, Label};
use gear::Shop;
use mdpages::console::is_dark;
use mdpages::fog::{Fog, Slot};
use shared::pages::PictureShown;
use shared::seenland::SAVES;
use mdpages::{say, Bytes, Console, Kept};
use shared::fnv;
use shared::starpages::marks::{Chest, Place, Screen, Stands};
pub use shared::starpages::Scene;
use sheets::{Bag, Combo, Sheet};
use story::{Note, Quest};

/// How the player wants to be helped. Everything that gives something away is off until they ask for it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Help {
    /// "journal" the jobs taken, "full" all with their solutions, "off".
    pub quests: Quests,
    /// The next goal is shown above the map. `guide` adds the way to it, the names of the ways out and the chest totals.
    pub goal: bool,
    pub guide: bool,
    pub abilities: Abilities,
    /// The unexplored parts of a map are dark.
    pub hidden: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Quests {
    Journal,
    Off,
    Full,
}

/// Which combinations are shown without being asked for. `All` also shows what is learnt later.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Abilities {
    Learned,
    Ready,
    All,
}

impl Help {
    pub fn of(kept: &Kept) -> Help {
        let goal = kept.get("guidance");
        Help {
            quests: match kept.get("quests") {
                Some("off") => Quests::Off,
                Some("full") => Quests::Full,
                _ => Quests::Journal,
            },
            goal: matches!(goal, Some("next" | "full")),
            guide: goal == Some("full"),
            abilities: match kept.get("abilities") {
                Some("ready") => Abilities::Ready,
                Some("all") => Abilities::All,
                _ => Abilities::Learned,
            },
            hidden: kept.is_on(UNEXPLORED, true),
        }
    }
}

/// A member as the cards show them.
#[derive(Clone, Debug, PartialEq)]
pub struct Card {
    pub id: i32,
    pub name: String,
    pub hp: i32,
    pub hp_max: i32,
    pub tp: i32,
    pub tp_max: i32,
    pub down: bool,
}
say::fields!(Card { id, name, hp, hp_max, tp, tp_max, down });

fn card(ram: &[u8], id: i32, name: String) -> Card {
    let base = ram::record(id);
    let hp = ram.s16(base + ram::HP).max(0);
    Card {
        id,
        name,
        hp,
        hp_max: ram.u16(base + ram::HP_MAX),
        tp: ram.u16(base + ram::TP),
        tp_max: ram.u16(base + ram::TP_MAX),
        down: hp == 0 || ram.u8(base + ram::STATUS) & ram::DOWN != 0,
    }
}

/// Why combinations are shown in a battle.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum CombosBy {
    Tap,
    Setting,
}

impl CombosBy {
    /// `tapped`: the player asked for them in this battle.
    pub fn of(abilities: Abilities, tapped: bool) -> Option<CombosBy> {
        match abilities {
            Abilities::Learned => tapped.then_some(CombosBy::Tap),
            _ => Some(CombosBy::Setting),
        }
    }
}

impl say::Say for CombosBy {
    fn say(&self, at: &str, out: &mut String) {
        ["tap", "setting"][*self as usize].say(at, out);
    }
}

/// What only a game in progress has; empty on the title screen.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct More {
    pub goal: Option<&'static str>,
    pub before: Vec<&'static str>,
    pub doors: Vec<Label>,
    pub party: Vec<Card>,
    pub battle: Option<Battle>,
    pub camp: Option<Camp>,
    pub combos: Vec<Combo>,
    pub combos_by: Option<CombosBy>,
    pub sheets: Vec<Sheet>,
    pub bag: Bag,
    pub quests: Vec<Quest>,
    pub journal: Option<Vec<Note>>,
}
say::fields!(More { goal, before, doors, party, battle, camp, combos, combos_by, sheets, bag, quests, journal });

/// What is on the map, in pixels.
#[derive(Clone, Debug, PartialEq)]
pub struct Art {
    /// There is a picture of it in the game's own tiles.
    pub on: bool,
    pub width: i32,
    pub height: i32,
    pub party: Option<Stands>,
    /// What the console shows.
    pub screen: Option<Screen>,
    pub chests: Vec<Chest>,
    pub places: Vec<Place>,
}

impl say::Say for Art {
    fn say(&self, at: &str, out: &mut String) {
        let off = Art { on: false, width: 0, height: 0, party: None, screen: None, chests: Vec::new(), places: Vec::new() };
        let Art { on, width, height, party, screen, chests, places } = if self.on { self } else { &off };
        let fields: Vec<(&str, &dyn say::Say)> = vec![
            ("on", on),
            ("width", width),
            ("height", height),
            ("party", party),
            ("screen", screen),
            ("chests", chests),
            ("places", places),
        ];
        say::named(fields.into_iter().map(|(name, value)| (name.to_string(), value)).collect(), at, out);
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Views {
    pub area: Area,
    pub scene: Scene,
    pub loading: Option<bool>,
    pub goal: Option<&'static str>,
    pub shop: Option<Shop>,
    /// None with a cartridge whose tables are not the ones known.
    pub more: Option<More>,
    /// With a Japanese copy, which has no `more`.
    pub japanese: Option<japanese::Japanese>,
    pub art: Art,
}
say::fields!(Views { area, scene, loading, goal, shop, more, japanese, art });

/// Reads the views; what takes long to work out is kept between two looks.
#[derive(Default)]
pub struct Reader {
    pub fog: Fog,
    /// The number of the map on the screen. The game takes the next one's before the old map is gone.
    pub number: i32,
    book: area::Book,
    doors: Doors,
    hits: hits::Hits,
    saves: Saves,
    /// Where the Talk command's table is, once it was looked for.
    talk: Option<Option<usize>>,
    last_frame: Option<u64>,
}

/// Whether the player wants the unexplored dark.
pub const UNEXPLORED: &str = "unexplored-hidden";
/// The name in `Kept` of what is known of the open fields.
pub const FIELDS: &str = "fields";

impl Reader {
    pub fn start(&mut self, kept: &Kept) {
        self.book.read(kept.get(FIELDS).unwrap_or(""));
        self.fog.take_kept(kept.get(SAVES).unwrap_or(""));
    }

    /// Another moment was loaded.
    pub fn reset(&mut self) {
        self.book.reset();
        self.last_frame = None;
    }

    /// To be called after every frame.
    pub fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        let jumped = self.last_frame.replace(c.frame).is_none_or(|last| c.frame != last + 1);
        let slot = self.saves.after_frame(c);
        self.fog.frame(c.frame, slot);
        if jumped {
            self.book.reset();
        }
        let walking = ram::mode(c.ram) == ram::MODE_MAP && ram::routine(c.ram) == ram::WALKING;
        if jumped || walking || is_dark(c.vdp) {
            self.number = c.ram.u16(ram::MAP);
        }
        if rom::tables_fit(c.rom) {
            let Reader { hits, fog, .. } = self;
            hits.after_frame(c.rom, c.ram, jumped, |fact| fog.learn(fact));
        }
        if matches!(slot, Some(Slot::Saved(_))) {
            kept.set(SAVES, &self.fog.keep(&in_cartridge(c.battery)));
        }
    }

    /// `combos`: the player asked for the combinations in a battle. `scale` is what a Tweak makes of a battle's rewards.
    /// `picture`: the size of the last map made in the game's own tiles, and the number of the place it shows.
    pub fn views(&mut self, c: &Console, kept: &mut Kept, combos: bool, scale: Option<f64>, picture: Option<(i32, [i32; 2])>) -> Views {
        let (rom, ram) = (c.rom, c.ram);
        let help = Help::of(kept);
        let area = match ram.try_into() {
            Ok(ram) => self.book.observe(rom, ram, &mut self.fog),
            Err(_) => unreachable!("work RAM has 64 KB"),
        };
        if std::mem::take(&mut self.book.changed) {
            kept.set(FIELDS, &self.book.write());
        }
        let scene = if ram::in_battle(ram) {
            Scene::Battle
        } else if ram::mode(ram) == ram::MODE_MAP && ram::routine(ram) == ram::WALKING {
            Scene::Walking
        } else {
            Scene::Other
        };
        let mode = ram::mode(ram);
        let loading = mode == ram::MODE_MAP_LOADING || mode == ram::MODE_MAP && ram::routine(ram) == ram::PLACE_NAME;
        let goal = if help.goal { self.talk_table(rom).map(|table| story::goal(rom, ram, table)) } else { None };
        let known = scene == Scene::Walking;
        Views {
            shop: gear::shop(rom, ram).map(|shop| {
                // Items 145 and 147 belong to jobs of the guild. Only the guide tells what they are for.
                let quiet = !help.guide && !shop.selling && matches!(shop.id, 145 | 147);
                if quiet { Shop { effect: "", ..shop } } else { shop }
            }),
            more: rom::tables_fit(rom).then(|| self.more(rom, ram, &area, help, goal, combos, scale)),
            japanese: japanese::is_japanese(rom).then(|| japanese::view(ram)),
            art: self.art(ram, &area, help, picture, PictureShown::of(kept)),
            area: if help.guide { area } else { Area { chest_count: None, ..area } },
            scene,
            loading: loading.then_some(true),
            goal: goal.filter(|_| known).and_then(|goal| GOALS.get(goal)).copied(),
        }
    }

    fn talk_table(&mut self, rom: &[u8]) -> Option<usize> {
        *self.talk.get_or_insert_with(|| story::talk_table(rom))
    }

    #[allow(clippy::too_many_arguments)]
    fn more(&mut self, rom: &[u8], ram: &[u8], area: &Area, help: Help, goal: Option<usize>, tapped: bool, scale: Option<f64>) -> More {
        if !ram::in_game(ram) {
            return More::default();
        }
        let guide = help.guide;
        let fighting = ram::in_battle(ram);
        let all = help.abilities == Abilities::All;
        let combos_by = CombosBy::of(help.abilities, tapped && fighting);
        let mut combos = if combos_by.is_some() { sheets::combos(rom, ram) } else { Vec::new() };
        combos.retain(|c| all || c.ready);
        let explored = self.fog.explored();
        let battle = fighting.then(|| battle::battle(rom, ram, &|fact| explored.knows(fact), scale, guide, combos.clone()));
        let map = ram.u16(ram::MAP);
        let size = if area.on && area.map == map { Some(area.size()) } else { doors::map_size(rom, map) };
        let doors = match size {
            Some(size) if guide && !fighting => self.doors.labels(rom, ram, map, size, goal),
            _ => Vec::new(),
        };
        let mut sheets = sheets::sheets(rom, ram);
        if !all {
            sheets.iter_mut().for_each(|s| s.learns.clear());
        }
        More {
            goal: goal.and_then(|goal| GOALS.get(goal)).copied(),
            before: goal.filter(|_| guide).map_or(Vec::new(), story::goals_before),
            doors,
            party: ram::party(ram).into_iter().map(|id| card(ram, id, rom::titled(&sheets::member_name(ram, id)))).collect(),
            camp: if fighting { None } else { camp::camp(rom, ram, guide) },
            battle,
            combos,
            combos_by,
            sheets,
            bag: sheets::bag(rom, ram, guide),
            quests: if help.quests == Quests::Full { story::quests(rom, ram) } else { Vec::new() },
            journal: Some(if help.quests == Quests::Journal { story::journal(rom, ram) } else { Vec::new() }),
        }
    }

    /// The marks for the map, whether there is a picture yet or not.
    fn art(&self, ram: &[u8], area: &Area, help: Help, picture: Option<(i32, [i32; 2])>, shown: PictureShown) -> Art {
        let [width, height] = area.size();
        let map = &self.book.map;
        let on_map = map.valid && (area.on || matches!(ram::mode(ram), ram::MODE_MAP | ram::MODE_MAP_LOADING));
        let [x, y] = ram::leader(ram);
        let inside = on_map && x >= 0 && y >= 0 && x < width && y < height;
        let angle = match ram::facing(ram) {
            4 => 270,
            8 => 0,
            12 => 180,
            _ => 90,
        };
        let camera = &map.layers[0];
        let middle = |n: i32| n * area.cell_pixels + area.cell_pixels / 2;
        Art {
            on: area.on && picture == Some((area.map, [width, height])),
            width,
            height,
            party: inside.then_some(Stands { x, y, angle }),
            screen: on_map.then_some(Screen::at(camera.camera_x, camera.camera_y, shown)),
            chests: self.book.chests().iter().copied().filter(|c| !help.hidden || area.field || area.seen([c.x, c.y])).collect(),
            places: area.places.iter().map(|p| Place { x: middle(p.x), y: middle(p.y), to: p.to }).collect(),
        }
    }
}

/// Notices when the game writes or reads one of its three saves: the slot's bytes in the cartridge's memory are then
/// those in work RAM.
#[derive(Default)]
struct Saves {
    /// The slot and work RAM held the same bytes a frame ago.
    same: bool,
    battery: Vec<u8>,
}

const IN_RAM: usize = 0xf100;
const SLOT_BYTES: usize = 0xa00;
const FIRST_SLOT: usize = 0x100;
const SLOTS: usize = 3;
const SLOT: usize = 0xf012;

impl Saves {
    fn after_frame(&mut self, c: &Console) -> Option<Slot> {
        let was = std::mem::take(&mut self.same);
        let slot = c.ram.u16(SLOT) as usize;
        let from = FIRST_SLOT + slot * SLOT_BYTES;
        let bytes = c.battery.get(from..from + SLOT_BYTES).filter(|_| slot < SLOTS)?;
        let on_map = matches!(ram::mode(c.ram), ram::MODE_MAP | ram::MODE_MAP_LOADING);
        // An empty slot is no save.
        let real = bytes.iter().any(|b| *b != bytes[0]);
        self.same = on_map && real && bytes == &c.ram[IN_RAM..IN_RAM + SLOT_BYTES];
        let written = self.battery != bytes;
        if written {
            self.battery = bytes.to_vec();
        }
        let slot = if written { Slot::Saved } else { Slot::Loaded };
        (self.same && !was).then(|| slot(fnv(bytes.iter().copied())))
    }
}

/// The checksums of the saves in the cartridge now. That of an empty slot belongs to no record.
fn in_cartridge(battery: &[u8]) -> Vec<u32> {
    let slots = battery.get(FIRST_SLOT..).unwrap_or_default();
    slots.chunks_exact(SLOT_BYTES).take(SLOTS).map(|slot| fnv(slot.iter().copied())).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use mdengine::vdp::Vdp;

    fn save(n: u8) -> Vec<u8> {
        let mut bytes = vec![n; SLOT_BYTES];
        bytes[0] = !n;
        bytes
    }

    /// Whether a cell of map 3 is known in the second slot, loaded after 33 saves in the first one, and how many records
    /// there are then. `record` is what was kept for the second slot.
    fn second_slot(record: &str) -> (Option<bool>, usize) {
        let vdp = Vdp::new(false);
        let (mut ram, mut battery) = (vec![0u8; 0x10000], vec![0u8; 0x2000]);
        battery[FIRST_SLOT + SLOT_BYTES..][..SLOT_BYTES].copy_from_slice(&save(200));
        let mut kept = Kept::default();
        kept.set(SAVES, &format!("{:08x} {record}\n", fnv(save(200))));
        let mut reader = Reader::default();
        reader.start(&kept);
        let mut frame = 0;
        let mut step = |ram: &[u8], battery: &[u8]| {
            frame += 1;
            reader.after_frame(&Console { rom: &[], ram, more: &[], vdp: &vdp, battery, frame }, &mut kept);
        };
        ram[ram::MODE + 1] = ram::MODE_MAP as u8;
        for n in 1..=33 {
            ram[IN_RAM..][..SLOT_BYTES].copy_from_slice(&save(n));
            step(&ram, &battery);
            battery[FIRST_SLOT..][..SLOT_BYTES].copy_from_slice(&save(n));
            step(&ram, &battery);
        }
        ram[SLOT + 1] = 1;
        step(&ram, &battery);
        ram[IN_RAM..][..SLOT_BYTES].copy_from_slice(&save(200));
        step(&ram, &battery);
        (reader.fog.explored().map(3).map(|cells| cells.has(3, 0)), kept.get(SAVES).unwrap_or("").lines().count())
    }

    #[test]
    fn a_slot_keeps_its_map_while_another_is_saved_to() {
        assert_eq!(second_slot("1;3:4:4:3,2"), (Some(true), 32));
        assert_eq!(second_slot("rubbish"), (None, 32), "a damaged record tells nothing");
    }
}
