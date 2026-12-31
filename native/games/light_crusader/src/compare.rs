// SPDX-License-Identifier: GPL-3.0-only
//! What a choice changes, before it is made: a thing on a shop's counter, a piece on the Equip page, a thing in the bag, a
//! mix of elements, a thing shown to a trader; and gear or life just gained. The game itself shows no figure for any of it
//! but the price.
//!
//! The rules, read in the cartridge's code and seen in play:
//!  - Gear: strength is the sword's own number, defence the armour's and the gloves' together.
//!  - A blow, a foe's or David's, takes strength less defence, and less again by where it lands: 5 from the front, 4 and 2
//!    at the sides, nothing from behind. Every sword is as quick and reaches as far.
//!  - One Crystal blow in four freezes instead of hurting, one Holy Sword blow in four destroys a ghost, a skeleton or a
//!    zombie and does nothing to anything else.
//!  - A spell's harm goes by the same rule, with the spell's own strength.
//!  - Buying puts nothing on. Nobody buys gear, and the shop never holds a piece that is owned.

use crate::names::Names;
use crate::status::*;
use crate::story::scene;
use crate::tables::{GOODS, SPELLS};
use mdpages::beside::{Helper, Note, Rect};
use mdpages::compare::{Cell, Row, Table};
use mdpages::say::{self, named, Say};
use shared::Bytes;

/// The enemy the tables count with: the stronger goblin, met from B1 to B6.
const GOBLIN_LIFE: i32 = 100;
const GOBLIN_STRENGTH: i32 = 28;
const GOBLIN_DEFENCE: i32 = 12;
const FROM_THE_FRONT: i32 = 5;
/// Uses of an element that one stand, or one bought, gives; and the most that can be held.
const ELEMENT_USES: i32 = 10;
const MOST_USES: i32 = 99;

const SWORDS: i32 = FIRST[0];
const ARMOURS: i32 = FIRST[1];
const GLOVES: i32 = FIRST[2];
const GEAR_END: i32 = 0x58;
const CRYSTAL: i32 = SWORDS + 5;
const HOLY: i32 = SWORDS + 6;
/// Bit 2: the game eats food by itself.
const SETTINGS: i32 = 0xf004;
/// Bit 2: David is poisoned.
const CONDITION: i32 = 0xd027;
/// The menu: how deep the page open is, 12 a level; then for each level its page, its count and its cursor.
const PAGES: i32 = 0xec10;
/// How near David has to stand to a thing on the counter.
const NEAR: i32 = 40;

fn harm(strength: i32, defence: i32, front: bool) -> i32 {
    (strength - defence - if front { FROM_THE_FRONT } else { 0 }).max(0)
}

/// Blows that take `life`, 0 when they never do. `works` is the share of blows that hurt.
fn blows(life: i32, each: i32, works: f64) -> i32 {
    if each > 0 { (f64::from(life) / (f64::from(each) * works) - 1e-9).ceil() as i32 } else { 0 }
}

// ---- What the cartridge says ----

struct Shop {
    room: i32,
    /// Things and prices, in the shop's order.
    prices: Vec<(i32, i32)>,
    /// The talk's place while the game waits for Yes or No, and once it was No or too dear.
    asks: i32,
    no: i32,
}

impl Shop {
    fn price(&self, id: i32) -> Option<i32> {
        self.prices.iter().find(|p| p.0 == id).map(|p| p.1)
    }
}

/// Addresses of the pages of the game's menu.
struct MenuPages {
    bag: i32,
    equip: i32,
    magic: i32,
    mix: i32,
}

/// The tables behind the comparisons.
pub struct Facts {
    /// The strength of the swords, and the defence of armour and gloves.
    gear: [[i32; 8]; 3],
    shops: Vec<Shop>,
    /// Each trader's talk at the choice of a thing; two bytes on, at the Yes or No.
    traders: Vec<i32>,
    pages: MenuPages,
}

/// Every even place in a part of the cartridge that holds these words.
fn find(rom: &[u8], words: &[u16], part: std::ops::Range<i32>) -> Vec<i32> {
    part.step_by(2).filter(|&at| words.iter().zip(0..).all(|(&word, n)| rom.u16(at + n * 2) == i32::from(word))).collect()
}

/// Each shop's room, by one thing only it sells, and where it is.
const SHOPS: [(i32, i32, &str); 4] =
    [(0x44, 0x16, "in the weapon shop"), (0x01, 0x17, "in the magic shop"), (0x0b, 0x12, "in the tavern"), (0x07, 0x418, "on Floor B4")];

fn shop_name(room: i32) -> &'static str {
    SHOPS.iter().find(|s| s.1 == room).map_or("", |s| s.2)
}

impl Facts {
    /// Found by the code beside them, in all four releases; None for anything else.
    pub fn read(rom: &[u8]) -> Option<Facts> {
        if rom.len() < 0x30000 {
            return None;
        }
        // The routine loads the worn gear's address, then that of the figures, which are counted from there.
        let load = *find(rom, &[0x41f8, 0xf0e0, 0x43fa], 0x5000..0x7000).first()?;
        let figures = load + 6 + rom.s16(load + 6);
        let mut shops = Vec::new();
        for at in (0x1b000..0x1d000).step_by(2).filter(|&at| rom.u16(at) == 0x400) {
            let mut prices: Vec<(i32, i32)> = Vec::new();
            let mut p = at + 4;
            while rom.u8(p) == 0x20 && prices.len() < 20 {
                let (id, price) = (rom.u8(p + 1), rom.u16(p + 2));
                match prices.iter_mut().find(|known| known.0 == id) {
                    Some(known) => known.1 = price,
                    None => prices.push((id, price)),
                }
                p += 4;
            }
            let shop = SHOPS.iter().find(|(only, ..)| prices.iter().any(|p| p.0 == *only));
            if let Some(&(_, room, _)) = shop.filter(|_| rom.u16(p) == 0) {
                shops.push(Shop { room, prices, asks: p + 2, no: p + 2 + rom.s16(p + 2) });
            }
        }
        let traders: Vec<i32> =
            find(rom, &[0x000e, 0x4420, 0x00ab, 0x0008, 0x4600], 0x1b000..0x1d000).into_iter().map(|at| at + 4).collect();
        let page = |after: &[u16]| find(rom, after, 0x20000..0x30000).first().map(|at| at - 6);
        let pages = MenuPages {
            bag: page(&[0x0030, 0x0c41, 0x0092, 0x6700, 0x0052, 0x0c41, 0x0096])?,
            equip: page(&[0x0018, 0x0c41, 0x0094, 0x6700, 0x0074, 0x0c41, 0x008a])?,
            magic: page(&[0x0c41, 0x0092, 0x6700, 0x0064, 0x0c41, 0x0094, 0x6700, 0x0074, 0x0c41, 0x0082])?,
            mix: page(&[0x0010, 0x0c41, 0x0096, 0x6700, 0x003e, 0x0c41, 0x0092])?,
        };
        let gear = std::array::from_fn(|kind| std::array::from_fn(|n| rom.u8(figures + (kind * 8 + n) as i32)));
        (shops.len() == SHOPS.len() && !traders.is_empty()).then_some(Facts { gear, shops, traders, pages })
    }

