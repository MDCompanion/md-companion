// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Might and Magic: Map, World, Fight, Notes, Party, and Before and after, which exists only
//! while something is being chosen in a shop, a temple, a guild, a training ground or on a member's sheet.
//!
//! `views.rs` reads what the pages show and `draw` lays them out. Every setting is a button that steps through its
//! values. All start as the original game except the quest log, which starts at Seen.
//!
//! The program runs the companion through `Pages::follow`.

pub mod draw;
mod look;
mod scene;

use crate::codex::{CodexView, CODEX_SECTIONS};
use crate::foes::{BattleView, BestiaryView, GearView, FOE_LEVELS};
use crate::gear::MmCompare;
use crate::layout::LayoutView;
use crate::panels::{AutomapView, Square, AUTOMAP_MODES, SIZE};
use crate::places::NOTES_LEVELS;
use crate::quests::{QuestView, QUEST_LEVELS};
use crate::spells::{SpellBookView, SPELL_LEVELS};
use crate::story::{JournalView, JOURNAL_FILTERS};
use crate::town::{HireView, TownView, HIRE_LEVELS};
use crate::views::{Action, Companion, Reader, Settings, SEARCH_MOST};
use crate::walk::WalkView;
use crate::world::{CalendarView, HereView, SkillLine, WorldView};
use draw::style::Sight;
use mdpages::gamestyle::StyleWatch;
use mdpages::map::MapView;
use mdpages::ui::{Colour, Gesture, Land, Look, Page, Tap};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style, Wanted};
use scene::Scenes;
use serde_json::{json, Value};
use shared::follow::Follow;
use std::cell::{Cell, OnceCell, RefCell};
use std::collections::BTreeMap;
use std::sync::Arc;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// The map of the area: a tap picks a square.
    Map,
    /// Unpicks the square.
    Clear,
    /// Opens or closes the list of pins for the picked square.
    Pins(bool),
    /// Puts a pin on the picked square; "" removes the one there.
    Pin(&'static str),
    /// Walks to the picked square, or to one of a town's services.
    Walk,
    WalkTo(Square),
    StopWalk,
    World,
    Fight(Fight),
    /// Opens or closes a foe's card.
    Card(i32),
    Notes(Notes),
    /// Shows the journal without this many of its newest lines.
    Lines(usize),
    /// Opens or closes one of the blacksmith's lists.
    List(&'static str),
    Party(Party),
    /// Picks an item, to compare it with what each member wears.
    Item(i32),
    /// Opens an entry of the codex, or its list with -1.
    Entry(i32),
    /// Opens or closes the on-screen letters of the codex's search, or of the journal's.
    Search(bool),
    SearchJournal(bool),
    Letter(char),
    Erase,
    /// Shows or hides the bonus or curse that the game does not reveal of a carried item.
    Secrets,
    /// Steps a setting to its next value.
    Level(Level),
    Switch(Switch),
    /// Closes the Last time card.
    CarryOn,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Fight {
    Battle,
    Bestiary,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Notes {
    Here,
    Town,
    Journal,
    Quests,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Party {
    Members,
    Spells,
    Hirelings,
    Codex,
}

/// A setting with several values.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Level {
    Automap,
    Foes,
    Place,
    Journal,
    Quests,
    Spells,
    Hirelings,
    Section,
}

impl Level {
    /// Its name in the settings, its value now, and all values with their labels.
    fn facts(self, s: &Settings) -> (&'static str, &'static str, Vec<(&'static str, &'static str)>) {
        macro_rules! words {
            ($list:expr) => {
                $list.iter().map(|l| (l.value, l.label)).collect()
            };
        }
        match self {
            Level::Automap => ("automap", s.automap, words!(AUTOMAP_MODES)),
            Level::Foes => ("foes", s.foes, words!(FOE_LEVELS)),
            Level::Place => ("notes", s.notes, words!(NOTES_LEVELS)),
            Level::Journal => ("journal", s.journal, words!(JOURNAL_FILTERS)),
            Level::Quests => ("quests", s.quests, words!(QUEST_LEVELS)),
            Level::Spells => ("spells", s.spells, words!(SPELL_LEVELS)),
            Level::Hirelings => ("hirelings", s.hirelings, words!(HIRE_LEVELS)),
            Level::Section => ("codexSection", s.codex_section, words!(CODEX_SECTIONS)),
        }
    }

    pub(crate) fn word(self, s: &Settings) -> &'static str {
        let (_, now, all) = self.facts(s);
        all.into_iter().find(|v| v.0 == now).map_or("", |v| v.1)
    }

    fn step(self, s: &Settings) -> Value {
        let (name, now, all) = self.facts(s);
        let at = all.iter().position(|v| v.0 == now).unwrap_or(0);
        json!({ name: all[(at + 1) % all.len()].0 })
    }
}

/// A setting that is on or off.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Switch {
    /// Full layout: the whole area under the walked squares.
    Layout,
    /// Tap to walk.
    Walk,
    /// Item compare.
    Compare,
    Codex,
}

/// The square picked on the map.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Picked {
    pub area: i32,
    pub square: Square,
}

