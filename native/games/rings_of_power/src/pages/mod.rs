// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: Map, Party, Goals, Rings, Spells, Fight and Shop. The Fight page comes forward by itself in a
//! fight, the Shop page at a merchant's list.

mod map;
mod style;

use crate::figures::{lasts, Caster};
use crate::journey::{bearing, Do, Journey, Reader, ERRANDS, RINGS};
use crate::land::written;
use crate::look::Watch;
use crate::panels::Point;
use crate::quests::QUESTS;
use map::Chart;
use mdpages::ui::{when, Gesture, Look, Own, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wanted};
use shared::View;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// The map itself, dragged and pinched.
    Map,
    /// The map goes with the party again.
    Follow,
    /// The whole land.
    Overview,
    /// The list of all goals.
    AllGoals,
    /// A goal of that list, or the one of a ring.
    Goal(usize),
    /// The spells known, or those to learn, from this one on.
    Spells { learn: bool, from: usize },
    /// Something the record keeps.
    Do(Do),
}

type P<'a> = Page<'a, Act<Ask>>;

/// Frames between two readings of work RAM.
const EVERY: u64 = 4;

pub struct Pages {
    pub reader: Reader,
    views: Option<Journey>,
    look: Watch,
    /// The look the page was laid out in last.
    worn: Option<Look>,
    changed: bool,
    chart: Chart,
    /// The Goals page shows the list of all.
    listing: bool,
    /// Which spells are shown: those to learn, and from which on.
    learn: bool,
    from: usize,
    /// Whether the cartridge's tables are at their places, once it has been seen.
    tables: Option<bool>,
}

impl Pages {
    /// `ratio` is that of the screen.
    pub fn new(ratio: f32) -> Pages {
        Pages {
            reader: Reader::default(),
            views: None,
            look: Watch::default(),
            worn: None,
            changed: true,
            chart: Chart::new(ratio),
            listing: false,
            learn: false,
            from: 0,
            tables: None,
        }
    }

    /// The game's look from its cartridge, so that already the first words wear it.
    pub fn with_rom(mut self, rom: &[u8]) -> Pages {
        self.look.start_with(rom);
        self.tables = Some(crate::figures::Tables::read(rom).is_some());
        self
    }

    pub fn views(&self) -> Option<&Journey> {
        self.views.as_ref()
    }
}

fn button(p: &mut P, words: &str, ask: Ask, on: bool) {
    p.button(&[when(on, "on")], Act::Do(ask), |p| p.text(words));
}

/// How many columns at least `least` letters wide fit beside each other, with this gap, for so many things.
fn columns(room: Room, least: f32, gap: f32, things: usize) -> &'static str {
    let em = map::letters(&room);
    let fit = ((room.width / em + gap) / (least + gap)) as usize;
    ["of1", "of2", "of3", "of4"][fit.min(things).clamp(1, 4) - 1]
}

/// A name with its figure on one line, over a bar where there is a most.
fn line(p: &mut P, name: &str, figure: &str, bar: Option<(i32, i32)>) {
    let bar = bar.filter(|b| b.1 > 0);
    p.el("div", &["stock", when(bar.is_some(), "gauge")], |p| {
        p.say("span", &[], name);
        p.say("b", &[], figure);
        if let Some((n, most)) = bar {
            p.el("div", &["meter", when(name == "Power", "power")], |p| {
                p.sized("div", &["fill"], Own::percent((100.0 * n as f32 / most as f32).min(100.0)), |_| {});
            });
        }
    });
}

/// The cells of a row; the last ones are figures, set to the right.
fn cells(p: &mut P, words: &[&str], figures: usize) {
    for (i, word) in words.iter().enumerate() {
        p.say(if i == 0 { "b" } else { "span" }, &[when(i + figures >= words.len(), "right")], word);
    }
}

fn row(p: &mut P, kind: &str, words: &[&str], figures: usize) {
    p.el("div", &["row", kind], |p| cells(p, words, figures));
}

/// The next of the party, for the one button that turns from one to another.
fn next_of(v: &Journey, slot: i32) -> Option<&Caster> {
    let at = v.casters.iter().position(|c| c.slot == slot).map_or(0, |i| i + 1);
    v.casters.get(at % v.casters.len().max(1)).filter(|_| v.casters.len() > 1)
}

