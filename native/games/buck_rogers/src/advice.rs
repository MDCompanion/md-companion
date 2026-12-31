// SPDX-License-Identifier: GPL-3.0-only
//! What the pages Gear, Fight and Skills say, worked out from the game's own sums (`rules`).

use crate::facts::{capital, member, screen, Member, AREA, CAREERS, CREDITS, RACES, SCREEN, TEAM_PLACES};
use crate::rules::{self, Change, Counter, Fighter, Figures, InHand, Item};
use mdpages::ui::thousands;
use shared::comparetable::{CompareCell, CompareRow, CompareTable};
use shared::Bytes;

/// Gear is weighed against this armour class: that of a well armoured trooper.
const AGAINST: i32 = 4;
const HITS_IT: &str = "Hits AC 4";
/// The attack of the plain troopers of the first half of the game, for what armour is worth.
const TROOPER: i32 = 41;

/// With one decimal below ten, and none where it is whole.
fn one(n: f64) -> String {
    if n >= 9.95 || n.fract() == 0.0 {
        return (n + 0.5).floor().to_string();
    }
    // A quarter lies in the middle between two tenths and goes up; the formatter would take the even one.
    let quarter = (n * 4.0).fract() == 0.0 && (n * 2.0).fract() != 0.0;
    format!("{:.1}", if quarter { n + 0.01 } else { n })
}

fn span([least, most]: [i32; 2]) -> String {
    if least == most { least.to_string() } else { format!("{least}-{most}") }
}

fn percent(n: Option<i32>) -> String {
    n.map_or("Too far".into(), |n| format!("{n}%"))
}

fn direction(from: f64, to: f64) -> i32 {
    i32::from(to > from) - i32::from(to < from)
}

// Gear.

/// The members who can still use a thing, each with its place.
fn standing(ram: &[u8]) -> Vec<(i32, Member)> {
    let at = |place| member(ram, place).filter(|m| m.condition != "dead").map(|m| (place, m));
    (0..TEAM_PLACES).filter_map(at).collect()
}

/// The chance of a blow with these figures, and what a round of them does.
fn weigh(f: &Figures) -> (i32, f64) {
    let hit = rules::chance(f.attack, 60 - AGAINST, 1, f.range).unwrap_or(0);
    (hit, rules::a_round(f, hit))
}

fn cell(now: String, after: String, dir: i32) -> CompareCell {
    if now == after { only(after) } else { CompareCell { now, after, dir, plain: None } }
}

fn only(after: String) -> CompareCell {
    CompareCell { after, ..CompareCell::default() }
}

/// What foes shrug off, by the kind of weapon.
fn shrugs(kind: i32) -> Option<&'static str> {
    Some(match kind {
        2 => "Nearly all robots shrug off rockets, and chaff stops them.",
        3 => "Some combat robots shrug off lasers, and mist stops them.",
        5 => "Desert apes, hexadillos and acid frogs shrug off heat.",
        7 => "Chaff stops its rockets. It needs a turn to reload.",
        9 => "It needs a turn to reload.",
        _ => return None,
    })
}

fn blast_words(blast: i32) -> &'static str {
    match blast {
        5 => "Dazzles: 2 to 5 rounds of hitting and dodging badly. Goggles or a save stop it.",
        6 | 10 | 11 => "A foe that saves takes half.",
        7 => "Heals whoever it reaches.",
        8 => "A cloud that stops rockets and grenades.",
        9 => "A cloud that stops lasers.",
        12 => "No harm: whoever does not save loses 2 to 5 turns.",
        _ => "",
    }
}

/// What a thing without figures is for, by its base item.
fn use_of(id: i32) -> &'static str {
    match id {
        16 => "In the pack, it carries grenades 12 squares",
        25 => "Opens doors that nothing else will",
        29 => "Climbs a broken lift shaft",
        31 => "Cures a poisoned member",
        _ => "Carried, not worn",
    }
}

