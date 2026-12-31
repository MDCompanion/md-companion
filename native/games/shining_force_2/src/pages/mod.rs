// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Shining Force II: Map, Battle, Force, Promotion, Items, Goals and Log. Over every page stand the
//! place and the gold, or in a battle its round and how many foes are left. After an hour or more away the first page shows
//! what the last session did.

pub mod battle;
pub mod force;
pub mod gear;
pub mod goals;
pub mod items;
pub mod journal;
mod look;
pub mod map;
pub mod promotion;
pub mod style;

use crate::art::{enemy_sprite, member_sprite, picture, Art, Picture, SPELL_ICONS};
use crate::companion::{Companion, Live, Reader};
use crate::model::{Model, Source};
use crate::portraits::member_portrait;
use crate::ram::{BLOCK_PIXELS, MAP_BLOCKS};
use crate::romdata::battle_name;
use crate::seen;
use mdpages::explored::Cells;
use mdpages::gamestyle::StyleWatch;
use mdpages::map::{MapView, UNSEEN};
use mdpages::ui::{thousands, when, Gesture, Land, Look, Page, Tap, Unseen};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Shelf, Style, Wanted};
use shared::follow::Follow;
use std::cell::{Cell, RefCell};
use std::collections::{BTreeSet, HashMap};
use std::sync::Arc;
use style::{ago, button, Sight, P};

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// The map itself, dragged and pinched.
    Map,
    /// Opens the list of places.
    Places(bool),
    Place(i32),
    /// Shows the whole place, or follows the force again.
    Whole,
    /// The battlefield: a tap picks a unit.
    Field,
    Follow,
    Unit(i32),
    TurnStart(usize),
    Member(i32),
    AllMembers,
    StepMember(i32),
    ForcePage(usize),
    Candidate(i32),
    Way(i32),
    Tab(Tab),
    Item(i32),
    Close,
    Client(i32),
    /// Shows or hides what is easily missed.
    Secrets,
    /// Shows or hides the battles' messages.
    Battles,
    Earlier,
    /// Opens or closes the letters for a search.
    Search(bool),
    Letter(char),
    Erase,
    /// Closes the card about the last session.
    CarryOn,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Tab {
    #[default]
    Carried,
    Caravan,
    Shops,
    Smith,
}

/// Which place the Map page shows.
#[derive(Default)]
pub struct Place {
    pub shown: Option<i32>,
    /// When the player chose it, in milliseconds; none while it follows the force.
    chosen: Option<u64>,
    last_here: Option<i32>,
    pub listing: bool,
    /// All of it is shown, or it was moved by hand.
    pub whole: bool,
    pub moved: bool,
}

/// A place that was chosen holds this long against the force entering another.
const HOLDS: u64 = 60_000;

/// The picture of a place or a battlefield, and what it was made from.
#[derive(Default)]
pub struct Laid {
    /// The map or the battle.
    pub shown: Option<i32>,
    source: Option<Source>,
    pub land: Option<Arc<Land>>,
    /// Of a place: what was not seen, how many squares were, and how many the seen part is wide and high.
    pub unseen: Option<Arc<Unseen>>,
    squares: usize,
    pub size: [f32; 2],
}

impl Laid {
    fn is_new(&self, n: i32, source: Option<&Source>) -> bool {
        self.shown != Some(n) || self.source.as_ref() != source
    }
}

/// What was seen of the ground in the game's layout, for the widescreen picture, and what it was made from: the marks of the
/// map and the corner's square.
type Known = (seen::Grid, (i32, i32), Cells);

fn known(grid: &seen::Grid, corner: (i32, i32)) -> Known {
    let side = MAP_BLOCKS * 3;
    let seen = |n: i32| {
        let (x, y) = (n % side / 3 + corner.0, n / side / 3 + corner.1);
        x < MAP_BLOCKS && y < MAP_BLOCKS && grid[(y * MAP_BLOCKS + x) as usize]
    };
    let cells = Cells { width: side as usize, height: side as usize, seen: (0..side * side).map(seen).collect() };
    (grid.clone(), corner, cells)
}

/// A grid of squares, for a place without a copy.
fn plain() -> Option<Land> {
    let side = BLOCK_PIXELS as usize;
    let inside = |at: usize| at % side < side - 3;
    let dot = |x, y| if inside(x) && inside(y) { [0x33, 0x40, 0x5e, 255] } else { UNSEEN };
    Land::from_picture(MAP_BLOCKS as usize * side, MAP_BLOCKS as usize * side, dot)
}