/// Frames between two readings of work RAM.
const EVERY: u64 = 4;
/// Seconds a finger must rest on a square to open its pins.
const HOLD: f64 = 0.5;
/// The side of a square in the map's image, in pixels.
pub(crate) const DOTS: usize = 8;

/// The settings with the words of the two searches.
pub(crate) const CODEX_SEARCH: &str = "codexQuery";
pub(crate) const JOURNAL_SEARCH: &str = "search";

macro_rules! seen {
    ($($name:ident: $view:ty),* $(,)?) => {
        /// The views from one reading of work RAM, each made when a page first asks for it.
        #[derive(Default)]
        struct Seen {
            $($name: OnceCell<$view>,)*
        }

        impl Seen {
            /// Makes the views that `before` has, until one differs; true when none does.
            fn same(&self, before: &Seen, companion: &Companion) -> bool {
                true $(&& before.$name.get().is_none_or(|was| was == self.$name.get_or_init(|| companion.$name())))*
            }
        }

        impl<'a> Sight<'a> {
            $(pub fn $name(&self) -> &'a $view {
                self.pages.seen.$name.get_or_init(|| self.companion.$name())
            })*
        }
    };
}
seen! {
    map: AutomapView, world: WorldView, here: HereView, skills: Vec<SkillLine>, calendar: CalendarView, battle: BattleView,
    bestiary: BestiaryView, gear: GearView, journal: JournalView, quests: QuestView, spells: SpellBookView,
    hirelings: HireView, town: TownView, walk: WalkView, codex: CodexView,
}

/// A map image, made again only when its source data has changed, because each new one is uploaded to the graphics
/// chip.
pub(crate) struct Made<K>(RefCell<Option<(K, Arc<Land>)>>);

impl<K: PartialEq> Made<K> {
    pub fn from(&self, key: K, make: impl FnOnce(&K) -> Option<Land>) -> Option<Arc<Land>> {
        let mut kept = self.0.borrow_mut();
        if kept.as_ref().is_none_or(|k| k.0 != key) {
            *kept = make(&key).map(|land| (key, Arc::new(land)));
        }
        kept.as_ref().map(|k| k.1.clone())
    }
}

pub struct Pages {
    reader: Reader,
    seen: Seen,
    /// The page that `seen` was made for.
    seen_on: &'static str,
    look: StyleWatch,
    /// The look the page was laid out in last.
    worn: Option<Look>,
    /// See `Game::changed`.
    changed: bool,
    /// These two are not in `seen!`: `layout` also needs the ROM, and `compare` decides whether its page exists.
    pub(crate) layout: LayoutView,
    pub(crate) compare: Option<MmCompare>,
    scenes: Scenes,
    /// The page laid out last.
    shown: Cell<&'static str>,
    pub(crate) area: MapView,
    pub(crate) world: MapView,
    /// The map images, kept with the square colours and the sector cells they were made from.
    pub(crate) area_land: Made<Vec<Colour>>,
    pub(crate) world_land: Made<Vec<Vec<i32>>>,
    pub(crate) picked: Option<Picked>,
    pub(crate) pins: bool,
    pub(crate) fight: Fight,
    pub(crate) notes: Notes,
    pub(crate) party: Party,
    /// The foe cards that are open, and the blacksmith's lists that the player opened or closed.
    pub(crate) cards: Vec<i32>,
    pub(crate) lists: BTreeMap<&'static str, bool>,
    /// While the on-screen letters are open: the search they are for, by its setting, and its text.
    typed: Option<(&'static str, String)>,
    /// The page the Last time card came up on, and whether it was closed.
    recap_on: Cell<&'static str>,
    recap_closed: Cell<bool>,
}

/// The ids and titles of the pages, in order.
const PAGES: [(&str, &str); 5] = [("map", "Map"), ("world", "World"), ("fight", "Fight"), ("place", "Notes"), ("party", "Party")];

impl Pages {
    /// `ratio` is that of the screen (`Screen::ratio`).
    pub fn new(ratio: f32) -> Pages {
        Pages {
            reader: Reader::default(),
            seen: Seen::default(),
            seen_on: "",
            look: StyleWatch::default(),
            worn: None,
            changed: true,
            layout: LayoutView::default(),
            compare: None,
            scenes: Scenes::default(),
            shown: Cell::new(""),
            area: MapView::new(ratio),
            world: MapView::new(ratio),
            area_land: Made(RefCell::default()),
            world_land: Made(RefCell::default()),
            picked: None,
            pins: false,
            fight: Fight::Battle,
            notes: Notes::Here,
            party: Party::Members,
            cards: Vec::new(),
            lists: BTreeMap::new(),
            typed: None,
            recap_on: Cell::new(""),
            recap_closed: Cell::new(false),
        }
    }

