// SPDX-License-Identifier: GPL-3.0-only
//! Before and after, at the moment of a choice: what a thing in a shop or a find would change for each of the party, by
//! the cartridge's own rules.
//!
//! At a shop's counter the game keeps its stock at $FF1000 (32 item numbers) with the prices at $FF1020 (32 words), and
//! what the party can sell at $FF1060 with the prices at $FF1080: the bags of the living, eight to a member. $FFA91C is
//! the choice in the shop's menu (0 buy, 1 sell), $FFA3AE is $0500 while the hand is on the grid, and the hand's place is
//! at $FFA3B4 and $FFA3B6: three cells a step from $90 across and from $E8 down, eight to a row. $FF10C4 is the party's
//! gold in one sum. The record's own armour class (+$67) is only brought up to date when the game looks, so it is worked
//! out here from the bag.
//!
//! A shop opens when the party steps into the square of its keeper: the list at $D3E4 (five words a place: top, bottom,
//! left, right, and a word with the story's last step and the speaker's number) is searched with the party's place at
//! $FF914C and $FF914E, and speakers 0 to 2 are the armour, weapon and magic shops ($D360). On its menu (Buy, Sell, Leave)
//! $FFA3AE is 0 and the hand stands at $B8 down and at one of the three places across at $C4E8; leaving sets $FFA3AE to
//! $0500 and the hand to 1 across ($C4AC).

use crate::party::{CLASS, CLASSES, HP, HP_MAX, LEVEL, MEMBERS, NAME, PARTY, RECORD_BYTES};
use crate::rules::{class, kind, Attack, Rules, RING_OF_PROTECTION};
use shared::Bytes;

const BAG: i32 = 0x2c;
const BAG_SLOTS: i32 = 8;
const HANDS: i32 = 0x1e;
const PREPARED: i32 = 0x34;
const PREPARED_SLOTS: i32 = 30;
const STRENGTH: i32 = 0x52;
const DEXTERITY: i32 = 0x55;
const STORY: i32 = 0x8f3e;
const SPEAKS: i32 = 0x8f44;
const WALKING: i32 = 0x8f45;
const STOCK: i32 = 0x1000;
const PRICES: i32 = 0x1020;
const SELLING: i32 = 0x1060;
const SELL_PRICES: i32 = 0x1080;
const PARTY_GOLD: i32 = 0x10c4;
const MENU_CHOICE: i32 = 0xa91c;
const ON_GRID: i32 = 0xa3ae;
const HAND_X: i32 = 0xa3b4;
const HAND_Y: i32 = 0xa3b6;
const PLACE_X: i32 = 0x914c;
const PLACE_Y: i32 = 0x914e;
const SPEAKERS: i32 = 0xd3e4;
/// Cells of a counter's grid.
const GRID: i32 = 32;

/// One of the party as the rules need them.
#[derive(Clone, Debug, PartialEq)]
pub struct Member {
    /// Which of the four records, 0 to 3.
    pub slot: usize,
    pub name: String,
    class: i32,
    level: i32,
    alive: bool,
    strength: i32,
    dexterity: i32,
    pub bag: Vec<i32>,
    hands: [i32; 2],
    prepared: Vec<i32>,
}

/// The party; a record with no name, class or hit points to have is left out.
pub fn members(ram: &[u8]) -> Vec<Member> {
    let member = |i: i32| {
        let at = PARTY + i * RECORD_BYTES;
        let class = ram.u8(at + CLASS) & 7;
        let letters = (0..16).map(|k| ram.u8(at + NAME + k) as u8).take_while(|b| (32..127).contains(b));
        let name = letters.map(char::from).collect::<String>().trim().to_string();
        let known = !name.is_empty() && !CLASSES[class as usize].is_empty() && ram.u8(at + HP_MAX) != 0;
        let bytes = |from: i32, count: i32| (at + from..at + from + count).map(|at| ram.u8(at));
        known.then(|| Member {
            slot: i as usize,
            name,
            class,
            level: ram.u8(at + LEVEL) & 15,
            alive: ram.u8(at + HP) > 0,
            strength: ram.u8(at + STRENGTH),
            dexterity: ram.u8(at + DEXTERITY),
            bag: bytes(BAG, BAG_SLOTS).collect(),
            hands: [ram.u8(at + HANDS), ram.u8(at + HANDS + 1)],
            prepared: bytes(PREPARED, PREPARED_SLOTS).filter(|&id| id != 0).collect(),
        })
    };
    (0..MEMBERS).filter_map(member).collect()
}

