// SPDX-License-Identifier: GPL-3.0-only
//! Might and Magic II's companion: work-RAM snapshots in, the view of every page out, with the records it keeps
//! between sessions (the automap with its notes, the foes met and so on) and the settings its pages obey.
//!
//! A page asks for the part it shows (`Companion::battle`, `Companion::gear` and so on); `Companion::views` is all of
//! them at once.

use crate::codex::{codex_section, codex_view, CodexSources, CodexView};
use crate::flags::flag_set;
use crate::foes::{battle_view, bestiary_view, foe_level, gear_view, read_tables, Bestiary, BattleView, BestiaryView, Foe, GearView, Tables};
use crate::gear::{blow_odds, compare_view, focus_of, At, Counters, Focus, GearSource, MmCompare};
use crate::layout::{layout_view, LayoutView};
use crate::mend::{marked, mend_automap, mend_hirelings, open_record, way_before};
use crate::panels::{area_of, automap_mode, calendar_of, is_demo, on_map, party_view, plain_words, whole, Automap, AutomapView, MemberView, Square};
use crate::places::{is_town, notes_level};
use crate::prices::{price_view, read_price_tables, PriceTables};
use crate::quests::{quest_level, quest_view, QuestStepFlag, QuestView};
use crate::spells::{spell_book_view, spell_level, spell_names, spell_odds, spell_rules, suit_lines, Here, SpellBookView, SpellRule};
use crate::story::{journal_filter, journal_view, recap_view, Journal, JournalView, LastTime, RecapView, JOURNAL_FILE, LAST_TIME_EVERY_MS, LAST_TIME_FILE};
use crate::town::{hire_level, hire_view, has_shop_lists, scene_of, town_view, Goods, HireRecord, HireView, TownView};
use crate::walk::{pose_of, walk_refusal, way_for, WalkView, Walker};
use crate::walks::Walks;
use crate::watch::{Did, Watch};
use crate::world::{calendar_view, here_view, skills_check, world_view, CalendarView, HereView, SkillLine, WorldView};
use serde_json::{json, Value};
use shared::follow::{Around, Follow, Frame, Records};
use shared::View;

/// The names the records are saved under.
pub const AUTOMAP_FILE: &str = "automap.json";
pub const BESTIARY_FILE: &str = "bestiary.json";
pub const SETTINGS_FILE: &str = "settings.json";
pub const HIRELINGS_FILE: &str = "hirelings.json";

/// The settings the pages obey. All start as the original game but the quest log, which starts at Seen.
#[derive(Clone, Debug, PartialEq)]
pub struct Settings {
    pub automap: &'static str,
    /// Full layout (layout.rs): the whole area under the walked squares.
    pub layout: bool,
    pub notes: &'static str,
    pub foes: &'static str,
    pub compare: bool,
    /// The item picked for the compare, or 0.
    pub item: i32,
    /// Show, in the before-and-after table, the bonus or curse of a carried item that the game does not reveal.
    pub secrets: bool,
    /// The quest log's reveal level: Seen (only what the party has met) unless asked.
    pub quests: &'static str,
    /// The journal: every line, or those of this area.
    pub journal: &'static str,
    /// Words that the journal's lines must hold ("" for all).
    pub search: String,
    /// The spell book: off, the spells known, or those and where the rest are sold.
    pub spells: &'static str,
    /// The hireling roster: off, the ones met, or all 24.
    pub hirelings: &'static str,
    /// Tap to walk (towns only).
    pub walk: bool,
    /// The codex (codex.rs), then its section, the words searched for and the entry opened (-1 for none).
    pub codex: bool,
    pub codex_section: &'static str,
    pub codex_query: String,
    pub codex_entry: i32,
}
say::fields!(Settings {
    automap, layout, notes, foes, compare, item, secrets, quests, journal, search, spells, hirelings, walk, codex, codex_section,
    codex_query, codex_entry
});

/// The most letters of a search: typing stops here, and kept words are cut to it.
pub(crate) const SEARCH_MOST: usize = 40;