type Pictures = HashMap<Art, Option<Picture>>;

pub struct Pages {
    reader: Reader,
    /// The cartridge, once the first frame has run.
    pub(crate) rom: Vec<u8>,
    look: StyleWatch,
    worn: Option<Look>,
    changed: bool,
    shown_for: u64,
    changes: u64,
    opened: u64,
    /// The page laid out last.
    page: Cell<&'static str>,
    /// The pages whose pictures are gathered: a page opened for the first time is drawn once more with them.
    gathered: RefCell<BTreeSet<&'static str>>,
    art: RefCell<Pictures>,
    pub(crate) map: MapView,
    pub(crate) place: Place,
    pub(crate) laid: Laid,
    known: Option<Known>,
    pub(crate) ground: Laid,
    pub(crate) field: battle::Field,
    battle: Option<i32>,
    /// The unit tapped, and whose turn it was then: the choice ends with the turn.
    pub(crate) picked_unit: Option<i32>,
    picked_in: Option<i32>,
    /// How many upcoming turns to skip after the unit moving now.
    turn_start: usize,
    pub(crate) member: Option<i32>,
    pub(crate) force_page: usize,
    pub(crate) candidate: Option<i32>,
    pub(crate) way: Option<i32>,
    tab: Tab,
    pub(crate) picked: Option<i32>,
    /// The blacksmith's customer, and whom the game's own list marked last.
    pub(crate) client: Option<i32>,
    asked: Option<i32>,
    /// A tap previews another item until the cursor moves or the shop asks its next question.
    marker: Option<(Option<i32>, &'static str)>,
    pub(crate) battles: bool,
    pub(crate) lines: usize,
    pub(crate) search: String,
    pub(crate) typing: bool,
}

const PAGES: [(&str, &str); 7] = [
    ("maps", "Map"),
    ("battle", "Battle"),
    ("party", "Force"),
    ("promotion", "Promotion"),
    ("items", "Items"),
    ("goals", "Goals"),
    ("journal", "Log"),
];

fn on_off(on: bool) -> &'static str {
    if on { "On" } else { "Off" }
}

/// The choice "missable" of `added_now` in a new playthrough, whose record holds no event yet.
pub fn missable_at_first() -> &'static str {
    on_off(Model::default().secrets)
}

/// The page that suits what the game does.
fn page_for(live: &Live) -> Option<&'static str> {
    let scene = live.scene;
    match scene.kind {
        "battle-map" | "battle-scene" => Some("battle"),
        _ if live.battle.is_some() => Some("battle"),
        "shop" => Some("items"),
        "church" if scene.detail.starts_with("promotion") || live.ready && scene.detail != "care" => Some("promotion"),
        "menu" | "church" => Some("party"),
        "exploring" | "conversation" | "scripted" => Some("maps"),
        _ => None,
    }
}

impl Pages {
    pub(crate) fn with_rom(mut self, rom: &[u8]) -> Self {
        if let Some(first) = crate::art::window(rom, &look::FACTS) {
            self.look.start_with(first);
        }
        self
    }

    /// `ratio` is that of the screen (`Screen::ratio`).
    pub fn new(ratio: f32) -> Pages {
        Pages {
            reader: Reader::default(),
            rom: Vec::new(),
            look: StyleWatch::default(),
            worn: None,
            changed: true,
            shown_for: u64::MAX,
            changes: 0,
            opened: 0,
            page: Cell::new("maps"),
            gathered: RefCell::default(),
            art: RefCell::default(),
            map: MapView::new(ratio),
            place: Place::default(),
            laid: Laid::default(),
            known: None,
            ground: Laid::default(),
            field: battle::Field::default(),
            battle: None,
            picked_unit: None,
            picked_in: None,
            turn_start: 0,
            member: None,
            force_page: 0,
            candidate: None,
            way: None,
            tab: Tab::default(),
            picked: None,
            client: None,
            asked: None,
            marker: None,
            battles: false,
            lines: journal::SHOWN,
            search: String::new(),
            typing: false,
        }
    }

    pub fn follow(&mut self) -> &mut dyn Follow {
        &mut self.reader
    }

    pub fn companion(&self) -> Option<&Companion> {
        self.reader.0.as_ref()
    }

