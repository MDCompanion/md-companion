// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: Map, Party, Fight, Spells, Goals and Orders. In a fight its page comes forward by itself; at a
//! counter, on the Equip page, at a piece found and at a level gained the comparison does. Afterwards the page the player
//! was on is back.

mod caps;
mod map;
mod party;
mod style;
mod written;

use crate::companion::{Reader, GUIDE};
use crate::options::{MapChoices, LAYOUT};
use crate::panels::{Guide, SitdViews};
use caps::Caps;
use mdpages::beside::Helper;
use mdpages::compare::{draw, Scales};
use mdpages::crawl::CrawlView;
use mdpages::gamestyle::StyleWatch;
use mdpages::ui::{Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wanted};
use shared::writer::Letters;
use shared::View;
use std::cell::Cell;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// The map itself, dragged and pinched.
    Map,
    /// North up, or the way the party faces.
    Heading,
    /// The menu's choice of the whole layout, on the map.
    Unexplored,
    /// Opens or puts away one of `GUIDE`; opening it puts the second away.
    Guide(&'static str, Option<&'static str>),
}

type P<'a> = Page<'a, Act<Ask>>;

/// Kept: the way the party faces is up.
const FACING: &str = "facing-up";
/// Frames between two readings of work RAM.
const EVERY: u64 = 4;

/// A button for something a tap opens or puts away: its name in `GUIDE`, its words while that is put away and while it
/// is open, what opening it puts away, and what must be open for the button to be there.
type GuideButton = (&'static str, &'static str, &'static str, Option<&'static str>, Option<&'static str>);
const BACK_WAY: GuideButton = ("back", "Way back", "Hide way", None, None);
const SPELLS: [GuideButton; 2] = [("pyra", "Show Pyra", "Show Milo", None, None), ("others", "Other spells", "Attack spells", None, None)];
const GOALS: [GuideButton; 3] = [
    ("goal", "Show goal", "Hide goal", None, None),
    ("how", "Show how", "Hide how", Some("missed"), Some("goal")),
    ("missed", "Show missed", "Hide missed", Some("how"), None),
];
const ORDERS: [GuideButton; 1] = [("ores", "Show ores", "Show pieces", None, None)];

impl Guide {
    fn all(&mut self) -> [&mut bool; 7] {
        let Guide { back, goal, how, missed, ores, pyra, others } = self;
        [back, goal, how, missed, ores, pyra, others]
    }

    fn is_open(mut self, name: &str) -> bool {
        self.all().into_iter().zip(GUIDE).any(|(on, one)| *on && one == name)
    }
}

fn guide_button(p: &mut P, guide: Guide, (name, show, hide, away, needs): GuideButton) {
    if needs.is_none_or(|needs| guide.is_open(needs)) {
        p.button(&[], Act::Do(Ask::Guide(name, away)), |p| p.text(if guide.is_open(name) { hide } else { show }));
    }
}

pub struct Pages {
    reader: Reader,
    views: Option<SitdViews>,
    style: StyleWatch,
    look: Option<Look>,
    floor: CrawlView,
    facing: bool,
    /// The cartridge's tables are the known ones.
    tables: bool,
    changed: bool,
    /// The page shown last that did not come by itself.
    before: Cell<&'static str>,
}

impl Pages {
    pub fn new(kept: &Kept) -> Pages {
        Pages {
            reader: Reader::default(),
            views: None,
            style: StyleWatch::default(),
            look: None,
            floor: CrawlView::default(),
            facing: kept.is_on(FACING, false),
            tables: false,
            changed: true,
            before: Cell::new(""),
        }
    }

    pub(crate) fn with_rom(mut self, rom: &[u8]) -> Self {
        self.tables = crate::tables::fits(rom);
        if let Some(first) = style::from_rom(rom) {
            self.look = Some(style::on_black(&first));
            self.style.start_with(first);
        }
        self
    }

    pub fn views(&self) -> Option<&SitdViews> {
        self.views.as_ref()
    }

    fn compare<'a>(&self, p: &mut P<'a>, v: &'a SitdViews, room: Room<'a>) {
        let Some(table) = v.compare.as_ref().map(|c| c.table()) else { return };
        let back = room.look.map_or([0x14, 0x18, 0x21, 255], |look| look.back);
        let band = room.look.and_then(style::window);
        let [body, head] = style::STYLE.letters;
        let scales = if room.look.is_some() { Scales::of(room.unit, body, head) } else { Scales::of(room.unit.max(5.8), 5.2, 6.4) };
        p.el("div", &["sitd", "page"], |p| p.drawing(&["sheet"], move |pen| draw(&table, scales, pen, back, band, 0.8)));
    }
}