#[derive(Clone, Debug, PartialEq)]
pub struct Figure {
    pub label: &'static str,
    pub now: String,
    pub after: String,
    /// None for the same, or for what cannot be weighed.
    pub better: Option<bool>,
}
say::fields!(Figure { label, now, after, better });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct CardRow {
    pub name: String,
    /// Said beside or in place of figures: it cannot be used, changes nothing, or reaches further.
    pub note: String,
    pub figures: Vec<Figure>,
}
say::fields!(CardRow { name, note, figures });

#[derive(Clone, Debug, PartialEq)]
pub struct Card {
    /// "buy", "sell" or "found".
    pub kind: &'static str,
    /// The shop's own name; empty for a find and for a shop that cannot be told.
    pub place: String,
    pub item: String,
    /// In gold; none for a find.
    pub price: Option<i32>,
    pub gold: Option<i64>,
    pub rows: Vec<CardRow>,
    /// The plain answer, then anything worth knowing beside it.
    pub lines: Vec<String>,
}
say::fields!(Card { kind, place, item, price, gold, rows, lines });

/// Said once on a card that shows an armour class.
const LOWER_IS_BETTER: &str = "A lower AC is harder to hit.";
const FAR: &str = "Hits from a distance";
const CANNOT: &str = "Cannot use it";
const NO_CHANGE: &str = "No change";

fn range(a: Attack) -> String {
    format!("{}-{}", a.least, a.most)
}

fn signed(n: i32) -> String {
    format!("{n:+}")
}

/// Twice the middle of its damage.
fn middle(a: Attack) -> i32 {
    a.least + a.most
}

/// The weapon a member fights with: the first hand that holds one.
fn held(r: Rules, m: &Member) -> Option<i32> {
    m.hands.into_iter().find(|&id| r.is_weapon(id))
}

pub fn list(names: &[&str]) -> String {
    match names {
        [first @ .., last] if !first.is_empty() => format!("{} and {last}", first.join(", ")),
        _ => names.concat(),
    }
}

fn better(after: i32, now: i32) -> Option<bool> {
    (after != now).then_some(after > now)
}

#[derive(Default)]
struct Gain {
    row: CardRow,
    /// How much better, twice over in the item's own measure; 0 for none, below 0 for harm.
    by: i32,
    say: String,
}

