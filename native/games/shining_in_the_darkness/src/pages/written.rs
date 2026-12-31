// SPDX-License-Identifier: GPL-3.0-only
//! The Fight, Spells, Goals and Orders pages and the list beside the map, letter by letter. All that is read here is in the
//! size of the rows and never fainter than the rest.

use super::caps::Caps;
use crate::battle::{range_text, AroundView, CasterView, FightView, FoeGroup, Many, SpellRow};
use crate::goals::StoryView;
use crate::labyrinth::{MapMark, OrdersView};
use crate::panels::{Guide, Spot};
use mdpages::ui::{thousands, Colour};
use shared::writer::{Para, GAIN, GOLD, LOSS, SKY};

/// "2", "1-2", or "4+" where a blow may do nothing.
fn many([best, worst]: Many) -> String {
    if best > 99.0 {
        "99+".into()
    } else if worst.is_infinite() {
        format!("{best}+")
    } else if best == worst {
        best.to_string()
    } else {
        format!("{best}-{worst}")
    }
}

fn rule(p: &mut Caps) {
    let thick = (p.0.letters.body / 2.0).max(2.0);
    p.fill(0.0, p.y(), p.width(), thick, [0x4a, 0x5a, 0x8a, 255]);
    p.down((p.body() * 0.3).round());
}

/// The fight now. False when it ran past the foot; `less` leaves out what matters least.
pub fn fight(p: &mut Caps, v: &FightView, less: i32) -> bool {
    let run = match v.run {
        0 => "You cannot run from this fight".into(),
        100 => "Running always works now".into(),
        run => format!("Running works {} {} in 4", run / 25, if run > 25 { "times" } else { "time" }),
    };
    let first = match v.first {
        Some("you") => ("You act first", GAIN),
        Some(_) => ("They act first", LOSS),
        None => ("", LOSS),
    };
    let told = p.text(&run, 0.0, 0.0, [(0, LOSS), (100, GAIN)].iter().find(|c| c.0 == v.run).map(|c| c.1));
    p.right(first.0, p.width(), 0.0, Some(first.1));
    let mut whole = first.0.is_empty() || told + p.body() + p.measure(first.0) <= p.width();
    p.down((p.line() * 1.1).round());
    let from = p.widest(["Your blow", "Blows to fell", "Its blow"]) + p.body() * 0.6;
    let wide = (p.width() - from) / v.members.len() as f32;
    let at = |i: usize| from + i as f32 * wide;
    p.text("HP left", 0.0, p.y(), None);
    for (i, m) in v.members.iter().enumerate() {
        let end = p.text(&format!("{} ", m.name), at(i), p.y(), Some(GOLD));
        let last = match m.states.first() {
            Some(state) => p.text(state, end, p.y(), Some(LOSS)),
            None => p.text(&thousands(m.hp), end, p.y(), None),
        };
        whole &= last <= at(i + 1);
    }
    p.down(p.line());
    for g in &v.groups {
        whole &= group(p, v, g, less, &at);
    }
    if whole && less == 0 {
        p.gap(0.3);
        let all = |one: fn(&FoeGroup) -> i32| thousands(v.groups.iter().map(|g| one(g) * g.hp.len() as i32).sum::<i32>());
        p.say(&format!("For all of them: {} experience, {} gold", all(|g| g.exp), all(|g| g.gold)), Some(GOLD));
    }
    whole
}

