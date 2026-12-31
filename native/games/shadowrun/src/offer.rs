// SPDX-License-Identifier: GPL-3.0-only
//! What buying the item under the shop's cursor would change: a table of now and after, and one plain answer. Every figure
//! is read where the shop's own code reads it. What the cartridge does not settle is left out: the chance to hit, the damage
//! to a named enemy, and what a laser sight, smartgun or gas vent is worth, because the fight looks those up at the gun's
//! number instead of its place in the bag ($556FC, $5570E).
//!
//! $FFF0B6 the shop, $FFF0B7 its kind ($FF guns, 0 magic, 1 cyberware, 2 decks), $FFF0B8 the list, $FFF0D0 the row, $FFF0D1
//! 1 inside a list, $FFF0BE the price asked with everything taken off, $FFF0C2 the gun chosen for fittings.

use crate::guide::CHOSEN;
use crate::names::words;
use crate::party::*;
use crate::shops::*;
use shared::Bytes;

/// Good or bad for the buyer; plain for a figure that only changes, or stays.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Tone {
    Good,
    Bad,
    #[default]
    Plain,
}
use Tone::*;

impl Tone {
    pub fn word(self) -> &'static str {
        ["good", "bad", "plain"][self as usize]
    }
}

impl say::Say for Tone {
    fn say(&self, at: &str, out: &mut String) {
        self.word().say(at, out);
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Row {
    pub label: String,
    pub now: String,
    pub after: String,
    pub tone: Tone,
    /// The change in a word, so that colour is never the only sign.
    pub word: &'static str,
}
say::fields!(Row { label, now, after, tone, word });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Offer {
    /// The item's name in `shops`; empty where it is not there (a deck upgrade, a fitting).
    pub item: String,
    pub name: String,
    /// Empty when it is for the deck.
    pub buyer: String,
    /// None when the shop refuses.
    pub price: Option<i64>,
    pub held: i64,
    pub heads: [String; 2],
    pub rows: Vec<Row>,
    pub answer: String,
    pub why: String,
    pub tone: Tone,
}
say::fields!(Offer { item, name, buyer, price, held, heads, rows, answer, why, tone });

/// The bag's eight places, each with an item counted from 1, or 0.
const BAG: i32 = 0x66;
const PLACES: usize = 8;
const ARMOUR: i32 = 0x76;
const BODY: i32 = 0x77;
const STRENGTH: i32 = 0x79;
/// Firearms, then Pistols, SMGs and Shotguns.
const FIREARMS: i32 = 0x81;
/// Under 2 for someone trained in magic.
const MAGIC_KIND: i32 = 0x9b;
/// A word: the number of their list of spells.
const SPELL_LIST: i32 = 0xa0;
/// Each: a count less one, then pairs of spell and level ($57D7E).
const SPELL_LISTS: i32 = 0xf9fa;
const SPELL_LIST_BYTES: i32 = 0x22;

/// The deck: MPCP, hardening, memory and storage (words), load speed, response, four ratings, its number, the ratings of
/// the twelve programs, then the sizes of five files.
const DECK: i32 = 0xfbbe;
const DECK_RESPONSE: i32 = DECK + 7;
const DECK_PROGRAMS: i32 = DECK + 14;

const FITTINGS: i32 = 0x1aae07;
const POWER_WORDS: i32 = 0xd1f5e;
const ESSENCE_COST: i32 = 0x1aa8a0;
const PROGRAM_SIZE: i32 = 0xe2df2;
const UPGRADE_NAMES: i32 = 0x1ab2d6;
const UPGRADE_PRICES: i32 = 0x1ac8e0;
const RATING_NAMES: i32 = 0x1ab346;
/// By the deck's number plus 1.
const DECK_MPCP: i32 = 0x1ab190;
const MOST_CLIPS: i32 = 20;
const MOST_LEVEL: i32 = 6;
const MOST_RATING: i32 = 8;
/// Items, counted from 1. The fourteen foci stand in the order of the fourteen spells.
const FETISH: i32 = 19;
const PASSKEY: i32 = 20;
const FIRST_FOCUS: i32 = 25;
const LAST_FOCUS: i32 = 38;
const TALISMAN: i32 = 39;
const SPELL_LOCK: i32 = 40;

/// 1234567 as "¥1,234,567".
pub fn yen(sum: i64) -> String {
    let digits = sum.unsigned_abs().to_string();
    let mut out = String::from(if sum < 0 { "¥-" } else { "¥" });
    for (n, digit) in digits.chars().enumerate() {
        if n > 0 && (digits.len() - n) % 3 == 0 {
            out.push(',');
        }
        out.push(digit);
    }
    out
}

/// "Warhawk" of "Warhawk (heavy pistol)".
fn short(name: &str) -> &str {
    name.split(" (").next().unwrap_or(name)
}

fn change(label: &str, now: impl ToString, after: impl ToString, tone: Tone, word: &'static str) -> Row {
    Row { label: label.into(), now: now.to_string(), after: after.to_string(), tone, word }
}

/// More is better.
fn more(label: &str, now: i32, after: i32, unit: &str) -> Row {
    let (tone, word) = match after - now {
        0 => (Plain, "same"),
        1.. => (Good, "better"),
        _ => (Bad, "worse"),
    };
    change(label, format!("{now}{unit}"), format!("{after}{unit}"), tone, word)
}

/// A figure that is neither good nor bad in itself.
fn count(label: &str, now: i32, after: i32, unit: &str) -> Row {
    let word = match after - now {
        0 => "same",
        1.. => "more",
        _ => "less",
    };
    change(label, format!("{now}{unit}"), format!("{after}{unit}"), Plain, word)
}

/// The same row with other words for its figures.
fn said(row: Row, now: impl ToString, after: impl ToString) -> Row {
    Row { now: now.to_string(), after: after.to_string(), ..row }
}

fn or_none(n: i32) -> String {
    if n == 0 { "none".into() } else { n.to_string() }
}

fn tenths(n: i32) -> String {
    format!("{:.1}", n as f64 / 10.0)
}

struct Gun {
    name: String,
    clip: i32,
    damage: i32,
    power: i32,
    power_word: String,
    skill: i32,
    skill_name: &'static str,
}

/// The counter as the cartridge and work RAM have it.
struct At<'a> {
    rom: &'a [u8],
    ram: &'a [u8],
    shop: i32,
    list: i32,
    row: i32,
    /// The buyer's record.
    who: i32,
    buyer: String,
    held: i64,
    quote: i64,
}

type Made = Option<Offer>;

/// The place in the bag where the game finds an item. It takes one and looks no further: the first talisman ($55E70) or
/// spell lock ($55EE6), the last passkey ($21640), the last focus ($104F8) or fetish ($1042C) of the first seven places.
fn found_at(bag: &[i32], id: i32) -> Option<usize> {
    if id == FETISH || (FIRST_FOCUS..=LAST_FOCUS).contains(&id) {
        bag[..PLACES - 1].iter().rposition(|&i| i == id)
    } else if id == PASSKEY {
        bag.iter().rposition(|&i| i == id)
    } else {
        bag.iter().position(|&i| i == id)
    }
}

/// The implant's bit that a purchase sets, by the row at the clinic ($571B2); None when it is fitted, or at its last step.
fn implant_bit(implants: i32, row: i32) -> Option<i32> {
    match steps(row) {
        None => (implants & 1 << row == 0 && !(row == 2 && implants & 8 != 0)).then_some(row),
        Some((first, count)) => Some(step(implants, first, count)).filter(|&at| at < count).map(|at| first + at),
    }
}

/// The first bit of an implant fitted in steps, and how many there are.
fn steps(row: i32) -> Option<(i32, i32)> {
    [(5, 4), (9, 3), (12, 3)].get(usize::try_from(row - 5).ok()?).copied()
}

/// The step it is at.
fn step(implants: i32, first: i32, count: i32) -> i32 {
    (0..count).find(|k| implants & 1 << (first + k) != 0).map_or(0, |k| k + 1)
}

struct Deck {
    mpcp: i32,
    hardening: i32,
    memory: i32,
    storage: i32,
    load: i32,
    response: i32,
    /// Its place in `DECK_NAMES`; -1 for the first deck.
    id: i32,
}

impl At<'_> {
    /// An offer before anything is said of it.
    fn blank(&self) -> Offer {
        Offer {
            buyer: self.buyer.clone(),
            price: Some(self.quote),
            held: self.held,
            heads: ["Now".into(), "After".into()],
            ..Offer::default()
        }
    }