const PAGES: [(&str, &str); 6] = [("map", "Map"), ("party", "Party"), ("fight", "Fight"), ("spells", "Spells"), ("goals", "Goals"), ("orders", "Orders")];

/// The name of the comparing page.
fn tab(kind: &str) -> &'static str {
    match kind {
        "sell" => "Sell",
        "equip" => "Equip",
        "found" => "Found",
        "level" => "Level",
        _ => "Shop",
    }
}

/// The words of a page with nothing to write: before an adventure, or `unread` in one on a copy whose tables are not known.
fn nothing(tables: bool, on: bool, unread: &'static str) -> &'static str {
    if on && !tables {
        unread
    } else {
        "Start an adventure."
    }
}

/// The Fight page's words with nothing to write. In an adventure on a known copy the party is then outside the
/// labyrinth and its caves, in the town or the castle.
fn no_foes(tables: bool, on: bool) -> &'static str {
    if on && tables {
        "Shows the foes in the labyrinth and the caves."
    } else {
        nothing(tables, on, "Cannot tell for this copy what the foes here are.")
    }
}

/// A page of writing over its row of buttons, or `none` where there is nothing to write. It leaves out more in each of `steps`.
fn written<'a>(p: &mut P<'a>, room: Room<'a>, guide: Guide, buttons: &[GuideButton], steps: i32, none: &'static str, write: Option<impl Fn(&mut Caps, i32) -> bool + 'a>) {
    let letters = Letters::of(&room, style::STYLE.letters);
    p.el("div", &["sitd", "page"], |p| {
        p.drawing(&["sheet"], move |pen| match &write {
            Some(write) => caps::fit(pen, letters, steps, write),
            None => caps::fit(pen, letters, steps, |p, _| p.say(none, None)),
        });
        if !buttons.is_empty() {
            p.el("div", &["bar2"], |p| buttons.iter().for_each(|&button| guide_button(p, guide, button)));
        }
    });
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = style::STYLE;
    const FIRST: &'static str = "map";

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.style.after_frame(&style::FACTS, c);
        let look = self.style.look().map(style::on_black);
        self.changed |= self.look != look;
        self.look = look;
        if c.frame % EVERY != EVERY - 1 {
            return;
        }
        self.reader.choices = MapChoices::read(kept);
        self.reader.guide = Guide::read(kept);
        let views = Some(self.reader.read(c.rom, c.ram, c.frame));
        self.changed |= self.views != views;
        self.views = views;
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        let chosen = |on: bool, yes: &str, no: &str| Now::Chosen(if on { yes } else { no }.into());
        let needs_tables = matches!(
            key,
            "panel-fight" | "panel-spells" | "panel-orders" | "panel-compare" | "rare-chests" | "ores" | "caster" | "spell-kind"
                | "map-list" | "route-end" | "learning" | "nearby-foes" | "fight-state" | "fight-total"
                | "smith" | "selling" | "stock" | "recipient" | "gear-stats" | "gear-effects" | "take-off"
                | "forward" | "danger" | "best-spell" | "warnings" | "run" | "foe-acts" | "level" | "old-piece"
        );
        if needs_tables && !self.tables {
            return Now::Absent;
        }
        if key == "facing" {
            return chosen(self.facing, "Facing up", "North up");
        }
        let Some(guide) = self.views.as_ref().map(|v| v.guide) else { return Now::Unknown };
        match key {
            "back" => chosen(guide.back, "On", "Off"),
            "goal" => chosen(guide.goal, "On", "Off"),
            // Kept also while the goal is hidden; only its button waits for the goal.
            "how" => chosen(guide.how, "On", "Off"),
            "missed" => chosen(guide.missed, "On", "Off"),
            "ores" => chosen(guide.ores, "On", "Off"),
            "caster" => chosen(guide.pyra, "Pyra", "Milo"),
            "spell-kind" => chosen(guide.others, "Others", "Attack"),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        let views = self.views.as_ref();
        let floor = views.filter(|v| v.automap.on).map(|v| v.automap.title());
        let compare = views.and_then(|v| v.compare.as_ref()).map(|c| Entry::new("compare", "Compare").label(Some(tab(c.kind).into())));
        let page = |(id, title)| Entry::new(id, title).label(floor.clone().filter(|_| id == "map"));
        PAGES.into_iter().map(page).chain(compare).collect()
    }

    fn wanted(&self) -> Option<Wanted> {
        let v = self.views.as_ref()?;
        let page = if v.compare.is_some() {
            "compare"
        } else if v.fight.is_some() {
            "fight"
        } else {
            self.before.get()
        };
        (!page.is_empty()).then_some(Wanted { page, scene: "" })
    }

    fn helper(&self) -> Option<Helper> {
        self.views.as_ref()?.compare.as_ref()?.helper()
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(v) = &self.views else { return };
        if let Some((id, _)) = PAGES.iter().find(|page| page.0 == id).filter(|_| v.compare.is_none() && v.fight.is_none()) {
            self.before.set(id);
        }
        let guide = v.guide;
        match id {
            "map" => map::map(p, self, v, room),
            "party" => party::party(p, &v.party),
            "compare" => self.compare(p, v, room),
            "fight" => {
                let write = move |p: &mut Caps, less| match (&v.fight, &v.around) {
                    (Some(fight), _) => written::fight(p, fight, less),
                    (_, Some(around)) => written::around(p, around, less),
                    _ => true,
                };
                let none = no_foes(self.tables, v.party.on);
                written(p, room, guide, &[], 4, none, (v.fight.is_some() || v.around.is_some()).then_some(write));
            }
            "spells" => {
                let caster = v.casters.as_ref().and_then(|c| c.get(usize::from(guide.pyra)));
                let none = nothing(self.tables, v.party.on, "Cannot tell for this copy what the spells do.");
                written(p, room, guide, &SPELLS, 1, none, caster.map(|c| move |p: &mut Caps, _| written::spells(p, c, guide.others)));
            }
            "goals" => written(p, room, guide, &GOALS, 3, "Start an adventure.", v.story.as_ref().map(|s| move |p: &mut Caps, less| written::goals(p, s, guide, less))),
            "orders" => {
                let none = nothing(self.tables, v.party.on, "Cannot tell for this copy what the smith can make of Mithril Ore.");
                written(p, room, guide, &ORDERS, 1, none, v.orders.as_ref().map(|o| move |p: &mut Caps, _| written::orders(p, o, guide)));
            }
            _ => {}
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Map => {}
            Ask::Heading => {
                self.facing = !self.facing;
                kept.turn(FACING, self.facing);
            }
            Ask::Unexplored => kept.turn(LAYOUT.name, !MapChoices::read(kept).layout),
            Ask::Guide(name, away) => {
                let open = !kept.is_on(name, false);
                if let Some(away) = away.filter(|_| open) {
                    kept.turn(away, false);
                }
                kept.turn(name, open);
                // The buttons answer at once, and the rest comes with the next look at the game.
                if let Some(v) = &mut self.views {
                    v.guide = Guide::read(kept);
                }
            }
        }
        self.changed = true;
        None
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, _now: f64) {
        self.floor.moved(gesture);
        self.changed = true;
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.reader.jumped();
    }
}

#[cfg(test)]
mod tests {
    use super::{no_foes, nothing};

    #[test]
    fn the_fight_page_in_town_asks_for_no_new_adventure() {
        assert_eq!(no_foes(true, true), "Shows the foes in the labyrinth and the caves.");
    }

    #[test]
    fn only_unknown_tables_in_an_adventure_cannot_tell() {
        assert_eq!(nothing(false, true, "Cannot tell."), "Cannot tell.");
        assert_eq!(nothing(false, false, "Cannot tell."), "Start an adventure.");
        assert_eq!(nothing(true, true, "Cannot tell."), "Start an adventure.");
        assert_eq!(nothing(true, false, "Cannot tell."), "Start an adventure.");
    }
}