fn group(p: &mut Caps, v: &FightView, g: &FoeGroup, less: i32, at: &impl Fn(usize) -> f32) -> bool {
    p.gap(0.15);
    rule(p);
    let mut whole = true;
    let name = if g.hp.len() > 1 { format!("{} x {}", g.name, g.hp.len()) } else { g.name.clone() };
    let end = p.text(&name, 0.0, p.y(), Some(GOLD));
    let hp: Vec<String> = g.hp.iter().map(i32::to_string).collect();
    let of = if g.hp.len() == 1 && g.full > 20 { format!(" of {}", thousands(g.full)) } else { String::new() };
    let hp = format!("HP {}{of}", hp.join(" "));
    // The hit points go under a name that leaves them no room.
    if end + p.body() * 0.6 + p.measure(&hp) > p.width() {
        p.down(p.line());
    }
    p.right(&hp, p.width(), p.y(), None);
    p.down(p.line());
    let mut row = |label: &str, cell: &dyn Fn(usize) -> Option<(String, Option<Colour>)>| {
        p.text(label, 0.0, p.y(), None);
        for (i, (words, colour)) in (0..v.members.len()).filter_map(|i| Some((i, cell(i)?))) {
            whole &= p.text(&words, at(i), p.y(), colour) <= at(i + 1);
        }
        p.down(p.line());
    };
    row("Your blow", &|i| {
        let (blow, m) = (g.yours[i].as_ref()?, &v.members[i]);
        let times = if m.blows > 1 { format!("{} x ", m.blows) } else { String::new() };
        Some((format!("{times}{}{}", range_text(blow.harm), if m.group && g.hp.len() > 1 { " each" } else { "" }), None))
    });
    row("Blows to fell", &|i| {
        let blow = g.yours[i].as_ref()?;
        let colour = if blow.fells[1] == 1.0 { Some(GAIN) } else { (blow.fells[0] > 9.0).then_some(LOSS) };
        Some((many(blow.fells), colour))
    });
    row("Its blow", &|i| {
        let its = g.its[i]?;
        Some((range_text(its), (its[1] >= v.members[i].hp).then_some(LOSS)))
    });
    let mut say = |words: &str, colour| whole &= p.say(words, colour);
    if g.slips {
        say("Seven of eight blows miss it, one that lands fells it, no spell harms it", Some(LOSS));
    }
    for c in g.casts.iter().take(if less > 1 { 1 } else { 3 }) {
        let reach = match c.reach {
            "one" => "to one",
            "group" => "to each",
            _ => "to all",
        };
        let casts = if c.fells[1] == 1.0 { "cast" } else { "casts" };
        say(&format!("{}: {} {} {reach}, {} {casts}", c.who, c.spell, range_text(c.harm), many(c.fells)), Some(SKY));
    }
    if !g.does.is_empty() {
        let shown = if less > 2 { g.does.len().min(2) } else { g.does.len() };
        say(&format!("Also: {}", g.does[..shown].join(", ")), None);
    }
    if !g.states.is_empty() {
        say(&format!("Now: {}", g.states.join(", ")), Some(GAIN));
    }
    if !g.less.is_empty() && !g.slips && less < 1 {
        let sentence = g.less.len() == 1 && g.less[0].starts_with("Spells");
        say(&if sentence { g.less[0].clone() } else { format!("Takes only {}", g.less.join(", ")) }, None);
    }
    whole && p.is_inside()
}

/// The foes that may come where the party stands.
pub fn around(p: &mut Caps, v: &AroundView, less: i32) -> bool {
    if v.foes.is_empty() {
        return p.say("No foe comes by chance here.", None);
    }
    p.para("Foes around here", Para { head: true, colour: Some(GOLD), ..Para::default() });
    p.gap(0.4);
    let mut heads: Vec<String> = ["", "HP"].map(String::from).into();
    heads.extend(v.members.iter().cloned());
    heads.extend(["Takes", "Exp", "Gold"].map(String::from));
    let mut cells: Vec<Vec<String>> = Vec::new();
    for f in &v.foes {
        let mut row = vec![f.name.clone(), thousands(f.hp)];
        row.extend(f.fells.iter().map(|r| r.map_or(String::new(), many)));
        row.extend([f.takes, f.exp, f.gold].map(thousands));
        cells.push(row);
    }
    let columns = heads.len() - usize::from(less > 0);
    let wide: Vec<f32> = (0..columns).map(|i| p.widest(std::iter::once(&heads[i]).chain(cells.iter().map(|row| &row[i])))).collect();
    let spare = (p.body() * 2.0).min((p.width() - wide.iter().sum::<f32>()) / (columns - 1) as f32);
    if spare < p.body() * 0.3 {
        return false;
    }
    let mut end = -spare;
    let ends: Vec<f32> = wide.iter().map(|w| { end += spare + w; end }).collect();
    for i in 1..columns {
        p.right(&heads[i], ends[i], p.y(), Some(GOLD));
    }
    let step = (p.line() * 1.15).round();
    p.down(step);
    for row in &cells {
        p.text(&row[0], 0.0, p.y(), None);
        for i in 1..columns {
            p.right(&row[i], ends[i], p.y(), None);
        }
        p.down(step);
    }
    p.gap(0.4);
    let name = if v.members.len() > 1 { "each name" } else { "your name" };
    p.say(&format!("Under {name}: blows to fell one from full, Takes: the most its blow does to anyone"), None);
    p.gap(0.3);
    p.say("In a fight this page comes by itself, with what each one has left.", None);
    p.is_inside()
}