    fn own(&self, field: i32) -> i32 {
        self.ram.u8(self.who + field)
    }

    fn bag(&self) -> Vec<i32> {
        (0..PLACES as i32).map(|n| self.own(BAG + n)).collect()
    }

    fn free(&self) -> i32 {
        self.bag().iter().filter(|&&i| i == 0).count() as i32
    }

    fn has(&self, id: i32) -> bool {
        self.bag().contains(&id)
    }

    /// The bag as the purchase leaves it: the new thing goes into the first free place.
    fn bag_with(&self, id: i32) -> Vec<i32> {
        let mut bag = self.bag();
        if let Some(place) = bag.iter_mut().find(|i| **i == 0) {
            *place = id;
        }
        bag
    }

    fn uses(&self, place: usize) -> i32 {
        self.own(USES + place as i32)
    }

    fn is_caster(&self) -> bool {
        self.own(MAGIC_KIND) < 2
    }

    /// Before the purchase takes a place.
    fn room(&self) -> String {
        format!("It goes into the bag, {} of {PLACES} places free.", self.free())
    }

    /// `offer`, or why it is refused when the bag is full.
    fn if_room(&self, offer: Offer) -> Offer {
        if self.free() > 0 {
            return offer;
        }
        Offer { answer: "The bag is full".into(), why: "Its 8 places are taken, so the shop will not sell this.".into(), tone: Bad, ..offer }
    }

    /// A field of an item counted from 1.
    fn item(&self, id: i32, field: i32) -> i32 {
        self.rom.u8(ITEMS + (id - 1) * ITEM_BYTES + field)
    }

    fn name(&self, id: i32) -> String {
        item_name(self.rom, id - 1)
    }

    /// The better of Firearms and the gun's own skill is used ($12C74).
    fn gun(&self, id: i32) -> Gun {
        let (own, own_name) = match id {
            ..8 => (1, "Pistols"),
            8..11 => (2, "SMGs"),
            _ => (3, "Shotguns"),
        };
        let (fire, special) = (self.own(FIREARMS), self.own(FIREARMS + own));
        let power = self.item(id, 0x26);
        Gun {
            name: self.name(id),
            clip: self.item(id, 0x24),
            damage: self.item(id, 0x25),
            power,
            power_word: words(self.rom, POWER_WORDS + (power - 1) * 12, 12),
            skill: fire.max(special),
            skill_name: if special > fire { own_name } else { "Firearms" },
        }
    }

