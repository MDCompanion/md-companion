// SPDX-License-Identifier: GPL-3.0-only
//! Follows the play for the pages: keeps the log of each playthrough and says what the game does now.
//!
//! A playthrough gets a name when a game starts from the title screen, unless it starts from one of the game's own saves that
//! was made in a playthrough known here.

use crate::art::{enemy_sprite, member_sprite};
use crate::decode::{decode, shop_list, Area, Square, State, Unit};
use crate::ear;
use crate::forecast::{attack_reach, extras, Extras, Rules};
use crate::guide::{self, Find, Promotion, Smith};
use crate::log::{Context, Entry, Event, Log};
use crate::mapcopy::{Drawing, Roof};
use crate::model::{Model, Recap, Source};
use crate::names::Names;
use crate::ram;
use crate::romdata::{battle_area, battle_leader, chests, Chest, FIRST_PROMOTED, PROMOTION_LEVEL};
use crate::scene::Scene;
use crate::seen::{self, Grid};
use crate::text::{hooks, symbol_letters, symbols_to_text, Line};
use crate::tracker::Tracker;
use serde_json::Value;
use shared::follow::{Around, Follow, Frame, Notes};
use shared::{hash_bytes, Bytes};
use std::collections::BTreeMap;

/// Frames between two looks at the memory.
const EVERY: u64 = 4;
/// Frames after the title screen in which it shows whether a new game began or a save was loaded.
const SETTLE: u32 = 90;
/// Frames after the title within which the game may copy one of its saves.
const LOAD_WINDOW: u64 = 240;
/// The recap comes after this many milliseconds away.
const RECAP_AFTER: u64 = 60 * 60 * 1000;
/// Which playthrough each of the game's own saves was made in.
const SLOTS: &str = "log/slots";
/// The recap that was closed last.
const RECAP_SEEN: &str = "log/recap";

/// The game's two saves as offsets into the cartridge's save memory (one byte at every odd address from $200001), and the
/// byte that marks the saves in use.
const SAVES: [usize; 2] = [(0x2000b1 - 0x200001) >> 1, (0x20203b - 0x200001) >> 1];
const SAVE_BYTES: usize = 4016;
const SAVES_USED: usize = (0x202035 - 0x200001) >> 1;

const SHOP_PAGE: i32 = 0xb130;
const SHOP_PLACE: i32 = 0xb132;
const MEMBER_PAGE: i32 = 0xb136;
const MEMBER_ROW: i32 = 0xb138;

/// A row of the turn order.
#[derive(Clone, Debug, PartialEq)]
pub struct Turn {
    pub combatant: i32,
    pub done: bool,
    pub fallen: bool,
}
say::fields!(Turn { combatant, done, fallen });

/// A battle as it is now.
#[derive(Clone, Debug, PartialEq)]
pub struct LiveBattle {
    pub index: i32,
    pub area: Area,
    pub units: Vec<Unit>,
    pub order: Vec<Turn>,
    /// The order is the game's own for this round.
    pub order_known: bool,
    pub round: i32,
    /// Whose turn it is; none between turns.
    pub turn: Option<i32>,
    /// What the turn waits for, the detail of the scene, or "scene" while an attack's own scene shows.
    pub acting: &'static str,
    /// The enemy whose fall wins the battle; none when all must fall.
    pub leader: Option<i32>,
    /// The terrain type of every square, row by row, -2 for no ground.
    pub terrain: Vec<i32>,
    pub cursor: Option<Square>,
    pub more: Extras,
}

impl LiveBattle {
    pub fn unit(&self, combatant: i32) -> Option<&Unit> {
        self.units.iter().find(|u| u.combatant == combatant)
    }

    pub fn living(&self) -> impl Iterator<Item = &Unit> + Clone {
        self.units.iter().filter(|u| u.hp > 0)
    }

    pub fn foes_left(&self) -> usize {
        self.living().filter(|u| u.is_enemy()).count()
    }
}

/// A shop's list on the screen and the item its marker is on.
#[derive(Clone, Debug, PartialEq)]
pub struct LiveShop {
    pub items: Vec<i32>,
    pub chosen: Option<i32>,
    /// Rare things sold back, not the shop's own stock.
    pub deals: bool,
}