/// One caster's spells, those that harm or the others, every level of each.
pub fn spells(p: &mut Caps, v: &CasterView, others: bool) -> bool {
    let end = p.heading(&v.name, 0.0, 0.0, Some(GOLD));
    let facts = if v.joined { format!("Level {}, {} MP, IQ {}", v.level, v.mp, v.iq) } else { "Not in the party yet".into() };
    p.text(&facts, end + p.body(), (p.head() - p.body()) * 0.7, None);
    p.down((p.head() * 1.05).round());
    let rows: Vec<&SpellRow> = v.spells.iter().filter(|s| s.harms != others).collect();
    let status = |s: &SpellRow| match s.casts {
        None => (s.when.clone(), Some(SKY)),
        Some(_) if !v.joined => ("Known".into(), None),
        Some(0) => ("0 casts".into(), Some(LOSS)),
        Some(1) => ("1 cast".into(), Some(GAIN)),
        Some(casts) => (format!("{casts} casts"), Some(GAIN)),
    };
    let title = |s: &SpellRow| format!("{} {}", s.name, s.level);
    let gap = p.body() * 0.5;
    let what = p.widest(rows.iter().map(|s| title(s))) + gap;
    let mp = what + p.widest(rows.iter().map(|s| &s.what)) + gap + p.measure("00");
    let when = mp + gap;
    let y = p.y();
    p.text("Spell", 0.0, y, Some(GOLD));
    p.text(if others { "What it does" } else { "Harm" }, what, y, Some(GOLD));
    p.right("MP", mp, y, Some(GOLD));
    let mut right = p.text("Status", when, y, Some(GOLD));
    p.down((p.line() * 1.1).round());
    for (i, s) in rows.iter().enumerate() {
        if i > 0 && rows[i - 1].name != s.name {
            p.gap(0.12);
        }
        let (y, colour) = (p.y(), (!s.learnt).then_some(SKY));
        p.text(&title(s), 0.0, y, colour);
        p.text(&s.what, what, y, colour);
        p.right(&s.mp.to_string(), mp, y, colour);
        let (label, ink) = status(s);
        right = right.max(p.text(&label, when, y, ink));
        p.down(p.line());
    }
    let whole = right <= p.width() + 1.0 && p.is_inside();
    if rows.iter().any(|s| !s.learnt) {
        p.gap(0.3);
        p.say("Blue shows when you learn each spell", None);
        if rows.iter().any(|s| !s.learnt && s.level > 1) {
            p.say("Higher spell levels depend on IQ", None);
        }
    }
    whole
}

/// "Royal Shield (3,4)" without its square.
fn without_square(thing: &str) -> &str {
    let square = |rest: &str| rest.strip_suffix(')').is_some_and(|r| r.split(',').count() == 2 && r.chars().all(|c| c == ',' || c.is_ascii_digit()));
    thing.rsplit_once(" (").filter(|(_, rest)| square(rest)).map_or(thing, |(name, _)| name)
}