impl Settings {
    /// Settings from a saved record. An unknown value becomes its default.
    pub fn from(saved: &Value) -> Self {
        let text = |name: &str| saved[name].as_str();
        let on = |name: &str| saved[name] == true || text(name) == Some("on");
        let words = |name: &str| plain_words(text(name).unwrap_or(""), SEARCH_MOST);
        let number = |name: &str, least: i32, none: i32| whole(&saved[name]).filter(|n| (least..256).contains(n)).unwrap_or(none);
        Settings {
            automap: automap_mode(text("automap")),
            layout: on("layout"),
            notes: notes_level(text("notes")),
            foes: foe_level(text("foes")),
            compare: on("compare"),
            item: number("item", 1, 0),
            secrets: saved["secrets"] == true,
            quests: quest_level(text("quests")),
            journal: journal_filter(text("journal")),
            search: words("search"),
            spells: spell_level(text("spells")),
            hirelings: hire_level(text("hirelings")),
            walk: on("walk"),
            codex: on("codex"),
            codex_section: codex_section(text("codexSection")),
            codex_query: words("codexQuery"),
            codex_entry: number("codexEntry", 0, -1),
        }
    }

    pub fn save(&self) -> Value {
        json!({
            "automap": self.automap, "layout": self.layout, "notes": self.notes, "foes": self.foes, "compare": self.compare,
            "item": self.item, "secrets": self.secrets, "quests": self.quests, "journal": self.journal, "search": self.search,
            "spells": self.spells, "hirelings": self.hirelings, "walk": self.walk, "codex": self.codex,
            "codexSection": self.codex_section, "codexQuery": self.codex_query, "codexEntry": self.codex_entry,
        })
    }

    /// A copy with `changes` applied, by the settings' names.
    fn with(&self, changes: &Value) -> Self {
        let mut all = self.save();
        for (name, value) in changes.as_object().into_iter().flatten() {
            all[name] = value.clone();
        }
        Self::from(&all)
    }
}

pub struct CompanionViews {
    pub battle: BattleView,
    pub bestiary: BestiaryView,
    pub gear: GearView,
    /// The before-and-after table for what the player is choosing (gear.rs), or None.
    pub compare: Option<MmCompare>,
    pub party: Vec<MemberView>,
    pub automap: AutomapView,
    /// The whole area, for drawing only: routes and Tap to walk use `automap`.
    pub layout: LayoutView,
    pub world: WorldView,
    pub skills: Vec<SkillLine>,
    pub here: HereView,
    pub calendar: CalendarView,
    pub journal: JournalView,
    pub quests: QuestView,
    /// The "Last time" card, when the player was away an hour or more before this session.
    pub recap: RecapView,
    /// What the party is doing ("walking", "town" at a town's service, "battle", "rest", "choosing", "none"): the second screen follows it.
    pub scene: &'static str,
    pub spells: SpellBookView,
    pub hirelings: HireView,
    pub town: TownView,
    /// Tap to walk: the setting, whether a walk can be asked for here, and the walk under way (walk.rs).
    pub walk: WalkView,
    /// The codex (codex.rs); with the Codex setting off it is the empty view and nothing shows it.
    pub codex: CodexView,
    pub settings: Settings,
}
say::fields!(CompanionViews {
    battle, bestiary, gear, compare, party, automap, layout, world, skills, here, calendar, journal, quests, recap, scene, spells,
    hirelings, town, walk, codex, settings
});