/// What the game does now.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Live {
    pub scene: Scene,
    pub map: i32,
    /// The leader's square, counted on the map in a battle too.
    pub position: Option<(f64, f64)>,
    pub money: i32,
    pub battle: Option<LiveBattle>,
    pub shop: Option<LiveShop>,
    /// The member the game's list has marked, or had last, while a shop, a priest or the blacksmith asks for one.
    pub marked: Option<i32>,
    /// Somebody may be promoted.
    pub ready: bool,
}

/// What the pages show that comes from the log and the cartridge.
#[derive(Default)]
pub struct Shown {
    pub promotions: Vec<Promotion>,
    pub smith: Option<Smith>,
    /// Closed and opened chests on ground already seen, by map.
    pub chests: BTreeMap<i32, Vec<Chest>>,
}

pub struct Companion {
    pub names: Names,
    pub finds: Vec<Find>,
    letters: Vec<Option<char>>,
    notes: Box<dyn Notes>,
    random: Box<dyn FnMut(&mut [u8])>,
    session: String,
    log: Option<Log>,
    pub model: Model,
    /// Counts up whenever another log is opened, and whenever the model changes.
    pub opened: u64,
    pub changes: u64,
    /// A game is under way. Until then the last log shows only its recap.
    pub playing: bool,
    /// The recap due now.
    pub recap: Option<Recap>,
    pub live: Live,
    pub shown: Shown,
    /// A loaded moment can have the same turn or shop cursor as the one we left.
    pub(crate) reset_picks: bool,
    /// Work RAM as the pages read it last.
    pub ram: Vec<u8>,
    tracker: Tracker,
    /// The map the widescreen picture shows, once it has told. The game takes the next one's number before this is gone.
    on_show: Option<i32>,
    frames: u64,
    now: u64,
    /// The playthrough in force, "" at the title screen before one is chosen.
    name: String,
    at_title: Option<bool>,
    settle: u32,
    /// The playthrough of the save that was loaded, and its slot.
    loaded: Option<usize>,
    slots: BTreeMap<usize, String>,
    slot_hash: [String; 2],
    since_title: u64,
    load_seen: bool,
    /// Work RAM just before the attack's scene now on show: the game settles the outcome before it plays the scene.
    before: Vec<u8>,
    /// Above 0 while an attack's scene shows. Its text and a moment between turns count too, until they have stayed.
    attacking: u32,
    shop: Option<LiveShop>,
    marked: Option<i32>,
    orders: Vec<i32>,
    /// Copies of maps, by the name of their record.
    copies: BTreeMap<String, Vec<u8>>,
}

impl Companion {
    pub fn open(rom: &[u8], now: u64, around: Around) -> Companion {
        let Around { notes, mut random } = around;
        let mut bytes = [0; 4];
        random(&mut bytes);
        let slots = notes.note(SLOTS).ok().flatten().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        let latest = Log::latest(&*notes);
        let mut companion = Companion {
            names: Names::read(rom),
            finds: guide::finds(rom),
            letters: hooks(rom).map_or_else(Vec::new, |h| symbol_letters(rom, &h)),
            notes,
            random,
            session: format!("s{now:x}{:x}", u32::from_be_bytes(bytes)),
            log: None,
            model: Model::default(),
            opened: 0,
            changes: 0,
            playing: false,
            recap: None,
            live: Live::default(),
            shown: Shown::default(),
            reset_picks: false,
            ram: vec![0; 0x10000],
            tracker: Tracker::default(),
            on_show: None,
            frames: 0,
            now,
            name: String::new(),
            at_title: None,
            settle: 0,
            loaded: None,
            slots,
            slot_hash: Default::default(),
            since_title: u64::MAX,
            load_seen: false,
            before: Vec::new(),
            attacking: 0,
            shop: None,
            marked: None,
            orders: Vec::new(),
            copies: BTreeMap::new(),
        };
        if let Some(name) = latest {
            companion.open_log(rom, &name);
        }
        companion
    }

    fn open_log(&mut self, rom: &[u8], name: &str) {
        self.write();
        let (log, entries) = Log::open(&*self.notes, name);
        self.model = Model::default();
        for e in &entries {
            self.model.take(e, |battle| area(rom, battle));
        }
        self.log = Some(log);
        self.copies.clear();
        self.tracker = Tracker::default();
        self.seen_from_log();
        if let Some(b) = self.model.open_battle() {
            self.tracker.enemies_seen.clone_from(&b.enemies_seen);
        }
        let closed = self.notes.note(RECAP_SEEN).ok().flatten();
        let due = |r: &Recap| self.now >= r.to + RECAP_AFTER && closed != Some(recap_key(name, r).into_bytes());
        self.recap = self.model.recap(&self.session).filter(due);
        self.opened += 1;
        self.changes += 1;
    }