fn party(p: &mut P, v: &Journey, room: Room) {
    let (Some(s), Some(at)) = (v.status, v.party) else { return p.text("Start or load a game.") };
    p.el("div", &["many", columns(room, 8.0, 0.8, 3)], |p| {
        for (name, n) in [("Food", s.food), ("Water", s.water), ("Gold", s.gold)] {
            line(p, name, &n.to_string(), None);
        }
    });
    p.el("div", &["many", "members", columns(room, 13.5, 0.8, v.members.len())], |p| {
        for m in &v.members {
            p.el("div", &[], |p| {
                let name = v.casters.iter().find(|c| c.slot == m.slot - 1).map_or_else(|| format!("Member {}", m.slot), |c| c.name.clone());
                line(p, &name, &format!("{} XP", m.xp), None);
                for (name, n, most) in [("Health", m.health, m.max_health), ("Power", m.power, m.max_power)] {
                    let figure = if most > 0 { format!("{n} / {most}") } else { n.to_string() };
                    line(p, name, &figure, Some((n, most)));
                }
            });
        }
    });
    // A full party takes the whole page; the goal has a page of its own.
    errand(p, v, at, v.members.len() < 5);
}

/// Where the party stands, and what comes next.
fn errand(p: &mut P, v: &Journey, at: Point, goal: bool) {
    let pin = v.pin.map_or(String::new(), |pin| format!("  ·  To pin: {}", bearing(at, pin)));
    p.say("div", &[], &format!("X {}   Y {}{pin}", at.x, at.y));
    if goal && !v.goal.is_empty() {
        p.say("b", &[], &v.goal);
    }
    let next = v.done.iter().position(|done| !done).filter(|_| v.goal.is_empty() || v.done.contains(&true));
    if let Some(next) = next {
        p.say("div", &[], &format!("Checklist · {}", ERRANDS[next]));
    }
}

/// Beside the game's picture on a device with one screen.
fn dashboard(p: &mut P, v: &Journey) {
    let (Some(s), Some(at)) = (v.status, v.party) else { return };
    for (name, n) in [("Health", s.health), ("Food", s.food), ("Water", s.water), ("Gold", s.gold)] {
        line(p, name, &n.to_string(), None);
    }
    errand(p, v, at, true);
}

fn goals(p: &mut P, v: &Journey, listing: bool, room: Room) {
    if !v.on {
        return p.text("Start or load a game.");
    }
    if listing {
        p.say("b", &["head"], "Choose a goal");
        p.el("div", &["list", columns(room, 11.0, 0.25, QUESTS.len())], |p| {
            for (i, q) in QUESTS.iter().enumerate() {
                let tick = if v.steps[i] >= q.steps.len() { "✓ " } else { "" };
                button(p, &format!("{tick}{}", q.title), Ask::Goal(i), i == v.quest);
            }
        });
        return;
    }
    let (quest, at) = (&QUESTS[v.quest], v.steps[v.quest]);
    let step = quest.steps.get(at);
    p.say("b", &["head"], quest.title);
    p.say("div", &[], if step.is_some() { quest.aim } else { "Done." });
    p.el("div", &["bar"], |p| {
        button(p, if v.way { "Hide the way" } else { "Show the way" }, Ask::Do(Do::Way), v.way);
        button(p, "All goals", Ask::AllGoals, false);
    });
    if let Some(now) = step.filter(|_| v.way) {
        p.say("b", &["head"], &format!("Step {} of {}", at + 1, quest.steps.len()));
        p.say("div", &[], now.text);
        let [x, y] = now.at;
        let far = v.party.map_or(String::new(), |party| format!(" · {}", bearing(party, Point { x, y })));
        p.say("b", &[], &format!("{} {}{far}", written(x), written(y)));
        if !v.pattern.is_empty() {
            p.el("div", &[], |p| {
                let compass = "N, S, E and W as on the game's compass.";
                v.pattern.iter().map(|words| &**words).chain([compass]).for_each(|words| p.say("div", &[], words));
            });
        }
        if let Some(then) = quest.steps.get(at + 1) {
            p.say("div", &[], &format!("Then: {}", then.text));
        }
    }
    if quest.id == "school" && !v.way {
        if !v.goal.is_empty() {
            p.say("b", &[], &v.goal);
        }
        p.say("div", &[], "Your own checklist:");
        p.el("div", &["table"], |p| {
            for (i, words) in ERRANDS.iter().enumerate() {
                let words = if v.done[i] { format!("✓ {words}") } else { format!("{}. {words}", i + 1) };
                p.button(&["row", "tick", when(v.done[i], "on")], Act::Do(Ask::Do(Do::Tick(i))), |p| p.text(&words));
            }
        });
    }
}