/// The pins to choose from on a touch screen, where a note cannot be typed.
pub static STOCK_PINS: &[&'static str] = &["locked", "come back", "danger", "shop", "quest"];

/// What a page may ask of the companion.
pub enum Action {
    /// Writes, replaces or (with empty text) removes the note or pin on a square.
    Note { area: i32, x: i32, y: i32, text: String },
    /// Settings by their names, each with its new value.
    Set(Value),
    /// Tap to walk: walk to a square of the area the party is in, or stop the walk under way.
    Walk { area: i32, x: i32, y: i32 },
    StopWalk,
    /// Shows, or hides again, the bonus or curse of a carried item.
    Secrets,
}

impl Action {
    fn from(asked: &Value) -> Option<Self> {
        let number = |name: &str| whole(&asked[name]);
        Some(match asked["kind"].as_str()? {
            "note" => Action::Note { area: number("area")?, x: number("x")?, y: number("y")?, text: asked["text"].as_str()?.into() },
            "set" => Action::Set(asked["settings"].as_object()?.clone().into()),
            "walk" => Action::Walk { area: number("area")?, x: number("x")?, y: number("y")? },
            "stopwalk" => Action::StopWalk,
            "secrets" => Action::Secrets,
            _ => return None,
        })
    }
}

/// What is read once from the player's own ROM. Each is None when the ROM does not hold it where expected.
struct FromRom {
    /// The foe and item tables.
    tables: Option<Tables>,
    spell_names: Option<Vec<String>>,
    spell_rules: Vec<SpellRule>,
    /// The temples' and training grounds' price tables.
    prices: Option<PriceTables>,
    /// What the shops, guilds and temples sell.
    counters: Option<Counters>,
}

impl FromRom {
    fn read(rom: &[u8]) -> Self {
        let tables = read_tables(rom);
        let counters = tables.as_ref().and_then(|t| Some(Counters::read(rom)).filter(|c| has_shop_lists(c, t)));
        FromRom { tables, spell_names: spell_names(rom), spell_rules: spell_rules(rom), prices: read_price_tables(rom), counters }
    }

    fn spell_names(&self) -> Option<&[String]> {
        self.spell_names.as_deref()
    }

    fn goods(&self) -> Option<(&Tables, &Counters)> {
        self.tables.as_ref().zip(self.counters.as_ref())
    }
}

pub struct Companion {
    from_rom: FromRom,
    records: Records,
    random: Box<dyn FnMut(&mut [u8])>,
    pub settings: Settings,
    pub automap: Automap,
    /// Who walked where in this playthrough (walks.rs), kept whether Full layout is on or off.
    visits: Walks,
    watch: Watch,
    pub bestiary: Bestiary,
    pub journal: Journal,
    /// How many of the journal's newest lines its view passes over.
    pub journal_from: usize,
    pub hires: HireRecord,
    /// Tap to walk: the one walk under way.
    walker: Walker,
    /// What the player was choosing at the last snapshot.
    focus: Option<Focus>,
    pub party: Vec<MemberView>,
    /// The latest snapshot of work RAM with a game in it; the title's demonstration counts for none.
    ram: Option<Vec<u8>>,
    /// The town the party is in, or was in last (-1 before one).
    last_town: i32,
    /// The last line of the journal that was searched for hirelings.
    last_line: Option<crate::story::JournalEntry>,
    /// The card for this session, made once from what was kept when the companion opened.
    pub recap: RecapView,
    last_time: Option<LastTime>,
    last_time_kept_at: Option<i64>,
    /// The record of last time as it was saved; `visits` in it is the number of the record of walked squares in use.
    last_time_kept: Value,
    /// The file names of the two records that may have been repaired (mend.rs).
    automap_file: String,
    hires_file: String,
    /// The line that says which records could not be read, and so are not saved; "" when all could.
    pub unsaved: String,
    now: u64,
}

/// The number of the record of walked squares that was noted last; 0 for none.
fn walks_known(last_time: &Value) -> i64 {
    last_time["visits"].as_i64().filter(|&n| n > 0).unwrap_or(0)
}

impl Companion {
    pub fn open(rom: &[u8], now: u64, around: Around) -> Self {
        let mut records = Records::new(around.notes);
        let hirelings = open_record(&mut records, HIRELINGS_FILE);
        let mut hires = HireRecord::default();
        hires.load(hirelings.value());
        if hirelings.mend {
            mend_hirelings(&mut hires);
        }
        let map = open_record(&mut records, AUTOMAP_FILE);
        let mut automap = Automap::default();
        automap.load(map.value());
        if map.mend {
            mend_automap(&mut automap.areas, &hirelings);
        }
        automap.changed = map.mend;
        // `Walks` takes the squares walked before it from the automap, so the automap has to be repaired first.
        let last_time_kept = records.value(LAST_TIME_FILE);
        let last_time = LastTime::from(&last_time_kept);
        let visits = Walks::open(&mut records, walks_known(&last_time_kept), last_time.as_ref(), &automap.areas, way_before(&map));
        let mut bestiary = Bestiary::default();
        bestiary.load(&records.value(BESTIARY_FILE));
        let mut journal = Journal::default();
        journal.load(&records.value(JOURNAL_FILE));
        // Hirelings named in lines of earlier sessions, for a journal older than the record of hirelings.
        for e in &journal.entries {
            hires.see_text(&e.text, e.area, (e.day != 0).then_some((e.day, e.year)));
        }
        hires.changed = hirelings.mend;
        let settings = Settings::from(&records.value(SETTINGS_FILE));
        let names = [
            (&*map.file, "the map and its pins"),
            (JOURNAL_FILE, "the journal"),
            (BESTIARY_FILE, "the foes met"),
            (&*hirelings.file, "the hirelings met"),
            (SETTINGS_FILE, "the settings of these pages"),
            (LAST_TIME_FILE, "the Last time card"),
        ];
        let unread: Vec<_> = names.iter().filter(|(file, _)| records.is_unreadable(file)).map(|n| n.1).collect();
        let unsaved = if unread.is_empty() { String::new() } else { format!("Could not be read, so not being saved: {}.", unread.join(", ")) };
        Self {
            from_rom: FromRom::read(rom),
            settings,
            records,
            random: around.random,
            automap,
            visits,
            watch: Watch::default(),
            bestiary,
            hires,
            walker: Walker::default(),
            focus: None,
            party: vec![],
            ram: None,
            last_town: -1,
            last_line: journal.entries.last().cloned(),
            recap: recap_view(last_time.as_ref(), &journal, now),
            journal,
            journal_from: 0,
            last_time: None,
            last_time_kept_at: None,
            last_time_kept,
            automap_file: map.file,
            hires_file: hirelings.file,
            unsaved,
            now,
        }
    }

    /// Reads one snapshot of work RAM.
    pub fn observe(&mut self, ram: &[u8]) {
        self.ram = (!is_demo(ram)).then(|| ram.to_vec());
        self.party = if self.ram.is_some() { party_view(ram) } else { vec![] };
        self.automap.observe(ram);
        let choosing = !self.party.is_empty() && scene_of(Some(ram)) != "battle";
        self.focus = if choosing { focus_of(ram, self.party.len() as i32, self.focus) } else { None };
        if !self.party.is_empty() && on_map(ram) {
            let area = area_of(ram);
            self.bestiary.observe(ram, area);
            self.journal.observe(ram, self.now);
            if is_town(area) {
                self.last_town = area;
            }
            let when = calendar_of(ram);
            if let Some(line) = self.journal.entries.last().filter(|line| Some(*line) != self.last_line.as_ref()) {
                self.hires.see_text(&line.text, line.area, when);
                self.last_line = Some(line.clone());
            }
            for m in &self.party {
                self.hires.see(&m.name, Some(m.level), area, when);
            }
            self.last_time = LastTime::of(ram, &self.party, self.now);
            // The first save comes a minute into play; `close` saves at any time.
            self.last_time_kept_at.get_or_insert(self.now as i64);
        }
        self.flush(false);
    }

    /// Saves each record that has changed since the last call.
    fn flush(&mut self, closing: bool) {
        if std::mem::take(&mut self.automap.changed) {
            self.records.keep(&self.automap_file, &marked(self.automap.save()));
        }
        self.keep_walks(closing);
        if std::mem::take(&mut self.bestiary.changed) {
            self.records.keep(BESTIARY_FILE, &self.bestiary.save());
        }
        if std::mem::take(&mut self.hires.changed) {
            self.records.keep(&self.hires_file, &marked(self.hires.save()));
        }
        if std::mem::take(&mut self.journal.changed) {
            self.records.keep(JOURNAL_FILE, &self.journal.save());
        }
        let kept_at = self.last_time_kept_at.unwrap_or(i64::MAX);
        if self.last_time.as_ref().is_some_and(|l| l.at.saturating_sub(kept_at) >= LAST_TIME_EVERY_MS as i64) {
            self.keep_last_time();
        }
    }

    /// Saves what is new in the record of walked squares.
    fn keep_walks(&mut self, closing: bool) {
        let new = self.visits.due(self.now as i64, closing);
        if new.is_empty() {
            return;
        }
        for (name, value) in &new {
            self.records.keep(name, value);
        }
        // Noted at once, so that a missing file of walked squares is not mistaken for a first start.
        if walks_known(&self.last_time_kept) != self.visits.n {
            if LastTime::from(&self.last_time_kept).is_some() {
                self.last_time_kept["visits"] = self.visits.n.into();
                self.records.keep(LAST_TIME_FILE, &self.last_time_kept);
            } else {
                self.keep_last_time();
            }
        }
    }

    /// Saves where the party is now, for the next "Last time".
    fn keep_last_time(&mut self) {
        if let Some(last) = &self.last_time {
            self.last_time_kept_at = Some(last.at);
            self.last_time_kept = last.save();
            self.last_time_kept["visits"] = self.visits.n.into();
            self.records.keep(LAST_TIME_FILE, &self.last_time_kept);
        }
    }

    pub fn ask(&mut self, action: Action) {
        match action {
            Action::Note { area, x, y, text } => {
                self.automap.note(area, x, y, &text);
                self.flush(false);
            }
            Action::Set(changes) => {
                self.set(self.settings.with(&changes));
                if !self.settings.walk {
                    self.walker.stop("Stopped: Tap to walk was turned off.");
                }
            }
            Action::Secrets => self.set(Settings { secrets: !self.settings.secrets, ..self.settings.clone() }),
            Action::Walk { area, x, y } => self.walk_to(area, Square { x, y }),
            Action::StopWalk => self.walker.stop("Stopped."),
        }
    }

    fn set(&mut self, settings: Settings) {
        self.settings = settings;
        self.journal_from = 0;
        self.records.keep(SETTINGS_FILE, &self.settings.save());
    }

    /// Tap to walk: starts the walk to a square of the area the party is in, by the route the automap knows at its
    /// setting (`way_for`). When the setting is off, outside a town, or with no route known, it is refused with the
    /// reason as the walk's line.
    fn walk_to(&mut self, area: i32, to: Square) {
        let map = self.map();
        let refused = walk_refusal(self.settings.walk, &map);
        if !refused.is_empty() {
            self.walker.refuse(&refused);
        } else if area != map.area {
            self.walker.refuse("That square is not in the area the party is in.");
        } else {
            self.walker.start(self.ram.as_deref(), way_for(&map, to));
        }
    }

    /// Work RAM while a party is on screen.
    fn live(&self) -> Option<&[u8]> {
        self.ram.as_deref().filter(|_| !self.party.is_empty())
    }

    /// The same while the party is on a map, with the area.
    fn on_map(&self) -> Option<(&[u8], i32)> {
        self.live().filter(|ram| on_map(ram)).map(|ram| (ram, area_of(ram)))
    }

    pub fn map(&self) -> AutomapView {
        self.automap.view(self.ram.as_deref(), self.settings.automap)
    }

    pub fn world(&self) -> WorldView {
        world_view(self.ram.as_deref(), &self.automap, self.settings.automap, self.settings.notes)
    }

    pub fn layout(&self, rom: &[u8]) -> LayoutView {
        layout_view(self.settings.layout, self.ram.as_deref(), rom, &self.visits)
    }

    pub fn here(&self) -> HereView {
        here_view(self.ram.as_deref(), &self.automap, self.settings.notes)
    }

    pub fn skills(&self) -> Vec<SkillLine> {
        self.live().map(|ram| skills_check(ram, self.settings.notes)).unwrap_or_default()
    }

    pub fn calendar(&self) -> CalendarView {
        self.live().map(|ram| calendar_view(ram, &self.party)).unwrap_or_default()
    }

    pub fn battle(&self) -> BattleView {
        let (rules, names) = (&self.from_rom.spell_rules, self.from_rom.spell_names());
        let more = |foe: &Foe| {
            let blows = self.live().map(|ram| blow_odds(ram, &self.party, foe)).unwrap_or_default();
            (suit_lines(rules, names, &self.party, foe), [blows, spell_odds(rules, names, &self.party, foe)].concat())
        };
        battle_view(self.live(), self.from_rom.tables.as_ref(), &self.bestiary, self.settings.foes, more)
    }

    pub fn bestiary(&self) -> BestiaryView {
        bestiary_view(self.from_rom.tables.as_ref(), &self.bestiary, self.settings.foes)
    }

    /// How many kinds of foe the party has met, of how many; None when the bestiary shows nothing.
    pub fn kinds_met(&self) -> Option<(usize, usize)> {
        let tables = self.from_rom.tables.as_ref().filter(|_| self.settings.foes != "off")?;
        Some((self.bestiary.met.len(), tables.foes.len()))
    }

    pub fn gear(&self) -> GearView {
        gear_view(self.from_rom.tables.as_ref(), &self.party, self.settings.compare, self.settings.item)
    }

    pub fn compare(&self) -> Option<MmCompare> {
        let (tables, counters) = self.from_rom.goods()?;
        let ram = self.live()?;
        let source = GearSource {
            tables,
            counters,
            prices: self.from_rom.prices.as_ref(),
            spell_names: self.from_rom.spell_names(),
            party: &self.party,
            ram,
            town: area_of(ram),
            day: calendar_of(ram).map_or(1, |c| c.0),
            inventory_visible: self.settings.compare,
            told: self.settings.secrets,
        };
        compare_view(&source, self.focus)
    }

    /// What the party is doing, as `CompanionViews::scene` has it.
    /// `choosing`: `compare` gives a table now.
    pub fn scene(&self, choosing: bool) -> &'static str {
        if choosing { "choosing" } else { scene_of(self.live()) }
    }

    pub fn journal(&self) -> JournalView {
        journal_view(&self.journal, self.settings.journal, &self.settings.search, self.on_map().map(|m| m.1), self.journal_from)
    }

    pub fn quests(&self) -> QuestView {
        quest_view(self.settings.quests, self)
    }

    /// Whether a member carries or wears an item of this name (the ROM's names), or None when the names cannot be read.
    pub(crate) fn carries(&self, name: &str) -> Option<bool> {
        let items = &self.from_rom.tables.as_ref()?.items;
        let index = items.iter().find(|i| i.name.eq_ignore_ascii_case(name))?.index;
        Some(self.party.iter().any(|m| m.worn.contains(&index) || m.pack.contains(&index)))
    }

    /// The game's own flag, or None when no party is on screen to read it from.
    pub(crate) fn flag(&self, flag: &QuestStepFlag) -> Option<bool> {
        self.live().map(|ram| flag_set(ram, flag))
    }

    pub fn spells(&self) -> SpellBookView {
        let here = self.on_map().map(|(ram, area)| Here { area, fighting: scene_of(Some(ram)) == "battle" });
        spell_book_view(&self.from_rom.spell_rules, self.from_rom.spell_names(), &self.party, here, self.settings.spells)
    }

    pub fn hirelings(&self) -> HireView {
        hire_view(&self.hires, &self.party, self.settings.hirelings)
    }

    /// The town board for the town the party is in, or was in last.
    pub fn town(&self) -> TownView {
        let inside = self.on_map().filter(|(_, area)| is_town(*area));
        let area = inside.map_or(self.last_town, |i| i.1);
        let day = self.live().map(|ram| calendar_of(ram).map_or(1, |c| c.0));
        let goods = self.settings.compare.then(|| Goods { shop: self.from_rom.goods(), members: &self.party, day });
        let near = |x, y| self.automap.near(area, x, y);
        let board = town_view(area, inside.and_then(|(ram, _)| pose_of(ram)), self.settings.notes, near, goods);
        let prices = self.from_rom.prices.as_ref().filter(|_| board.on).and_then(|t| price_view(t, area, &self.party));
        TownView { prices, ..board }
    }

    pub fn walk(&self) -> WalkView {
        self.walker.view(self.settings.walk, &self.map())
    }

    pub fn codex(&self) -> CodexView {
        let s = &self.settings;
        if !s.codex {
            return CodexView::off();
        }
        let sources = CodexSources {
            tables: self.from_rom.tables.as_ref(),
            spell_names: self.from_rom.spell_names(),
            spell_rules: &self.from_rom.spell_rules,
            party: &self.party,
            bestiary: &self.bestiary(),
            spell_level: s.spells,
            compare: s.compare,
            town: &self.town(),
            notes: s.notes,
            visited: &|area| self.automap.areas.contains_key(&area),
            near: &|area, x, y| self.automap.near(area, x, y),
        };
        codex_view(s.codex_section, &s.codex_query, s.codex_entry, &sources)
    }

    pub fn views(&self, rom: &[u8]) -> CompanionViews {
        let compare = self.compare();
        CompanionViews {
            battle: self.battle(),
            bestiary: self.bestiary(),
            gear: self.gear(),
            party: self.party.clone(),
            automap: self.map(),
            layout: self.layout(rom),
            world: self.world(),
            skills: self.skills(),
            here: self.here(),
            calendar: self.calendar(),
            journal: self.journal(),
            quests: self.quests(),
            recap: self.recap.clone(),
            scene: self.scene(compare.is_some()),
            compare,
            spells: self.spells(),
            hirelings: self.hirelings(),
            town: self.town(),
            walk: self.walk(),
            codex: self.codex(),
            settings: self.settings.clone(),
        }
    }
}