    fn figure(&self, id: i32) -> i32 {
        self.gear[kind_of(id)][id as usize & 7]
    }

    /// The figure by which one piece is better than another of its kind.
    fn worth(&self, id: i32) -> f64 {
        f64::from(self.figure(id)) * works(id)
    }
}

// ---- The table ----

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Buy,
    Near,
    Shelf,
    Sell,
    Equip,
    Bag,
    Magic,
    Found,
    Life,
}

impl Say for Kind {
    fn say(&self, at: &str, out: &mut String) {
        format!("{self:?}").to_lowercase().say(at, out);
    }
}

impl Kind {
    /// A deal with a shop or a trader.
    pub fn is_deal(self) -> bool {
        matches!(self, Kind::Buy | Kind::Near | Kind::Shelf | Kind::Sell)
    }

    /// Something gained, shown for a while.
    pub fn is_gain(self) -> bool {
        matches!(self, Kind::Found | Kind::Life)
    }

    pub fn title(self) -> &'static str {
        match self {
            Kind::Buy | Kind::Near | Kind::Shelf => "Shop",
            Kind::Sell => "Sell",
            Kind::Equip => "Equip",
            Kind::Bag => "Item",
            Kind::Magic => "Magic",
            Kind::Found => "Found",
            Kind::Life => "Life",
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Compared {
    pub kind: Kind,
    /// The thing's number in the game's list.
    pub id: Option<i32>,
    pub table: Table,
    /// For the small box beside the choice.
    pub helper: Option<Helper>,
}

/// An arrow goes with what is better or worse.
fn note(text: impl Into<String>, dir: i32) -> Note {
    Note { text: text.into(), dir: dir.signum(), arrow: dir != 0 }
}

/// Over the scene, clear of the status strip and of the window of speech, if one is up (its object's place in work RAM or
/// 0): at the foot of the picture, or under the strip.
fn over_scene(ram: &[u8], window: i32, name: String, notes: Vec<Note>) -> Option<Helper> {
    // Widescreen may show more at the sides.
    let across = |y, height| Rect::new(-200, y, 720, height);
    let top = if window == 0 { -80 } else { ram.u16(window + 0x0e) - 128 };
    let (row, window) = if top < 112 { (across(222, 2), across(0, top + 80)) } else { (across(32, 2), across(top - 32, 300)) };
    Some(Helper { row, clear: vec![window, across(0, 32)], lines: vec![(name, notes)] })
}

/// Beside a page of the game's menu.
fn over_menu(row: Rect, name: String, notes: Vec<Note>) -> Option<Helper> {
    Some(Helper { row, clear: vec![Rect::new(16, 16, 288, 208)], lines: vec![(name, notes)] })
}

/// A row as it is compared: what is empty is left out.
struct Line<'a>(&'a Row);
struct Figure<'a>(&'a Cell);

impl Say for Figure<'_> {
    fn say(&self, at: &str, out: &mut String) {
        let Cell { now, after, dir, .. } = self.0;
        named(vec![("now".into(), now), ("after".into(), after), ("dir".into(), dir)], at, out);
    }
}

impl Say for Line<'_> {
    fn say(&self, at: &str, out: &mut String) {
        let Row { label, what, cells, on } = self.0;
        let cells: Vec<Figure> = cells.iter().map(Figure).collect();
        let (what, on) = (Some(what).filter(|w| !w.is_empty()), Some(on).filter(|on| **on));
        named(vec![("label".into(), label), ("what".into(), &what), ("cells".into(), &cells), ("on".into(), &on)], at, out);
    }
}

impl Say for Compared {
    fn say(&self, at: &str, out: &mut String) {
        let Compared { kind, id, table, .. } = self;
        let Table { title, sub, price, purse, short, many, heads, rows, verdict, tone, notes } = table;
        let (layout, rows): (_, Vec<Line>) = (if *many { "many" } else { "one" }, rows.iter().map(Line).collect());
        let fields: [(&str, &dyn Say); 13] = [
            ("kind", kind), ("id", id), ("title", title), ("sub", sub), ("price", price), ("purse", purse), ("short", short),
            ("layout", &layout), ("heads", heads), ("rows", &rows), ("verdict", verdict), ("tone", tone), ("notes", notes),
        ];
        named(fields.into_iter().map(|(name, field)| (name.into(), field)).collect(), at, out);
    }
}

fn heads(all: &[&str]) -> Vec<String> {
    all.iter().map(|head| head.to_string()).collect()
}

/// A figure now and after; without a now there is nothing to compare with, and nothing is better.
fn row(label: impl Into<String>, what: &str, now: Option<String>, after: impl ToString, better: i32) -> Row {
    let dir = if now.is_some() { better.signum() } else { 0 };
    let cell = Cell { now: now.unwrap_or_default(), after: after.to_string(), dir, plain: false };
    Row { label: label.into(), what: what.into(), cells: vec![cell], on: false }
}

/// A row of numbers.
fn numbers(label: impl Into<String>, what: &str, now: i32, after: i32) -> Row {
    row(label, what, Some(now.to_string()), after, after - now)
}

fn kind_of(id: i32) -> usize {
    if id >= GLOVES { 2 } else { usize::from(id >= ARMOURS) }
}
const KIND: [&str; 3] = ["sword", "armour", "gloves"];

/// The share of a sword's blows that hurt a living enemy.
fn works(id: i32) -> f64 {
    if id == CRYSTAL || id == HOLY { 0.75 } else { 1.0 }
}

fn money(n: i32) -> String {
    format!("{n} GP")
}