    fn fitting(&self, n: i32) -> String {
        words(self.rom, FITTINGS + n * 22, 22)
    }

    fn fittings(&self, bits: i32) -> String {
        let all: Vec<_> = (0..6).filter(|b| bits & 1 << b != 0).map(|b| self.fitting(b)).collect();
        if all.is_empty() { "nothing".into() } else { all.join(", ") }
    }

    /// `fitted` is what the shop sells the gun with ($57A36): nothing, but for the Crime Mall's HK227-S.
    fn gun_offer(&self, id: i32, fitted: i32) -> Offer {
        const DAMAGE: [&str; 3] = ["Light", "Medium", "High"];
        let damage = |gun: &Gun| DAMAGE.get(gun.damage as usize).copied().unwrap_or("");
        let skill = |gun: &Gun| format!("{} {}", gun.skill_name, gun.skill);
        let bag = self.bag();
        let new = self.gun(id);
        let new_head = format!("New: {}", short(&new.name));
        let hand = self.own(HAND) as usize;
        // The gun in hand; with a spell, a blade or nothing there, the first gun in the bag.
        let in_hand = hand < PLACES && is_gun(self.own(IN_HAND));
        let place = if in_hand { Some(hand) } else { bag.iter().position(|&i| is_gun(i)) };
        let Some(place) = place else {
            let none = |label, after: String| change(label, "none", after, Good, "new");
            let mut rows = vec![
                none("Damage", damage(&new).into()),
                none("Power", new.power_word.clone()),
                none("Rounds a clip", new.clip.to_string()),
                none("Skill used", skill(&new)),
            ];
            if fitted != 0 {
                rows.push(change("Fitted", "nothing", self.fittings(fitted), Plain, "new"));
            }
            return self.if_room(Offer {
                name: new.name,
                heads: ["Now".into(), new_head],
                rows,
                answer: "The first gun in the bag".into(),
                why: self.room(),
                tone: Good,
                ..self.blank()
            });
        };
        let held = if in_hand { self.own(IN_HAND) } else { bag[place] };
        let old = self.gun(held);
        let mine = short(&old.name);
        let mut rows = vec![
            said(more("Damage", old.damage, new.damage, ""), damage(&old), damage(&new)),
            said(more("Power", old.power, new.power, ""), &old.power_word, &new.power_word),
            more("Rounds a clip", old.clip, new.clip, ""),
            said(more("Skill used", old.skill, new.skill, ""), skill(&old), skill(&new)),
        ];
        let fits = self.uses(place);
        if fitted != 0 {
            rows.push(change("Fitted", self.fittings(fits), self.fittings(fitted), Plain, "new"));
        }
        let (more_damage, more_power) = ((new.damage - old.damage).signum(), (new.power - old.power).signum());
        let hits = match (more_damage, more_power) {
            (1, -1) => "More damage, less power",
            (-1, 1) => "Less damage, more power",
            (d, p) if d + p > 0 => "Hits harder",
            (d, p) if d + p < 0 => "Hits softer",
            _ => "Hits the same",
        };
        let rounds = match (old.clip, new.clip) {
            (a, b) if a == b => "same rounds",
            (a, b) if b * 2 == a => "half the rounds",
            (a, b) if b == a * 2 => "twice the rounds",
            (a, b) if b > a => "more rounds",
            _ => "fewer rounds",
        };
        let again = held == id;
        let answer = match () {
            _ if again => "The same gun again".into(),
            _ if bag.contains(&id) => "One of these is in the bag already".into(),
            _ => format!("{hits}, {rounds}"),
        };
        // Bit 1 a silencer, bit 2 the SMGs' suppressor: no gun is sold with either.
        let more = match fits & 6 {
            0 if in_hand => format!("The {mine} stays in hand."),
            0 => String::new(),
            quiet => format!("It comes without the {mine}'s {}.", if quiet & 2 != 0 { "silencer" } else { "suppressor" }),
        };
        let tone = match more_damage + more_power + (new.clip - old.clip).signum() {
            _ if again || bag.contains(&id) => Plain,
            1.. => Good,
            0 => Plain,
            _ => Bad,
        };
        self.if_room(Offer {
            heads: [format!("{}{mine}", if in_hand { "In hand: " } else { "In the bag: " }), new_head],
            rows,
            answer,
            why: format!("{} {more}", self.room()).trim().into(),
            tone,
            name: new.name,
            ..self.blank()
        })
    }

    /// +$25 comes off a gunshot ($55E92), +$26 off a blade, a fist or a grenade ($55EB4).
    fn armour_offer(&self, id: i32) -> Offer {
        let name = self.name(id);
        let worn = Some(self.own(ARMOUR)).filter(|&n| n != 0).map(|n| n + 43);
        let row = |label, field| more(label, worn.map_or(0, |worn| self.item(worn, field)), self.item(id, field), "");
        let rows = vec![row("Against guns", 0x25), row("Against blades", 0x26)];
        let ways = [rows[0].tone, rows[1].tone];
        let (answer, tone) = match () {
            _ if worn == Some(id) => ("The same armour again", Plain),
            _ if self.has(id) => ("One of these is in the bag already", Plain),
            _ if ways == [Good, Bad] => ("Better against guns, worse against blades", Good),
            _ if ways == [Bad, Good] => ("Better against blades, worse against guns", Good),
            _ if ways.contains(&Good) => ("Stops more", Good),
            _ if ways.contains(&Bad) => ("Stops less", Bad),
            _ => ("Stops the same", Plain),
        };
        let mine = worn.map(|worn| self.name(worn)).filter(|name| !name.is_empty());
        self.if_room(Offer {
            heads: [mine.map_or("No armour worn".into(), |mine| format!("Worn: {mine}")), format!("New: {name}")],
            name,
            rows,
            answer: answer.into(),
            why: format!("{} Put it on there to wear it.", self.room()),
            tone,
            ..self.blank()
        })
    }