    pub fn close_recap(&mut self) {
        if let (Some(r), Some(log)) = (self.recap.take(), &self.log) {
            self.notes.keep_note(RECAP_SEEN, recap_key(&log.name, &r).into_bytes());
        }
        self.changes += 1;
    }

    /// The tracker reports only what is new to the log.
    /// What was seen of the ground in the game's layout, and the square of the map at its corner. A battle has its part of
    /// the map there.
    pub fn ground_seen(&self) -> Option<(&Grid, (i32, i32))> {
        let (map, corner) = match &self.live.battle {
            Some(battle) => (self.live.map, (battle.area.x, battle.area.y)),
            None => (self.on_show.unwrap_or(self.live.map), (0, 0)),
        };
        Some((self.tracker.seen.grid(map)?, corner))
    }

    fn seen_from_log(&mut self) {
        self.tracker.seen = Default::default();
        for (map, m) in &self.model.maps {
            self.tracker.seen.merge(*map, seen::marked(&m.seen));
        }
    }

    /// Logs an event while a game is under way.
    fn add(&mut self, rom: &[u8], id: Option<String>, at: Context, event: Event) {
        let Some(log) = self.log.as_mut().filter(|_| self.playing) else { return };
        let entry = Entry { id, session: self.session.clone(), seq: 0, t: self.now, at, event };
        if let Some(entry) = log.add(&mut *self.notes, entry) {
            self.model.take(&entry, |battle| area(rom, battle));
            self.changes += 1;
        }
    }

    fn here(&self) -> Context {
        let state = self.tracker.state.as_ref();
        Context {
            frame: self.frames,
            map: state.map_or(0, |s| s.map),
            battle: state.and_then(|s| s.battle.as_ref()).map(|b| b.index),
            scene: self.live.scene.to_string(),
        }
    }

    pub fn set_secrets(&mut self, rom: &[u8], on: bool) {
        let label = if on { "on" } else { "" }.into();
        self.add(rom, None, self.here(), Event::LabelSet { what: "secrets".into(), index: 0, label });
    }

    /// The game's lines of text can be read from this copy.
    pub fn hears(&self) -> bool {
        !self.letters.is_empty()
    }

    /// Milliseconds since 1970 by the player's clock.
    pub fn now(&self) -> u64 {
        self.now
    }

    /// A copy of a map kept beside the log, ready to be drawn.
    pub fn drawing(&self, source: Option<&Source>) -> Option<Drawing> {
        let source = source?;
        let name = self.log.as_ref()?.beside(&format!("maps/{}", source.file));
        let copy = self.copies.get(&name).cloned().or_else(|| self.notes.note(&name).ok().flatten())?;
        Drawing::new(&copy, source.backdrop, source.roof)
    }

    fn heard(&mut self, rom: &[u8], event: ear::Event) {
        match event {
            ear::Event::Scene(scene) => self.live.scene = scene,
            ear::Event::Squares(map, squares) => {
                self.on_show = Some(map);
                self.tracker.seen.mark(map, squares);
            }
            ear::Event::Line(line) => self.line(rom, line),
            ear::Event::Map(m) => {
                let hash = hash_bytes(m.copy.iter().copied());
                let file = format!("{}-{hash}.bin", m.map);
                let Some(name) = self.log.as_ref().filter(|_| self.playing).map(|l| l.beside(&format!("maps/{file}"))) else { return };
                if matches!(self.notes.note(&name), Ok(None)) {
                    self.notes.keep_note(&name, m.copy.clone());
                }
                self.copies.insert(name, m.copy);
                let battle = m.battle.map_or(String::new(), |b| format!(":b{b}"));
                let at = Context { map: m.map, battle: m.battle, ..self.here() };
                let event = Event::MapPicture { file, plane: m.plane.into(), backdrop: m.backdrop, roof: Roof::write(m.roof) };
                self.add(rom, Some(format!("mp:{}:{hash}{battle}", m.map)), at, event);
            }
        }
    }