/// One member's row for a thing they might carry. A weapon is set against the weapon in hand; a suit, a shield or a worn
/// thing against the bag without it. `bag` is the member's bag before the thing.
fn row_for(r: Rules, m: &Member, bag: &[i32], id: i32) -> Gain {
    let item = r.item(id);
    let mut row = CardRow { name: m.name.clone(), ..CardRow::default() };
    let noted = |note: String| Gain { row: CardRow { name: m.name.clone(), note, figures: vec![] }, ..Gain::default() };
    // The magic shop leaves its warning out for a thief of level 10 ($C88A); nobody has seen one use what is bought there,
    // so the card keeps to the rule that says who may.
    if !r.may_use(id, m.class) {
        return noted(CANNOT.into());
    }
    let hit = |now: Attack, after: Attack, better| Figure { label: "To hit", now: signed(now.add), after: signed(after.add), better };
    let damage = |now: Attack, after: Attack, better| Figure { label: "Damage", now: range(now), after: range(after), better };
    let same_damage = |a: Attack, b: Attack| (a.least, a.most) == (b.least, b.most);
    let hand = held(r, m);
    if item.is_weapon() {
        let after = r.attack(m.strength, id, bag);
        let Some(have) = hand else {
            row.note = if item.ranged { FAR.into() } else { String::new() };
            let new = |label, after| Figure { label, now: "-".into(), after, better: Some(true) };
            row.figures = vec![new("To hit", signed(after.add)), new("Damage", range(after))];
            return Gain { row, by: 2 * middle(after), say: format!("damage {}", range(after)) };
        };
        let now = r.attack(m.strength, have, bag);
        if r.item(have).ranged != item.ranged {
            // One reaches across the field and the other does not: the figures are shown, and nothing is called better.
            row.note = if item.ranged { FAR } else { "For the hand" }.into();
            if after.add != now.add {
                row.figures.push(hit(now, after, None));
            }
            if !same_damage(after, now) {
                row.figures.push(damage(now, after, None));
            }
            return Gain { row, ..Gain::default() };
        }
        if have == id || after == now {
            return noted(format!("Same as {}", r.item(have).name));
        }
        // Only what changes is shown, so that a row stays on its line.
        if after.add != now.add {
            row.figures.push(hit(now, after, better(after.add, now.add)));
        }
        if !same_damage(after, now) {
            row.figures.push(damage(now, after, better(middle(after), middle(now))));
        }
        let say = if middle(after) != middle(now) {
            format!("damage {} to {}", range(now), range(after))
        } else {
            format!("to hit {} to {}", signed(now.add), signed(after.add))
        };
        return Gain { row, by: 2 * (middle(after) - middle(now) + 2 * (after.add - now.add)), say };
    }
    if !item.is_put_on() {
        return noted("Can use it".into());
    }
    let with: Vec<i32> = bag.iter().copied().chain([id]).collect();
    let class = |bag: &[i32]| r.armour_class(m.class, m.dexterity, bag);
    let (now, after) = (class(bag), class(&with));
    let mut says = Vec::new();
    let mut by = 0;
    if after != now {
        row.figures.push(Figure { label: "AC", now: now.to_string(), after: after.to_string(), better: Some(after < now) });
        says.push(format!("AC {now} to {after}"));
        by += 2 * (now - after);
    }
    if let Some(have) = hand {
        let [now, after] = [bag, &with].map(|bag| r.attack(m.strength, have, bag));
        if after.add != now.add {
            row.figures.push(hit(now, after, better(after.add, now.add)));
            says.push(format!("to hit {} to {}", signed(now.add), signed(after.add)));
            by += 2 * (after.add - now.add);
        }
        if middle(after) != middle(now) {
            row.figures.push(damage(now, after, better(middle(after), middle(now))));
            by += middle(after) - middle(now);
        }
    }
    // A worn thing with nothing to measure (a ring against fire) still does its own work.
    if row.figures.is_empty() {
        return noted(if item.kind == kind::WORN { "Can use it" } else { NO_CHANGE }.into());
    }
    Gain { row, by, say: says.into_iter().next().unwrap_or("more damage".into()) }
}

/// The rows, the sentence that says who gains most, and what else is worth knowing. `bags` are the bags without the
/// thing, one a member.
fn compared(r: Rules, party: &[Member], bags: &[Vec<i32>], id: i32) -> (Vec<CardRow>, String, Vec<String>) {
    let item = r.item(id);
    let living = party.iter().zip(bags).filter(|(m, _)| m.alive);
    let gains: Vec<Gain> = living.map(|(m, bag)| row_for(r, m, bag, id)).collect();
    let rows: Vec<CardRow> = gains.iter().map(|g| g.row.clone()).collect();
    let more = if rows.iter().any(|row| row.figures.iter().any(|f| f.label == "AC")) { vec![LOWER_IS_BETTER.into()] } else { vec![] };
    let can: Vec<&str> = rows.iter().filter(|row| row.note != CANNOT).map(|row| &*row.name).collect();
    let most = gains.iter().map(|g| g.by).max().unwrap_or(0);
    let answer = if let Some(best) = gains.iter().find(|g| g.by == most && most > 0) {
        let alike: Vec<&str> = gains.iter().filter(|g| g.by == most).map(|g| &*g.row.name).collect();
        if alike.len() > 1 { format!("{} gain alike.", list(&alike)) } else { format!("Best for {}: {}.", best.row.name, best.say) }
    } else if item.kind == kind::WORN && gains.iter().any(|g| g.by < 0) {
        // Only a thing that works by being carried can harm: a weaker weapon is simply left in the bag.
        "It harms whoever carries it.".into()
    } else if item.ranged && rows.iter().any(|row| row.note == FAR) {
        format!("It hits from a distance. {} can use it.", list(&can))
    } else if (item.is_put_on() && item.kind != kind::WORN) || item.is_weapon() || rows.iter().any(|row| !row.figures.is_empty()) {
        "Nobody gains from it.".into()
    } else if can.is_empty() {
        "Nobody here can use it.".into()
    } else {
        format!("{} can use it.", list(&can))
    };
    (rows, answer, more)
}