fn describe(item: &Item, rom: &[u8]) -> String {
    let bonus = item.tier + item.bonus;
    let harm = span([(item.dice + bonus).max(0), (item.dice * item.sides + bonus).max(0)]);
    if item.blast != 0 {
        let (reach, _) = rules::blast_of(rom, item.blast);
        let what = if rules::harmful(item.blast) { format!("Harm {harm} to ") } else { String::new() };
        let squares = if reach == 1 { "square" } else { "squares" };
        return capital(&format!("{what}all within {reach} {squares}, reach {}", item.range));
    }
    match item.sort {
        0 => {
            let tries = if item.kind != 0 { "shots" } else { "blows" };
            format!("Harm {harm}, {} {tries} a turn, reach {}", one(f64::from(item.rate) / 2.0), item.range)
        }
        1 => format!("Armour class {} by itself", 10 - item.guard),
        3 => "Keeps its wearer from being dazzled".into(),
        7 => "Half of all rockets miss its bearer".into(),
        _ => use_of(item.id).into(),
    }
}

/// The columns, the lines and the answer of a table.
#[derive(Default)]
struct Weighed {
    heads: Vec<&'static str>,
    rows: Vec<CompareRow>,
    verdict: String,
    tone: i32,
    notes: Vec<String>,
}

fn name_of(item: Option<&Item>, none: &str) -> String {
    item.map_or(none.into(), |i| i.name.clone())
}

/// A member and what they gain; the first of those who gain most.
type Gain<'a> = (&'a str, f64);

fn best<'a>(gains: &[Gain<'a>]) -> Gain<'a> {
    gains.iter().copied().reduce(|a, b| if b.1 > a.1 { b } else { a }).unwrap_or(("", 0.0))
}

fn weapon(ram: &[u8], rom: &[u8], item: &Item, hand: &InHand, everyone: &[(i32, Member)], on: &dyn Fn(i32) -> Option<bool>) -> Weighed {
    let (mut rows, mut gains) = (vec![], vec![]);
    for (place, m) in everyone {
        let now = rules::figures(ram, rom, *place, Change::default());
        let after = rules::figures(ram, rom, *place, Change { weapon: Some(Some(item)), armour: None });
        let (a, b) = (weigh(&now), weigh(&after));
        let (from, to) = (rules::harm(&now), rules::harm(&after));
        rows.push(CompareRow {
            label: m.name.clone(),
            what: Some(name_of(now.weapon.as_ref(), "Bare hands")),
            on: on(*place),
            cells: vec![
                cell(percent(Some(a.0)), percent(Some(b.0)), (b.0 - a.0).signum()),
                cell(span(from), span(to), direction(rules::middle(from), rules::middle(to))),
                cell(one(a.1), one(b.1), direction(a.1, b.1)),
            ],
        });
        let worn = hand.owner == Some(*place) && hand.slot == Some(rules::WEAPON_SLOT as i32);
        gains.push((&*m.name, if worn { 0.0 } else { b.1 - a.1 }));
    }
    let (who, more) = best(&gains);
    let gain = more > 0.05;
    let mut notes: Vec<String> = shrugs(item.kind).into_iter().map(String::from).collect();
    if item.range > 1 {
        notes.push("Past half its reach it hits 10% less often, past three quarters 25%.".into());
    }
    Weighed {
        heads: vec![HITS_IT, "Harm", "A turn"],
        rows,
        verdict: if gain { format!("Best for {who}: {} more harm a turn.", one(more)) } else { "No one does more harm with it.".into() },
        tone: i32::from(gain),
        notes,
    }
}

fn thrown(ram: &[u8], rom: &[u8], item: &Item, everyone: &[(i32, Member)], on: &dyn Fn(i32) -> Option<bool>) -> Weighed {
    let row = |(place, m): &(i32, Member)| {
        let f = rules::figures(ram, rom, *place, Change { weapon: Some(Some(item)), armour: None });
        let held = rules::pack(ram, rom, *place);
        let have: i32 = held.iter().flatten().filter(|i| i.blast == item.blast).map(|i| i.count.max(1)).sum();
        let hit = rules::chance(f.attack, 50, 1, 3).unwrap_or(0);
        let cells = [percent(Some(hit)), rules::reach_of(item, &held).to_string(), have.to_string()];
        CompareRow { label: m.name.clone(), what: None, on: on(*place), cells: cells.map(only).into() }
    };
    let own = "Your own side in the blast is hurt too. A grenade launcher in the pack makes the reach 12.";
    Weighed {
        heads: vec!["Lands", "Reach", "Has"],
        rows: everyone.iter().map(row).collect(),
        verdict: blast_words(item.blast).into(),
        tone: 0,
        notes: if item.kind == 8 { vec![own.into()] } else { vec![] },
    }
}