    fn in_last_place(&self, offer: Offer) -> Offer {
        Offer {
            answer: "Does nothing in the bag's last place".into(),
            why: "The one free place is the 8th, and the game looks for these in the first 7 only.".into(),
            tone: Bad,
            ..offer
        }
    }

    fn places_row(&self) -> Row {
        let free = self.free();
        count("Bag places free", free, (free - 1).max(0), "")
    }

    /// Grenades, medkits, patches and fetishes. A purchase always takes a place of its own.
    fn uses_offer(&self, id: i32, uses: i32) -> Offer {
        let had = self.bag().iter().enumerate().filter(|(_, &i)| i == id).map(|(n, _)| self.uses(n)).sum::<i32>();
        let grenade = is_grenade(id);
        let label = if grenade { "Grenades like it" } else { "Uses carried" };
        let free = self.free();
        let taken = if had != 0 { "It takes a new place, not the old one's." } else { "It takes one place in the bag." };
        let offer = Offer {
            name: self.name(id),
            rows: vec![Row { word: "more", ..more(label, had, had + uses, "") }, self.places_row()],
            answer: format!("{uses} {}{}", if had != 0 { "more " } else { "" }, if grenade { "grenades" } else { "uses" }),
            why: format!("{taken} {free} of {PLACES} are free."),
            tone: Good,
            ..self.blank()
        };
        if free > 0 && found_at(&self.bag_with(id), id).is_none() {
            return self.in_last_place(offer);
        }
        self.if_room(offer)
    }

    /// Things with a rating, or with nothing to count.
    fn rated_offer(&self, id: i32, rating: i32) -> Offer {
        let item = self.name(id);
        let bag = self.bag();
        let has = bag.contains(&id);
        let Some(place) = bag.iter().position(|&i| i == 0) else { return self.if_room(self.rated(id, rating, rating)) };
        // What the game finds now, and what it would find with the new one in its place.
        let now = found_at(&bag, id).map_or(0, |n| self.uses(n));
        let is_used = found_at(&self.bag_with(id), id) == Some(place);
        let offer = self.rated(id, rating, if is_used { rating } else { now });
        let tell = |answer: &str, why: String, tone| Offer { answer: answer.into(), why, tone, ..offer.clone() };
        if (FIRST_FOCUS..=LAST_FOCUS).contains(&id) {
            let spell = id - FIRST_FOCUS;
            if self.is_caster() && self.spell_level(spell) == 0 {
                let known = item_name(self.rom, SPELL_FIRST + spell);
                let why = format!("{} does not know {known}, the one spell this focus is for.", self.buyer);
                return tell("For a spell not known yet", why, Bad);
            }
            if place == PLACES - 1 {
                return self.in_last_place(offer);
            }
        }
        // A door tries one passkey: that of the first in the party to carry any ($21628).
        let earlier = (0..MEMBERS).map(record).take_while(|&who| id == PASSKEY && who < self.who);
        let carries = |who: &i32| self.ram.u8(who + 0x10) & 1 != 0 && (0..PLACES as i32).any(|n| self.ram.u8(who + BAG + n) == id);
        if let Some(first) = earlier.into_iter().find(carries).map(|who| name_of(self.ram, who)) {
            let why = format!(
                "The game tries the passkey of the first in the party who has one. {}'s does nothing while {first} has one.",
                self.buyer,
            );
            let mut offer = tell(&format!("Doors only try {first}'s passkey"), why, Bad);
            offer.rows.remove(0);
            return offer;
        }
        if !has {
            return tell(&format!("The first one for {}", self.buyer), self.room(), Good);
        }
        let order = if id == TALISMAN || id == SPELL_LOCK { "first" } else { "last" };
        let only = format!("The game uses only the {order} {item} in the bag");
        match () {
            _ if rating > now && !is_used => tell("Does nothing until the old one is gone", format!("{only}, now the rating {now}."), Bad),
            _ if rating > now => tell(&format!("A higher rating: {rating}, not {now}"), self.room(), Good),
            _ if rating != 0 && rating < now && is_used => {
                tell("Weaker, and used instead of the old one", format!("{only}, and this would be it."), Bad)
            }
            _ => tell("No better than the one carried", self.room(), Bad),
        }
    }

    /// Its name and rows; `used` is the rating in use after the purchase.
    fn rated(&self, id: i32, rating: i32, used: i32) -> Offer {
        let item = self.name(id);
        let has = self.has(id);
        let now = found_at(&self.bag(), id).map_or(0, |n| self.uses(n));
        let first = match rating {
            0 if has => change("Carried", "yes", "yes", Plain, "same"),
            0 => change("Carried", "no", "yes", Good, "new"),
            _ => said(more("Rating in use", now, used, ""), or_none(now), or_none(used)),
        };
        Offer {
            name: if rating != 0 { format!("{item}, rating {rating}") } else { item.clone() },
            item,
            rows: vec![first, self.places_row()],
            ..self.blank()
        }
    }