    /// The part of the Items page that is open; at the blacksmith's it is his.
    pub(crate) fn tab(&self) -> Tab {
        let at_smith = |c: &Companion| c.live.scene.kind == "shop" && c.live.scene.detail.starts_with("blacksmith");
        if self.companion().is_some_and(at_smith) { Tab::Smith } else { self.tab }
    }

    /// What the player chose gives way when the game moves on.
    fn sync(&mut self) {
        let Some(c) = &mut self.reader.0 else { return };
        if std::mem::take(&mut c.reset_picks) {
            self.picked_unit = None;
            self.picked = None;
            self.marker = None;
            self.asked = None;
            self.client = None;
            self.candidate = None;
            self.changed = true;
        }
        let live = &c.live;
        let battle = live.battle.as_ref();
        if battle.map(|b| b.index) != self.battle {
            self.battle = battle.map(|b| b.index);
            self.field.reset();
            self.picked_unit = None;
        }
        let gone = |n: i32| battle.is_none_or(|b| b.turn != self.picked_in || b.unit(n).is_none_or(|u| u.hp == 0));
        self.picked_unit = self.picked_unit.filter(|&n| !gone(n));
        let marker = live.shop.as_ref().map(|s| (s.chosen, live.scene.detail));
        if marker != self.marker {
            self.marker = marker;
            self.picked = marker.and_then(|(chosen, _)| chosen);
            self.changed = true;
        }
        // Whom the game's own list marks; a member tapped holds until it marks another.
        if live.marked.is_some() && live.marked != self.asked {
            match live.scene.kind {
                "church" => self.candidate = live.marked,
                "shop" if live.scene.detail.starts_with("blacksmith") => self.client = live.marked,
                _ => {}
            }
        }
        self.asked = live.marked;
        let opened = c.opened;
        if opened != self.opened {
            self.opened = opened;
            self.place = Place::default();
            (self.laid, self.ground) = (Laid::default(), Laid::default());
            self.lines = journal::SHOWN;
        }
        // The place the force is in, once some of it was seen.
        let place = &mut self.place;
        let known = |n: &i32| c.model.maps.get(n).is_some_and(|m| m.squares > 0);
        let here = Some(live.map).filter(|n| c.playing && known(n));
        let held = place.chosen.is_some_and(|at| c.now() < at + HOLDS);
        if place.shown.is_none_or(|n| !known(&n)) || here.is_some() && here != place.last_here && !held {
            let latest = || c.model.maps.iter().filter(|(n, _)| known(n)).max_by_key(|(_, m)| m.last_at).map(|(n, _)| *n);
            let to = here.or_else(latest).filter(|_| c.playing);
            if to != place.shown {
                (place.whole, place.moved) = (false, false);
            }
            (place.shown, place.chosen) = (to, None);
        }
        place.last_here = here.or(place.last_here);
    }

    /// Makes the picture of the place on show, and of the battlefield, again when its copy has changed.
    fn lay(&mut self) {
        let Some(c) = &self.reader.0 else { return };
        if let Some(b) = &c.live.battle {
            let source = c.model.fields.get(&b.index);
            if self.ground.is_new(b.index, source) {
                let land = c.drawing(source).and_then(|d| d.land(b.area.width, b.area.height));
                self.ground = Laid { shown: Some(b.index), source: source.cloned(), land: land.map(Arc::new), ..Laid::default() };
                self.changed = true;
            }
        }
        let Some((n, m)) = self.place.shown.and_then(|n| Some((n, c.model.maps.get(&n)?))) else { return };
        let source = c.model.pictures.get(&n);
        if self.laid.is_new(n, source) {
            let land = c.drawing(source).and_then(|d| d.land(MAP_BLOCKS, MAP_BLOCKS)).or_else(plain);
            self.laid = Laid { shown: Some(n), source: source.cloned(), land: land.map(Arc::new), ..Laid::default() };
            self.changed = true;
        }
        if self.laid.squares != m.squares {
            self.laid.squares = m.squares;
            self.laid.unseen = Unseen::new(MAP_BLOCKS as usize, m.seen.iter().copied()).map(Arc::new);
            self.laid.size = m.bounds.map_or([1.0; 2], |b| [(b.x1 - b.x0 + 1) as f32, (b.y1 - b.y0 + 1) as f32]);
        }
    }