fn armour(ram: &[u8], rom: &[u8], item: &Item, everyone: &[(i32, Member)], on: &dyn Fn(i32) -> Option<bool>) -> Weighed {
    let (mut rows, mut gains) = (vec![], vec![]);
    let hit = |armour| rules::chance(TROOPER, armour, 1, 4).unwrap_or(0);
    for (place, m) in everyone {
        let now = rules::figures(ram, rom, *place, Change::default()).armour;
        let after = rules::figures(ram, rom, *place, Change { weapon: None, armour: Some(Some(item)) }).armour;
        let worn = m.wears.iter().any(|w| *w != 0);
        let wears = if worn { name_of(rules::pack(ram, rom, *place)[rules::ARMOUR_SLOT].as_ref(), "") } else { "No armour".into() };
        rows.push(CompareRow {
            label: m.name.clone(),
            what: Some(wears),
            on: on(*place),
            cells: vec![
                cell(rules::armour_class(now).to_string(), rules::armour_class(after).to_string(), (after - now).signum()),
                cell(percent(Some(hit(now))), percent(Some(hit(after))), (hit(now) - hit(after)).signum()),
            ],
        });
        gains.push((&*m.name, f64::from(after - now)));
    }
    let (_, more) = best(&gains);
    let all: Vec<&str> = gains.iter().filter(|g| g.1 == more).map(|g| g.0).collect();
    let verdict = if more <= 0.0 {
        "No one is better off in it.".into()
    } else if all.len() == gains.len() {
        format!("{more} better for everyone.")
    } else {
        format!("Best for {}: {more} better.", all[..all.len().min(2)].join(" and "))
    };
    let heads = vec!["Armour class", "A trooper hits"];
    Weighed { heads, rows, verdict, tone: i32::from(more > 0.0), notes: vec!["A lower armour class is better.".into()] }
}

fn other(ram: &[u8], rom: &[u8], item: &Item, everyone: &[(i32, Member)], on: &dyn Fn(i32) -> Option<bool>) -> Weighed {
    let slot = item.worn_in();
    let row = |(place, m): &(i32, Member)| {
        let held = rules::pack(ram, rom, *place);
        let same = |i: &&Item| i.id == item.id && i.sort == item.sort && i.name == item.name;
        let after = match slot {
            Some(slot) => if held[slot].is_some() { "Yes" } else { "No" }.to_string(),
            None => held.iter().flatten().filter(same).map(|i| i.count.max(1)).sum::<i32>().to_string(),
        };
        CompareRow { label: m.name.clone(), what: None, on: on(*place), cells: vec![only(after)] }
    };
    let rows: Vec<CompareRow> = everyone.iter().map(row).collect();
    let names = |keep: &dyn Fn(&str) -> bool| rows.iter().filter(|r| keep(&r.cells[0].after)).map(|r| &*r.label).collect::<Vec<_>>();
    let verdict = if slot.is_none() {
        let holders = names(&|n| n != "0");
        if holders.is_empty() { "Nobody has one.".into() } else { format!("Carried by {}.", holders.join(", ")) }
    } else {
        let without = names(&|n| n == "No");
        if without.is_empty() { "Everyone has one.".into() } else { format!("Still without: {}.", without.join(", ")) }
    };
    Weighed { heads: vec!["Has"], verdict, rows, ..Weighed::default() }
}