    fn clip_offer(&self) -> Offer {
        let now = self.own(CLIPS);
        let full = now >= MOST_CLIPS;
        Offer {
            name: "Gun clip".into(),
            item: "Gun clips".into(),
            rows: vec![Row { word: if full { "same" } else { "more" }, ..more("Spare clips", now, now + i32::from(!full), "") }],
            answer: if full { "No room for another clip" } else { "One more clip" }.into(),
            why: format!("{} can carry {MOST_CLIPS}. Clips take no place in the bag.", self.buyer),
            tone: if full { Bad } else { Good },
            ..self.blank()
        }
    }

    /// The rows are the bits of a gun's fittings ($57026).
    fn fitting_offer(&self) -> Made {
        let place = self.ram.u8(0xf0c2) as usize;
        if self.row > 5 || place >= PLACES {
            return None;
        }
        let id = self.own(BAG + place as i32);
        if !(1..=10).contains(&id) {
            return None;
        }
        let name = self.fitting(self.row);
        let fits = self.uses(place);
        let gun = self.name(id);
        let mine = short(&gun);
        let pistol = id < 8;
        let has = fits & 1 << self.row != 0;
        let wrong = if pistol { self.row == 2 || self.row > 3 } else { self.row == 1 };
        let smart = self.row == 3 && fits & 1 != 0;
        let refused = has || wrong || smart;
        let now = if has { "fitted" } else { "not fitted" };
        let mut rows = vec![if refused { change(&name, now, now, Plain, "same") } else { change(&name, now, "fitted", Good, "new") }];
        let laser = self.row == 0 && !refused && fits & 8 != 0;
        if laser {
            rows.push(change("Laser Sight", "fitted", "taken off", Bad, "lost"));
        }
        let answer = match () {
            _ if has => format!("The {mine} has one already"),
            _ if wrong && pistol => "Not for pistols".into(),
            _ if wrong => "SMGs take the suppressor".into(),
            _ if smart => "Not with a smartgun system".into(),
            _ if self.row == 1 || self.row == 2 => "Shots indoors raise no alarm".into(),
            _ if laser => "Takes the laser sight's place".into(),
            _ => format!("Fits the {mine}"),
        };
        Some(Offer {
            name: format!("{name} for the {mine}"),
            rows,
            answer,
            why: if refused { "The shop will not fit it.".into() } else { format!("It stays on this {mine} only.") },
            tone: if refused { Bad } else if laser { Plain } else { Good },
            ..self.blank()
        })
    }

    /// The buyer's level in a spell, 0 when it is not known.
    fn spell_level(&self, spell: i32) -> i32 {
        let at = SPELL_LISTS + self.ram.u16(self.who + SPELL_LIST) * SPELL_LIST_BYTES;
        let pairs = (0..=self.ram.u16(at)).take(16).map(|n| at + 2 + 2 * n);
        pairs.into_iter().find(|&at| self.ram.u8(at) == spell).map_or(0, |at| self.ram.u8(at + 1))
    }

    fn untrained(&self, name: String) -> Offer {
        Offer {
            item: name.clone(),
            name,
            answer: format!("Not for {}", self.buyer),
            why: "The shop sells magic only to those trained in it.".into(),
            tone: Bad,
            ..self.blank()
        }
    }

    fn spell_offer(&self) -> Made {
        let at = MAGIC_SPELLS + (self.shop - 3) * 32 + self.row * 4;
        let spell = self.rom.u8(at);
        if self.row > 7 || spell & 0x80 != 0 {
            return None;
        }
        let name = item_name(self.rom, SPELL_FIRST + spell);
        if !self.is_caster() {
            return Some(self.untrained(name));
        }
        let magic = self.own(MAGIC);
        let level = self.spell_level(spell);
        let most = magic.min(MOST_LEVEL);
        let up_to = format!("The shop offers levels up to {}'s Magic, {magic}.", self.buyer);
        if level != 0 && level >= most {
            // The shop shows no price here, but A still takes the last one it showed and adds a level; only level 6 stops
            // it ($56EE8).
            let taken = level < MOST_LEVEL && self.quote <= self.held;
            let (answer, why) = match () {
                _ if level >= MOST_LEVEL => (format!("At the highest level, {level}"), "The shop sells no more of it.".into()),
                _ if taken => (
                    format!("No price shown, but A takes {}", yen(self.quote)),
                    "The shop asks nothing first: it takes the last price it showed and adds a level.".into(),
                ),
                _ => ("As high as it goes for now".into(), up_to),
            };
            return Some(Offer {
                item: name.clone(),
                name,
                price: None,
                rows: vec![count("Level", level, level, "")],
                answer,
                why,
                tone: Bad,
                ..self.blank()
            });
        }
        let first = more("Level", level, level + 1, "");
        Some(Offer {
            name: format!("{name}, level {}", level + 1),
            item: name,
            rows: vec![
                Row { now: or_none(level), word: if level != 0 { "better" } else { "new" }, ..first },
                count("Levels left to buy", (most - level).max(1), (most - level - 1).max(0), ""),
            ],
            answer: if level != 0 { "One level higher" } else { "A new spell" }.into(),
            why: match () {
                _ if magic >= MOST_LEVEL => format!("Level {MOST_LEVEL} is the highest."),
                _ if level != 0 || magic != 0 => up_to,
                _ => format!("The shop offers no second level while {}'s Magic is 0.", self.buyer),
            },
            tone: Good,
            ..self.blank()
        })
    }