    /// The game's pictures that this page shows.
    fn wanted_art(&self, c: &Companion) -> BTreeSet<Art> {
        let mut all = BTreeSet::new();
        let roster = || c.model.roster.values();
        let faces = || roster().map(|m| Art::Portrait(member_portrait(m.index, m.class)));
        let icons = |items: &[i32]| items.iter().map(|&n| Art::Icon(n)).collect::<Vec<_>>();
        let leader = c.model.roster.get(&0).map(|m| Art::Sprite(member_sprite(&self.rom, 0, m.class)));
        for &page in self.gathered.borrow().iter() {
            match page {
                "maps" => all.extend(leader),
                "battle" => {
                    for u in c.live.battle.iter().flat_map(|b| &b.units) {
                        all.insert(Art::Sprite(if u.is_enemy() { enemy_sprite(&self.rom, u.kind) } else { member_sprite(&self.rom, u.combatant, u.kind) }));
                        all.extend(u.spells.iter().map(|s| Art::Icon(SPELL_ICONS + s.index)));
                    }
                    all.extend(faces());
                }
                "party" => {
                    all.extend(faces());
                    for m in roster() {
                        all.extend(m.items.iter().map(|i| Art::Icon(i.index)));
                        all.extend(m.spells.iter().map(|s| Art::Icon(SPELL_ICONS + s.index)));
                    }
                }
                "promotion" => all.extend(faces()),
                "items" => {
                    all.extend(faces());
                    for m in roster() {
                        all.insert(Art::Sprite(member_sprite(&self.rom, m.index, m.class)));
                        all.extend(m.items.iter().map(|i| Art::Icon(i.index)));
                    }
                    all.extend(icons(&c.model.storage));
                    c.model.shops.iter().for_each(|s| all.extend(icons(&s.items)));
                    c.live.shop.iter().for_each(|s| all.extend(icons(&s.items)));
                    all.insert(Art::Icon(crate::guide::MITHRIL));
                    all.extend(c.shown.smith.iter().flat_map(|s| &s.forgings).flat_map(|f| &f.weapons).map(|w| Art::Icon(w.item)));
                }
                "goals" if c.model.secrets => {
                    all.extend(crate::story::recruits_now(&c.ram).iter().map(|r| Art::Portrait(r.0)));
                    let hints = crate::story::hints_now(&c.ram);
                    all.extend(c.finds.iter().filter(|f| hints.iter().any(|h| h.0.flag == f.flag)).map(|f| Art::Icon(f.item)));
                }
                "journal" => all.extend(c.model.journal.iter().filter_map(|l| l.speaker).map(Art::Portrait)),
                _ => {}
            }
        }
        all
    }
}

/// What a page says until a game is under way.
fn waiting(page: &str) -> &'static str {
    match page {
        "party" | "promotion" => "Start a game to see the Force.",
        "items" => "Items appear during play.",
        "goals" => "Start a game to see your next goal.",
        _ => "The map fills in as you walk.",
    }
}

fn status(p: &mut P, s: &Sight) {
    let live = s.live();
    let place = match &live.battle {
        _ if !s.c.playing => "Waiting for the game".into(),
        Some(b) => battle_name(b.index),
        None => s.map_label(live.map),
    };
    p.el("div", &["where"], |p| {
        p.say("b", &["cut"], &place);
        match &live.battle {
            _ if !s.c.playing => {}
            None => p.say("span", &["gold"], &format!("{} gold", thousands(live.money))),
            Some(b) => {
                let round = if b.round > 0 { format!("Round {}, ", b.round) } else { String::new() };
                let words = match b.foes_left() {
                    0 => "Won".into(),
                    1 => format!("{round}1 foe left"),
                    n => format!("{round}{n} foes left"),
                };
                p.say("span", &[], &words);
            }
        }
    });
}