    fn line(&mut self, rom: &[u8], line: Line) {
        let hash = hash_bytes(line.symbols.iter().copied());
        let at = Context { map: line.map, battle: line.battle, ..self.here() };
        let event = Event::TextLine {
            message: line.message,
            kind: line.kind.into(),
            speaker: line.speaker,
            text: symbols_to_text(&line.symbols, &self.letters),
            symbols: line.symbols.len(),
            hash: hash.clone(),
        };
        // The same line seen again, after a saved state say, is not logged again.
        self.add(rom, Some(format!("t:{}:{hash}", line.message)), at, event);
    }

    /// Follows which playthrough this is. Returns the name of a new one.
    fn playthrough(&mut self, rom: &[u8], title: bool) -> Option<String> {
        let was_at_title = self.at_title.replace(title);
        if title {
            (self.settle, self.playing) = (SETTLE, false);
            self.name.clear();
            return None;
        }
        if was_at_title.is_none() && self.name.is_empty() {
            self.settle = 1;
        }
        let mut new = None;
        if self.name.is_empty() {
            let known = self.loaded.and_then(|slot| self.slots.get(&slot)).cloned();
            self.settle = self.settle.saturating_sub(1);
            if known.is_none() && self.settle > 0 {
                return None;
            }
            self.name = known.unwrap_or_else(|| {
                let mut bytes = [0; 7];
                (self.random)(&mut bytes);
                bytes.iter().map(|b| format!("{b:02x}")).collect()
            });
            new = Some(self.name.clone());
        }
        if !self.playing {
            self.playing = true;
            if self.log.as_ref().is_none_or(|l| l.name != self.name) {
                self.open_log(rom, &self.name.clone());
            }
            if let Some(slot) = self.loaded.take() {
                self.game_loaded(rom, slot);
            }
        }
        new
    }

    /// The game began from one of its own saves.
    fn game_loaded(&mut self, rom: &[u8], slot: usize) {
        self.add(rom, None, self.here(), Event::GameLoaded { slot });
        self.seen_from_log();
    }

    /// Notices the game writing one of its own saves, or starting from one.
    pub fn battery(&mut self, rom: &[u8], ram: &[u8], battery: &[u8]) {
        if battery.len() < SAVES[1] + SAVE_BYTES || self.frames % EVERY != 0 {
            return;
        }
        let title = self.at_title == Some(true);
        let used = battery[SAVES_USED];
        self.since_title = if title { 0 } else { self.since_title.saturating_add(EVERY) };
        let first = self.slot_hash[0].is_empty();
        if first || self.frames % 32 == 0 {
            for slot in 0..2 {
                // An empty slot is nobody's: the game begun in it next is not the one that was saved there.
                if title && used != 0xff && used >> slot & 1 == 0 && self.slots.remove(&slot).is_some() {
                    self.keep_slots();
                }
                let hash = hash_bytes(battery[SAVES[slot]..][..SAVE_BYTES].iter().copied());
                if hash != self.slot_hash[slot] {
                    self.slot_hash[slot] = hash;
                    if !first && self.playing {
                        self.slots.insert(slot, self.name.clone());
                        self.keep_slots();
                        self.add(rom, None, self.here(), Event::GameSaved { slot });
                    }
                }
            }
        }
        // The saved block in work RAM becomes a copy of the save. One the game does not mark as in use can equal blank memory.
        self.load_seen &= !title || self.since_title > 0;
        if !self.load_seen && self.since_title <= LOAD_WINDOW {
            let block = hash_bytes(ram[ram::SAVED as usize..][..SAVE_BYTES].iter().copied());
            let same = |&slot: &usize| used != 0xff && used >> slot & 1 != 0 && self.slot_hash[slot] == block;
            if let Some(slot) = (0..2).find(same) {
                self.load_seen = true;
                if self.playing {
                    self.game_loaded(rom, slot);
                } else {
                    self.loaded = Some(slot);
                }
            }
        }
    }

    fn keep_slots(&mut self) {
        if let Ok(bytes) = serde_json::to_vec(&self.slots) {
            self.notes.keep_note(SLOTS, bytes);
        }
    }