    fn list_offer(&self, list: i32) -> Made {
        let at = list + self.row * 3;
        let (item, second) = (self.rom.u8(at), self.rom.u8(at + 1));
        if self.row > 7 || item & 0x80 != 0 {
            return None;
        }
        let id = item + 1;
        let magic = item == 18 || (22..=39).contains(&item);
        Some(match item {
            GUN_CLIP => self.clip_offer(),
            _ if magic && !self.is_caster() => self.untrained(self.name(id)),
            _ if is_gun(id) => self.gun_offer(id, second),
            43..=49 => self.armour_offer(id),
            ..=18 => self.uses_offer(id, second),
            _ => self.rated_offer(id, second),
        })
    }

    fn implant_offer(&self) -> Made {
        if self.row > 7 || self.shop < 7 {
            return None;
        }
        let implants = self.ram.u16(self.who + IMPLANTS);
        let name = words(self.rom, CYBER_NAMES + self.row * 24, 24);
        let now = self.own(ESSENCE) * 10 + self.own(ESSENCE_TENTHS);
        let (first, count) = steps(self.row).unwrap_or((0, 0));
        let at = step(implants, first, count);
        let buyer = &self.buyer;
        let Some(bit) = implant_bit(implants, self.row) else {
            let spurs = self.row == 2 && implants & 4 == 0;
            let answer = match count {
                _ if spurs => "Spurs are fitted already".into(),
                0 => "Already fitted".into(),
                _ => format!("Already at the last step, {at} of {count}"),
            };
            let why = if spurs { "The clinic does not add razors to spurs." } else { "The clinic will not fit it again." };
            let rows = vec![change("Essence", tenths(now), tenths(now), Plain, "same")];
            // The counter keeps the old quote after fitting. There is no second payment.
            return Some(Offer { name, price: None, rows, answer, why: why.into(), tone: Bad, ..self.blank() });
        };
        // Spurs over razors cost a tenth less ($57376).
        let cost = self.rom.u8(ESSENCE_COST + bit) - i32::from(bit == 3 && implants & 4 != 0);
        let after = now - cost;
        let essence = Row { word: "less", ..said(more("Essence", now, after, ""), tenths(now), tenths(after)) };
        if after <= 0 {
            return Some(Offer {
                name,
                rows: vec![Row { after: "none".into(), word: "too low", ..essence }],
                answer: "Not enough Essence".into(),
                why: format!("It costs {} and {buyer} has {}. Some has to be left.", tenths(cost), tenths(now)),
                tone: Bad,
                ..self.blank()
            });
        }
        let mut rows = vec![essence];
        let caster = self.is_caster();
        let magic = self.own(MAGIC);
        let magic_after = if caster { after / 10 } else { magic };
        if caster {
            rows.push(more("Magic", magic, magic_after, ""));
            rows.push(more("Spells train to", magic.min(MOST_LEVEL), magic_after.min(MOST_LEVEL), ""));
        }
        let razors = implants & 4 != 0;
        match self.row {
            0 => rows.push(change("Matrix", "No jack", "Can jack in", Good, "new")),
            2 | 3 => rows.push(change(
                "Hand blades",
                if razors { "Razors" } else { "none" },
                if self.row == 2 { "Razors" } else { "Spurs" },
                Good,
                if razors { "better" } else { "new" },
            )),
            _ if count == 0 => rows.push(change("Fitted", "no", "yes", Good, "new")),
            row => {
                // Strength for a blow ($55D26) and Body against a hit ($5599A) each count the step.
                if row == 5 {
                    rows.push(more("Strength of a blow", self.own(STRENGTH) + at, self.own(STRENGTH) + at + 1, ""));
                }
                if row == 6 {
                    rows.push(more("Body when hit", self.own(BODY) + at, self.own(BODY) + at + 1, ""));
                }
                let word = if at != 0 { "better" } else { "new" };
                rows.push(change("Step", or_none(at), format!("{} of {count}", at + 1), Good, word));
            }
        }
        rows.truncate(5);
        let lost = magic - magic_after;
        let (answer, why) = match () {
            _ if lost > 0 => (
                format!("Costs {lost} point{} of Magic", if lost > 1 { "s" } else { "" }),
                "Magic drops to the whole part of Essence. Essence is never given back.".into(),
            ),
            _ if caster => (
                format!("Costs {} Essence, no Magic", tenths(cost)),
                "Essence is never given back. Magic stays its whole part.".into(),
            ),
            _ => (format!("Costs {} Essence", tenths(cost)), format!("Essence is never given back. {buyer} has no Magic to lose.")),
        };
        Some(Offer { name, rows, answer, why, tone: if lost > 0 { Bad } else { Plain }, ..self.blank() })
    }

    fn deck(&self) -> Deck {
        let id = self.ram.u8(DECK + 13);
        Deck {
            mpcp: self.ram.u8(DECK),
            hardening: self.ram.u8(DECK + 1),
            memory: self.ram.u16(DECK + 2),
            storage: self.ram.u16(DECK + 4),
            load: self.ram.u8(DECK + 6),
            response: self.ram.u8(DECK_RESPONSE),
            id: if id == 0xff { -1 } else { id },
        }
    }

    fn deck_name(&self, id: i32) -> String {
        words(self.rom, DECK_NAMES + id * 24, 24)
    }

    fn program_size(&self, program: i32, rating: i32) -> i32 {
        rating * rating * self.rom.u8(PROGRAM_SIZE + program)
    }