/// The next goal, how to reach it, and what is easily missed. False when something found no room.
pub fn goals(p: &mut Caps, v: &StoryView, guide: Guide, less: i32) -> bool {
    let foot = p.height() - p.line() - p.body() * 0.2;
    let inset = p.body() * 0.7;
    let usual = Para { floor: Some(foot), ..Para::default() };
    let inner = Para { x: inset, ..usual };
    let mut whole = true;
    if guide.goal {
        p.say(&format!("Next, step {} of {}", v.step + 1, v.steps + 1), Some(GOLD));
        p.para(v.line, Para { head: true, ..Para::default() });
        p.gap(0.4);
        for line in v.how {
            whole &= p.para(line, inner);
            p.gap(0.2);
        }
    }
    if !guide.missed && !(guide.goal && guide.how) {
        let words = if guide.goal { "Tap Show how for what to do there." } else { "Tap Show goal for what to do next, and where." };
        whole &= p.para(words, usual);
    }
    if guide.missed {
        p.gap(0.3);
        whole &= p.para("Easily missed on the floors you know", Para { colour: Some(GOLD), ..usual });
        if v.unread {
            whole &= p.para("Cannot tell for this copy what rare pieces are left in chests.", inner);
        } else if v.missed.is_empty() {
            whole &= p.para("Nothing rare is left behind.", inner);
        }
        // The map tells where each one is: the squares go first, then the oldest floors.
        let skipped = if less > 1 { v.missed.len().saturating_sub(4) } else { 0 };
        for m in &v.missed[skipped..] {
            whole &= p.para(&m.place, Para { colour: Some(SKY), ..usual });
            let things: Vec<&str> = m.things.iter().map(|t| if less > 0 { without_square(t) } else { t }).collect();
            whole &= p.para(&things.join(", "), inner);
        }
    }
    let y = p.height() - p.body() * 0.75;
    let mut x = if v.trials.is_empty() { 0.0 } else { p.text("Trials ", 0.0, y, Some(GOLD)) };
    for t in &v.trials {
        x = p.text(t.name, x, y, t.passed.then_some(GAIN)) + p.body() * 0.6;
    }
    whole && x <= p.width() + p.body() * 0.6
}

/// What the smith makes of MITHRIL ORE, before and after; or where the ore lies.
pub fn orders(p: &mut Caps, v: &OrdersView, guide: Guide) -> bool {
    let ore = format!("Mithril Ore: {} held", v.ores);
    let gold = format!("{} gold", thousands(v.gold));
    let purse = p.width() - p.measure(&gold) - p.body();
    let long = format!("{ore}, one a piece");
    let short = p.measure(&long) > purse;
    p.text(if short { &ore } else { &long }, 0.0, 0.0, (v.ores > 0).then_some(GAIN));
    p.right(&gold, p.width(), 0.0, Some(GOLD));
    p.down(p.line());
    if !v.open {
        p.say("The smith opens after the Trial of Wisdom", None);
    }
    if v.dark {
        p.say("Dark Block makes only cursed pieces", Some(LOSS));
    }
    p.gap(0.1);
    if guide.ores {
        p.gap(0.4);
        let left = v.left.as_deref().unwrap_or(&[]);
        p.say(if left.is_empty() { "No ore is left in a chest" } else { "Ore still in chests" }, Some(GOLD));
        for l in left {
            p.para(&format!("{} {}", l.place, l.at), Para { x: p.body() * 0.4, ..Para::default() });
        }
        p.gap(0.4);
        return p.say("The smith is at the Trader's shop: order there, and fetch the piece on a later visit", None);
    }
    let all = || v.members.iter().flat_map(|m| &m.rows);
    let gap = p.body() * 0.6;
    let inset = p.body() * 0.4;
    let price = inset + p.widest(all().map(|r| &r.name)) + gap + p.widest(all().map(|r| thousands(r.price)));
    let what = price + gap;
    let now = what + p.measure("Wpn") + gap + p.measure("Now");
    let after = now + gap + p.measure("After");
    let more = after + gap;
    for (i, m) in v.members.iter().enumerate() {
        let y = p.y();
        p.text(&m.name, 0.0, y, Some(GOLD));
        if i == 0 {
            for (head, end) in [("Price", price), ("Now", now), ("After", after)] {
                p.right(head, end, y, Some(GOLD));
            }
        }
        p.down(p.line());
        for r in &m.rows {
            let y = p.y();
            let by = r.after - r.now;
            p.text(&r.name, inset, y, None);
            p.right(&thousands(r.price), price, y, (r.price as u32 > v.gold).then_some(LOSS));
            p.text(r.what, what, y, None);
            p.right(&r.now.to_string(), now, y, None);
            p.right(&r.after.to_string(), after, y, None);
            let (words, colour) = match by {
                0 => ("same".into(), None),
                1.. => (format!("+{by}"), Some(GAIN)),
                _ => (by.to_string(), Some(LOSS)),
            };
            p.text(if r.worn { "worn" } else { &words }, more, y, colour);
            p.down(p.line());
        }
    }
    p.gap(0.15);
    p.say("Tap Show ores for where ore lies", None) && more + p.measure("+000") <= p.width()
}