/// The companion as the program drives it. It is empty until `open`.
#[derive(Default)]
pub struct Reader(Option<Companion>);

impl Reader {
    pub fn companion(&self) -> Option<&Companion> {
        self.0.as_ref()
    }

    pub fn companion_mut(&mut self) -> Option<&mut Companion> {
        self.0.as_mut()
    }
}

impl View for Reader {
    type Seen = Option<CompanionViews>;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Self::Seen {
        let companion = self.0.as_mut()?;
        companion.observe(ram);
        Some(companion.views(rom))
    }

    fn follow(&mut self) -> Option<&mut dyn Follow> {
        Some(self)
    }
}

impl Follow for Reader {
    fn open(&mut self, rom: &[u8], now: u64, around: Around) {
        self.0 = Some(Companion::open(rom, now, around));
    }

    fn after_frame(&mut self, at: Frame) -> Option<String> {
        let c = self.0.as_mut()?;
        c.now = at.now;
        let mut name = None;
        for seen in c.watch.after_frame(at, &mut c.random) {
            if let Did::Run { tag, .. } = &seen.did {
                name = Some(tag.clone());
            }
            c.visits.event(seen);
            // Saved at once: at high speed several steps may pass before the next `read`.
            c.keep_walks(false);
        }
        name
    }