    /// The storage that no program and no file takes ($19558).
    fn free_storage(&self) -> i32 {
        let files: i32 = (0..5).map(|n| self.ram.u8(DECK + 0x20 + 3 * n)).sum();
        let programs: i32 = (0..12).map(|p| self.program_size(p, self.ram.u8(DECK_PROGRAMS + p))).sum();
        self.ram.u16(DECK + 4) - files - programs
    }

    fn upgrade_price(&self, n: i32) -> i64 {
        self.rom.u16(UPGRADE_PRICES + 2 * n).into()
    }

    fn program_offer(&self) -> Made {
        let program = self.rom.u8(PROGRAMS + if self.shop == 6 { 0 } else { 0x30 } + self.list * 16 + self.row * 2);
        if self.row > 7 || program & 0x80 != 0 {
            return None;
        }
        let title = words(self.rom, PROGRAM_NAMES + program * 10, 10);
        let d = self.deck();
        let rating = self.ram.u8(DECK_PROGRAMS + program);
        if rating >= MOST_RATING {
            return Some(Offer {
                name: title.clone(),
                item: title,
                price: None,
                rows: vec![change("Rating", rating, rating, Plain, "same")],
                answer: "Already at the highest rating".into(),
                why: "No shop sells a higher one.".into(),
                tone: Bad,
                ..self.blank()
            });
        }
        // Bought just now: the counter's price is still the last rating's.
        if self.ram.u8(0xf0d6) != rating + 1 {
            return None;
        }
        let (old, new) = (self.program_size(program, rating), self.program_size(program, rating + 1));
        // Seconds to load, rounded up, six at most ($195A6).
        let seconds = |size: i32| if d.load > 0 { ((size + d.load - 1) / d.load).min(6) } else { 6 };
        let slower = seconds(new) > seconds(old);
        let free = self.free_storage();
        let left = free + old - new;
        let (load, load_word) = if slower { (Bad, "slower") } else { (Plain, "same") };
        let mut rows = vec![
            more("Rating", rating, rating + 1, ""),
            count("Size", old, new, " Mp"),
            change("Load time", format!("{} s", seconds(old)), format!("{} s", seconds(new)), load, load_word),
            count("Storage left", free, left, " Mp"),
        ];
        if rating == 0 {
            for (row, tone) in rows.iter_mut().zip([Good, Plain, Plain]) {
                (row.now, row.tone, row.word) = ("none".into(), tone, "new");
            }
        }
        if left < 0 {
            rows[3] = change("Storage left", format!("{free} Mp"), "too little", Bad, "short");
        }
        let (answer, why, tone) = match () {
            _ if left < 0 => (
                "No room left in this deck",
                format!("It needs {} Mp more storage and {free} is free. Storage costs {} for 25 Mp.", new - old, yen(self.upgrade_price(1))),
                Bad,
            ),
            _ if new > d.memory => (
                "Too big to load in this deck",
                format!("It needs {new} Mp of memory. The deck has {}. Memory costs {} for 10 Mp.", d.memory, yen(self.upgrade_price(0))),
                Bad,
            ),
            _ => {
                let answer = match () {
                    _ if rating == 0 => "A new program, and it fits",
                    _ if slower => "Stronger, but slower to load",
                    _ => "Stronger, and it still fits",
                };
                (answer, format!("Loaded, it takes {new} of the deck's {} Mp of memory.", d.memory), Good)
            }
        };
        let name = format!("{title}, rating {}", rating + 1);
        Some(Offer { name, item: title, rows, answer: answer.into(), why, tone, ..self.blank() })
    }

    /// A new deck replaces MPCP, hardening, load speed and response; memory and storage keep the greater ($574CC).
    fn deck_offer(&self) -> Made {
        let at = DECKS + if self.shop == 6 { 0 } else { 0x70 } + self.row * 14;
        let id = self.rom.u8(at);
        if self.row > 7 || id & 0x80 != 0 {
            return None;
        }
        let d = self.deck();
        let old = self.deck_name(d.id);
        if id <= d.id {
            return Some(Offer {
                name: self.deck_name(id),
                price: None,
                answer: if id == d.id { "This is the deck in use" } else { "Not a step up" }.into(),
                why: format!("The shop only trades up, and the deck in use is the {old}."),
                tone: Bad,
                ..self.blank()
            });
        }
        let new = |n: i32| self.rom.u8(at + n);
        let load = more("Load speed", d.load, new(12), " Mp");
        let all = [
            more("MPCP", d.mpcp, new(6), ""),
            more("Memory", d.memory, d.memory.max(self.rom.u16(at + 8)), " Mp"),
            more("Storage", d.storage, d.storage.max(self.rom.u16(at + 10)), " Mp"),
            Row { word: ["faster", "slower", "same"][load.tone as usize], ..load },
            more("Response", d.response, new(13), ""),
            more("Hardening", d.hardening, new(7), ""),
        ];
        let labels = |tone| all.iter().filter(|r| r.tone == tone).map(|r| r.label.as_str()).collect::<Vec<_>>();
        let (worse, same) = (labels(Bad), labels(Plain));
        let memory = all[1].tone == Good;
        let answer = match &worse[..] {
            [] if new(12) == 2 * d.load && memory => "More memory, loads twice as fast",
            [] if new(12) == 2 * d.load => "Loads twice as fast",
            [] if new(12) > d.load && memory => "More memory, and loads faster",
            [] if new(12) > d.load => "Loads faster",
            [] if memory => "More memory for programs",
            [] => "A better deck",
            ["Response"] => "Better deck, lower Response",
            [_] => "Better deck, slower to load",
            _ => "Better deck, but upgrades are lost",
        };
        let stay = match &same[..] {
            _ if !worse.is_empty() => " What was bought for its load speed and Response does not.".into(),
            [] => String::new(),
            [one] => format!(" {one} stays the same."),
            [some @ .., last] => format!(" {} and {last} stay the same.", some.join(", ")),
        };
        Some(Offer {
            name: self.deck_name(id),
            heads: ["Yours".into(), "New".into()],
            answer: answer.into(),
            why: format!("Programs move over from the {old}.{stay}"),
            tone: if worse.is_empty() { Good } else { Plain },
            rows: all.into_iter().filter(|r| r.word != "same").collect(),
            ..self.blank()
        })
    }