/// The marks' colours on the map and in its list.
pub fn mark_colour(kind: &str) -> Colour {
    match kind {
        "way" => [0x7c, 0xe0, 0x8f, 255],
        "hole" => [0xc7, 0x9b, 0xff, 255],
        "door" => [0xff, 0x9f, 0x4a, 255],
        "wall" => [0xff, 0x8a, 0xd8, 255],
        "place" => [0x62, 0xe0, 0xf0, 255],
        "foe" => [0xff, 0x7a, 0x6a, 255],
        _ => [0xff, 0xd2, 0x3a, 255],
    }
}

/// The steps of the way back.
pub const BACK: Colour = [0xff, 0xdc, 0x62, 255];

pub struct Side<'v> {
    pub cells: &'v str,
    pub marks: &'v [MapMark],
    /// The ways the player asked for, each in its own colour.
    pub ways: Vec<(&'v str, Colour)>,
    pub party: Option<&'v Spot>,
}

/// Beside the map: the ways, then every mark by its letter, the nearest first, or without marks what the colours mean.
/// False when it does not all fit and `all` is asked; else the last line says how many are left out.
pub fn side(p: &mut Caps, v: &Side, all: bool) -> bool {
    for (words, colour) in &v.ways {
        p.say(words, Some(*colour));
        p.gap(0.3);
    }
    if v.marks.is_empty() {
        return key(p, v.cells);
    }
    let square = (p.body() * 0.9).round();
    let far = |m: &MapMark| v.party.map_or(0, |at| (m.x - at.x).abs() + (m.y - at.y).abs());
    // One row for all that say the same, for the nearest of them.
    let mut rows: Vec<&MapMark> = Vec::new();
    let mut all_marks: Vec<&MapMark> = v.marks.iter().collect();
    all_marks.sort_by_key(|m| -far(m));
    for m in all_marks {
        match rows.iter_mut().find(|row| row.words == m.words) {
            Some(row) => *row = m,
            None => rows.push(m),
        }
    }
    rows.sort_by_key(|m| far(m));
    let count = rows.len();
    for (i, m) in rows.into_iter().enumerate() {
        let lines = p.lines(&m.words, p.width() - square * 1.2);
        let foot = p.height() - if i == count - 1 { 0.0 } else { p.line() };
        if p.y() + (lines.len() - 1) as f32 * p.line() + p.body() * 0.7 > foot {
            if !all {
                p.text(&format!("{} more", count - i), 0.0, p.y(), None);
            }
            return false;
        }
        p.fill(0.0, p.y(), square, p.body() * 0.86, mark_colour(m.kind));
        let x = (square - p.measure(m.letter)) / 2.0;
        p.text(m.letter, x, p.y(), Some([0, 0, 0, 255]));
        for line in lines {
            p.text(&line, square * 1.2, p.y(), None);
            p.down(p.line());
        }
    }
    true
}

/// The colours of what the map shows of this floor.
fn key(p: &mut Caps, cells: &str) -> bool {
    let square = (p.body() * 0.7).round();
    let rows: [(char, Colour, &str); 10] = [
        (' ', [255; 4], "Party"),
        ('u', super::map::UP, "Stairs up"),
        ('v', super::map::DOWN, "Stairs down"),
        ('d', super::map::OPEN, "Open door"),
        ('l', super::map::SHUT, "Shut door"),
        ('c', super::map::CHEST, "Chest"),
        ('o', super::map::CHEST, "Opened chest"),
        ('f', super::map::FOUNTAIN, "Fountain"),
        ('p', super::map::PIT, "Pit"),
        ('s', super::map::OTHER, "Other"),
    ];
    let mut whole = true;
    for (code, colour, words) in rows {
        if code != ' ' && !cells.contains(code) {
            continue;
        }
        let lines = p.lines(words, p.width() - square * 1.5);
        whole &= p.widest(&lines) <= p.width() - square * 1.5;
        if p.y() + (lines.len() - 1) as f32 * p.line() + p.body() * 0.7 > p.height() {
            return false;
        }
        p.fill(0.0, p.y(), square, square, colour);
        if code == 'o' {
            let edge = p.0.letters.body;
            p.fill(edge, p.y() + edge, square - 2.0 * edge, square - 2.0 * edge, [0, 0, 0, 255]);
        }
        for line in lines {
            p.text(&line, square * 1.5, p.y(), None);
            p.down(p.line());
        }
        p.down((p.line() * 0.12).round());
    }
    whole
}