    fn jumped(&mut self, at: Frame, name: &str) {
        if let Some(c) = &mut self.0 {
            // The recipient cursor alone cannot identify the item after a load or rewind.
            if matches!(c.focus, Some(Focus { at: At::Sheet { doing: "Trade", .. }, .. })) {
                c.focus = None;
            }
            c.watch.jumped(at, name);
            c.bestiary.jumped();
        }
    }

    fn act(&mut self, action: &Value, now: u64) {
        if let (Some(c), Some(action)) = (&mut self.0, Action::from(action)) {
            c.now = now;
            c.ask(action);
        }
    }

    fn pad(&mut self, ram: &[u8], held: u32, any: bool) -> u32 {
        let walking = self.0.as_mut().filter(|c| c.settings.walk);
        walking.map_or(0, |c| c.walker.pad(ram, any || held != 0))
    }

    fn close(&mut self, now: u64) {
        if let Some(c) = &mut self.0 {
            c.now = now;
            c.flush(true);
            c.keep_last_time();
        }
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::mend::DEMO_WAY;
    use crate::panels::SQUARES;
    use crate::walks::tests::Folder;

    pub(crate) fn folder(files: &[(&str, &str)]) -> Folder {
        let folder = Folder::default();
        folder.0.borrow_mut().extend(files.iter().map(|(name, text)| (name.to_string(), text.as_bytes().to_vec())));
        folder
    }

    pub(crate) fn around(folder: &Folder) -> Around {
        Around { notes: Box::new(folder.clone()), random: Box::new(|bytes| bytes.fill(1)) }
    }

    fn squares(on: &[i32]) -> String {
        (0..SQUARES as i32).map(|i| if on.contains(&i) { '1' } else { '0' }).collect()
    }

    /// Opens the records of the older app, has all of them saved, and gives the files.
    fn saved_again(folder: &Folder) -> impl Fn(&str) -> Value {
        let mut reader = Reader::default();
        reader.open(&[], 1_700_000_000_000, around(folder));
        let c = reader.companion_mut().unwrap();
        (c.automap.changed, c.journal.changed, c.hires.changed) = (true, true, true);
        reader.close(1_700_000_000_000);
        let files = folder.0.borrow().clone();
        move |name| files.get(name).map_or(Value::Null, |bytes| serde_json::from_slice(bytes).unwrap())
    }

    #[test]
    fn records_of_the_older_app_are_read_repaired_and_kept() {
        let walls = "0a".repeat(SQUARES);
        let area = |stood: &[i32], game: &[i32], notes: Value| json!({ "stood": squares(stood), "game": squares(game), "walls": walls, "notes": notes });
        let pin = json!([{ "x": 3, "y": 2, "text": "locked" }]);
        let map = json!({
            "0": area(&[DEMO_WAY, &[1, 2]].concat(), &[1, DEMO_WAY[3]], pin.clone()),
            // The area as a word with its number in the high byte.
            "2816": area(&[5], &[9], json!([])),
        });
        let line = json!({ "text": "Welcome", "area": 11, "x": 7, "y": 4, "day": 3, "year": 900, "at": 1_600_000_000_000_i64 });
        let journal = json!({ "entries": [line], "centuries": [9] });
        let (demo, met) = (json!({ "level": 1, "area": 0, "day": 0, "year": 0 }), json!({ "level": 8, "area": 2, "day": 5, "year": 901 }));
        let hires = json!({ "sirhyron": demo, "drog": demo, "gertrude": met });
        let old = [("automap.json", map.to_string()), ("journal.json", journal.to_string()), ("hirelings.json", hires.to_string())];
        let folder = folder(&old.each_ref().map(|(name, text)| (*name, &**text)));
        for _ in 0..2 {
            let kept = saved_again(&folder);
            assert_eq!((kept("automap.json"), kept("hirelings.json"), kept("journal.json")), (map.clone(), hires.clone(), journal.clone()));
            assert_eq!(kept("hirelings-2.json"), json!({ "gertrude": met, "checked": 1 }));
            let mended = json!({
                "0": area(&[1, 2, DEMO_WAY[3]], &[1, DEMO_WAY[3]], pin.clone()),
                "11": area(&[5], &[], json!([])),
                "checked": 1,
            });
            assert_eq!(kept("automap-2.json"), mended);
        }
    }

    #[test]
    fn a_damaged_record_stays_and_the_player_is_told() {
        let folder = folder(&[(JOURNAL_FILE, "{\"entries\":[")]);
        let mut reader = Reader::default();
        reader.open(&[], 0, around(&folder));
        let c = reader.companion_mut().unwrap();
        assert_eq!(c.unsaved, "Could not be read, so not being saved: the journal.");
        c.journal.changed = true;
        reader.close(0);
        assert_eq!(folder.0.borrow()[JOURNAL_FILE], b"{\"entries\":[");
    }
}