/// The whole team before and after, for the thing under the player's hand.
pub fn gear_table(ram: &[u8], rom: &[u8], hand: &InHand) -> CompareTable {
    let item = &hand.item;
    let credits = i64::from(ram.u32(CREDITS));
    let everyone = standing(ram);
    let left = hand.asks.map(|asks| credits - i64::from(asks));
    let mine = hand.over.or(hand.owner);
    let on = |place: i32| Some(mine == Some(place));
    let Weighed { heads, rows, mut verdict, mut tone, mut notes } = match item.sort {
        0 if item.blast == 0 => weapon(ram, rom, item, hand, &everyone, &on),
        0 => thrown(ram, rom, item, &everyone, &on),
        1 => armour(ram, rom, item, &everyone, &on),
        _ => other(ram, rom, item, &everyone, &on),
    };
    let is_full = |place: i32| rules::pack(ram, rom, place)[..rules::WEAPON_SLOT].iter().all(Option::is_some);
    let full: Vec<&str> = everyone.iter().filter(|m| is_full(m.0)).map(|m| &*m.1.name).collect();
    if hand.place != Counter::Pack {
        if !full.is_empty() {
            notes.insert(0, format!("Pack full: {}.", full.join(", ")));
        }
        if item.worn_in().is_some() {
            notes.push("It goes straight into an empty hand or on; otherwise into the pack, to be put on there.".into());
        }
    }
    if item.sort <= 1 {
        notes.push("Anyone can use it.".into());
    }
    let short = left.is_some_and(|left| left < 0);
    if let Some(left) = left.filter(|_| short) {
        // Keep the comparison, but don't recommend a recipient until the team can pay.
        let unit = if left == -1 { "credit" } else { "credits" };
        let shortage = format!("{} {unit} short.", thousands(-left));
        verdict = if tone > 0 || verdict.is_empty() { shortage } else { format!("{shortage} {verdict}") };
        tone = -1;
    }
    CompareTable {
        title: if item.count > 1 { format!("{} x{}", item.name, item.count) } else { item.name.clone() },
        sub: describe(item, rom),
        price: match hand.asks {
            Some(asks) => thousands(asks),
            None if hand.place == Counter::Pack => format!("Sells for {}", thousands((item.price >> 1) * item.count.max(1))),
            None => String::new(),
        },
        purse: match left {
            None => String::new(),
            // Beside the price: what is missing, not a sum to work out.
            Some(left) if short => format!("{} short", thousands(-left)),
            Some(left) => format!("Leaves {}", thousands(left)),
        },
        short,
        layout: "many",
        heads: heads.into_iter().map(String::from).collect(),
        rows,
        verdict,
        tone,
        notes,
    }
}

/// What everyone fights with now, while nothing is being chosen.
pub fn gear_now(ram: &[u8], rom: &[u8]) -> CompareTable {
    let row = |(place, m): (i32, Member)| {
        let f = rules::figures(ram, rom, place, Change::default());
        let (hit, round) = weigh(&f);
        let cells = [percent(Some(hit)), span(rules::harm(&f)), one(round), rules::armour_class(f.armour).to_string()];
        CompareRow { label: m.name, what: Some(name_of(f.weapon.as_ref(), "Bare hands")), on: None, cells: cells.map(only).into() }
    };
    CompareTable {
        title: "The team's gear".into(),
        purse: format!("{} credits", thousands(ram.u32(CREDITS))),
        layout: "many",
        heads: [HITS_IT, "Harm", "A turn", "AC"].map(String::from).into(),
        rows: standing(ram).into_iter().map(row).collect(),
        verdict: "Point at a thing to see it on everyone.".into(),
        ..CompareTable::default()
    }
}

// A fight on foot.