    pub(crate) fn with_rom(mut self, rom: &[u8]) -> Self {
        if let Some(first) = look::from_rom(rom) {
            self.look.start_with(first);
        }
        self
    }

    /// The companion behind these pages. It must be opened before the first frame.
    pub fn follow(&mut self) -> &mut dyn Follow {
        &mut self.reader
    }

    pub fn companion(&self) -> Option<&Companion> {
        self.reader.companion()
    }

    pub fn is_open(&self, kind: i32) -> bool {
        self.cards.contains(&kind)
    }

    /// Whether one of the blacksmith's lists is open: as the player left it, else only the weapons while the party is
    /// at the smith.
    pub fn is_list_open(&self, title: &str) -> bool {
        let at_the_smith = || self.companion().and_then(|c| c.town().shop).is_some_and(|shop| shop.at);
        self.lists.get(title).copied().unwrap_or_else(|| title == "Weapons" && at_the_smith())
    }

    /// The text of a search, while its on-screen letters are open.
    pub(crate) fn typed(&self, setting: &str) -> Option<&String> {
        self.typed.as_ref().filter(|typed| typed.0 == setting).map(|typed| &typed.1)
    }

    fn act(&mut self, action: Action) {
        if let Some(companion) = self.reader.companion_mut() {
            companion.ask(action);
        }
    }

    fn set(&mut self, settings: Value) {
        self.act(Action::Set(settings));
    }

    fn lines_from(&mut self, from: usize) {
        if let Some(companion) = self.reader.companion_mut() {
            companion.journal_from = from;
        }
    }

    /// Whether the Last time card covers this page. It stays until it is closed or the player goes to another page.
    fn recap_over(&self, page: &'static str) -> bool {
        if self.recap_closed.get() || !self.companion().is_some_and(|c| c.recap.on) {
            return false;
        }
        let first = self.recap_on.get();
        if first.is_empty() {
            self.recap_on.set(page);
        }
        self.recap_closed.set(!first.is_empty() && first != page);
        !self.recap_closed.get()
    }