fn count(n: i32, one: &str) -> String {
    format!("{n} {one}{}", if n == 1 { "" } else { "s" })
}

struct Change {
    rows: Vec<Row>,
    /// 1 better, -1 worse, 0 the same.
    dir: i32,
    verdict: String,
    notes: Vec<String>,
    brief: Vec<Note>,
}

/// A moment of the game.
struct Now<'a> {
    ram: &'a [u8],
    facts: &'a Facts,
    names: &'a Names,
    gold: i32,
    life: i32,
    most: i32,
    poisoned: bool,
}

impl<'a> Now<'a> {
    fn new(ram: &'a [u8], facts: &'a Facts, names: &'a Names) -> Now<'a> {
        let (gold, life, most) = (ram.u16(GOLD), ram.u16(HERO_LIFE), ram.u8(MOST_LIFE) * 10);
        Now { ram, facts, names, gold, life, most, poisoned: ram.u8(CONDITION) & 4 != 0 }
    }

    fn name(&self, id: i32) -> String {
        match self.names.item(id) {
            "" if (SWORDS..GEAR_END).contains(&id) => "This piece".into(),
            "" => "This".into(),
            name => name.into(),
        }
    }

    fn worn(&self, kind: usize) -> i32 {
        FIRST[kind] + self.ram.u8(WORN + kind as i32)
    }

    fn owned(&self, kind: usize) -> Vec<i32> {
        let mask = self.ram.u8(OWNED + kind as i32);
        (0..8).filter(|i| mask & 1 << i != 0).map(|i| FIRST[kind] + i).collect()
    }

    fn goblin_harm(&self, strength: i32, front: bool) -> i32 {
        harm(strength, GOBLIN_DEFENCE, front)
    }

    /// `id` worn in place of the piece worn of its kind; alone when it is that piece.
    fn gear_change(&self, id: i32) -> Change {
        let kind = kind_of(id);
        let old = self.worn(kind);
        let same = old == id;
        let compared = |label: &str, what: &str, now: i32, after: i32, better: i32| row(label, what, (!same).then(|| now.to_string()), after, better);
        let old_name = self.name(old);
        if kind == 0 {
            let (a, b) = (self.facts.figure(old), self.facts.figure(id));
            let need = |sword: i32, strength: i32| blows(GOBLIN_LIFE, self.goblin_harm(strength, true), works(sword));
            let (before, then) = (need(old, a), need(id, b));
            let said = |sword: i32, many: i32| format!("{}{many}", if works(sword) < 1.0 { "about " } else { "" });
            // As many blows, but some of them do no harm: neither better nor worse.
            let dir = match (before - then).signum() {
                0 if works(id) == works(old) => (b - a).signum(),
                dir => dir,
            };
            let special = match id {
                CRYSTAL => Some("1 blow in 4 freezes for about 2 seconds, without harm"),
                HOLY => Some("1 blow in 4 destroys ghosts and skeletons, and does nothing to most others"),
                _ => None,
            };
            let usual = [
                "A blow takes attack less defence, 12 for a goblin of 100 life, and 5 less from the front",
                "All swords are equally quick and long",
            ];
            return Change {
                rows: vec![
                    compared("Attack", "", a, b, b - a),
                    compared("Harm, front", "a goblin", self.goblin_harm(a, true), self.goblin_harm(b, true), b - a),
                    compared("Harm, back", "a goblin", self.goblin_harm(a, false), self.goblin_harm(b, false), b - a),
                    row("Blows to win", "a goblin", (!same).then(|| said(old, before)), said(id, then), before - then),
                ],
                dir: if same { 0 } else { dir },
                verdict: if same {
                    "You wear this sword".into()
                } else if then < before {
                    format!("Beats a goblin in {} blows, not {before}", said(id, then))
                } else if then > before {
                    format!("Weaker than your {old_name}: {} blows for a goblin, not {before}", said(id, then))
                } else if a == b {
                    format!("As good as your {old_name}")
                } else {
                    format!("{} {} harm a blow, yet as many blows for a goblin", (b - a).abs(), if b > a { "more" } else { "less" })
                },
                notes: special.into_iter().chain(usual).map(String::from).collect(),
                brief: [note(format!("Attack {b}"), if same { 0 } else { b - a })]
                    .into_iter()
                    .chain(special.map(|_| note(if id == CRYSTAL { "1 in 4 freezes" } else { "1 in 4 slays undead" }, 0)))
                    .collect(),
            };
        }
        let other = self.facts.figure(self.worn(3 - kind));
        let (a, b) = (self.facts.figure(old) + other, self.facts.figure(id) + other);
        let lost = |defence: i32, front: bool| harm(GOBLIN_STRENGTH, defence, front);
        let stand = |defence: i32| blows(self.most, lost(defence, true), 1.0);
        Change {
            rows: vec![
                compared("Defence", "", a, b, b - a),
                compared("Life lost, front", "", lost(a, true), lost(b, true), b - a),
                compared("Life lost, back", "", lost(a, false), lost(b, false), b - a),
                compared("Blows you last", "", stand(a), stand(b), stand(b) - stand(a)),
            ],
            dir: if same { 0 } else { (b - a).signum() },
            verdict: match (b - a).signum() {
                _ if same => if kind == 1 { "You wear this armour" } else { "You wear these" }.into(),
                1 => format!("Every blow takes {} less life", b - a),
                -1 => format!("Every blow takes {} more life than with your {old_name}", a - b),
                _ => format!("The same defence as your {old_name}: no change"),
            },
            notes: vec![
                "Counted for a goblin's blows, strength 28: it takes that less your defence, and 5 less from the front".into(),
                "Defence is armour and gloves together".into(),
            ],
            brief: vec![note(format!("Defence {b}"), if same { 0 } else { b - a })],
        }
    }

    fn life_after(&self, gives: i32) -> i32 {
        self.most.min(self.life + if self.poisoned { gives >> 1 } else { gives })
    }

    /// What a thing does if it is used now.
    fn use_change(&self, id: i32, buying: bool) -> Option<Change> {
        let g = GOODS.get(id)?;
        if let Some(life) = g.life {
            let gains = self.life_after(life) - self.life;
            let lost = life - gains;
            let by = 10.max(self.most - life);
            let by_itself = self.ram.u8(SETTINGS) & 4 != 0 && !self.poisoned;
            return Some(Change {
                rows: vec![numbers("Life", &format!("of {}", self.most), self.life, self.life + gains)],
                dir: i32::from(gains > 0),
                verdict: match () {
                    _ if gains == 0 && buying => format!("{life} life, for later: you lack none now"),
                    _ if gains == 0 => "You lack no life: it stays in the bag".into(),
                    _ if self.poisoned => format!("{gains} life: poison halves what food gives"),
                    _ if lost != 0 => format!("{gains} life, and {lost} of its {life} are wasted now"),
                    _ => format!("{gains} life, none of it wasted"),
                },
                notes: by_itself.then(|| format!("The game eats it by itself at {by} life or less")).into_iter().collect(),
                brief: vec![note(format!("Life {}", self.life + gains), gains)],
            });
        }
        if g.cures {
            let verdict = match (self.poisoned, buying) {
                (true, _) => "Ends the poison",
                (_, true) => "Ends poison, and nothing else",
                _ => "You are not poisoned: it stays in the bag",
            };
            return Some(Change {
                rows: Vec::new(),
                dir: i32::from(self.poisoned),
                verdict: verdict.into(),
                notes: vec!["It gives no life".into(), "Poison turns the pad round and halves what food gives".into()],
                brief: vec![note("ends poison", self.poisoned.into())],
            });
        }
        let uses = elements(self.ram);
        let filled = |i: usize| numbers(format!("Uses of {}", self.name(i as i32 + 1)), "", uses[i], MOST_USES);
        let rows = if id == 7 { (0..4).map(filled).collect() } else { Vec::new() };
        let brief = vec![note(g.short.unwrap_or_default(), g.good)];
        Some(Change { rows, dir: g.good, verdict: g.does.unwrap_or_default().into(), notes: Vec::new(), brief })
    }

    /// The same help for less money, here or in another shop.
    fn cheaper(&self, shop: &Shop, id: i32, price: i32) -> Option<String> {
        let g = GOODS.get(id);
        let alike = |other: i32| {
            let o = GOODS.get(other);
            other == id
                || match (g, o) {
                    (Some(g), _) if g.life.is_some() => o.and_then(|o| o.life) == g.life,
                    (Some(g), Some(o)) => g.cures && o.cures,
                    _ => false,
                }
        };
        let mut best: Option<(i32, i32, &Shop)> = None;
        for s in &self.facts.shops {
            for &(other, asked) in &s.prices {
                let better = best.is_none_or(|b| asked < b.1 || asked == b.1 && std::ptr::eq(s, shop));
                if asked < price && alike(other) && better {
                    best = Some((other, asked, s));
                }
            }
        }
        let (other, asked, s) = best?;
        let place = if std::ptr::eq(s, shop) { "here" } else { shop_name(s.room) };
        Some(if other == id { format!("Only {} {place}", money(asked)) } else { format!("{} does the same for {} {place}", self.name(other), money(asked)) })
    }

    /// Ten more uses of an element.
    fn element_change(&self, id: i32, price: i32) -> Change {
        let uses = elements(self.ram);
        let one = id as usize - 1;
        let (held, then) = (uses[one], MOST_USES.min(uses[one] + ELEMENT_USES));
        let spell = self.ram.u16(SPELL) & 15;
        let mut rows = vec![numbers(format!("Uses of {}", self.name(id)), "99 at most", held, then)];
        if spell & 1 << one != 0 {
            let name = Some(self.names.spell(spell)).filter(|n| !n.is_empty()).unwrap_or("your spell");
            let mut more = uses;
            more[one] = then;
            rows.push(numbers("Casts left", name, casts(uses, spell), casts(more, spell)));
        }
        Change {
            rows,
            dir: (then - held).signum(),
            verdict: format!("{} for {}", count(then - held, "more use"), money(price)),
            notes: vec!["A cast takes one use of every element in it".into()],
            brief: vec![note(format!("{then} uses"), then - held)],
        }
    }

    /// A thing on the counter, bought.
    fn offer(&self, shop: &Shop, id: i32, kind: Kind, price: i32, window: i32) -> Compared {
        let (element, gear) = (id <= 4, id >= SWORDS);
        let bag_full = || (ITEMS..ITEMS + ITEMS_LONG).all(|at| self.ram.u8(at) != 0);
        let refused = match () {
            _ if element => (elements(self.ram)[id as usize - 1] >= MOST_USES).then_some("Full: 99 uses"),
            _ => (!gear && bag_full()).then_some("Bag full"),
        };
        let change = if element {
            Some(self.element_change(id, price))
        } else if gear {
            Some(self.gear_change(id))
        } else {
            self.use_change(id, true)
        };
        let Change { rows, mut dir, mut verdict, mut notes, mut brief } =
            change.unwrap_or_else(|| Change { rows: Vec::new(), dir: 0, verdict: money(price), notes: Vec::new(), brief: Vec::new() });
        if gear {
            let worn = self.worn(kind_of(id));
            let better = self.owned(kind_of(id)).into_iter().rfind(|&o| o != worn && self.facts.worth(o) >= self.facts.worth(id));
            if let Some(better) = better.filter(|_| dir > 0) {
                verdict = format!("Not needed: your own {} is as good", self.name(better));
                dir = -1;
            }
            notes.insert(0, "Bought, it is not worn: put it on under Start, Equip".into());
        } else if let Some(cheaper) = self.cheaper(shop, id, price) {
            notes.insert(0, cheaper);
        }
        let pays = GOODS.get(id).map_or(0, |g| g.pays);
        if pays > price {
            notes.push(format!("A trader on Floor B3 pays {} for it, {} more than it costs here", money(pays), pays - price));
            if id != 9 {
                dir = 1;
            }
        }
        match refused {
            Some(refused) => brief.push(note(refused, -1)),
            None if price > self.gold => brief.push(note(format!("{} short", money(price - self.gold)), -1)),
            None => {}
        }
        let purse = match refused {
            Some(refused) => refused.into(),
            None if price > self.gold => format!("{} short", money(price - self.gold)),
            None => format!("{} left", money(self.gold - price)),
        };
        let table = Table {
            title: self.name(id),
            sub: match () {
                _ if gear => format!("{}, you wear {}", KIND[kind_of(id)], self.name(self.worn(kind_of(id)))),
                _ if element => "element".into(),
                _ => String::new(),
            },
            price: money(price),
            purse,
            short: refused.is_some() || price > self.gold,
            heads: if rows.first().is_some_and(|r| !r.cells[0].now.is_empty()) { heads(&["Now", "After"]) } else { Vec::new() },
            rows,
            verdict,
            tone: dir,
            notes,
            ..Table::default()
        };
        Compared { kind, id: Some(id), table, helper: over_scene(self.ram, window, self.name(id), brief) }
    }

    /// A shop with nothing near: all that lies on its counters.
    fn shelf(&self, shop: &Shop, things: &[i32]) -> Compared {
        let price = |id: i32| shop.price(id).unwrap_or(0);
        let change = |id: i32| (id >= SWORDS).then(|| self.gear_change(id));
        let says = |id: i32| -> String {
            if id <= 4 {
                return format!("{ELEMENT_USES} uses");
            }
            if let Some(gear) = change(id) {
                let Row { label, cells, .. } = &gear.rows[0];
                let Cell { now, after, .. } = &cells[0];
                return if now.is_empty() { format!("{label} is {after}") } else { format!("{label} {now} to {after}") };
            }
            match GOODS.get(id) {
                Some(g) if g.life.is_some() => format!("{} life", g.life.unwrap_or(0)),
                Some(g) if g.cures => "ends poison".into(),
                g => g.and_then(|g| g.short).unwrap_or_default().into(),
            }
        };
        // The best of the gear for its money, else the most life for its money.
        // As on a thing's own card: nothing that a piece already owned equals.
        let have = |id: i32| self.owned(kind_of(id)).iter().any(|&o| self.facts.worth(o) >= self.facts.worth(id));
        let mut gear: Vec<i32> = things.iter().copied().filter(|&id| change(id).is_some_and(|c| c.dir > 0) && !have(id)).collect();
        gear.sort_by_key(|&id| price(id));
        let per = |id: i32| f64::from(GOODS.get(id).and_then(|g| g.life).unwrap_or(0)) / f64::from(price(id));
        let mut eat: Vec<i32> = things.iter().copied().filter(|&id| per(id) > 0.0).collect();
        eat.sort_by(|&a, &b| per(b).total_cmp(&per(a)));
        let elsewhere = |id: i32| self.facts.shops.iter().any(|s| !std::ptr::eq(s, shop) && s.price(id).unwrap_or(0) > price(id));
        let lower: Vec<String> = things.iter().filter(|&&id| elsewhere(id)).map(|&id| self.name(id)).collect();
        let can = gear.iter().rfind(|&&id| price(id) <= self.gold);
        let verdict = if let Some(&best) = can {
            let says = says(best);
            format!("You can afford the {}: {}{}", self.name(best), says[..1].to_lowercase(), &says[1..])
        } else if let Some(&first) = gear.first() {
            format!("{} short of the first better piece, {}", money(price(first) - self.gold), self.name(first))
        } else if !lower.is_empty() {
            format!("Cheaper here than in town: {}", lower.join(", "))
        } else if eat.len() > 1 {
            format!("{} gives the most life for its price", self.name(eat[0]))
        } else {
            "Go up to a thing to compare it".into()
        };
        let line = |&id: &i32| Row {
            label: self.name(id),
            what: says(id),
            cells: vec![Cell { after: money(price(id)), dir: if price(id) > self.gold { -1 } else { 0 }, ..Cell::default() }],
            on: false,
        };
        let table = Table {
            title: "On sale here".into(),
            sub: "Red: more than you have".into(),
            purse: money(self.gold),
            many: true,
            heads: heads(&["Price"]),
            rows: things.iter().map(line).collect(),
            verdict,
            tone: i32::from(can.is_some()),
            ..Table::default()
        };
        Compared { kind: Kind::Shelf, id: None, table, helper: None }
    }

    /// A thing shown to a trader of the dungeon.
    fn sale(&self, id: i32, window: i32) -> Compared {
        let g = GOODS.get(id);
        let pays = g.map_or(0, |g| g.pays);
        let asked = self.facts.shops.iter().filter_map(|s| Some((s.price(id)?, s.room))).min_by_key(|a| a.0);
        let gain = asked.is_some_and(|(price, _)| pays > price);
        let after = 0xffff.min(self.gold + pays);
        let verdict = match g {
            _ if pays == 0 => "The trader does not want this".into(),
            Some(g) if g.life.is_some() => format!("You give up {} life", g.life.unwrap_or(0)),
            Some(g) if g.cures => "You give up a cure for poison".into(),
            _ if id == 0x1b || id == 9 => "Sell it: it is of no other use".into(),
            g => g.and_then(|g| g.does).map_or(money(pays), String::from),
        };
        let costs = |(price, room)| format!("{} {} {}", if gain { "It costs only" } else { "To buy one again costs" }, money(price), shop_name(room));
        let table = Table {
            title: self.name(id),
            sub: "sold to the trader".into(),
            price: if pays != 0 { format!("+{}", money(pays)) } else { String::new() },
            purse: if pays != 0 { format!("{} after", money(after)) } else { "Not bought".into() },
            short: pays == 0,
            heads: if pays != 0 { heads(&["Now", "After"]) } else { Vec::new() },
            rows: if pays != 0 { vec![row("Gold", "", Some(self.gold.to_string()), after, 1)] } else { Vec::new() },
            verdict,
            tone: if pays == 0 { -1 } else { i32::from(gain) },
            notes: asked.map(costs).into_iter().collect(),
            ..Table::default()
        };
        let brief = if pays != 0 { note(format!("+{}", money(pays)), 1) } else { note("not bought", -1) };
        Compared { kind: Kind::Sell, id: Some(id), table, helper: over_scene(self.ram, window, self.name(id), vec![brief]) }
    }

    /// The Equip page: the piece under the cursor, or what is owned of its kind on an empty square.
    fn equip(&self, cursor: i32) -> Compared {
        let kind = (cursor as usize >> 3).min(2);
        let id = FIRST[kind] + (cursor & 7);
        let (own, on) = (self.owned(kind), self.worn(kind));
        if own.contains(&id) {
            let same = id == on;
            let change = self.gear_change(id);
            let table = Table {
                title: self.name(id),
                sub: if same { "worn now".into() } else { format!("instead of {}", self.name(on)) },
                heads: if same { Vec::new() } else { heads(&["Now", "After"]) },
                rows: change.rows,
                verdict: change.verdict,
                tone: change.dir,
                notes: change.notes,
                ..Table::default()
            };
            let brief = change.brief.into_iter().chain(same.then(|| note("worn", 0))).collect();
            let row = Rect::new(96 + 24 * (cursor & 7), 72 + 24 * kind as i32, 16, 16);
            return Compared { kind: Kind::Equip, id: Some(id), table, helper: over_menu(row, self.name(id), brief) };
        }
        let mut best = own.first().copied().unwrap_or(on);
        for &o in &own {
            if self.facts.worth(o) > self.facts.worth(best) {
                best = o;
            }
        }
        let up = self.facts.worth(best) > self.facts.worth(on);
        let line = |&o: &i32| Row {
            label: self.name(o),
            what: if o == on { "worn" } else { "" }.into(),
            cells: vec![Cell { after: self.facts.figure(o).to_string(), ..Cell::default() }],
            on: o == on,
        };
        let table = Table {
            title: ["Your swords", "Your armour", "Your gloves"][kind].into(),
            sub: "Nothing in this square yet".into(),
            many: true,
            heads: heads(&[if kind == 0 { "Attack" } else { "Defence" }]),
            rows: own.iter().map(line).collect(),
            verdict: if up { format!("Better than what you wear: {}", self.name(best)) } else { "You wear the best you have".into() },
            tone: i32::from(up),
            ..Table::default()
        };
        Compared { kind: Kind::Equip, id: None, table, helper: None }
    }

    /// The Inventory page: the thing under the cursor, used. None for an empty square and for things not known here.
    fn bag(&self, cursor: i32) -> Option<Compared> {
        let id = if cursor < ITEMS_LONG { self.ram.u8(ITEMS + cursor) } else { 0 };
        let change = self.use_change(id, false)?;
        let table = Table {
            title: self.name(id),
            sub: "used now".into(),
            heads: if change.rows.is_empty() { Vec::new() } else { heads(&["Now", "After"]) },
            rows: change.rows,
            verdict: change.verdict,
            tone: change.dir,
            notes: change.notes,
            ..Table::default()
        };
        let row = Rect::new(16 + 24 * (cursor % 12), 56 + 24 * (cursor / 12), 16, 16);
        Some(Compared { kind: Kind::Bag, id: Some(id), table, helper: over_menu(row, self.name(id), change.brief) })
    }

    /// The spell `then` in place of the one chosen.
    fn spell(&self, then: i32, how: String) -> Compared {
        let now = self.ram.u16(SPELL) & 15;
        let same = now == then;
        let name = |mix: i32| match (self.names.spell(mix), mix) {
            ("", 0) => "No Magic".to_string(),
            ("", _) => "This mix".into(),
            (name, _) => name.into(),
        };
        let uses = elements(self.ram);
        let [a, b] = [now, then].map(|mix| &SPELLS[mix as usize]);
        let compared = !same && now != 0;
        let front = |strength: i32| self.goblin_harm(strength, true);
        let or_none = |n: Option<i32>| n.map_or("none".into(), |n| n.to_string());
        let mut rows = Vec::new();
        if b.strength.is_some() || compared && a.strength.is_some() {
            // Against a spell that does no harm neither is the better one: no arrow.
            let by = a.strength.zip(b.strength).map_or(0, |(x, y)| y - x);
            rows.push(row("Strength", "", compared.then(|| or_none(a.strength)), or_none(b.strength), by));
            let what = if b.pieces { "each of 6" } else { "a goblin" };
            rows.push(row("Harm, front", what, compared.then(|| or_none(a.strength.map(front))), or_none(b.strength.map(front)), by));
        }
        if then == 8 {
            rows.push(numbers("Life", &format!("of {}", self.most), self.life, self.life_after(10)));
        }
        let (had, has) = (casts(uses, now), casts(uses, then));
        if then != 0 {
            rows.push(row("Casts left", "", compared.then(|| had.to_string()), has, has - had));
        }
        let sword = front(self.facts.figure(self.worn(0)));
        let parts: Vec<String> =
            (0..4).filter(|i| then & 1 << i != 0).map(|i| format!("{} {}", self.name(i + 1), uses[i as usize])).collect();
        let table = Table {
            title: name(then),
            sub: if same { "the spell chosen".into() } else { how },
            heads: match () {
                _ if compared && !rows.is_empty() => vec![name(now), name(then)],
                _ if then == 8 => heads(&["Now", "After"]),
                _ => Vec::new(),
            },
            rows,
            verdict: match b.strength {
                _ if then == 0 => "No spell is chosen".into(),
                Some(strength) => {
                    let pieces = if b.pieces { "6 pieces, each " } else { "" };
                    format!("{pieces}{} off a goblin from the front. Your sword: {sword}", front(strength))
                }
                None => b.does.into(),
            },
            notes: (then != 0).then(|| format!("One use of each element a cast: {}", parts.join(", "))).into_iter().collect(),
            ..Table::default()
        };
        let does = b.strength.map_or("no harm".into(), |strength| format!("Strength {strength}"));
        let brief = if then != 0 { vec![note(does, 0), note(count(has, "cast"), 0)] } else { Vec::new() };
        Compared { kind: Kind::Magic, id: None, table, helper: over_menu(Rect::new(48, 56, 112, 24), name(then), brief) }
    }

    /// The page of the game's menu that is open.
    fn menu(&self) -> Option<Compared> {
        let (ram, pages) = (self.ram, &self.facts.pages);
        let depth = ram.u16(PAGES + 2);
        if depth == 0 || depth > 36 {
            return None;
        }
        let page = ram.address(PAGES + 4 + depth) & 0xff_ffff;
        let cursor = ram.u16(PAGES + 10 + depth);
        let chosen = ram.u16(SPELL) & 15;
        match page {
            _ if page == pages.equip => Some(self.equip(cursor)),
            _ if page == pages.bag => self.bag(cursor),
            _ if page == pages.magic && (cursor > 3 || ram.u8(ELEMENTS + cursor) == 0) => Some(self.spell(chosen, String::new())),
            _ if page == pages.magic => {
                let way = if chosen & 1 << cursor != 0 { "taken out" } else { "put in" };
                Some(self.spell(chosen ^ 1 << cursor, format!("with {} {way}", self.name(cursor + 1))))
            }
            _ if page == pages.mix => Some(self.spell(cursor & 15, "from the list".into())),
            _ => None,
        }
    }

    /// The talk under way that stands at one of these places in the cartridge.
    fn talk(&self, places: &[i32]) -> Option<i32> {
        scene(self.ram).find(|&at| places.contains(&(self.ram.address(at + 0x16) & 0xff_ffff)) && self.ram.u16(at + 0x12) >= 0xd000)
    }

    /// The window of any speech there is, or 0.
    fn speech(&self) -> i32 {
        let script = |at: i32| (0x1b000..0x1d000).contains(&(self.ram.address(at + 0x16) & 0xff_ffff));
        let window = |at: i32| Some(self.ram.u16(at + 0x14)).filter(|w| *w >= 0xd000 && self.ram.u16(at + 0x12) >= 0xd000);
        scene(self.ram).filter(|&at| script(at)).find_map(window).unwrap_or(0)
    }

    /// The things a shopkeeper offers here: the number in the list, and the place on the scene.
    fn on_sale(&self, shop: &Shop) -> Vec<(i32, i32)> {
        let ram = self.ram;
        let offered = |at: i32| {
            let owner = ram.u16(at + 0x3a);
            let id = ram.u8(at + 0x39);
            let is = ram.u8(at + 0x38) == 0x20 && ram.u8(at + 0x20) != 0 && owner != at && owner >= 0xd000 && at != HERO;
            (is && shop.price(id).is_some()).then_some((id, at))
        };
        scene(ram).filter_map(offered).collect()
    }

    /// What is being bought or sold.
    fn deal(&self) -> Option<Compared> {
        let (ram, facts) = (self.ram, self.facts);
        let places: Vec<i32> = facts.traders.iter().flat_map(|&at| [at, at + 2]).collect();
        if let Some(trader) = self.talk(&places) {
            let list = ram.u16(trader + 0x14);
            let asked = facts.traders.contains(&((ram.address(trader + 0x16) & 0xff_ffff) - 2));
            let slot = match asked {
                true => ram.u8(trader + 0x2d),
                false if list >= 0xd000 => ram.u8(list + 0x1a),
                false => 0xff,
            };
            let id = if slot < ITEMS_LONG { ram.u8(ITEMS + slot) } else { 0 };
            return (id != 0).then(|| self.sale(id, list));
        }
        let shop = facts.shops.iter().find(|s| s.room == ram.u16(ROOM))?;
        let things = self.on_sale(shop);
        if let Some(asking) = self.talk(&[shop.asks, shop.no]) {
            let price = ram.u16(asking + 0x10);
            let thing = things.iter().find(|(_, at)| *at == ram.u16(asking + 0x0e));
            if let Some(&(id, _)) = thing.filter(|(id, _)| shop.price(*id) == Some(price)) {
                return Some(self.offer(shop, id, Kind::Buy, price, ram.u16(asking + 0x14)));
            }
        }
        let far = |at: i32| (ram.u16(at + 0x0a) - ram.u16(HERO_X)).abs().max((ram.u16(at + 0x0e) - ram.u16(HERO_Y)).abs());
        if let Some(&(id, _)) = things.iter().filter(|t| far(t.1) <= NEAR).min_by_key(|t| far(t.1)) {
            return Some(self.offer(shop, id, Kind::Near, shop.price(id)?, self.speech()));
        }
        let all: Vec<i32> = shop.prices.iter().map(|p| p.0).filter(|id| things.iter().any(|t| t.0 == *id)).collect();
        (!all.is_empty()).then(|| self.shelf(shop, &all))
    }
}

/// The choice the game has open now.
pub fn read(ram: &[u8], facts: &Facts, names: &Names) -> Option<Compared> {
    let now = Now::new(ram, facts, names);
    match ram.u16(GAME_STATE) {
        MENU => now.menu(),
        PLAY => now.deal(),
        _ => None,
    }
}

// ---- Spells ----

#[derive(Clone, Debug, PartialEq)]
pub struct Element {
    pub name: String,
    pub uses: i32,
}
say::fields!(Element { name, uses });

#[derive(Clone, Debug, PartialEq)]
pub struct Mix {
    pub mask: i32,
    pub name: String,
    pub does: String,
    pub casts: i32,
    pub tried: bool,
}
say::fields!(Mix { mask, name, does, casts, tried });

#[derive(Clone, Debug, PartialEq)]
pub struct MagicView {
    pub elements: Vec<Element>,
    /// The mix now chosen, 0 for none.
    pub chosen: i32,
    /// Life the sword takes off a goblin from the front.
    pub sword: i32,
    /// All fifteen, those of one element first.
    pub mixes: Vec<Mix>,
}
say::fields!(MagicView { elements, chosen, sword, mixes });

impl MagicView {
    /// The elements held and every mix of them, with `tried` the mixes cast so far, a bit each.
    pub fn read(ram: &[u8], facts: &Facts, names: &Names, tried: i32) -> MagicView {
        let now = Now::new(ram, facts, names);
        let uses = elements(ram);
        let mix = |mask: i32| {
            let spell = &SPELLS[mask as usize];
            Mix {
                mask,
                name: Some(names.spell(mask)).filter(|n| !n.is_empty()).unwrap_or("This mix").into(),
                does: match spell.strength.map(|s| now.goblin_harm(s, true)) {
                    Some(off) if spell.pieces => format!("{off} off, 6 pieces"),
                    Some(off) => format!("{off} life off"),
                    None => spell.short.into(),
                },
                casts: casts(uses, mask),
                tried: tried & 1 << mask != 0,
            }
        };
        let mut masks: Vec<i32> = (1..16).collect();
        masks.sort_by_key(|mask| mask.count_ones());
        MagicView {
            elements: (0..4).map(|i| Element { name: now.name(i + 1), uses: uses[i as usize] }).collect(),
            chosen: ram.u16(SPELL) & 15,
            sword: now.goblin_harm(facts.figure(now.worn(0)), true),
            mixes: masks.into_iter().map(mix).collect(),
        }
    }
}

/// Notices a cast: a use of every element in the chosen mix goes at once, and of no other.
#[derive(Default)]
pub struct CastWatch {
    last: Option<[i32; 4]>,
}

impl CastWatch {
    /// The mix just cast.
    pub fn look(&mut self, ram: &[u8]) -> Option<i32> {
        let now = elements(ram);
        let last = std::mem::replace(&mut self.last, (ram.u16(GAME_STATE) == PLAY).then_some(now))?;
        let mix = ram.u16(SPELL) & 15;
        let cast = (0..4).all(|i| now[i] == last[i] - i32::from(mix & 1 << i != 0));
        (mix != 0 && cast).then_some(mix)
    }
}

// ---- Gains ----

/// Frames a gain stays, about eight seconds.
const STAYS: u64 = 480;

struct Gain {
    /// The gear gained, or None for life.
    id: Option<i32>,
    /// The most life before.
    from: i32,
    room: i32,
    until: u64,
}

/// Gear or life gained in play: shown for a while, until the next room, the menu or a tap.
#[derive(Default)]
pub struct GainWatch {
    /// The gear owned, and the most life.
    last: Option<([i32; 3], i32)>,
    shown: Option<Gain>,
}

impl GainWatch {
    pub fn put_away(&mut self) {
        self.shown = None;
    }

