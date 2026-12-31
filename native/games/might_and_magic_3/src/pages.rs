// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: the six members with their figures, and a map of the area that grows with every square the party
//! has stood on. The game's own map needs a skill the party starts without; this one is the pages' own record.

use crate::hand::{BUTTONS, FACES, FIGHT, FIGHT_FACES, OPTIONS, PRESS};
use crate::party::{Member, Party, Reader, ALIGNMENTS, ATTRIBUTES, CLASSES, RACES, SIDE};
use crate::look;
use mdpages::gamestyle::StyleWatch;
use mdpages::ui::{Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style, Wish};
use shared::watched::Watched;
use std::collections::BTreeMap;

const STYLE: &str = "
.mm3 { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); overflow: auto; }
.mm3 .where { flex: none; display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 3); font-size: calc(var(--mm) * 4.5); }
.mm3 .where strong { font-weight: 700; }
.mm3 .where b { color: #ffe14a; font-weight: 700; }
.mm3 .signs .lit { color: #7dff8a; }
.mm3 .signs .unlit { color: #6f6490; }
.mm3 .members { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: calc(var(--mm) * 1.2); }
.mm3 .member { box-sizing: border-box; padding: calc(var(--mm) * 1) calc(var(--mm) * 1.5); background: #2a1c4a; border: 2px solid #8a6fc4; }
.mm3 .member .top { display: flex; justify-content: space-between; align-items: baseline; }
.mm3 .member strong { font-size: calc(var(--mm) * 5); font-weight: 700; }
.mm3 .member .kind { display: block; font-size: calc(var(--mm) * 4); color: #cbb3ec; }
.mm3 .points { display: flex; gap: calc(var(--mm) * 3); font-size: calc(var(--mm) * 4.6); }
.mm3 .points b { color: #7dff8a; font-weight: 700; }
.mm3 .attributes { display: grid; grid-template-columns: repeat(4, 1fr); gap: calc(var(--mm) * .4); font-size: calc(var(--mm) * 4); }
.mm3 .attributes i { font-style: normal; margin-left: 0.3em; }
.mm3 .chart { flex: none; height: calc(var(--mm) * 62); }
.mm3 .actions { flex: none; display: grid; grid-template-columns: repeat(5, 1fr); gap: calc(var(--mm) * 1.2); }
.mm3 .actions button { min-height: calc(var(--mm) * 12); font-size: calc(var(--mm) * 4.5); background: #2a1c4a; border: 2px solid #8a6fc4; }
.mm3 button.member { text-align: left; }
.mm3 .ill { color: #ff6b6b; }
.mm3 .more { color: #7dff8a; font-weight: 700; }
.mm3 .offers { display: grid; grid-template-columns: minmax(0, 2.2fr) repeat(6, minmax(0, 1fr)); gap: calc(var(--mm) * 0.8) calc(var(--mm) * 1.5); align-items: center; font-size: calc(var(--mm) * 4.5); }
.mm3 .offers strong { font-size: calc(var(--mm) * 4.5); }
.mm3 .offers .who { white-space: nowrap; overflow: hidden; color: #ffe14a; }
.mm3 .offers .who.c0 { grid-column: 2 / 4; }
.mm3 .offers .who.c1 { grid-column: 4 / 6; }
.mm3 .offers .who.c2 { grid-column: 6 / 8; }
.mm3 .offers .who.second { text-align: right; }
.mm3 .offers .now { color: #cbb3ec; }
.mm3 .offers .off { display: block; font-size: calc(var(--mm) * 4); }
.mm3 .member .row { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 1em; white-space: nowrap; }
.mm3 .note { font-size: calc(var(--mm) * 5); }
";

const FACING: [&str; 4] = ["north", "south", "east", "west"];
const NO_GAME: &str = "The party shows here once a game is under way.";

/// The squares the party has stood on, a bit for each, by area.
type Walked = BTreeMap<u8, [u8; SIDE * SIDE / 8]>;

/// One of the game's own buttons, pressed for the player.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// A button beside the view, in the game's order.
    Button(u8),
    /// A member's face, which opens the member's sheet.
    Face(u8),
    Options,
    /// A button of a fight, in the game's order.
    Fight(u8),
    /// A member's face during a fight.
    FightFace(u8),
}

/// The buttons beside the view in the game's order, in the words of its manual.
/// The buttons of a fight that this page offers, with their places in the game's order.
const FIGHT_ACTIONS: [(&str, u8); 5] = [("Attack", 2), ("Cast", 1), ("Use", 3), ("Block", 5), ("Run", 4)];
const ACTIONS: [&str; 9] = ["Shoot", "Cast", "Rest", "Bash", "Dismiss", "Notes", "Map", "Time", "Chart"];

/// The pages in the game's own look: its letters on the dark purple of its stone frame, with its tan, lilac and gold.
/// The game's letters are wide, so a member has a row of the page and not half of one.
const LOOK: &str = "
.look .mm3 { gap: calc(var(--gs-step) * 0.5); line-height: 1.15; }
.look .mm3 .where, .look .mm3 .member strong, .look .mm3 .member .kind, .look .mm3 .points, .look .mm3 .attributes, .look .mm3 .actions button, .look .mm3 .note { font-size: var(--gs-body); }
.look .mm3 .where { gap: 0 calc(var(--gs-step) * 2); }
.look .mm3 .where .spot, .look .mm3 .member .side { display: none; }
.look .mm3 .members { grid-template-columns: minmax(0, 1fr); gap: calc(var(--gs-step) * 0.4); }
.look .mm3 .member { background: transparent; border: none; border-top: 2px solid var(--gs-lilac); padding: calc(var(--gs-step) * 0.3) 0 0; }
.look .mm3 .member strong, .look .mm3 .where strong { color: var(--gs-gold); font-weight: normal; }
.look .mm3 .member .kind, .look .mm3 .offers .now { color: var(--gs-tan); }
.look .mm3 .where b, .look .mm3 .points b, .look .mm3 .offers .who { color: var(--gs-gold); font-weight: normal; }
.look .mm3 .attributes { grid-template-columns: repeat(7, 1fr); gap: 0; }
.look .mm3 .attributes i { margin-left: 0; color: var(--gs-gold); }
.look .mm3 .actions button { background: var(--gs-back); color: var(--gs-text); border-color: var(--gs-lilac); min-height: calc(var(--gs-step) * 11); }
.look .mm3 .signs .unlit { color: var(--gs-lilac); }
.look .mm3 .chart { border: 2px solid var(--gs-lilac); height: calc(var(--mm) * 55); }
.look .mm3 .offers { grid-template-columns: minmax(0, 9.2fr) repeat(6, minmax(0, 5fr)); gap: calc(var(--gs-step) * 1.6) 0; align-items: start; }\n.look .mm3 .offers strong { font-weight: normal; }
.look .mm3 .more { font-weight: normal; }
";

pub struct Pages {
    pub watched: Watched<Reader>,
    sampled_map: Option<(u8, u8)>,
    last_frame: Option<u64>,
    walked: Walked,
    asked: Option<Ask>,
    refusal: Option<String>,
    look: StyleWatch,
}

/// The name under which an area's squares are kept.
fn kept_as(area: u8) -> String {
    format!("walked-{area}")
}

fn hex(bits: &[u8]) -> String {
    bits.iter().map(|b| format!("{b:02x}")).collect()
}

fn bits(text: &str) -> Option<[u8; SIDE * SIDE / 8]> {
    let mut bits = [0; SIDE * SIDE / 8];
    (text.len() == bits.len() * 2).then_some(())?;
    for (i, b) in bits.iter_mut().enumerate() {
        *b = u8::from_str_radix(text.get(i * 2..i * 2 + 2)?, 16).ok()?;
    }
    Some(bits)
}

impl Pages {
    // Walked squares belong to the player. The party, offers and buttons
    // belong to the moment that was left behind.
    fn forget_sample(&mut self) {
        self.watched = Watched::new(Reader);
        self.sampled_map = None;
        self.asked = None;
        self.refusal = None;
    }

    fn invalidate_map(&mut self) {
        self.sampled_map = None;
        if let Some(party) = self.watched.seen_mut() {
            party.map_ready = false;
        }
    }

    pub fn new() -> Pages {
        Pages {
            watched: Watched::new(Reader), sampled_map: None, last_frame: None,
            walked: Walked::new(), asked: None, refusal: None, look: StyleWatch::default(),
        }
    }

    /// Notes a square the party stands on or sees. True when it is a new one.
    fn walk(&mut self, kept: &Kept, area: u8, x: u8, y: u8) -> bool {
        let (x, y) = (x as usize, y as usize);
        if area == 0 || x >= SIDE || y >= SIDE {
            return false;
        }
        let squares = self.walked.entry(area).or_insert_with(|| kept.get(&kept_as(area)).and_then(bits).unwrap_or_default());
        let (byte, bit) = ((y * SIDE + x) / 8, 1 << (x % 8));
        let new = squares[byte] & bit == 0;
        squares[byte] |= bit;
        new
    }
}

impl Default for Pages {
    fn default() -> Pages {
        Pages::new()
    }
}

/// How far ahead the game draws the way.
const SIGHT: usize = 3;

/// The square the party stands on and those it sees straight ahead, up to the first side that is not open.
fn in_view(party: &Party) -> Vec<(u8, u8)> {
    let (shift, [dx, dy]) = [(12, [0, 1]), (4, [0, -1]), (8, [1, 0]), (0, [-1, 0])][party.facing as usize & 3];
    let mut seen = vec![(party.x, party.y)];
    let (mut x, mut y) = (party.x as i32, party.y as i32);
    for _ in 0..SIGHT {
        let open = party.squares.get(y as usize * SIDE + x as usize).is_some_and(|word| word >> shift & 15 == 0);
        (x, y) = (x + dx, y + dy);
        if !open || !(0..SIDE as i32).contains(&x) || !(0..SIDE as i32).contains(&y) {
            break;
        }
        seen.push((x as u8, y as u8));
    }
    seen
}

fn named<'a>(names: &[&'a str], n: u8) -> &'a str {
    names.get(n as usize).copied().unwrap_or("?")
}

/// The time of day as the game says it.
fn clock(minutes: u16) -> String {
    let (hour, minute) = (minutes / 60 % 24, minutes % 60);
    format!("{}:{minute:02} {}", if hour % 12 == 0 { 12 } else { hour % 12 }, if hour < 12 { "am" } else { "pm" })
}

/// The lines above every page. The list of belongings needs the room of the purse's line.
fn place(p: &mut Page<Act<Ask>>, party: &Party, purse: bool) {
    p.el("div", &["where"], |p| {
        p.say("strong", &[], if party.place.is_empty() { "Unknown place" } else { &party.place });
        p.say("span", &["spot"], &format!("{}, {} facing {}", party.x, party.y, named(&FACING, party.facing)));
        p.say("span", &[], &format!("Day {}, year {}, {}", party.day, party.year, clock(party.minutes)));
    });
    p.el("div", &["where", "signs"], |p| {
        let signs = &party.signs;
        let lit = |on: bool| -> &'static [&'static str] { if on { &["lit"] } else { &["unlit"] } };
        let facing = named(&FACING, party.facing);
        p.say("span", lit(signs.compass), &if signs.compass { format!("Facing {facing}") } else { "Compass".to_string() });
        p.say("span", if signs.danger { &["ill"] } else { &["unlit"] }, "Danger");
        p.say("span", lit(signs.passage), "Hollow wall");
        p.say("span", lit(signs.levitate), "Levitate");
        for (name, guard) in ["Fire", "Elec", "Cold", "Poison"].into_iter().zip(signs.guards) {
            if guard != 0 {
                p.say("span", &["lit"], &format!("{name} {guard}"));
            }
        }
    });
    if !purse {
        return;
    }
    p.el("div", &["where"], |p| {
        for (name, amount) in [("Gold", party.gold), ("Gems", party.gems), ("Food", party.food as u32)] {
            p.el("span", &[], |p| {
                p.text(name);
                p.text(" ");
                p.say("b", &[], &amount.to_string());
            });
        }
    });
}

/// What the shop offers: for each thing, what each member would have with it in place of what they wear now.
fn offered(p: &mut Page<Act<Ask>>, party: &Party) {
    let any = |sort: u8| party.shop.iter().any(|offer| offer.sort == sort);
    let mut words = String::from(if any(2) { "Weapons show damage. Armour shows armour class (AC)." } else { "Damage with each weapon." });
    words.push_str(" Green is better than now, red is worse.");
    if any(1) {
        words.push_str(" Tan is a second weapon: it replaces none.");
    }
    p.say("div", &["note"], &words);
    p.el("div", &["offers"], |p| {
        // The names stand on two lines, each over two columns, so that a whole name has room.
        fn last(member: &Member) -> &str {
            member.name.split_whitespace().next_back().unwrap_or_default()
        }
        for line in 0..2 {
            p.say("span", &[], "");
            for pair in 0..3 {
                let index = pair * 2 + line;
                let name = party.members.get(index).map_or_else(String::new, |m| {
                    let label = last(m);
                    if party.members.iter().filter(|other| last(other) == label).count() > 1 {
                        format!("{} {label}", index + 1)
                    } else {
                        label.to_string()
                    }
                });
                p.say("b", &["who", ["c0", "c1", "c2"][pair], if line == 0 { "first" } else { "second" }], &name);
            }
        }
        // The grid always has six party columns, even when a slot is vacant.
        let pad = |p: &mut Page<Act<Ask>>| {
            for _ in party.members.len()..6 {
                p.say("span", &[], "");
            }
        };
        if any(0) {
            p.say("span", &["now"], "Dmg now");
            for m in &party.members {
                p.say("span", &["now"], &m.damage.map_or("-".to_string(), |(least, most)| format!("{least}-{most}")));
            }
            pad(p);
        }
        if any(2) {
            p.say("span", &["now"], "AC now");
            for m in &party.members {
                p.say("span", &["now"], &m.armour.to_string());
            }
            pad(p);
        }
        for offer in &party.shop {
            p.say("strong", &[], &offer.name);
            for (text, change, lost) in &offer.with {
                let class: &[&str] = match (offer.sort, change) {
                    (1, _) => &["now"],
                    // Not green where something else comes off.
                    (_, 1) if lost.is_empty() => &["more"],
                    (_, -1) => &["ill"],
                    _ => &[],
                };
                p.el("span", class, |p| {
                    p.text(if text.is_empty() { "-" } else { text });
                    if !lost.is_empty() {
                        p.say("span", &["ill", "off"], lost);
                    }
                });
            }
            pad(p);
        }
    });
}

/// What a member wears and carries.
fn carried(p: &mut Page<Act<Ask>>, m: &Member) {
    p.el("div", &["member"], |p| {
        p.say("strong", &[], &m.name);
        for (worn, title) in [(true, "Worn"), (false, "Carried")] {
            let names: Vec<&str> = m.items.iter().filter(|item| item.1 == worn).map(|item| item.0.as_str()).collect();
            if !names.is_empty() {
                p.el("div", &["kind"], |p| {
                    p.say("b", &[], title);
                    p.text(&format!(" {}", names.join(", ")));
                });
            }
        }
        if m.items.is_empty() {
            p.say("div", &["kind"], "Nothing");
        }
    });
}

fn member(p: &mut Page<Act<Ask>>, m: &Member, ask: Ask) {
    p.button(&["member"], Act::Do(ask), |p| {
        p.el("div", &["top"], |p| {
            p.say("strong", &[], &m.name);
            p.el("div", &["points"], |p| {
                p.el("span", &[], |p| {
                    p.text("HP ");
                    let low = m.hit_points * 4 <= m.full_hit_points;
                    p.say("b", if low { &["ill"] } else { &[] }, &m.hit_points.to_string());
                    if m.full_hit_points >= m.hit_points && m.full_hit_points > 0 {
                        p.text(&format!("/{}", m.full_hit_points));
                    }
                });
                p.el("span", &[], |p| {
                    p.text("SP ");
                    p.say("b", &[], &m.spell_points.to_string());
                });
            });
        });
        let kind = format!("{} {}, lv {}", named(&RACES, m.race), named(&CLASSES, m.class), m.level);
        p.el("div", &["kind", "row"], |p| {
            p.el("span", &[], |p| {
                // What is wrong takes the place of what the member is: it matters more and both do not fit.
                let mut wrong: Vec<String> = Vec::new();
                if !m.condition.is_empty() {
                    wrong.push(m.condition.clone());
                }
                if m.damage.is_none() {
                    wrong.push("No weapon".into());
                }
                if !m.broken.is_empty() {
                    wrong.push(format!("Broken: {}", m.broken.join(", ")));
                }
                if wrong.is_empty() {
                    p.say("span", &["side"], &format!("{} ", named(&ALIGNMENTS, m.alignment)));
                    p.text(&kind);
                } else {
                    p.say("b", &["ill"], &wrong.join(", "));
                }
            });
            let blow = m.damage.map_or(String::new(), |(least, most)| format!("  Dmg {least}-{most}"));
            p.say("span", &[], &format!("AC {}{blow}", m.armour));
        });
        p.el("div", &["attributes"], |p| {
            for (name, value) in ATTRIBUTES.iter().zip(m.attributes) {
                p.el("span", &[], |p| {
                    p.text(&name[..3]);
                    p.say("i", &[], &value.to_string());
                });
            }
        });
    });
}

const FLOOR: [u8; 4] = [181, 138, 85, 255];
const UNSEEN: [u8; 4] = [20, 16, 30, 255];
const WALL: [u8; 4] = [255, 244, 214, 255];
const DOOR: [u8; 4] = [125, 255, 138, 255];
const PARTY: [u8; 4] = [255, 225, 74, 255];

impl Pages {
    fn map<'a>(&'a self, p: &mut Page<'a, Act<Ask>>, party: &'a Party) {
        if !party.map_ready {
            return p.say("div", &["note"], "Waiting for the current area.");
        }
        p.drawing(&["chart"], move |pen| {
            let side = (pen.width.min(pen.height) / SIDE as f32).floor();
            let (left, top) = (((pen.width - side * SIDE as f32) / 2.0).floor(), ((pen.height - side * SIDE as f32) / 2.0).floor());
            pen.fill(left, top, side * SIDE as f32, side * SIDE as f32, UNSEEN);
            let walked = self.walked.get(&party.area);
            let thick = (side / 7.0).round().max(2.0);
            for y in 0..SIDE {
                for x in 0..SIDE {
                    if !walked.is_some_and(|w| w[(y * SIDE + x) / 8] & 1 << (x % 8) != 0) {
                        continue;
                    }
                    // North is up: the southern row is the lowest.
                    let (x0, y0) = (left + x as f32 * side, top + (SIDE - 1 - y) as f32 * side);
                    pen.fill(x0, y0, side, side, FLOOR);
                    let word = party.squares.get(y * SIDE + x).copied().unwrap_or(0);
                    let sides = [
                        (word >> 12, [x0, y0, side, thick]),
                        (word >> 8, [x0 + side - thick, y0, thick, side]),
                        (word >> 4, [x0, y0 + side - thick, side, thick]),
                        (word, [x0, y0, thick, side]),
                    ];
                    for (kind, [x, y, w, h]) in sides {
                        match kind & 15 {
                            0 => {}
                            8.. => pen.fill(x, y, w, h, WALL),
                            _ => pen.fill(x, y, w, h, DOOR),
                        }
                    }
                }
            }
            let (cx, cy) = (left + (party.x as f32 + 0.5) * side, top + (SIDE as f32 - party.y as f32 - 0.5) * side);
            let r = side * 0.32;
            let [dx, dy] = [[0.0, -1.0], [0.0, 1.0], [1.0, 0.0], [-1.0, 0.0]][party.facing as usize & 3];
            let corners = [[cx + dx * r, cy + dy * r], [cx - dx * r - dy * r, cy - dy * r + dx * r], [cx - dx * r + dy * r, cy - dy * r - dx * r]];
            pen.polygon(&corners, PARTY);
        });
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [3.94, 3.94], look: &[LOOK] };

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.last_frame = None;
        self.forget_sample();
    }

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.look.after_frame(&look::FACTS, c);
        if self.last_frame.replace(c.frame).is_some_and(|last| c.frame < last) {
            // The destination frame may itself supply a fresh sample.
            self.forget_sample();
        }
        let key = crate::party::map_key(c.ram);
        let context = |party: &Party| (party.area, party.fight, party.members.is_empty());
        let previous = self.watched.seen().map(context);
        if !self.watched.after_frame(c) {
            if self.sampled_map != key {
                self.invalidate_map();
            }
            return;
        }
        self.sampled_map = key;
        if previous != self.watched.seen().map(context) {
            self.refusal = None;
        }
        let Some(party) = self.watched.seen().filter(|p| !p.members.is_empty() && p.map_ready) else { return };
        let (area, squares) = (party.area, in_view(party));
        // Not `any`: every square is to be noted.
        if squares.into_iter().fold(false, |new, (x, y)| self.walk(kept, area, x, y) | new) {
            kept.set(&kept_as(area), &hex(&self.walked[&area]));
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.look()
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("party", "Party"), Entry::new("items", "Items"), Entry::new("map", "Map")]
    }

    fn page<'a>(&'a self, id: &str, _room: Room<'a>, p: &mut Page<'a, Act<Ask>>) {
        let party = self.watched.seen().filter(|party| !party.members.is_empty());
        p.el("div", &["mm3"], |p| {
            let Some(party) = party else { return p.say("div", &["note"], NO_GAME) };
            if id != "map" || party.map_ready {
                place(p, party, id != "items" || !party.shop.is_empty());
            }
            if id == "map" {
                self.map(p, party);
            }
            if let Some(reason) = &self.refusal {
                p.say("div", &["note"], reason);
            }
            if id == "map" {
                p.el("div", &["actions"], |p| {
                    if party.fight {
                        for (name, n) in FIGHT_ACTIONS {
                            p.button(&[], Act::Do(Ask::Fight(n)), |p| p.text(name));
                        }
                        return;
                    }
                    for (n, name) in ACTIONS.iter().enumerate() {
                        p.button(&[], Act::Do(Ask::Button(n as u8)), |p| p.text(name));
                    }
                    p.button(&[], Act::Do(Ask::Options), |p| p.text("Options"));
                });
            } else if id == "items" && !party.shop.is_empty() {
                offered(p, party);
            } else if id == "items" {
                p.el("div", &["members"], |p| party.members.iter().for_each(|m| carried(p, m)));
            } else {
                p.el("div", &["members"], |p| {
                    for (slot, m) in party.members.iter().enumerate() {
                        member(p, m, if party.fight { Ask::FightFace(slot as u8) } else { Ask::Face(slot as u8) });
                    }
                });
            }
        });
    }

    fn ask(&mut self, ask: Ask, _kept: &mut Kept) -> Option<&'static str> {
        self.refusal = None;
        // A press can arrive before the old page has been redrawn.
        let party = self.watched.seen().filter(|p| !p.members.is_empty())?;
        if matches!(ask, Ask::Fight(_) | Ask::FightFace(_)) != party.fight {
            return None;
        }
        if let Ask::Face(slot) | Ask::FightFace(slot) = ask {
            party.members.get(slot as usize)?;
        }
        self.asked = Some(ask);
        None
    }

    fn came(&mut self, said: &[String], _busy: bool) {
        // Empty frames follow a refusal before the page is drawn again.
        if let Some(reason) = said.last() {
            self.refusal = Some(reason.clone());
        }
    }

    fn wish(&mut self) -> Option<Wish> {
        let numbers = match self.asked.take()? {
            Ask::Button(n) => [BUTTONS, n as i32],
            Ask::Face(n) => [FACES, n as i32],
            Ask::Options => [OPTIONS, 0],
            Ask::Fight(n) => [FIGHT, n as i32],
            Ask::FightFace(n) => [FIGHT_FACES, n as i32],
        };
        Some(Wish::Press { what: PRESS, numbers })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_square_walked_is_kept_and_read_again() {
        let (mut pages, mut kept) = (Pages::new(), Kept::default());
        assert!(pages.walk(&kept, 1, 2, 5));
        assert!(!pages.walk(&kept, 1, 2, 5), "the same square is nothing new");
        assert!(!pages.walk(&kept, 1, 16, 0), "a square outside the area is not noted");
        kept.set(&kept_as(1), &hex(&pages.walked[&1]));
        let mut later = Pages::new();
        assert!(later.walk(&kept, 1, 3, 5));
        assert_eq!(later.walked[&1][5 * SIDE / 8], 0b1100, "the square kept and the new one");
        // Facing east from 2,5: the next square is open to the east too, the one after has a wall there.
        let mut party = Party { x: 2, y: 5, facing: 2, squares: vec![0; SIDE * SIDE], ..Party::default() };
        party.squares[5 * SIDE + 4] = 0x0900;
        assert_eq!(in_view(&party), [(2, 5), (3, 5), (4, 5)]);
        assert_eq!(clock(480), "8:00 am");
        assert_eq!(clock(0), "12:00 am");
        assert_eq!(clock(13 * 60 + 5), "1:05 pm");
    }
}