/// A thing on a counter: its number and price.
type Priced = (i32, i32);

/// The shop whose list holds this stock in this order at these prices (0 armour, 1 weapons, 2 magic).
fn shop_of(r: Rules, story: i32, stock: &[Priced]) -> Option<i32> {
    (0..3).find(|&shop| {
        let mut all = r.shop_list(shop, story).into_iter();
        stock.iter().all(|&(id, price)| all.any(|s| (s.id, s.price) == (id, price)))
    })
}

/// The stock in memory, or none when what lies there is no shop's stock.
fn stock_in(r: Rules, ram: &[u8]) -> Option<Vec<Priced>> {
    let all: Vec<Priced> = (0..GRID).map(|i| (ram.u8(STOCK + i), ram.u16(PRICES + 2 * i))).collect();
    let count = all.iter().position(|s| s.0 == 0).unwrap_or(all.len());
    let (stock, rest) = all.split_at(count);
    let sold = !stock.is_empty() && stock.iter().all(|&(id, price)| r.knows(id) && price != 0);
    (sold && rest.iter().all(|s| s.0 == 0)).then(|| stock.to_vec())
}

/// The level of the party a shop counts with.
fn level_for(r: Rules, party: &[Member], shop: i32, story: i32) -> i32 {
    let counted = party.iter().filter(|m| shop != 2 || [class::MAGIC_USER, class::ELF].contains(&m.class));
    r.shop_level(story, counted.map(|m| m.level).max().unwrap_or(1).max(1))
}

/// What a shop adds at the next level that brings anything: the level, and each thing with its price.
#[derive(Clone, Debug, PartialEq)]
pub struct Later {
    pub level: i32,
    pub adds: String,
    magic: bool,
}

impl Later {
    fn words(&self) -> String {
        let who = if self.magic { "When a magic-user or elf reaches" } else { "When someone reaches" };
        format!("{who} level {}, this shop adds {}.", self.level, self.adds)
    }
}

/// Only known when the shop's stock today is what the lists foretell.
fn coming(r: Rules, party: &[Member], shop: i32, story: i32, stock: &[i32]) -> Option<Later> {
    let level = level_for(r, party, shop, story);
    let all: Vec<_> = r.shop_list(shop, story).into_iter().filter(|s| s.story <= story).collect();
    if !all.iter().filter(|s| s.level <= level).map(|s| s.id).eq(stock.iter().copied()) {
        return None;
    }
    let next = all.iter().map(|s| s.level).filter(|&l| l > level).min()?;
    let adds: Vec<String> = all.iter().filter(|s| s.level == next).map(|s| format!("{} {}", r.item(s.id).name, s.price)).collect();
    let adds = list(&adds.iter().map(|s| &**s).collect::<Vec<_>>());
    Some(Later { level: next, adds, magic: shop == 2 })
}

/// The hand's square on a shop's grid.
fn hand_at(ram: &[u8]) -> Option<i32> {
    if ram.u8(SPEAKS) != 0xff || ram.u8(WALKING) != 0 || ram.u16(ON_GRID) != 0x0500 {
        return None;
    }
    let (x, y) = (ram.u16(HAND_X) - 0x90, ram.u16(HAND_Y) - 0xe8);
    let on = x >= 0 && y >= 0 && x % 24 == 0 && y % 24 == 0 && x / 24 < 8 && y / 24 < 4;
    on.then(|| y / 24 * 8 + x / 24)
}