    /// Memory, storage, load speed and response bought singly ($5766A): fixed prices, no Negotiation.
    fn upgrade_offer(&self) -> Made {
        let d = self.deck();
        let (label, now, by, most, unit, answer) = match self.row {
            0 => ("Memory", d.memory, 10, d.mpcp * 40, " Mp", "Room to load bigger programs"),
            1 => ("Storage", d.storage, 25, d.mpcp * 80, " Mp", "Room to keep more programs"),
            2 => ("Load speed", d.load, 5, d.mpcp * 10, " Mp", "Programs load faster"),
            3 => ("Response", d.response, 1, 3, "", "Attacks faster in cybercombat"),
            _ => return None,
        };
        let refused = now >= most;
        Some(Offer {
            name: words(self.rom, UPGRADE_NAMES + self.row * 20, 20),
            price: (!refused).then(|| self.upgrade_price(self.row)),
            rows: vec![more(label, now, if refused { now } else { now + by }, unit)],
            answer: if refused { "The shop sells this deck no more" } else { answer }.into(),
            why: if self.row == 3 {
                "The shop sells no more once Response is 3.".into()
            } else {
                format!("With an MPCP of {}, the shop sells no more once the deck has {most}{unit}.", d.mpcp)
            },
            tone: if refused { Bad } else { Good },
            ..self.blank()
        })
    }

    /// The MPCP's repair and the persona's four ratings ($577BA): the counter's price, no Negotiation.
    fn rating_offer(&self) -> Made {
        let d = self.deck();
        if self.row > 4 {
            return None;
        }
        if self.row == 0 {
            let most = self.rom.u8(DECK_MPCP + d.id + 1);
            let fine = most == d.mpcp;
            return Some(Offer {
                name: "MPCP repair".into(),
                price: (!fine).then_some(self.quote),
                rows: vec![more("MPCP", d.mpcp, most, "")],
                answer: if fine { "The MPCP needs no repair" } else { "Mends the deck's damage" }.into(),
                why: format!("{} decks have an MPCP of {most}.", self.deck_name(d.id)),
                tone: if fine { Plain } else { Good },
                ..self.blank()
            });
        }
        let name = words(self.rom, RATING_NAMES + (self.row - 1) * 10, 10);
        let now = self.ram.u8(DECK_RESPONSE + self.row);
        let refused = now >= d.mpcp;
        if !refused && self.ram.u8(0xf0d6) != now + 1 {
            return None;
        }
        Some(Offer {
            price: (!refused).then_some(self.quote),
            rows: vec![more(&name, now, now + i32::from(!refused), "")],
            answer: if refused { "As high as the MPCP allows".into() } else { format!("Raises {name} by 1") },
            why: format!("The four ratings stop at the deck's MPCP, {}.", d.mpcp),
            tone: if refused { Bad } else { Good },
            name,
            ..self.blank()
        })
    }
}

/// The item under the shop's cursor. To be called only while the shop's loop runs.
pub fn offer(rom: &[u8], ram: &[u8]) -> Option<Offer> {
    let who = ram.address(CHOSEN) - 0xff0000;
    // Only the party buys.
    if ram.u8(0xf0d1) != 1 || !(0..MEMBERS).any(|n| record(n) == who) {
        return None;
    }
    let f = At {
        rom,
        ram,
        shop: ram.u8(0xf0b6),
        list: ram.u8(0xf0b8),
        row: ram.u8(0xf0d0),
        who,
        buyer: name_of(ram, who),
        held: ram.u32(NUYEN).into(),
        quote: ram.u32(0xf0be).into(),
    };
    let kind = ram.u8(0xf0b7);
    // Whether `shops` has the item.
    let (offer, listed) = match (kind, f.list) {
        (0xff, 0..=2) if f.shop < 3 => (f.list_offer([GUN_LISTS[0], GUN_LISTS[2], GUN_LISTS[1]][f.list as usize] + f.shop * 24), true),
        (0xff, 3) if f.shop < 3 => (f.fitting_offer(), false),
        (0, 0) if (3..6).contains(&f.shop) => (f.spell_offer(), true),
        (0, 1 | 2) if (3..6).contains(&f.shop) => {
            (f.list_offer(if f.list == 1 { MAGIC_ITEMS } else { MAGIC_FOCI } + (f.shop - 3) * 24), true)
        }
        (1, _) => (f.implant_offer(), true),
        (2, 0..=2) => (f.program_offer(), true),
        (2, 3) => (f.deck_offer(), true),
        (2, 4) => (f.upgrade_offer(), false),
        (2, _) => (f.rating_offer(), false),
        _ => return None,
    };
    let mut offer = offer.filter(|_| !f.buyer.is_empty())?;
    if listed && offer.item.is_empty() {
        offer.item = offer.name.clone();
    }
    if kind == 2 {
        offer.buyer = String::new();
    }
    Some(offer)
}
