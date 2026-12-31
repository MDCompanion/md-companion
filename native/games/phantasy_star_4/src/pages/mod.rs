// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Phantasy Star IV: Map, Party, Items, Battle or Combos, Quests, and Shop, which takes the place of
//! the map. `read` reads what they show from memory, `draw` draws them.

pub mod draw;
mod font;
pub mod read;
pub mod tables;

use draw::look::Sight;
use mdpages::artmap::Builder;
use mdpages::explored::Cells;
use mdpages::gamestyle::StyleWatch;
use mdpages::map::MapView;
use mdpages::ui::{Colour, Gesture, Land, Look, Page, Unseen};
use mdpages::{Act, Bytes, Console, Entry, Game, Kept, Kind, Now, Room, Shelf, Style, Wanted};
use read::land::{self, PACE};
use read::sheets::Group;
use read::{rom, CombosBy, Help, Reader, Scene, Views};
use shared::seenland;
use shared::serde_json::{self, Value};
use std::collections::HashMap;
use std::sync::Arc;
use tables::{ICONS, ICON_COLOURS};

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// A member's card, which opens their sheet.
    Member(i32),
    /// A member on the Party page.
    Pick(i32),
    Tab(Tab),
    Group(Group),
    /// Whether combinations are shown in a battle.
    Combos(bool),
    Map,
    /// The line above the map.
    Where,
    /// The map's own menu, and what is in it.
    Options,
    Style,
    Unexplored,
    Track,
    Centre,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Tab {
    Status,
    Arts,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum MapStyle {
    /// In the game's own tiles.
    Art,
    Simple,
}

/// An element just tried on a kind of enemy for the first time.
#[derive(Clone, Debug, PartialEq)]
pub struct Found {
    pub foe: String,
    pub element: &'static str,
    pub level: i32,
}

/// Frames between two looks at the memory.
const EVERY: u64 = 4;
/// Frames for which a discovery is shown as new.
const NEW: u64 = 360;
/// Frames its mark stays lit, and then unlit, while it blinks.
const BLINK: u64 = 18;

const MAP_STYLE: &str = "map-style";
const TRACK: &str = "snap-to-party";

pub struct Pages {
    pub(crate) art: Builder<land::Land>,
    pub(crate) view: MapView,
    look: StyleWatch,
    reader: Reader,
    views: Option<Views>,
    /// Whether a shop's list can be read with the cartridge; told at each look at the memory.
    shop_fits: bool,
    frame: u64,
    pub(crate) help: Help,
    pub(crate) style: MapStyle,
    pub(crate) track: bool,
    /// Caches made from `Area::cells`: the simple map with its key, and the mask of unseen cells with the cells it was
    /// made from.
    pub(crate) simple: Option<(String, Arc<Land>)>,
    pub(crate) unseen: Option<(Arc<str>, Arc<Unseen>)>,
    pub(crate) menu: bool,
    pub(crate) whole: bool,
    pub(crate) picked: i32,
    pub(crate) tab: Tab,
    pub(crate) group: Group,
    combos: bool,
    /// When each element was first known for an enemy; 0 for what was known when the battle began.
    known: HashMap<(String, &'static str), u64>,
    fighting: bool,
    found: Option<Found>,
    /// A state was loaded and no frame has been read since: the views are of another moment than the console.
    loaded: bool,
    faces: HashMap<i32, Vec<u8>>,
    colours: Option<[Colour; 16]>,
    /// Something the pages show has changed since the last call of `changed`.
    changed: bool,
    /// The look, and the map in the game's own tiles, at the last call of `changed`.
    worn: Option<Look>,
    laid: Option<Arc<Land>>,
}

fn combinations(by: Option<CombosBy>) -> &'static str {
    if by.is_some() { "On" } else { "Off" }
}

/// The choice "combinations" of `added_now` in a battle before the player chose anything, there or in the settings.
pub fn combinations_at_first() -> &'static str {
    let first = Pages::new(&Kept::default(), 1.0, 0);
    combinations(CombosBy::of(first.help.abilities, first.combos))
}