/// The shop the party is in (0 armour, 1 weapons, 2 magic) from its first word to Leave.
fn shop_in(rom: &[u8], ram: &[u8]) -> Option<i32> {
    let leaving = ram.u16(ON_GRID) == 0x0500 && ram.u16(HAND_X) == 1;
    if ram.u8(SPEAKS) != 0xff || ram.u8(WALKING) != 0 || leaving {
        return None;
    }
    let (x, y) = (ram.u16(PLACE_X), ram.u16(PLACE_Y));
    let squares = (0..64).map(|i| SPEAKERS + 10 * i).take_while(|&at| rom.u16(at) != 0);
    let within = |at: &i32| (rom.u16(*at)..=rom.u16(at + 2)).contains(&y) && (rom.u16(at + 4)..=rom.u16(at + 6)).contains(&x);
    // The game takes the first square that fits, and nobody speaks once the story has gone past them.
    let at = squares.into_iter().find(within)?;
    Some(rom.u8(at + 9)).filter(|&who| who <= 2 && rom.u8(at + 8) >= ram.u8(STORY))
}

#[derive(Clone, Debug, PartialEq)]
pub struct Offer {
    pub item: String,
    pub price: i32,
    /// The party's gold is enough for it.
    pub pays: bool,
    /// Who would be better off with it, by the same rule as the card; none for a thing that is not measured.
    pub gains: Vec<String>,
    /// It is a thing the card measures (a weapon, armour, a shield, a worn thing).
    pub measured: bool,
}

/// What a shop sells today.
#[derive(Clone, Debug, PartialEq)]
pub struct Front {
    pub place: String,
    pub gold: i64,
    pub offers: Vec<Offer>,
    pub later: Option<Later>,
}

/// What a shop sells today, from the keeper's first word, before Buy is opened: the stock is worked out from the shop's
/// list as the game does at Buy. None anywhere else.
pub fn shop_front(rom: &[u8], ram: &[u8]) -> Option<Front> {
    let shop = shop_in(rom, ram)?;
    let party = members(ram);
    if party.is_empty() {
        return None;
    }
    let r = Rules(rom);
    let story = ram.u8(STORY);
    let gold = i64::from(ram.u32(PARTY_GOLD));
    let level = level_for(r, &party, shop, story);
    let mut stock = r.shop_list(shop, story);
    stock.retain(|s| s.story <= story && s.level <= level && r.knows(s.id));
    let offer = |s: &crate::rules::Stocked| {
        let item = r.item(s.id);
        let gains = party.iter().filter(|m| m.alive && row_for(r, m, &m.bag, s.id).by > 0).map(|m| m.name.clone()).collect();
        let measured = item.is_weapon() || item.is_put_on();
        Offer { item: item.name, price: s.price, pays: i64::from(s.price) <= gold, gains, measured }
    };
    let ids: Vec<i32> = stock.iter().map(|s| s.id).collect();
    let later = coming(r, &party, shop, story, &ids);
    Some(Front { place: r.shop_title(shop), gold, offers: stock.iter().map(offer).collect(), later })
}

/// The card for the thing under the hand at a shop's counter, buying or selling; none anywhere else, and whenever what is
/// in memory is not a shop's stock or the party's own bags.
pub fn shop_card(rom: &[u8], ram: &[u8]) -> Option<Card> {
    let at = hand_at(ram)?;
    let party = members(ram);
    if party.is_empty() {
        return None;
    }
    match ram.u8(MENU_CHOICE) {
        0 => buy_card(Rules(rom), ram, &party, at),
        1 => sell_card(Rules(rom), ram, &party, at),
        _ => None,
    }
}

fn buy_card(r: Rules, ram: &[u8], party: &[Member], at: i32) -> Option<Card> {
    let story = ram.u8(STORY);
    let gold = i64::from(ram.u32(PARTY_GOLD));
    let stock = stock_in(r, ram)?;
    let shop = shop_of(r, story, &stock)?;
    let &(id, price) = stock.get(at as usize)?;
    let bags: Vec<Vec<i32>> = party.iter().map(|m| m.bag.clone()).collect();
    let (rows, answer, more) = compared(r, party, &bags, id);
    let owed = i64::from(price) - gold;
    let cost = if owed > 0 {
        format!("It costs {price} gold: {owed} more than you have.")
    } else {
        format!("It costs {price} of your {gold} gold.")
    };
    let later = coming(r, party, shop, story, &stock.iter().map(|s| s.0).collect::<Vec<_>>());
    let lines = [format!("{answer} {cost}")].into_iter().chain(more).chain(later.map(|l| l.words())).collect();
    Some(Card { kind: "buy", place: r.shop_title(shop), item: r.item(id).name, price: Some(price), gold: Some(gold), rows, lines })
}