fn rings(p: &mut P, v: &Journey) {
    let Some(flags) = v.rings else {
        return p.text(if v.on { "Waiting for the party inventory." } else { "Start or load a game." });
    };
    let held = |i: usize| flags >> i & 1 != 0;
    let count = (0..RINGS.len()).filter(|&i| held(i)).count();
    p.say("b", &["head"], &format!("Rings held · {count} / {}", RINGS.len()));
    p.el("div", &["table"], |p| {
        for (i, (name, lead)) in RINGS.iter().enumerate() {
            let goal = QUESTS.iter().position(|q| q.id == format!("ring{i}")).unwrap_or(0);
            let words = [*name, if held(i) { "✓ Collected" } else { *lead }];
            p.button(&["row", "ringrow"], Act::Do(Ask::Goal(goal)), |p| cells(p, &words, 0));
        }
    });
}

fn spells(p: &mut P, v: &Journey, learn: bool, from: usize) {
    let who = v.casters.iter().find(|c| c.slot == v.caster).filter(|_| !v.spells.is_empty());
    let Some(who) = who else {
        return p.text(if v.on { "Waiting for the party." } else { "Start or load a game." });
    };
    let mut list: Vec<_> = v.spells.iter().filter(|s| s.known != learn).collect();
    if !learn {
        list.sort_by_key(|s| !s.now);
    }
    let most = if learn { 6 } else { 9 };
    let start = if from < list.len() { from } else { 0 };
    p.el("div", &["heading"], |p| {
        p.say("b", &["head"], &who.name);
        p.say("span", &[], &format!("Level {} · {}", who.level, who.mood));
        if let Some(next) = next_of(v, v.caster) {
            button(p, &next.name, Ask::Do(Do::Caster(next.slot)), false);
        }
    });
    p.el("div", &["bar"], |p| {
        button(p, if learn { "Known spells" } else { "Spells to learn" }, Ask::Spells { learn: !learn, from: 0 }, false);
        if list.len() > most {
            let next = if start + most < list.len() { start + most } else { 0 };
            button(p, "More", Ask::Spells { learn, from: next }, false);
        }
    });
    p.el("div", &["table"], |p| {
        if list.is_empty() {
            p.say("div", &[], "Nothing left to learn.");
        }
        let mut group = "";
        for s in list.iter().skip(start).take(most) {
            if learn {
                row(p, "learn", &[&s.name, &s.what, &s.harm], 1);
                p.el("div", &["taught"], |p| {
                    p.say("span", &[], &format!("Level {}", s.level));
                    p.say("span", &[], &format!("{} power", s.cost));
                    p.say("span", &[], if s.sold.is_empty() { "In no guild" } else { s.sold });
                });
                continue;
            }
            let (title, last) = if s.now { ("Cast now", "Power") } else { ("Not now", "Why") };
            if title != group {
                group = title;
                row(p, "spell", &[title, "", "Harm", last], 2);
            }
            let cost = s.cost.to_string();
            if s.left < 0 {
                row(p, "spell", &[&s.name, &s.what, &s.harm, if s.now { &cost } else { &s.why }], 2);
                continue;
            }
            // Two lines: the column is too narrow for both figures side by side.
            p.el("div", &["row", "spell"], |p| {
                cells(p, &[&s.name, &s.what, &s.harm], 1);
                p.el("div", &[], |p| {
                    p.say("div", &["right"], &cost);
                    p.say("div", &["right"], &format!("{} left", s.left));
                });
            });
        }
    });
}