    /// The square of the area under a point of its map.
    fn square_at(&self, at: [f32; 2]) -> Option<Square> {
        let [x, y] = self.area.place(at)?.map(|dots| dots as i32 / DOTS as i32);
        Some(Square { x, y: SIZE - 1 - y })
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = draw::style::STYLE;
    const STRIP: &'static str = "dashboard";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.look.after_frame(&look::FACTS, c);
        if c.frame % EVERY != EVERY - 1 {
            return;
        }
        let Some(companion) = self.reader.companion_mut() else { return };
        let party = std::mem::take(&mut companion.party);
        companion.observe(c.ram);
        let (layout, compare) = (companion.layout(c.rom), companion.compare());
        self.changed |= party != companion.party || layout != self.layout || compare != self.compare;
        (self.layout, self.compare) = (layout, compare);
        let scene = companion.scene(self.compare.is_some());
        if let Some(picked) = self.picked {
            let map = companion.map();
            if !map.on || map.area != picked.area {
                (self.picked, self.pins) = (None, false);
            }
        }
        if !companion.settings.codex && self.party == Party::Codex {
            self.party = Party::Members;
        }
        let fight_shown = scene == "battle" && {
            let battle = companion.battle();
            battle.on && battle.state != "none"
        };
        let before = std::mem::take(&mut self.seen);
        let page = self.shown.get();
        self.changed |= std::mem::replace(&mut self.seen_on, page) != page || !self.seen.same(&before, companion);
        // A change of scene also picks the matching tab of the page.
        let new = self.scenes.follow(scene, fight_shown, page);
        self.changed |= new.is_some();
        match new {
            Some("fight") => self.fight = Fight::Battle,
            Some("place") => self.notes = Notes::Town,
            Some("party") => self.party = Party::Members,
            _ => {}
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.look()
    }

    fn added_now(&self, key: &str) -> shared::added::Now {
        self.companion().map_or(shared::added::Now::Unknown, |c| crate::added::choice(key, &c.settings))
    }

    fn entries(&self) -> Vec<Entry> {
        let mut all: Vec<Entry> = PAGES.iter().map(|&(id, title)| Entry::new(id, title)).collect();
        if let Some(compare) = &self.compare {
            all.push(Entry::new("compare", "Before and after").label(Some(compare.tab.into())));
        }
        all
    }

    fn wanted(&self) -> Option<Wanted> {
        // `Scenes` gives the page before back itself.
        self.scenes.wanted().or(Some(Wanted::STAY))
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut Page<'a, Act<Ask>>) {
        let Some(companion) = self.companion() else { return };
        let s = Sight { pages: self, companion, settings: &companion.settings, room };
        if id == "dashboard" {
            return draw::dashboard::dashboard(p, &s);
        }
        let known = PAGES.iter().map(|page| page.0).find(|page| *page == id).unwrap_or("compare");
        self.shown.set(known);
        self.scenes.shown(known);
        if self.recap_over(known) {
            return draw::recap::recap(p, &companion.recap);
        }
        match known {
            "map" => draw::map::map(p, s),
            "world" => draw::world::world(p, s),
            "fight" => draw::fight::fight(p, &s),
            "place" => draw::notes::notes(p, &s),
            "party" => draw::party::party(p, &s),
            _ => draw::compare::compare(p, s),
        }
    }

    fn ask(&mut self, ask: Ask, _kept: &mut Kept) -> Option<&'static str> {
        let Some(settings) = self.companion().map(|c| c.settings.clone()) else { return None };
        match ask {
            Ask::Map | Ask::World => {}
            Ask::Clear => (self.picked, self.pins) = (None, false),
            Ask::Pins(open) => self.pins = open && self.picked.is_some(),
            Ask::Pin(text) => {
                if let Some(Picked { area, square: Square { x, y } }) = self.picked {
                    self.act(Action::Note { area, x, y, text: text.into() });
                }
                self.pins = false;
            }
            Ask::Walk => {
                if let Some(Picked { area, square: Square { x, y } }) = self.picked {
                    self.act(Action::Walk { area, x, y });
                }
                self.pins = false;
            }
            Ask::WalkTo(Square { x, y }) => {
                let area = self.companion().map_or(-1, |c| c.town().area);
                self.act(Action::Walk { area, x, y });
            }
            Ask::StopWalk => self.act(Action::StopWalk),
            Ask::Fight(half) => self.fight = half,
            Ask::Card(kind) => match self.cards.iter().position(|&open| open == kind) {
                Some(at) => drop(self.cards.remove(at)),
                None => self.cards.push(kind),
            },
            Ask::Notes(half) => {
                (self.notes, self.typed) = (half, None);
                self.lines_from(0);
            }
            Ask::Lines(from) => self.lines_from(from),
            Ask::List(title) => {
                let open = self.is_list_open(title);
                self.lists.insert(title, !open);
            }
            Ask::Party(Party::Codex) if !settings.codex => self.party = Party::Members,
            Ask::Party(half) => (self.party, self.typed) = (half, None),
            Ask::Item(index) => self.set(json!({ "item": if settings.item == index { 0 } else { index } })),
            Ask::Entry(id) => {
                self.typed = None;
                self.set(json!({ "codexEntry": id }));
            }
            Ask::Search(open) => self.typed = open.then(|| (CODEX_SEARCH, settings.codex_query.clone())),
            Ask::SearchJournal(open) => self.typed = open.then(|| (JOURNAL_SEARCH, settings.search.clone())),
            Ask::Letter(_) | Ask::Erase => {
                let Some((setting, typed)) = &mut self.typed else { return None };
                match ask {
                    Ask::Letter(letter) if typed.chars().count() < SEARCH_MOST => typed.push(letter),
                    Ask::Erase => drop(typed.pop()),
                    _ => {}
                }
                let mut new = json!({ *setting: typed });
                if *setting == CODEX_SEARCH {
                    new["codexEntry"] = json!(-1);
                }
                self.set(new);
            }
            Ask::Secrets => self.act(Action::Secrets),
            Ask::Level(level) => {
                let mut new = level.step(&settings);
                if level == Level::Section {
                    new["codexEntry"] = json!(-1);
                }
                self.set(new);
            }
            Ask::Switch(Switch::Layout) => self.set(json!({ "layout": !settings.layout })),
            Ask::Switch(Switch::Walk) => self.set(json!({ "walk": !settings.walk })),
            Ask::Switch(Switch::Compare) => self.set(json!({ "compare": !settings.compare })),
            Ask::Switch(Switch::Codex) => {
                self.party = if settings.codex { Party::Members } else { Party::Codex };
                self.set(json!({ "codex": !settings.codex, "codexEntry": -1 }));
            }
            Ask::CarryOn => self.recap_closed.set(true),
        }
        self.seen = Seen::default();
        self.changed = true;
        None
    }