fn sell_card(r: Rules, ram: &[u8], party: &[Member], at: i32) -> Option<Card> {
    let story = ram.u8(STORY);
    let gold = i64::from(ram.u32(PARTY_GOLD));
    // The grid is the bags of the living, in the party's order, and the prices are one shop's own.
    let living: Vec<&Member> = party.iter().filter(|m| m.alive).collect();
    let mut selling: Vec<Priced> = Vec::new();
    for i in 0..GRID {
        let (id, price) = (ram.u8(SELLING + i), ram.u16(SELL_PRICES + 2 * i));
        let own = living.get(i as usize >> 3).map_or(0, |m| m.bag[i as usize & 7]);
        if id != own || (id == 0 && price != 0) || (id != 0 && !r.knows(id)) {
            return None;
        }
        if id != 0 {
            selling.push((id, price));
        }
    }
    // The shops that would pay exactly these prices for these things: what their lists say, and nothing for the rest.
    let pays = |shop: &i32| {
        let all = r.shop_list(*shop, story);
        selling.iter().all(|&(id, price)| all.iter().find(|s| s.id == id).map_or(0, |s| s.sell) == price)
    };
    let shops: Vec<i32> = (0..3).filter(pays).collect();
    let shop = match shops[..] {
        [] => return None,
        [shop] => Some(shop),
        // Buy may never have been opened here, and the stock in memory may be another shop's: it only settles a tie.
        _ => stock_in(r, ram).and_then(|stock| shop_of(r, story, &stock)).filter(|shop| shops.contains(shop)),
    };
    let who = living.get(at as usize >> 3)?;
    let id = Some(ram.u8(SELLING + at)).filter(|&id| id != 0)?;
    let price = ram.u16(SELL_PRICES + 2 * at);
    let item = r.item(id);
    let mut row = CardRow { name: who.name.clone(), ..CardRow::default() };
    let mut lines = Vec::new();
    let mut loss = String::new();
    if item.is_put_on() {
        let left: Vec<i32> = who.bag.iter().enumerate().filter(|(slot, _)| *slot != at as usize & 7).map(|(_, &id)| id).collect();
        // What it gives now is what it would give back: the same row as for a find, read the other way.
        let figures = row_for(r, who, &left, id).row.figures;
        row.figures = figures.into_iter().map(|f| Figure { now: f.after, after: f.now, better: f.better.map(|b| !b), ..f }).collect();
        row.note = if row.figures.is_empty() { NO_CHANGE.into() } else { String::new() };
        if let Some(ac) = row.figures.iter().find(|f| f.label == "AC") {
            loss = format!(" AC {} to {}.", ac.now, ac.after);
            lines.push(LOWER_IS_BETTER.to_string());
        }
    } else if who.hands.contains(&id) {
        // The game empties the hand when the thing held is sold, though a second one stays in the bag.
        row.note = "In hand now".into();
        loss = " It is in hand now.".into();
        if held(r, who) == Some(id) {
            // What the hand does now, and nothing after: the hand is left empty.
            let now = r.attack(who.strength, id, &who.bag);
            let none = |label, now| Figure { label, now, after: "-".into(), better: Some(false) };
            row.figures = vec![none("To hit", signed(now.add)), none("Damage", range(now))];
            loss = format!(" {} is left with no weapon in hand.", who.name);
        }
    } else {
        row.note = "Not in hand".into();
    }
    let first = if price != 0 { format!("{} gets {price} gold for it.{loss}", who.name) } else { "This shop does not buy it.".into() };
    lines.insert(0, first);
    if who.slot != at as usize >> 3 {
        lines.push("With a member down the game does not always take the thing it shows.".into());
    }
    let place = shop.map_or(String::new(), |shop| r.shop_title(shop));
    Some(Card { kind: "sell", place, item: item.name, price: Some(price), gold: Some(gold), rows: vec![row], lines })
}