    fn look(&mut self, rom: &[u8], ram: &[u8]) {
        let scene = self.live.scene;
        let is = |kind: &str, detail: &str| (scene.kind, scene.detail) == (kind, detail);
        self.attacking = match scene.kind {
            "battle-scene" => 3,
            _ if is("battle-map", "between turns") => self.attacking.saturating_sub(1),
            _ if is("battle-map", "message") => self.attacking,
            _ => 0,
        };
        if self.attacking == 0 {
            self.before.clear();
            self.before.extend_from_slice(ram);
        }
        self.ram.copy_from_slice(ram);
        let events = self.tracker.look(self.frames, &scene, ram);
        for (map, event) in events {
            let id = match &event {
                Event::ShopSeen { shop, items } => {
                    let items: Vec<String> = items.iter().map(i32::to_string).collect();
                    Some(format!("shop:{shop}:{}", items.join(",")))
                }
                _ => None,
            };
            self.add(rom, id, Context { map, ..self.here() }, event);
        }
        // The one marked last stays through the questions that follow.
        self.marked = if scene.detail.ends_with(", member") {
            let at = ram.u16(MEMBER_PAGE) + ram.u16(MEMBER_ROW);
            (at < ram.u16(ram::LIST_LENGTH).min(32)).then(|| ram.u8(ram::LIST + at))
        } else {
            self.marked.filter(|_| matches!(scene.kind, "shop" | "church"))
        };
        // The list's memory is used for other lists while a buyer is chosen; the shop's own stays on show.
        if is("shop", "buy list") || is("shop", "deals list") {
            // Back at the goods, the previous buyer no longer applies.
            self.marked = None;
            let items = shop_list(ram).1;
            let at = ram.u16(SHOP_PAGE) * 6 + ram.u16(SHOP_PLACE);
            self.shop = Some(LiveShop { chosen: items.get(at as usize).copied(), items, deals: scene.detail == "deals list" });
        } else if !(scene.kind == "shop" && scene.detail.starts_with("buying")) {
            self.shop = None;
        }
        let orders = if self.playing { guide::smith_orders(ram) } else { Vec::new() };
        if orders != self.orders {
            self.orders = orders;
            self.changes += 1;
        }
    }

    /// Makes `live` and, when the log has changed, `shown`.
    pub fn refresh(&mut self, rom: &[u8], shown_for: &mut u64) {
        if *shown_for != self.changes {
            *shown_for = self.changes;
            let roster: Vec<_> = self.model.roster.values().cloned().collect();
            let seen_chests = |(map, m): (&i32, &crate::model::Map)| {
                let on = |c: &Chest| m.seen[(c.y * ram::MAP_BLOCKS + c.x) as usize];
                let found = chests(rom, *map).into_iter().filter(|c| c.x < ram::MAP_BLOCKS && c.y < ram::MAP_BLOCKS && on(c));
                (*map, found.collect::<Vec<_>>())
            };
            self.shown = Shown {
                promotions: guide::promotions(rom, &roster, &self.model.storage),
                smith: Some(guide::smith(rom, &roster, &self.model.storage, &self.orders)),
                chests: self.model.maps.iter().map(seen_chests).filter(|c| !c.1.is_empty()).collect(),
            };
        }
        for c in self.shown.chests.values_mut().flatten() {
            c.taken = crate::decode::flag(&self.ram, c.flag);
        }
        let Some(state) = self.tracker.state.as_ref().filter(|_| self.playing) else {
            self.live = Live { scene: self.live.scene, ..Live::default() };
            return;
        };
        let corner = state.battle.as_ref().map_or((0, 0), |b| (b.area.x, b.area.y));
        let live = Live {
            scene: self.live.scene,
            map: state.map,
            position: state.position.map(|p| (p.x + f64::from(corner.0), p.y + f64::from(corner.1))),
            money: state.money,
            battle: self.battle(rom, state),
            shop: self.shop.clone(),
            marked: self.marked,
            ready: state.party.iter().any(|m| m.class < FIRST_PROMOTED && m.level >= PROMOTION_LEVEL),
        };
        self.live = live;
    }