/// Takes over what earlier versions kept: the choices on the map, the open fields with their entrances, and the
/// explored-map data of each of the game's saves.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    let mut read = |name: &str| serde_json::from_slice::<Value>(&record(name)?).ok();
    if let Some(chosen) = read("settings.json") {
        if chosen["mapStyle"] == "simple" {
            kept.fill(MAP_STYLE, "simple");
        }
        if let Some(unexplored) = chosen["unexplored"].as_str() {
            kept.fill(read::UNEXPLORED, if unexplored == "shown" { "off" } else { "on" });
        }
    }
    if let Some(Value::Object(fields)) = read("explored.json").map(|mut seen| seen["fields"].take()) {
        let lines: String = fields.iter().filter_map(|(map, field)| read::area::earlier_field(map, field)).collect();
        kept.set(read::FIELDS, &read::area::joined(kept.get(read::FIELDS).unwrap_or(""), &lines));
    }
    if let Some(seen) = read("view-cartridge.json") {
        seenland::earlier(&seen, kept);
    }
}

impl Pages {
    /// `ratio` is that of the screen; `run` is a different number each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        let mut reader = Reader::default();
        reader.start(kept);
        let mut pages = Pages {
            art: Builder::new(land::Land::default(), PACE, run),
            view: MapView::new(ratio),
            look: StyleWatch::default(),
            reader,
            views: None,
            shop_fits: false,
            frame: 0,
            help: Help::of(kept),
            style: MapStyle::Art,
            track: true,
            simple: None,
            unseen: None,
            menu: false,
            whole: false,
            picked: -1,
            tab: Tab::Status,
            group: Group::Use,
            combos: false,
            known: HashMap::new(),
            fighting: false,
            found: None,
            loaded: false,
            faces: HashMap::new(),
            colours: None,
            changed: true,
            worn: None,
            laid: None,
        };
        pages.settings(kept);
        pages
    }

    /// The game's look from its cartridge, so that already the first words wear it.
    pub fn with_rom(mut self, rom: &[u8]) -> Pages {
        if let Some(look) = font::from_rom(rom) {
            self.look.start_with(look);
        }
        self
    }

    fn settings(&mut self, kept: &Kept) {
        self.help = Help::of(kept);
        self.style = if kept.get(MAP_STYLE) == Some("simple") { MapStyle::Simple } else { MapStyle::Art };
        self.track = kept.is_on(TRACK, true);
    }

    pub fn views(&self) -> Option<&Views> {
        self.views.as_ref()
    }

    /// The name of the last map made in the game's own tiles.
    pub fn picture_key(&self) -> Option<&str> {
        self.art.picture().map(|p| p.key.as_str())
    }

    /// The latest discovery, while it is shown as new.
    pub(crate) fn found(&self) -> Option<&Found> {
        self.found.as_ref()
    }

    /// Whether the mark of an element is lit now, being new.
    pub(crate) fn blinks(&self, foe: &str, element: &'static str) -> bool {
        let since = self.known.get(&(foe.to_string(), element)).copied().unwrap_or(0);
        since > 0 && self.frame < since + NEW && (self.frame - since) / BLINK % 2 == 1
    }

    fn blinking(&self) -> bool {
        self.known.values().any(|&since| since > 0 && self.frame < since + NEW + EVERY)
    }

    fn forget_battle(&mut self) {
        self.fighting = false;
        self.combos = false;
        // The last view can still be drawn until the next page refresh.
        let Some(more) = self.views.as_mut().and_then(|v| v.more.as_mut()) else { return };
        if more.combos_by == Some(CombosBy::Tap) {
            more.combos_by = None;
            more.combos.clear();
            if let Some(battle) = &mut more.battle {
                battle.combos.clear();
            }
        }
        self.changed |= more.battle.is_some();
    }

    fn watch_facts(&mut self) {
        self.found = None;
        let battle = self.views.as_ref().and_then(|v| v.more.as_ref()).and_then(|m| m.battle.as_ref());
        let Some(battle) = battle else {
            self.fighting = false;
            return;
        };
        for foe in &battle.foes {
            for (element, level) in foe.elements.iter().filter_map(|e| Some((e.element, e.level?))) {
                let new = if self.fighting { self.frame } else { 0 };
                let since = *self.known.entry((foe.name.clone(), element)).or_insert(new);
                let best = self.found.as_ref().is_none_or(|f| level > f.level);
                if level != 2 && since > 0 && self.frame < since + NEW && best {
                    self.found = Some(Found { foe: foe.name.clone(), element, level });
                }
            }
        }
        self.fighting = true;
    }

    /// Makes the simple map and the unseen cells anew when what is explored has changed.
    fn lay_out(&mut self) {
        let Some(area) = self.views.as_ref().map(|v| &v.area).filter(|a| a.on && a.width > 0) else { return };
        if self.unseen.as_ref().is_some_and(|(of, _)| Arc::ptr_eq(of, &area.cells.0)) {
            return;
        }
        let digits = area.cells.0.as_bytes();
        let width = area.width as usize;
        let key = format!("simple {} {width}", area.map);
        let colour = |x: usize, y: usize| draw::map::CELLS[usize::from(digits[y * width + x] - b'0').min(5)];
        self.simple = Land::from_picture(width, area.height as usize, colour).map(|land| (key, Arc::new(land)));
        let unseen = Unseen::new(width, digits.iter().map(|&d| d != b'0'));
        self.unseen = unseen.map(|unseen| (area.cells.0.clone(), Arc::new(unseen)));
    }

    /// Makes the views from the console as it is, with the choices as they are. Counts no frame.
    fn read_views(&mut self, c: &Console, kept: &mut Kept) {
        self.settings(kept);
        let picture = self.art.picture().and_then(|p| {
            let map = p.key.split(':').nth(1)?.parse().ok()?;
            Some((map, [p.land.width() as i32, p.land.height() as i32]))
        });
        let views = self.reader.views(c, kept, self.combos, rewards(c.rom), picture);
        self.combos = views.more.as_ref().is_some_and(|m| m.combos_by == Some(CombosBy::Tap));
        if let Some(more) = &views.more {
            for m in &more.party {
                self.faces.entry(m.id).or_insert_with(|| rom::portrait(c.rom, m.id).unwrap_or_default());
            }
            self.colours.get_or_insert_with(|| rom::window_colours(c.rom));
        }
        self.changed |= self.views.as_ref() != Some(&views);
        self.views = Some(views);
        self.shop_fits = read::gear::shop_fits(c.rom);
        self.watch_facts();
        self.changed |= self.blinking();
        self.lay_out();
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style {
        sheets: &[shared::starpages::look::STYLE, draw::look::STYLE, draw::map::STYLE, draw::party::STYLE, draw::bag::STYLE, draw::battle::STYLE, draw::shop::STYLE, draw::japanese::STYLE],
        letters: [4.5, 5.0],
        look: &[draw::look::LOOK, draw::map::LOOK],
    };

    const HIDES_UNSEEN: bool = true;

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        if c.frame != self.frame + 1 {
            // Another moment was loaded, or frames were skipped.
            self.art.reset();
            // They hold frame numbers of the time before.
            self.known.clear();
            self.forget_battle();
        }
        self.frame = c.frame;
        self.art.after_frame(c);
        self.look.after_frame(&font::FACTS, c);
        self.reader.after_frame(c, kept);
        if c.frame % EVERY != EVERY - 1 {
            return;
        }
        self.loaded = false;
        self.read_views(c, kept);
    }

    fn choices_changed(&mut self, c: &Console, kept: &mut Kept) -> bool {
        // Before the first views there is nothing to make anew.
        if self.views.is_none() || self.loaded {
            return false;
        }
        self.read_views(c, kept);
        true
    }

    fn look(&self) -> Option<&Look> {
        self.look.look()
    }

    fn added_now(&self, key: &str) -> Now {
        let Some(views) = &self.views else { return Now::Absent };
        // The map menu works without the cartridge tables used by the other pages.
        let chosen = |value: &str| Now::Chosen(value.into());
        match key {
            "map-style" => return chosen(if self.style == MapStyle::Simple { "Simple" } else { "Game art" }),
            "map-unexplored" => return chosen(if self.help.hidden { "Hidden" } else { "Shown" }),
            "map-track" => return chosen(if self.track { "On" } else { "Off" }),
            "map-centre" => return Now::Unknown,
            "japanese-party" | "japanese-foes" => return if views.japanese.is_some() { Now::Unknown } else { Now::Absent },
            _ => {}
        }
        let Some(more) = &views.more else { return Now::Absent };
        let choice = match key {
            "shop-price" | "shop-gear" | "shop-items" if !self.shop_fits => return Now::Absent,
            "map-heading" if views.scene == Scene::Walking => {
                if views.goal.is_some() && draw::quests::any(views) { "Quests" } else if self.whole { "Expanded" } else { "Compact" }
            }
            "party-sheet" if !more.sheets.is_empty() => {
                let member = more.sheets.iter().find(|m| m.id == self.picked).unwrap_or(&more.sheets[0]);
                let tab = match self.tab {
                    Tab::Status => "Stats",
                    Tab::Arts if member.techs.is_empty() && !member.skills.is_empty() => "Skills",
                    Tab::Arts => "Techniques",
                };
                return Now::Chosen(format!("{} · {tab}", draw::look::name_of(more, member.id)));
            }
            "bag" if more.bag.size > 0 => match self.group {
                Group::Use => "Use",
                Group::Gear => "Gear",
                Group::Key => "Story",
            },
            "combinations" if self.fighting && self.found().is_none()
                && more.battle.as_ref().is_some_and(|b| b.choice.is_none() && !b.fighting) => match more.combos_by {
                Some(CombosBy::Setting) => return Now::Unknown,
                by if self.combos == by.is_some() => combinations(by),
                _ => return Now::Unknown,
            },
            _ => return Now::Unknown,
        };
        chosen(choice)
    }

    fn entries(&self) -> Vec<Entry> {
        let views = self.views.as_ref();
        let more = views.and_then(|v| v.more.as_ref());
        let is = |f: fn(&Views) -> bool| views.is_some_and(f);
        let combos = more.is_some_and(|m| !m.combos.is_empty());
        let map = if is(|v| v.shop.is_some()) {
            Entry::new("map", "Shop")
        } else if is(|v| v.scene == Scene::Battle) {
            Entry::new("map", "Battle")
        } else {
            let camp = more.and_then(|m| m.camp.as_ref()).map(|c| draw::shop::camp_title(c.kind));
            let place = views.filter(|v| v.goal.is_some() && v.area.on).and_then(|v| read::doors::map_name(v.area.map));
            Entry::new("map", "Map").label(camp.or(place).map(String::from))
        };
        let mut all = vec![map];
        if combos {
            all.push(Entry::new("battle", "Battle").label(Some("Combos".into())).kind(Kind::Reference));
        }
        all.push(Entry::new("party", "Party"));
        // A Japanese copy's bag is not read.
        if !is(|v| v.japanese.is_some()) {
            all.push(Entry::new("bag", "Items").kind(Kind::Detail));
        }
        if is(draw::quests::any) {
            all.push(Entry::new("quests", "Quests").kind(Kind::Reference));
        }
        all
    }

    fn helper(&self) -> Option<mdpages::beside::Helper> {
        self.views.as_ref()?.shop.as_ref()?.helper.clone()
    }

    fn wanted(&self) -> Option<Wanted> {
        let views = self.views.as_ref()?;
        let scene = if views.shop.is_some() {
            "shop"
        } else if views.scene == Scene::Battle {
            "battle"
        } else {
            ""
        };
        let page = !scene.is_empty() || views.scene == Scene::Walking;
        Some(if page { Wanted { page: "map", scene } } else { Wanted::STAY })
    }

    fn pictures(&self, shelf: &mut Shelf<Ask>) {
        for (name, rows) in ICONS {
            let rows: Vec<&[u8]> = rows.trim().lines().map(str::as_bytes).collect();
            shelf.add(&format!("icon {name}"), draw::look::ICON, draw::look::ICON, |x, y| {
                let letter = rows.get(y).and_then(|row| row.get(x)).copied().unwrap_or(b'.');
                ICON_COLOURS.iter().find(|(name, _)| name.as_bytes() == [letter]).map_or([0; 4], |(_, colour)| hex(colour))
            });
        }
        let Some(colours) = &self.colours else { return };
        for (id, dots) in self.faces.iter().filter(|f| !f.1.is_empty()) {
            shelf.add(&format!("face {id}"), rom::FACE, rom::FACE, |x, y| colours[usize::from(dots[y * rom::FACE + x])]);
        }
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut Page<'a, Act<Ask>>) {
        let Some(views) = &self.views else { return };
        let s = Sight { pages: self, views, room };
        match id {
            "party" => draw::party::party(p, &s),
            "bag" => draw::bag::bag(p, &s),
            "quests" => draw::quests::quests(p, &s),
            "battle" => draw::battle::battle(p, &s),
            _ => match (&views.shop, views.more.as_ref().and_then(|m| m.camp.as_ref())) {
                (Some(shop), _) => draw::shop::shop(p, &s, shop),
                _ if views.scene == Scene::Battle => draw::battle::battle(p, &s),
                (None, Some(camp)) => draw::shop::camp(p, &s, camp),
                _ => draw::map::map(p, s),
            },
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        if !matches!(ask, Ask::Options | Ask::Style | Ask::Unexplored | Ask::Track | Ask::Centre) {
            self.menu = false;
        }
        match ask {
            Ask::Member(id) => {
                self.picked = id;
                return Some("party");
            }
            Ask::Pick(id) => self.picked = id,
            Ask::Tab(tab) => self.tab = tab,
            Ask::Group(group) => self.group = group,
            Ask::Combos(on) => self.combos = on,
            Ask::Map => {}
            Ask::Where => {
                let goal = self.views.as_ref().is_some_and(|v| v.goal.is_some() && draw::quests::any(v));
                if goal {
                    return Some("quests");
                }
                self.whole = !self.whole;
            }
            Ask::Options => {
                self.menu = !self.menu;
                self.whole = false;
            }
            Ask::Style => kept.set(MAP_STYLE, if self.style == MapStyle::Simple { "art" } else { "simple" }),
            Ask::Unexplored => kept.turn(read::UNEXPLORED, !self.help.hidden),
            Ask::Track => kept.turn(TRACK, !self.track),
            Ask::Centre => self.view.centre(),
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
        if ask == Ask::Map {
            self.menu = false;
            self.view.moved(gesture, now);
        }
    }

    fn seen(&self) -> Option<&Cells> {
        self.reader.fog.explored().map(self.reader.number)
    }

    fn state(&mut self) -> String {
        self.reader.fog.save()
    }

    fn set_state(&mut self, state: &str, frame: u64) {
        self.reader.fog.load(Some(state).filter(|s| !s.is_empty()), frame);
        self.reader.reset();
        self.art.reset();
        self.forget_battle();
        self.loaded = true;
        self.changed = true;
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}

/// The factor of the Tweak for battle rewards, told by the routine it puts in place. None for a routine not known here.
fn rewards(rom: &[u8]) -> Option<f64> {
    if rom.len() < 0x3042 || rom.u16(0x303c) != 0x4eb9 {
        return Some(1.0);
    }
    match rom.u32(0x303e) {
        0x2fff40 => Some(2.0),
        0x2fff60 => Some(1.5),
        0x2fff90 => Some(3.0),
        _ => None,
    }
}

/// "#eecc22" as a colour.
fn hex(text: &str) -> Colour {
    let n = u32::from_str_radix(text.trim_start_matches('#'), 16).unwrap_or(0);
    [(n >> 16) as u8, (n >> 8) as u8, n as u8, 255]
}

#[cfg(test)]
mod tests {
    use super::*;
    use mdengine::vdp::Vdp;
    use read::battle::{Battle, Foe, Mark};
    use read::More;

    #[test]
    fn only_a_japanese_copy_has_its_rows_and_no_items() {
        let mut japan = vec![0; 0x200];
        japan[0x180..0x189].copy_from_slice(b"GM G-5524");
        let (ram, vdp) = (vec![0; 0x10000], Vdp::new(false));
        for (rom, japanese) in [(&japan[..], true), (&[][..], false)] {
            let mut kept = Kept::default();
            let mut pages = Pages::new(&kept, 1.5, 0);
            pages.after_frame(&Console { rom, ram: &ram, more: &[], vdp: &vdp, battery: &[], frame: 3 }, &mut kept);
            for key in ["japanese-party", "japanese-foes"] {
                assert_eq!(pages.added_now(key) == Now::Unknown, japanese, "{key}");
            }
            assert_eq!(pages.entries().iter().any(|e| e.id == "bag"), !japanese);
        }
    }

    #[test]
    fn a_changed_choice_counts_no_frame() {
        let mut kept = Kept::default();
        let mut pages = Pages::new(&kept, 1.5, 0);
        let (ram, vdp) = (vec![0; 0x10000], Vdp::new(false));
        let at = Console { rom: &[], ram: &ram, more: &[], vdp: &vdp, battery: &[], frame: 3 };
        assert!(!pages.choices_changed(&at, &mut kept));
        pages.after_frame(&at, &mut kept);
        pages.known.insert(("Foe".into(), "fire"), 2);
        kept.set(MAP_STYLE, "simple");
        assert!(pages.choices_changed(&Console { frame: 90, ..at }, &mut kept));
        assert_eq!(pages.added_now("map-style"), Now::Chosen("Simple".into()));
        assert_eq!((pages.frame, pages.known.len()), (3, 1));
        pages.set_state("", 9);
        assert!(!pages.choices_changed(&at, &mut kept));
    }

    #[test]
    fn a_discovery_ends_after_time_went_back() {
        let mut kept = Kept::default();
        let mut pages = Pages::new(&kept, 1.5, 0);
        let (ram, vdp) = (vec![0; 0x10000], Vdp::new(false));
        let at = |frame| Console { rom: &[], ram: &ram, more: &[], vdp: &vdp, battery: &[], frame };
        pages.after_frame(&at(3), &mut kept);
        let views = pages.views.clone().unwrap();
        for start in [40_000, 4_000] {
            pages.after_frame(&at(start), &mut kept);
            let mut found = |frame, level| {
                let foe = Foe { name: "Foe".into(), elements: vec![Mark { element: "fire", level }], ..Foe::default() };
                let more = More { battle: Some(Battle { foes: vec![foe], ..Battle::default() }), ..More::default() };
                pages.views = Some(Views { more: Some(more), ..views.clone() });
                pages.frame = frame;
                pages.watch_facts();
                pages.found.is_some()
            };
            assert!(!found(start, None));
            assert!(found(start + 4, Some(3)));
            assert!(!found(start + 4 + NEW, Some(3)));
        }
    }
}