/// The card for a thing just picked up: who it suits. `by` is the record (0 to 3) of whoever picked it up, when that is
/// known. None when nobody carries it.
pub fn found_card(rom: &[u8], ram: &[u8], id: i32, by: Option<usize>) -> Option<Card> {
    let r = Rules(rom);
    let party = members(ram);
    let carries = |m: &&Member| m.bag.contains(&id);
    let finder = party.iter().filter(carries).find(|m| Some(m.slot) == by).or_else(|| party.iter().find(carries))?;
    if !r.knows(id) {
        return None;
    }
    // The finder is compared as if they had it not; the others as they stand, should it be handed on.
    let bag = |m: &Member| {
        let mut bag = m.bag.clone();
        if m.slot == finder.slot {
            if let Some(slot) = bag.iter().position(|&b| b == id) {
                bag.remove(slot);
            }
        }
        bag
    };
    let bags: Vec<Vec<i32>> = party.iter().map(bag).collect();
    let (rows, answer, more) = compared(r, &party, &bags, id);
    let lines = [format!("{answer} {} carries it.", finder.name)].into_iter().chain(more).collect();
    Some(Card { kind: "found", place: String::new(), item: r.item(id).name, price: None, gold: None, rows, lines })
}

/// What one of the party fights and casts with now.
#[derive(Clone, Debug, PartialEq)]
pub struct Kit {
    pub(crate) slot: usize,
    pub name: String,
    /// Armour class by the rule, from the bag as it is.
    pub ac: i32,
    pub weapon: String,
    pub to_hit: String,
    pub damage: String,
    /// Spells held now and how many the level allows; `holds` 0 for a class that casts none yet.
    pub prepared: Vec<String>,
    pub holds: i32,
    /// How many more spells the next level allows, by the game's tables; 0 for none.
    pub next_spells: i32,
    /// Suits, shields and rings of protection in the bag beyond the one that counts.
    pub spare: Vec<String>,
}
say::fields!(Kit { name, ac, weapon, to_hit, damage, prepared, holds, next_spells, spare });

pub fn kits(rom: &[u8], ram: &[u8]) -> Vec<Kit> {
    let r = Rules(rom);
    let kit = |m: &Member| {
        let have = held(r, m);
        let attack = |bag: &[i32]| have.map(|have| r.attack(m.strength, have, bag));
        let now = attack(&m.bag);
        let ac = r.armour_class(m.class, m.dexterity, &m.bag);
        // Taken out one at a time, so that of two equal suits only the second is called spare.
        let mut spare = Vec::new();
        let mut bag = m.bag.clone();
        for slot in (0..bag.len()).rev() {
            let id = bag[slot];
            if !r.knows(id) {
                continue;
            }
            let item = r.item(id);
            if ![kind::ARMOUR, kind::SHIELD].contains(&item.kind) && id != RING_OF_PROTECTION {
                continue;
            }
            let mut without = bag.clone();
            without.remove(slot);
            let same = r.armour_class(m.class, m.dexterity, &without) == ac && attack(&without).map(|a| a.add) == now.map(|a| a.add);
            if same {
                spare.insert(0, item.name);
                bag = without;
            }
        }
        let spells = m.prepared.iter().filter(|&&id| r.knows(id)).map(|&id| r.item(id)).filter(|i| i.kind == kind::SPELL);
        let holds = r.slots(m.class, m.level);
        Kit {
            slot: m.slot,
            name: m.name.clone(),
            ac,
            weapon: have.map_or(String::new(), |id| r.item(id).name),
            to_hit: now.map_or(String::new(), |a| signed(a.add)),
            damage: now.map_or(String::new(), range),
            prepared: spells.map(|i| i.name).collect(),
            holds,
            next_spells: (r.slots(m.class, m.level + 1) - holds).max(0),
            spare,
        }
    };
    members(ram).iter().map(kit).collect()
}