    fn tapped(&mut self, ask: Ask, tap: Tap, _kept: &mut Kept) -> Option<&'static str> {
        let map = self.companion().map(|c| c.map()).filter(|map| ask == Ask::Map && map.on);
        if let (Some(map), Some(square)) = (map, self.square_at(tap.at)) {
            let picked = Some(Picked { area: map.area, square });
            self.pins = self.picked == picked || tap.held >= HOLD;
            self.picked = picked;
            self.changed = true;
        }
        None
    }

    fn changed(&mut self) -> bool {
        if self.worn.as_ref() != self.look.look() {
            self.worn = self.look.look().cloned();
            self.changed = true;
        }
        std::mem::take(&mut self.changed)
    }

    fn moved(&mut self, ask: Ask, gesture: Gesture, now: f64) {
        match ask {
            Ask::Map => self.area.moved(gesture, now),
            Ask::World => self.world.moved(gesture, now),
            _ => {}
        }
    }

    fn moving(&self, now: f64) -> bool {
        match self.shown.get() {
            "map" => self.area.moving(now),
            "world" => self.world.moving(now),
            _ => false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_setting_steps_round() {
        let mut s = Settings::from(&Value::Null);
        assert_eq!(Level::Automap.word(&s), "With Cartographer");
        assert_eq!(Level::Automap.step(&s), json!({ "automap": "always" }));
        s.quests = "full";
        assert_eq!(Level::Quests.step(&s), json!({ "quests": "seen" }));
    }

    #[test]
    fn a_page_is_laid_out_again_only_when_it_differs() {
        use crate::views::tests::{around, folder};
        use mdpages::{ui::Screen, Surface};
        let journal = json!({ "entries": [{ "text": "Welcome", "area": 0, "x": 1, "y": 1 }] }).to_string();
        let mut pages = Pages::new(2.0);
        pages.follow().open(&[], 0, around(&folder(&[("journal.json", &journal)])));
        let screen = Screen { width: 1280.0, height: 960.0, unit: 8.0, ratio: 2.0 };
        let mut s = Surface::new(pages, screen, Kept::default()).ok().unwrap();
        let (mut ram, vdp) = (vec![0; 0x10000], mdengine::vdp::Vdp::new(false));
        let mut frame = 3;
        let mut look = |s: &mut Surface<Pages>, ram: &[u8]| {
            s.after_frame(&Console { rom: &[], ram, more: &[], vdp: &vdp, battery: &[], frame }, 0.0);
            frame += 4;
            let changed = s.changed();
            if changed {
                s.show(0.0);
            }
            changed
        };
        s.game.ask(Ask::Notes(Notes::Journal), &mut Kept::default());
        assert!(s.nav.open("place", 0.0));
        assert!(look(&mut s, &ram));
        look(&mut s, &ram);
        assert!(!look(&mut s, &ram) && !look(&mut s, &ram));
        assert!(s.game.seen.journal.get().is_some());
        // The letters search the journal and not the codex.
        s.game.ask(Ask::SearchJournal(true), &mut Kept::default());
        s.game.ask(Ask::Letter('7'), &mut Kept::default());
        assert!(look(&mut s, &ram) && !look(&mut s, &ram));
        let settings = &s.game.companion().unwrap().settings;
        assert_eq!((&*settings.search, &*settings.codex_query), ("7", ""));
        // A member joins: a name of one letter.
        ram[0xce3c..][..2].copy_from_slice(&[1, b'A']);
        assert!(look(&mut s, &ram) && !look(&mut s, &ram));
        // Typing stops at the length that is searched.
        for _ in 0..SEARCH_MOST + 5 {
            s.game.ask(Ask::Letter('a'), &mut Kept::default());
        }
        assert_eq!(s.game.typed(JOURNAL_SEARCH).map(String::len), Some(SEARCH_MOST));
    }
}