fn fight(p: &mut P, v: &Journey) {
    let Some(f) = &v.fight else {
        return p.text(if v.on {
            "In battle, check each foe's health and your strongest spell against them."
        } else {
            "Start or load a game."
        });
    };
    p.el("div", &["heading"], |p| {
        p.say("b", &["head"], &f.by.name);
        p.say("span", &[], &format!("{}/{} · power {}", f.by.health, f.by.max_health, f.by.power));
        if let Some(next) = next_of(v, f.by.slot) {
            button(p, &next.name, Ask::Do(Do::Fighter(next.slot)), false);
        }
    });
    p.el("div", &["table"], |p| {
        row(p, "foe", &["Foe", "Lv", "Health", "You hit", "It hits"], 4);
        for foe in &f.foes {
            let blow = if foe.safe { "None".into() } else { foe.blow.to_string() };
            let words = [&*foe.name, &foe.level.to_string(), &format!("{}/{}", foe.health, foe.max_health), &blow, &foe.theirs.to_string()];
            p.button(&["row", "foe", when(foe.id == f.on, "on")], Act::Do(Ask::Do(Do::Foe(foe.id))), |p| cells(p, &words, 4));
        }
        let Some(on) = f.foes.iter().find(|foe| foe.id == f.on) else { return };
        if on.safe {
            return p.say("div", &[], &format!("Nothing harms {}.", on.name));
        }
        row(p, "best", &[&format!("Best at {}", on.name), "Harm", "Power", "Casts"], 3);
        for s in &f.best {
            let each = if s.many { " each" } else if s.all { " to all" } else { "" };
            let casts = if s.many { String::new() } else { s.casts.to_string() };
            row(p, "best", &[&s.name, &format!("{}{each}", s.harm), &s.cost.to_string(), &casts], 3);
        }
    });
}

fn shop(p: &mut P, v: &Journey) {
    let Some(status) = v.status else { return p.text("Start or load a game.") };
    if let Some(s) = &v.shop {
        p.say("b", &["head"], &s.pick);
        let left = if s.left < 0 { "Too dear".into() } else { s.left.to_string() };
        row(p, "then", &["Gold", &s.gold.to_string(), "→", &left], 3);
        for [label, now, then] in &s.lines {
            row(p, "then", &[label, now, "→", then], 3);
        }
        s.notes.iter().for_each(|words| p.say("div", &[], words));
        p.el("div", &["table"], |p| {
            for r in &s.rows {
                let name = format!("{}{}", r.name, if r.can { "" } else { " · too dear" });
                p.el("div", &["row", "sale", when(r.on, "on")], |p| cells(p, &[&name, &r.price.to_string()], 1));
            }
        });
        return;
    }
    p.say("b", &["head"], "Supplies");
    line(p, "Food", &status.food.to_string(), None);
    line(p, "Water", &status.water.to_string(), None);
    let supplies = v.pace.map(|pace| {
        let last = |n, takes| if takes == 0 { "long".into() } else { lasts(n, takes) };
        format!("On ground like this the food lasts {}, the water {}.", last(status.food, pace.food), last(status.water, pace.water))
    });
    p.say("div", &[], supplies.as_deref().unwrap_or("Walk a little to see how long they last."));
    p.say("b", &["head"], "Goods to sell");
    for g in &v.goods {
        let towns = if g.towns.is_empty() { "No town pays more".into() } else { format!("Twice the price in {}", g.towns) };
        line(p, &format!("{} {}", g.n, g.name), &towns, None);
    }
    if v.goods.is_empty() {
        p.say("div", &[], "No trade goods. Open a shop's Buy list to see item effects and gold left.");
    }
}