/// How often a weapon hits, and what the turn does on the whole.
#[derive(Clone, Debug, PartialEq)]
pub struct ArmLine {
    pub name: String,
    pub hit: String,
    pub harm: String,
    pub blast: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct FoeLine {
    /// The foe the game's cursor is on.
    pub aimed: bool,
    pub count: usize,
    pub name: String,
    pub hits: String,
    pub armour: i32,
    pub weapon: String,
    /// What it does to the member whose turn it is, from where it stands.
    pub back: String,
    pub away: i32,
    pub arms: Vec<ArmLine>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct FightView {
    pub who: String,
    /// Hits left, armour class.
    pub state: String,
    pub foes: Vec<FoeLine>,
    pub left: usize,
}
say::fields!(ArmLine { name, hit, harm, blast });
say::fields!(FoeLine { aimed, count, name, hits, armour, weapon, back, away, arms });
say::fields!(FightView { who, state, foes, left });

const MOST_ARMS: usize = 5;

/// The fight, and the place of the member it is told for. `last`: the member who moved last; `aiming`: false while the
/// numbers of the turn before still stand.
pub fn fight_view(ram: &[u8], rom: &[u8], last: Option<i32>, aiming: bool) -> Option<(FightView, i32)> {
    if ram.u8(SCREEN) != screen::FIGHT {
        return None;
    }
    let all = rules::fighters(ram, rom);
    let foes: Vec<&Fighter> = all.iter().filter(|f| f.foe).collect();
    if foes.is_empty() {
        return None;
    }
    // While a foe moves, the page stays with the member who moved last.
    let own = |place: i32| all.iter().find(|f| f.place == place && !f.foe);
    let now = own(ram.u8(rules::ACTOR)).filter(|f| f.place < TEAM_PLACES);
    let actor = now.or(last.and_then(own)).or(all.iter().find(|f| !f.foe))?;
    let aim = if now.is_some() && aiming { rules::aimed(ram) } else { None };
    // The foe aimed at stands alone; the others are grouped with their like.
    let mut groups: Vec<(bool, Vec<&Fighter>)> = Vec::new();
    for f in &foes {
        let aimed = aim.is_some_and(|a| a.0 == f.place);
        let like = |g: &&mut (bool, Vec<&Fighter>)| {
            let one = g.1[0];
            !aimed && !g.0 && (&one.name, one.armour, &one.weapon) == (&f.name, f.armour, &f.weapon)
        };
        match groups.iter_mut().find(like) {
            Some(group) => group.1.push(f),
            None => groups.push((aimed, vec![f])),
        }
    }
    let mut arms = rules::arms(ram, rom, actor.place);
    arms.truncate(MOST_ARMS);
    let line = |(aimed, group): (bool, Vec<&Fighter>)| {
        let far = |f: &Fighter| rules::squares(ram, actor.place, f.place);
        let near = group.iter().copied().min_by_key(|f| far(f)).unwrap_or(group[0]);
        let away = far(near);
        let hits = group.iter().map(|f| f.hits);
        let back = rules::chance(near.attack, actor.armour, away, near.range);
        let arm = |(i, weapon): (usize, &Option<Item>)| {
            let weapon = weapon.as_ref();
            let burst = weapon.map_or(0, |w| w.blast);
            let b = rules::blow(ram, rom, actor.place, weapon, near);
            // The weapon in hand at the foe under the cursor: the game's own figure, with whatever stands in the way.
            let hit = aim.filter(|_| aimed && i == 0 && burst == 0).map_or(b.hit, |a| Some(a.1));
            let harm = match hit {
                Some(hit) if !b.none && (burst == 0 || rules::harmful(burst)) => {
                    one(b.hit.map_or(0.0, |own| b.about * f64::from(hit) / f64::from(own)))
                }
                _ => String::new(),
            };
            let caught = || {
                let [foes, own] = rules::within(ram, &all, near.place, rules::blast_of(rom, burst).0);
                format!("catches {foes} of them{}", if own > 0 { format!(", {own} of yours") } else { String::new() })
            };
            ArmLine {
                name: name_of(weapon, "Bare hands"),
                hit: if b.none { "No use".into() } else { percent(hit) },
                harm,
                blast: if burst != 0 { caught() } else { String::new() },
            }
        };
        FoeLine {
            aimed,
            count: group.len(),
            name: near.name.clone(),
            hits: span([hits.clone().min().unwrap_or(0), hits.max().unwrap_or(0)]),
            armour: rules::armour_class(near.armour),
            weapon: near.weapon.clone(),
            back: back.map_or("cannot reach you".into(), |back| format!("hits you {back}%, {} each", span(near.harm))),
            away,
            arms: arms.iter().enumerate().map(arm).collect(),
        }
    };
    let mut lines: Vec<FoeLine> = groups.into_iter().map(line).collect();
    lines.sort_by_key(|l| (!l.aimed, l.away));
    let state = format!("Hits {} of {}, armour class {}", actor.hits, actor.most, rules::armour_class(actor.armour));
    Some((FightView { who: actor.name.clone(), state, foes: lines, left: foes.len() }, actor.place))
}

// A fight between ships.

#[derive(Clone, Debug, PartialEq)]
pub struct PartLine {
    pub name: &'static str,
    pub own: String,
    pub foe: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct GunLine {
    pub name: String,
    pub ready: String,
    pub harm: String,
    pub reach: i32,
    /// It can be fired now.
    pub near: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct CrewLine {
    pub name: String,
    pub hits: Vec<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct FoeGun {
    pub name: String,
    pub hit: String,
    pub harm: String,
    pub of: String,
    pub near: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ShipView {
    pub foe: String,
    pub range: String,
    pub parts: Vec<PartLine>,
    pub guns: Vec<GunLine>,
    pub crew: Vec<CrewLine>,
    pub theirs: Vec<FoeGun>,
    pub aims: String,
    pub board: &'static str,
}
say::fields!(PartLine { name, own, foe });
say::fields!(GunLine { name, ready, harm, reach, near });
say::fields!(CrewLine { name, hits });
say::fields!(FoeGun { name, hit, harm, of, near });
say::fields!(ShipView { foe, range, parts, guns, crew, theirs, aims, board });

pub fn ship_view(ram: &[u8], rom: &[u8]) -> Option<ShipView> {
    let mut crew = standing(ram);
    crew.retain(|m| m.1.condition == "well");
    let places: Vec<i32> = crew.iter().map(|m| m.0).collect();
    let s = rules::ship_fight(ram, rom, &places)?;
    let costs = rules::aim_cost(rom);
    let left = |[now, whole]: [i32; 2]| if now == whole { whole.to_string() } else { format!("{now} of {whole}") };
    let part = |name, own, foe| PartLine { name, own: left(own), foe: left(foe) };
    // Members who shoot alike share a line.
    let mut alike: Vec<CrewLine> = Vec::new();
    for ((_, m), hits) in crew.iter().zip(&s.crew) {
        let hit = |(h, g): (&i32, &rules::Gun)| if g.range >= s.range && g.ready != 0 { format!("{h}%") } else { "-".into() };
        let hits: Vec<String> = hits.iter().zip(&s.own.guns).map(hit).collect();
        match alike.iter_mut().find(|line| line.hits == hits) {
            Some(line) => line.name += &format!(", {}", m.name),
            None => alike.push(CrewLine { name: m.name.clone(), hits }),
        }
    }
    let working = |g: &rules::Gun, n: i32| if g.works != 0 { format!("{n} of {}", g.of) } else { "Broken".into() };
    let near = |g: &rules::Gun| g.range >= s.range && g.ready > 0;
    let gun = |g: &rules::Gun| GunLine { name: g.name.clone(), ready: working(g, g.ready), harm: g.harm.to_string(), reach: g.range, near: near(g) };
    let theirs = |(g, hit): (&rules::Gun, &i32)| FoeGun {
        name: g.name.clone(),
        hit: if near(g) { format!("{hit}%") } else { "Too far".into() },
        harm: g.harm.to_string(),
        of: working(g, g.works),
        near: near(g),
    };
    let aims: Vec<String> = rules::PARTS.iter().zip(costs).map(|(part, cost)| format!("{part} {}%", cost * 5)).collect();
    // With its engines or controls gone the foe can be boarded.
    let board = s.foe.controls[0] == 0 || s.foe.engines[0] == 0;
    Some(ShipView {
        range: if s.range > 4 { "out of range".into() } else { format!("range {}", s.range) },
        parts: vec![
            part("Hull", s.own.hull, s.foe.hull),
            part("Controls", s.own.controls, s.foe.controls),
            part("Engines", s.own.engines, s.foe.engines),
        ],
        guns: s.own.guns.iter().map(gun).collect(),
        crew: alike,
        theirs: s.foe.guns.iter().zip(&s.theirs).map(theirs).collect(),
        aims: format!("Aiming takes off: {}.", aims.join(", ")),
        board: if board { "It can be boarded once the ships touch." } else { "It cannot be boarded while its controls and engines both work." },
        foe: s.foe.name,
    })
}

// Skills and levels.

/// What each skill is for in this version: what the game's routines and scripts ask it for.
const USES: [&str; 14] = [
    "Flies the ship: the better pilot of a round shoots better. Asked for once on foot.",
    "Heals in fights and aboard ship, and wakes the unconscious. Asked for once in the story.",
    "In a fight the whole side hits better and you move allies yourself. Asked for twice in talks.",
    "Locks, alarms and traps: eight times in the story.",
    "In low gravity, whoever fails moves a quarter as far and hits worse.",
    "Finds what is hidden: five times in the story.",
    "Sets and stops explosives: four times in the story.",
    "Slips past patrols: seven times. In a fight, a harder blow from behind.",
    "Climbs: twice in the story.",
    "Talks the way out of a fight: four times.",
    "Keeps a dying member alive after a fight.",
    "Mends part of the ship after a space fight.",
    "Finds facts in the library of a port. Nothing else.",
    "Computers, healing machines and robots: nine times in the story.",
];

#[derive(Clone, Debug, PartialEq)]
pub struct SkillLine {
    pub name: &'static str,
    pub points: i32,
    pub now: String,
    /// With one point more; empty where none can be given.
    pub next: String,
    /// The skill under the frame.
    pub on: bool,
    pub given: i32,
}

/// Points being given out now.
#[derive(Clone, Debug, PartialEq)]
pub struct HandView {
    pub name: String,
    pub left: i32,
    pub rows: Vec<SkillLine>,
    pub r#use: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct LevelView {
    pub name: String,
    pub what: String,
    pub next: String,
    pub gains: String,
    pub warning: String,
    pub ready: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct BestAt {
    pub skill: &'static str,
    pub who: String,
    pub chance: i32,
}

/// What a career or a race brings.
#[derive(Clone, Debug, PartialEq)]
pub struct MakeView {
    pub title: &'static str,
    pub text: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct SkillsView {
    pub hand: Option<HandView>,
    pub members: Vec<LevelView>,
    pub best: Vec<BestAt>,
    /// Only before a game.
    pub make: Vec<MakeView>,
}
say::fields!(SkillLine { name, points, now, next, on, given });
say::fields!(HandView { name, left, rows, r#use });
say::fields!(LevelView { name, what, next, gains, warning, ready });
say::fields!(BestAt { skill, who, chance });
say::fields!(MakeView { title, text });
say::fields!(SkillsView { hand, members, best, make });

/// Set to 127 on the page on which the staff of headquarters train the team.
const TRAINING: i32 = 0x9d9e;

pub fn training(ram: &[u8]) -> bool {
    ram.u8(AREA) != 0 && ram.u8(SCREEN) == screen::MENU && ram.u8(TRAINING) == 127
}

fn making(rom: &[u8]) -> Vec<MakeView> {
    const OWN: [&str; 5] = ["", "pilot rocket", "treat wounds", "tactics", "bypass security"];
    const MOVES: [i32; 4] = [0, 8, 10, 6];
    let race = |r: usize| {
        let changes = rules::race_changes(rom, r as i32);
        let each = changes.iter().zip(rules::ABILITIES).filter(|c| *c.0 != 0);
        let changes: Vec<String> = each.map(|(n, ability)| format!("{} {n:+}", ability.to_lowercase())).collect();
        let may = rules::RACE_CAREERS[r];
        let careers = if may.len() == 4 { "Any career".into() } else { may.iter().map(|&c| CAREERS[c]).collect::<Vec<_>>().join(" or ") };
        MakeView { title: RACES[r], text: capital(&format!("{}. Moves {}. {careers}.", changes.join(", "), MOVES[r])) }
    };
    let career = |c: usize| {
        let (die, [first, last], experience) = rules::career_figures(rom, c as i32);
        let extra = if c as i32 == rules::WARRIOR { " Picks a weapon to be better with at every second level." } else { "" };
        let text = format!(
            "Alone learns {}. 5 to {} hits a level and more for constitution. Level 8, at {} experience, hits {}% more often than level 2.{extra}",
            OWN[c],
            4 + die,
            thousands(experience),
            (last - first) * 5,
        );
        MakeView { title: CAREERS[c], text }
    };
    (1..4).map(race).chain((1..5).map(career)).collect()
}

/// `playing`: false before a game, while a team is made.
pub fn skills_view(ram: &[u8], rom: &[u8], playing: bool) -> SkillsView {
    let everyone: Vec<rules::Grown> = if playing { standing(ram).iter().map(|m| rules::grown(ram, rom, m.0)).collect() } else { vec![] };
    let hand = rules::handing(ram).map(|h| {
        let m = rules::grown(ram, rom, h.place);
        // A new member is at level 2 when it is done.
        let level = if m.level == 0 { 2 } else { m.level };
        let row = |&(skill, points): &(usize, i32)| {
            let given = h.given.get(&skill).copied().unwrap_or(0);
            let more = h.left > 0 && given * 2 < h.of && points < rules::SKILL_MOST;
            let chance = |points| format!("{}%", rules::skill_chance(rom, skill, points, level, &m.abilities));
            let next = if more { chance(points + 1) } else { String::new() };
            SkillLine { name: rules::SKILLS[skill], points, now: chance(points), next, on: h.at == Some(skill), given }
        };
        let use_ = h.at.map_or(String::new(), |at| format!("{} {} helps.", USES[at], rules::skill_ability(rom, at)));
        HandView { left: h.left, rows: h.points.iter().map(row).collect(), r#use: use_, name: m.name.clone() }
    });
    let level = |m: &rules::Grown| {
        let ready = m.next.is_some_and(|next| m.experience >= next);
        // Training lets a member keep no more than one short of the level after the next.
        let lost = m.after.filter(|_| m.next.is_some()).map_or(0, |after| (m.experience - (after - 1)).max(0));
        let mut gains = vec![format!("hits +{}", span(m.hits))];
        if m.attack > 0 {
            gains.push(format!("hits foes {}% more often", m.attack * 5));
        }
        if m.save {
            gains.push("escapes blasts 5% more often".into());
        }
        if m.pick {
            gains.push("picks a weapon: +5% and 1 more harm".into());
        }
        gains.push("4 skill points".into());
        LevelView {
            name: m.name.clone(),
            what: format!("{}, level {}", CAREERS.get(m.career as usize).unwrap_or(&""), m.level),
            next: match m.next {
                None => "The last level".into(),
                Some(_) if ready => "Ready to train".into(),
                Some(next) => format!("{} to go", thousands(next - m.experience)),
            },
            gains: if m.next.is_some() { format!("Level {}: {}.", m.level + 1, gains.join(", ")) } else { String::new() },
            warning: if lost > 0 {
                format!("Training now loses {} experience: one level a visit, and no more is kept.", thousands(lost))
            } else {
                String::new()
            },
            ready,
        }
    };
    let best = |(i, skill): (usize, &&'static str)| {
        let chance = |m: &rules::Grown| rules::skill_chance(rom, i, m.skills[i], m.level, &m.abilities);
        let by = everyone.iter().map(|m| (&m.name, chance(m))).reduce(|a, b| if b.1 > a.1 { b } else { a });
        let (who, chance) = by.filter(|b| b.1 != 0).map_or((String::new(), 0), |b| (b.0.clone(), b.1));
        BestAt { skill, who, chance }
    };
    SkillsView {
        hand,
        members: everyone.iter().map(level).collect(),
        best: if everyone.is_empty() { vec![] } else { rules::SKILLS.iter().enumerate().map(best).collect() },
        make: if playing { vec![] } else { making(rom) },
    }
}