    pub fn look(&mut self, frame: u64, ram: &[u8], facts: &Facts, names: &Names) -> Option<Compared> {
        let state = ram.u16(GAME_STATE);
        if state != PLAY {
            if state != MENU {
                self.last = None;
            }
            self.shown = None;
            return None;
        }
        let (gear, most) = (std::array::from_fn(|kind| ram.u8(OWNED + kind as i32)), ram.u8(MOST_LIFE) * 10);
        let last = self.last.replace((gear, most));
        let room = ram.u16(ROOM);
        if let Some((had, from)) = last {
            let id = (0..3).find_map(|kind| Some(gear[kind] & !had[kind]).filter(|&new| new != 0).map(|new| FIRST[kind] + new.trailing_zeros() as i32));
            if id.is_some() || most > from {
                self.shown = Some(Gain { id, from, room, until: frame + STAYS });
            }
        }
        self.shown = self.shown.take().filter(|s| (s.until - STAYS..=s.until).contains(&frame) && s.room == room);
        let gain = self.shown.as_ref()?;
        let now = Now::new(ram, facts, names);
        let Some(id) = gain.id else {
            let defence = facts.figure(now.worn(1)) + facts.figure(now.worn(2));
            let stand = |life: i32| blows(life, harm(GOBLIN_STRENGTH, defence, true), 1.0);
            let table = Table {
                title: "More life".into(),
                sub: "for good".into(),
                heads: heads(&["Before", "Now"]),
                rows: vec![numbers("Most life", "", gain.from, most), numbers("Blows you last", "a goblin, front", stand(gain.from), stand(most))],
                verdict: format!("Up to {most} life now, not {}", gain.from),
                tone: 1,
                ..Table::default()
            };
            return Some(Compared { kind: Kind::Life, id: None, table, helper: None });
        };
        let worn = now.worn(kind_of(id));
        if worn == id {
            return None;
        }
        let change = now.gear_change(id);
        let table = Table {
            title: now.name(id),
            sub: format!("yours, you wear {}", now.name(worn)),
            heads: heads(&["Now", "After"]),
            rows: change.rows,
            verdict: change.verdict,
            tone: change.dir,
            notes: std::iter::once("Put it on under Start, Equip".into()).chain(change.notes).collect(),
            ..Table::default()
        };
        Some(Compared { kind: Kind::Found, id: Some(id), table, helper: None })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn facts() -> Facts {
        let gear = [[17, 22, 26, 30, 30, 32, 34, 40], [2, 4, 6, 8, 10, 12, 14, 16], [1, 2, 3, 4, 5, 6, 7, 8]];
        Facts { gear, shops: Vec::new(), traders: Vec::new(), pages: MenuPages { bag: 1, equip: 2, magic: 3, mix: 4 } }
    }

    #[test]
    fn a_blow_is_counted_from_the_front() {
        assert_eq!([harm(28, 12, true), harm(28, 12, false), harm(10, 12, false)], [11, 16, 0]);
        assert_eq!([blows(100, 11, 1.0), blows(100, 25, 1.0), blows(100, 0, 1.0), blows(90, 10, 0.75)], [10, 4, 0, 12]);
    }

    #[test]
    fn gear_is_compared_with_what_is_worn_and_a_gain_shows() {
        let (facts, names) = (facts(), Names::default());
        let mut ram = vec![0u8; 0x10000];
        ram[GAME_STATE as usize + 1] = PLAY as u8;
        ram[MOST_LIFE as usize] = 10;
        ram[OWNED as usize] = 1;
        let mut gains = GainWatch::default();
        assert_eq!(gains.look(4, &ram, &facts, &names), None);
        ram[OWNED as usize] = 0b1001;
        let found = gains.look(8, &ram, &facts, &names).unwrap();
        assert_eq!((found.kind, found.id), (Kind::Found, Some(0x43)));
        let attack = &found.table.rows[0].cells[0];
        assert_eq!((&*attack.now, &*attack.after, attack.dir), ("17", "30", 1));
        assert_eq!(found.table.rows[3].cells[0].after, "8");
        assert_eq!(gains.look(8 + STAYS + 4, &ram, &facts, &names), None);
    }

    #[test]
    fn the_shelf_leaves_out_what_an_owned_piece_equals() {
        let (facts, names) = (facts(), Names::default());
        let mut ram = vec![0u8; 0x10000];
        // The second sword is worn and the fourth owned too; the third is weaker than the fourth, the eighth is not.
        ram[WORN as usize] = 1;
        ram[OWNED as usize] = 0b1010;
        let shop = Shop { room: 0, prices: vec![(SWORDS + 2, 100), (SWORDS + 7, 500)], asks: 0, no: 0 };
        let shelf = Now::new(&ram, &facts, &names).shelf(&shop, &[SWORDS + 2, SWORDS + 7]);
        assert!(shelf.table.verdict.starts_with(&format!("{} short", money(500))), "{}", shelf.table.verdict);
    }

    #[test]
    fn a_cast_takes_one_of_each_element() {
        let mut ram = vec![0u8; 0x10000];
        ram[GAME_STATE as usize + 1] = PLAY as u8;
        ram[SPELL as usize + 1] = 5;
        ram[ELEMENTS as usize..][..4].copy_from_slice(&[9, 8, 7, 6]);
        let mut watch = CastWatch::default();
        assert_eq!(watch.look(&ram), None);
        ram[ELEMENTS as usize..][..4].copy_from_slice(&[8, 8, 6, 6]);
        assert_eq!([watch.look(&ram), watch.look(&ram)], [Some(5), None]);
    }
}