const PAGES: [(&str, &str); 7] =
    [("map", "Map"), ("party", "Party"), ("goals", "Goals"), ("rings", "Rings"), ("spells", "Spells"), ("fight", "Fight"), ("shop", "Shop")];

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = style::STYLE;
    const FIRST: &'static str = "map";
    const STRIP: &'static str = "dashboard";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.look.after_frame(c);
        if c.frame % EVERY != EVERY - 1 {
            return;
        }
        let views = self.reader.read(c.rom, c.ram, c.frame);
        if let Some(v) = &views {
            self.chart.uncover(&v.cells);
        }
        self.changed |= self.views != views;
        self.views = views;
    }

    fn look(&self) -> Option<&Look> {
        self.look.look.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        let chosen = |words: &str| Now::Chosen(words.into());
        let on = |yes: bool| chosen(if yes { "On" } else { "Off" });
        let land = self.reader.0.as_ref().map(|book| book.land.is_some());
        let v = self.views.as_ref().filter(|v| v.on);
        match key {
            "panel-spells" | "panel-fight" | "spell-list" | "caster" | "fight-pick" | "buy" | "lessons" | "forward" | "trade"
            | "power-left" | "pattern"
                if self.tables == Some(false) =>
            {
                Now::Absent
            }
            "names" | "land" if land == Some(false) => Now::Absent,
            "way" => v.map_or(Now::Unknown, |v| on(v.way)),
            "goal" => v.map_or(Now::Unknown, |v| chosen(QUESTS[v.quest].title)),
            "checklist" => v.map_or(Now::Unknown, |v| {
                Now::Chosen(format!("{} of {}", v.done.iter().filter(|&&done| done).count(), v.done.len()))
            }),
            "map-view" => chosen(self.chart.view()),
            "names" => v.map_or(Now::Unknown, |v| on(v.names)),
            "pin" => v.map_or(Now::Unknown, |v| chosen(if v.pin.is_some() { "Set" } else { "None" })),
            "spell-list" => chosen(if self.learn { "To learn" } else { "Known" }),
            "caster" => v.and_then(|v| v.casters.iter().find(|c| c.slot == v.caster)).map_or(Now::Unknown, |c| chosen(&c.name)),
            "fight-pick" => v
                .and_then(|v| v.fight.as_ref())
                .and_then(|f| f.foes.iter().find(|foe| foe.id == f.on).map(|foe| format!("{}, {}", f.by.name, foe.name)))
                .map_or(Now::Unknown, Now::Chosen),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        PAGES.into_iter().map(|(id, title)| Entry::new(id, title)).collect()
    }

    /// The page on show stays where neither suits the moment.
    fn wanted(&self) -> Option<Wanted> {
        let v = self.views.as_ref()?;
        let page = if v.fight.is_some() { "fight" } else { v.shop.is_some().then_some("shop")? };
        Some(Wanted { page, scene: "" })
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(v) = &self.views else { return };
        p.el("div", &["rop"], |p| match id {
            "map" => self.chart.page(p, v, self.reader.0.as_ref().and_then(|book| book.land.as_ref()), room),
            "party" => party(p, v, room),
            "dashboard" => dashboard(p, v),
            "goals" => goals(p, v, self.listing, room),
            "rings" => rings(p, v),
            "spells" => spells(p, v, self.learn, self.from),
            "fight" => fight(p, v),
            _ => shop(p, v),
        });
    }

    fn ask(&mut self, ask: Ask, _kept: &mut Kept) -> Option<&'static str> {
        self.changed = true;
        match ask {
            Ask::Map => {}
            Ask::Follow => self.chart.follow(),
            Ask::Overview => self.chart.whole(),
            Ask::AllGoals => self.listing = true,
            Ask::Spells { learn, from } => (self.learn, self.from) = (learn, from),
            Ask::Goal(_) | Ask::Do(_) => {
                let what = if let Ask::Do(what) = ask { what } else { Do::Quest(if let Ask::Goal(n) = ask { n } else { 0 }) };
                if let Some(book) = &mut self.reader.0 {
                    book.act(what);
                }
                if let Ask::Goal(_) = ask {
                    self.listing = false;
                    return Some("goals");
                }
            }
        }
        None
    }

    fn changed(&mut self) -> bool {
        if self.worn != self.look.look {
            self.worn.clone_from(&self.look.look);
            self.changed = true;
        }
        std::mem::take(&mut self.changed)
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, _now: f64) {
        if let Some(v) = &self.views {
            self.chart.moved(v, gesture);
            self.changed = true;
        }
    }
}