/// What the last session did.
fn recap(p: &mut P, s: &Sight, r: &crate::model::Recap) {
    let list = |words: Vec<String>| words.join(", ");
    let result = |r: &str| match r {
        "in progress" | "interrupted" => "not finished".to_string(),
        r => r.into(),
    };
    p.el("div", &["recap scroll"], |p| {
        p.say("h2", &[], &format!("Last time, {}", ago(s.c.now(), r.to)));
        if !r.battles.is_empty() {
            p.say("div", &[], &format!("Battles: {}", list(r.battles.iter().map(|(b, how)| format!("{} ({})", battle_name(*b), result(how))).collect())));
        }
        if !r.joined.is_empty() {
            p.say("div", &[], &format!("Joined: {}", list(r.joined.iter().map(|m| s.member(*m)).collect())));
        }
        if !r.levels.is_empty() {
            p.say("div", &[], &format!("Levels: {}", list(r.levels.iter().map(|(m, level)| format!("{} to {level}", s.member(*m))).collect())));
        }
        if !r.maps.is_empty() {
            p.say("div", &[], &format!("Places: {}", list(r.maps.iter().map(|m| s.map_label(*m)).collect())));
        }
        if r.saves > 0 {
            p.say("div", &[], &format!("Saved the game {} time{}", r.saves, if r.saves == 1 { "" } else { "s" }));
        }
        p.say("div", &[], &format!("{} new line{} in the Log", r.lines, if r.lines == 1 { "" } else { "s" }));
        if !r.last_lines.is_empty() {
            p.say("div", &["gold"], "The last lines:");
        }
        for l in &r.last_lines {
            p.el("div", &[], |p| {
                if let Some(speaker) = l.speaker {
                    p.say("b", &["gold"], &format!("{}: ", s.speaker(speaker)));
                }
                p.text(&l.text.replace('\n', " "));
            });
        }
    });
    button(p, &[], Ask::CarryOn, "Carry on");
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = style::STYLE;
    const HIDES_UNSEEN: bool = true;

    fn added_now(&self, key: &str) -> Now {
        if matches!(
            key,
            "panel-promotion" | "timing" | "class" | "class-changes" | "promotion-item" | "smith-odds"
                | "gear" | "shops" | "item-details" | "compare" | "shop-cost" | "chests" | "magic" | "objective"
        ) && !crate::romdata::tables_fit(&self.rom) {
            return Now::Absent;
        }
        let Some(c) = self.companion().filter(|c| c.recap.is_none()) else { return Now::Unknown };
        let choice = match key {
            "missable" if c.playing => on_off(c.model.secrets),
            "battle-messages" => on_off(self.battles),
            "search" if !self.search.trim().is_empty() => "Filtered",
            "whole-map" if c.playing && self.place.shown.is_some() && !self.place.listing => {
                if self.place.moved { "Manual" } else if self.place.whole { "Whole" } else { return Now::Unknown }
            }
            "field-view" if c.live.battle.is_some() => if self.field.by_hand() { "Manual" } else { "Follow" },
            "member" if c.playing && !c.model.roster.is_empty() => {
                if self.member.is_some_and(|n| c.model.roster.contains_key(&n)) { "Details" } else { "Roster" }
            }
            "class" if c.playing => {
                let shown = c.shown.promotions.iter().min_by_key(|m| (Some(m.member) != self.candidate, !m.ready));
                let Some(m) = shown.filter(|m| m.ways.len() > 1) else { return Now::Unknown };
                let way = m.ways.iter().find(|w| Some(w.to) == self.way).unwrap_or(&m.ways[0]);
                return Now::Chosen(crate::romdata::class_name(way.to));
            }
            "inventory" if c.playing && c.live.shop.is_none() => match self.tab() {
                Tab::Carried => "Carried",
                Tab::Caravan => "Caravan",
                Tab::Shops => "Shops",
                Tab::Smith => "Smith",
            },
            _ => return Now::Unknown,
        };
        Now::Chosen(choice.into())
    }

    fn seen(&self) -> Option<&Cells> {
        self.known.as_ref().map(|(.., cells)| cells)
    }

    fn after_frame(&mut self, console: &Console, _kept: &mut Kept) {
        self.look.after_frame(&look::FACTS, console);
        if self.rom.len() != console.rom.len() {
            self.rom = console.rom.into();
        }
        let Some(c) = &mut self.reader.0 else { return };
        c.battery(console.rom, console.ram, console.battery);
        if !c.looked() {
            return;
        }
        let before = std::mem::take(&mut c.live);
        c.live.scene = before.scene;
        c.refresh(console.rom, &mut self.shown_for);
        let turn = |live: &Live| live.battle.as_ref().map(|b| (b.index, b.round, b.turn, b.order_known));
        if c.reset_picks || turn(&before) != turn(&c.live) {
            self.turn_start = 0;
            // The last actor can go first next round. Zero means the round is unknown.
            if let (Some(old), Some(new)) = (&before.battle, &c.live.battle) {
                if old.round > 0 && new.round > old.round {
                    self.picked_unit = None;
                }
            }
        }
        self.changed |= before != c.live || self.changes != c.changes;
        self.changes = c.changes;
        let ground = c.ground_seen();
        if ground != self.known.as_ref().map(|(grid, corner, _)| (grid, *corner)) {
            self.known = ground.map(|(grid, corner)| known(grid, corner));
        }
        self.sync();
        self.lay();
    }

    fn look(&self) -> Option<&Look> {
        self.look.look()
    }

    fn entries(&self) -> Vec<Entry> {
        PAGES.iter().map(|&(id, title)| Entry::new(id, title)).collect()
    }

    fn wanted(&self) -> Option<Wanted> {
        let c = self.companion().filter(|c| c.playing)?;
        Some(page_for(&c.live).map_or(Wanted::STAY, |page| Wanted { page, scene: "" }))
    }

    fn pictures(&self, shelf: &mut Shelf<Ask>) {
        let Some(c) = self.companion() else { return };
        self.gathered.borrow_mut().insert(self.page.get());
        let mut made = self.art.borrow_mut();
        for art in self.wanted_art(c) {
            if let Some(picture) = made.entry(art).or_insert_with(|| picture(&self.rom, art)) {
                shelf.add(&art.name(), picture.width, picture.height, |x, y| picture.dots[y * picture.width + x]);
            }
        }
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut Page<'a, Act<Ask>>) {
        let Some(c) = self.companion() else { return };
        let s = Sight { pages: self, c, room };
        let id = PAGES.iter().map(|page| page.0).find(|page| *page == id).unwrap_or("maps");
        self.page.set(id);
        let narrow = room.width < room.height || room.units() < 115.0;
        p.el("div", &["sf"], |p| {
            status(p, &s);
            p.el("div", &["body", when(narrow, "narrow")], |p| {
                if let Some(r) = &c.recap {
                    return recap(p, &s, r);
                }
                match id {
                    // These two ask for a game themselves: the Battle page has its own words, and the Log keeps its search.
                    "battle" => battle::battle(p, s),
                    "journal" => journal::journal(p, &s),
                    // The others would show the playthrough before as if it were this one.
                    _ if !c.playing => p.say("p", &[], waiting(id)),
                    "party" => force::force(p, &s),
                    "promotion" => promotion::promotion(p, &s),
                    "items" => items::items(p, &s),
                    "goals" => goals::goals(p, &s),
                    _ => map::map(p, s),
                }
            });
        });
    }

    fn ask(&mut self, ask: Ask, _kept: &mut Kept) -> Option<&'static str> {
        self.changed = true;
        match ask {
            Ask::Map | Ask::Field => {}
            Ask::Places(open) => self.place.listing = open,
            Ask::Place(n) => {
                let here = self.companion().map(|c| (c.live.map, c.now()));
                self.place = Place {
                    shown: Some(n),
                    chosen: here.filter(|h| h.0 != n).map(|h| h.1),
                    last_here: self.place.last_here,
                    ..Place::default()
                };
                self.lay();
            }
            Ask::Whole => {
                let whole = !(self.place.whole || self.place.moved);
                self.map.zoom_to(whole);
                (self.place.whole, self.place.moved) = (whole, false);
            }
            Ask::Follow => self.field.reset(),
            Ask::TurnStart(n) => self.turn_start = n,
            Ask::Unit(n) => {
                self.picked_unit = if self.picked_unit == Some(n) { None } else { Some(n) };
                self.picked_in = self.companion().and_then(|c| c.live.battle.as_ref()).and_then(|b| b.turn);
            }
            Ask::Member(n) => self.member = Some(n),
            Ask::AllMembers => self.member = None,
            Ask::StepMember(by) => {
                let c = self.companion()?;
                let ids = |active: bool| c.model.roster.values().filter(move |m| m.active == active).map(|m| m.index);
                let all: Vec<i32> = ids(true).chain(ids(false)).collect();
                let at = all.iter().position(|n| Some(*n) == self.member)? as i32;
                self.member = Some(all[(at + by).rem_euclid(all.len() as i32) as usize]);
            }
            Ask::ForcePage(n) => self.force_page = n,
            Ask::Candidate(n) => self.candidate = Some(n),
            Ask::Way(n) => self.way = Some(n),
            Ask::Tab(tab) => (self.tab, self.picked) = (tab, None),
            Ask::Item(n) => self.picked = Some(n),
            Ask::Close => self.picked = None,
            Ask::Client(n) => self.client = Some(n),
            Ask::Secrets => {
                if let Some(c) = &mut self.reader.0 {
                    c.set_secrets(&self.rom, !c.model.secrets);
                }
            }
            Ask::Battles => self.battles = !self.battles,
            Ask::Earlier => self.lines += journal::SHOWN,
            Ask::Search(open) => self.typing = open,
            Ask::Letter(letter) => self.search.push(letter),
            Ask::Erase => drop(self.search.pop()),
            Ask::CarryOn => {
                if let Some(c) = &mut self.reader.0 {
                    c.close_recap();
                }
            }
        }
        None
    }

    fn tapped(&mut self, ask: Ask, tap: Tap, kept: &mut Kept) -> Option<&'static str> {
        if ask == Ask::Field {
            let at = self.field.square(tap.at);
            let b = self.companion().and_then(|c| c.live.battle.as_ref());
            let unit = b.and_then(|b| battle::seen_on(b, at));
            match unit {
                Some(n) => drop(self.ask(Ask::Unit(n), kept)),
                None => self.picked_unit = None,
            }
        }
        self.changed = true;
        None
    }

    fn changed(&mut self) -> bool {
        if self.worn.as_ref() != self.look.look() {
            self.worn = self.look.look().cloned();
            self.changed = true;
        }
        std::mem::take(&mut self.changed) | !self.gathered.borrow().contains(self.page.get())
    }

    fn moved(&mut self, ask: Ask, gesture: Gesture, now: f64) {
        match ask {
            Ask::Map => {
                self.map.moved(gesture, now);
                self.place.moved = true;
            }
            Ask::Field => self.field.moved(gesture),
            _ => {}
        }
        self.changed = true;
    }

    fn moving(&self, now: f64) -> bool {
        self.page.get() == "maps" && self.map.moving(now)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::decode::Member;
    use crate::log::tests::Memory;
    use mdpages::ui::{Screen, Way};
    use shared::follow::Around;

    /// A handheld's lower screen, with a playthrough of made-up members and no cartridge behind it.
    fn surface() -> mdpages::Surface<Pages> {
        let around = Around { notes: Box::new(Memory::default()), random: Box::new(|_: &mut [u8]| {}) };
        let mut c = Companion::open(&[], 0, around);
        c.model.roster.insert(0, Member { name: "Testa".into(), level: 1, hp: 1, hp_max: 1, active: true, ..Member::default() });
        let screen = Screen { width: 1240.0, height: 1080.0, unit: 8.13, ratio: 2.23 };
        let mut surface = mdpages::Surface::new(Pages::new(screen.ratio), screen, Kept::default()).unwrap();
        surface.game.reader.0 = Some(c);
        surface
    }

    #[test]
    fn no_page_shows_the_playthrough_before_at_the_title() {
        let mut surface = surface();
        for (id, _) in PAGES.iter().filter(|p| !matches!(p.0, "battle" | "journal")) {
            let said = surface.alone(id, 0.0).unwrap().said();
            assert!(said.contains(waiting(id)) && !said.contains("Testa"), "{id}: {said}");
        }
        assert!(matches!(surface.game.added_now("member"), Now::Unknown));
        surface.game.reader.0.as_mut().unwrap().playing = true;
        let said = surface.alone("party", 0.0).unwrap().said();
        assert!(said.contains("Testa") && !said.contains(waiting("party")), "{said}");
    }

    #[test]
    fn a_pad_reaches_every_digit_of_the_search() {
        let mut surface = surface();
        surface.game.typing = true;
        let mut ui = surface.alone("journal", 0.0).unwrap();
        // To the Search button, then down to the digits.
        ui.step(Way::Down);
        ui.step(Way::Down);
        let mut digits = BTreeSet::new();
        for way in [[Way::Left; 10], [Way::Right; 10]].concat() {
            if let Some(Act::Do(Ask::Letter(key))) = ui.focused() {
                assert!(key.is_ascii_digit(), "{key}");
                digits.insert(key);
            }
            ui.step(way);
        }
        assert_eq!(digits.len(), 10);
        ui.step(Way::Down);
        assert!(matches!(ui.focused(), Some(Act::Do(Ask::Letter('a'..='j')))));
    }
}