    fn battle(&self, rom: &[u8], state: &State) -> Option<LiveBattle> {
        let in_scene = (self.live.scene.kind == "battle-scene" || self.attacking > 0) && !self.before.is_empty();
        let memory = if in_scene { &self.before } else { &self.ram };
        let earlier = in_scene.then(|| decode(memory));
        let b = earlier.as_ref().unwrap_or(state).battle.as_ref()?;
        let acting = if in_scene { "scene" } else { self.live.scene.detail };
        let rules = Rules { ram: memory, rom };
        let mut units = b.units.clone();
        for u in &mut units {
            u.attack_reach = attack_reach(rom, u);
            u.sprite = if u.is_enemy() { enemy_sprite(rom, u.kind) } else { member_sprite(rom, u.combatant, u.kind) };
        }
        let place = b.turn.map(|t| t.0);
        // The tracker keeps the last complete list while the game builds the next one.
        // Only attach it to a position in that same list, including during a replayed attack.
        let current = self.tracker.order.as_deref().filter(|&order| place.is_some() && order == b.order.as_slice());
        let order = current.unwrap_or_default().iter().enumerate().map(|(i, &combatant)| Turn {
            combatant,
            done: place.is_some_and(|p| i < p),
            fallen: b.unit(combatant).is_none_or(|u| u.hp == 0),
        });
        Some(LiveBattle {
            index: b.index,
            area: b.area,
            units,
            order: order.collect(),
            order_known: current.is_some(),
            round: self.tracker.round,
            turn: b.turn.map(|t| t.1).filter(|&c| b.unit(c).is_some()),
            acting,
            leader: battle_leader(rom, b.index),
            terrain: rules.terrain_grid((b.area.width, b.area.height)),
            cursor: b.cursor,
            more: extras(rules, b, acting, &self.ram),
        })
    }

    fn write(&mut self) {
        if let Some(log) = &mut self.log {
            log.write(&mut *self.notes, self.now);
        }
    }

    pub fn frame(&mut self, at: Frame) -> Option<String> {
        self.now = at.now;
        let (scene, _, fresh) = ear::scene();
        let mut new = None;
        if fresh {
            new = self.playthrough(at.rom, scene.is_title());
        }
        for (_, event) in ear::events() {
            self.heard(at.rom, event);
        }
        if fresh && self.frames % EVERY == EVERY - 1 {
            self.live.scene = scene;
            self.look(at.rom, at.ram);
        }
        self.frames += 1;
        if let Some(log) = &mut self.log {
            log.due(&mut *self.notes, at.now);
        }
        new
    }

    /// Whether a look at the memory was just taken.
    pub fn looked(&self) -> bool {
        self.frames % EVERY == 0
    }

    fn jumped(&mut self, name: &str) {
        self.reset_picks = true;
        (self.tracker.jump, self.loaded, self.at_title) = (Some("saved_state"), None, None);
        (self.load_seen, self.attacking, self.shop, self.marked) = (true, 0, None, None);
        self.since_title = u64::MAX;
        // The saves came back with that moment: read anew, or they would count as made now.
        self.slot_hash = Default::default();
        self.on_show = None;
        self.before.clear();
        if self.name != name {
            self.name = name.into();
            self.playing = false;
            self.settle = 0;
        }
    }
}

fn recap_key(name: &str, r: &Recap) -> String {
    format!("{name}@{}", r.to)
}

fn area(rom: &[u8], battle: i32) -> Option<Area> {
    battle_area(rom, battle).map(|[x, y, width, height]| Area { x, y, width, height })
}

/// The companion once it is open.
#[derive(Default)]
pub struct Reader(pub Option<Companion>);

impl Follow for Reader {
    fn open(&mut self, rom: &[u8], now: u64, around: Around) {
        self.0 = Some(Companion::open(rom, now, around));
    }

    fn after_frame(&mut self, at: Frame) -> Option<String> {
        self.0.as_mut()?.frame(at)
    }

    fn jumped(&mut self, _at: Frame, name: &str) {
        if let Some(c) = &mut self.0 {
            c.jumped(name);
        }
    }

    fn act(&mut self, _action: &Value, _now: u64) {}

    fn close(&mut self, now: u64) {
        if let Some(c) = &mut self.0 {
            c.now = now;
            c.write();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::log::tests::Memory;

    /// The pages show "waiting" exactly while this says no game is under way.
    #[test]
    fn a_game_stays_under_way_until_the_title() {
        let around = Around { notes: Box::new(Memory::default()), random: Box::new(|_: &mut [u8]| {}) };
        let mut c = Companion::open(&[], 0, around);
        c.playthrough(&[], true);
        assert!(!c.playing);
        for _ in 0..SETTLE {
            c.playthrough(&[], false);
        }
        assert!(c.playing);
        // A saved state of the same playthrough.
        c.jumped(&c.name.clone());
        assert!(c.playing);
        c.playthrough(&[], false);
        assert!(c.playing);
        // A reset.
        c.playthrough(&[], true);
        assert!(!c.playing);
    }
}
