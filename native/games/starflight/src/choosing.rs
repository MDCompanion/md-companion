// SPDX-License-Identifier: GPL-3.0-only
//! What the player stands at in the starport, read out of the running game.
//!
//! Every list of the starport runs in one routine, so the return address of its caller on the stack names it, and the game
//! keeps the highlighted row in work RAM. A cartridge without the tables gets no table at all.

use crate::addresses::Addresses;
use crate::choice::{self, Comparison, Goods, Had, Kind, Officer};
use crate::goal::{self, Goal};
use crate::port::{words, Part, Port, PortNow};
use crate::state::{bcd, CREW, FUEL, ITEMS, RACES};
use crate::trade::{self, fuel_price};
use crate::waits::{calls, waiting_at, Wait};
use shared::sentence::title_case;
use shared::Bytes;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Room {
    Yard,
    People,
    Depot,
}

impl say::Say for Room {
    fn say(&self, at: &str, out: &mut String) {
        ["yard", "people", "depot"][*self as usize].say(at, out)
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Choice {
    pub room: Room,
    /// Names the list and what it is about: another one is another choice.
    pub id: String,
    pub options: Vec<Comparison>,
    /// The option the game's highlight is on.
    pub pick: usize,
}
say::fields!(Choice { room, id, options, pick });

#[derive(Clone, Copy, PartialEq)]
enum List {
    Buy,
    Classes,
    Weapons,
    Sell,
    SellWeapons,
    Kit,
    SellKit,
    Repair,
    Race,
    Post,
    Officer,
}

/// The return address each list's caller leaves. Three of the calls stand in stretches that revision 01 changed, and have
/// their address in revision 00 beside them.
const LISTS: [(List, i32, Option<i32>); 11] = [
    (List::Buy, 0x15a0a, Some(0x15988)),
    (List::Classes, 0x15e5c, None),
    (List::Weapons, 0x15ca6, None),
    (List::Sell, 0x1615e, Some(0x160c8)),
    (List::SellWeapons, 0x162f4, Some(0x1624c)),
    (List::Kit, 0x16756, None),
    (List::SellKit, 0x168fa, None),
    (List::Repair, 0x14924, None),
    (List::Race, 0x14d78, None),
    (List::Post, 0x152de, None),
    (List::Officer, 0x1537e, None),
];
const LIST_ROUTINE: i32 = 0x15ea8;
/// The tables of buttons ($95A6) of the rooms that share one loop.
const ROOMS: [(i32, Room); 4] = [(0x144e4, Room::People), (0x1486e, Room::Yard), (0x1488c, Room::Yard), (0x14afa, Room::Depot)];

// Work RAM in revision 01: what the lists work on, live while they are open. `PRICES`: the table a list of classes was
// opened with.
const MU: i32 = 0x9978;
const FUEL_NOW: i32 = 0x9572;
const USED: i32 = 0xb7c6;
const CLASSES: i32 = 0x9998;
const KIT: i32 = 0x99c6;
const SHIELD_POINTS: i32 = 0xb488;
const ITEMS_AT: i32 = 0xae66;
const SECOND_ROW: i32 = 0x9988;
const LISTED: i32 = 0x99bc;
const TOTAL: i32 = 0x99a4;
const PRICES: i32 = 0x99b8;
const OFFICER_RACE: i32 = 0x95ce;
const OFFICER_SKILLS: i32 = 0x95ba;
const GOOD: i32 = 14;
/// ROM: the hold's room that a thing counted whole takes.
const SIZES: i32 = 0x52f2;

pub struct ChoiceReader {
    /// By return address.
    lists: Vec<(i32, List)>,
    /// The lists were found where they should be.
    pub(crate) known: bool,
    had: Had,
    last: Option<Choice>,
    seen: Option<PortNow>,
    /// The game waits at a room's buttons with no list open: what was bought is bought, and Cancel cannot take it back.
    pub settled: bool,
}

impl ChoiceReader {
    pub fn new(rom: &[u8], a: &Addresses) -> ChoiceReader {
        let lists = LISTS.map(|(list, at, first)| (first.filter(|_| a.first).unwrap_or_else(|| a.code(at)), list));
        let known = lists.iter().all(|&(ret, _)| calls(rom, ret, a.code(LIST_ROUTINE)));
        ChoiceReader { lists: lists.to_vec(), known, had: Had::default(), last: None, seen: None, settled: false }
    }

    /// Another moment was loaded: what was seen before is not this game's past.
    pub fn forget(&mut self) {
        (self.had, self.last) = (Had::default(), None);
    }

    /// The choice on show. `in_room`: the game is in one of the starport's rooms.
    pub fn read(&mut self, rom: &[u8], ram: &[u8], a: &Addresses, port: Option<&Port>, in_room: bool) -> Option<Choice> {
        let port = port.filter(|_| self.known)?;
        let now = port_now(ram, a);
        self.settled = false;
        for (had, &fitted) in self.had.classes.iter_mut().zip(&now.fitted).filter(|(_, &f)| f > 0) {
            *had = fitted;
        }
        if now.class(Part::Shields) > 0 {
            self.had.shield_points = Some(now.shield_points);
        }
        if now.class(Part::Armor) > 0 {
            self.had.armor_points = Some(now.armor_points);
        }
        if !in_room {
            self.last = None;
        } else if let Some(wait) = waiting_at(rom, ram, a) {
            // While the game is busy the last table stays.
            self.last = room(ram, a).and_then(|room| self.choice(&Look { rom, ram, a, port, now: &now, wait }, room));
        }
        self.seen = Some(now);
        self.last.clone()
    }

    /// What a part to save for takes, with the ship as it was last seen. None for no such part.
    pub fn goal(&self, port: Option<&Port>, id: &str) -> Option<Goal> {
        goal::goal(port.filter(|_| self.known)?, self.seen.as_ref()?, id)
    }

    fn choice(&mut self, l: &Look, room: Room) -> Option<Choice> {
        let Look { ram, a, port, now, wait, .. } = *l;
        let at = ram.u16(a.ram.row_index) as usize;
        if room == Room::Depot {
            return l.load();
        }
        if wait.ret == a.rom.train_wait {
            let race = ram.u8(a.work(OFFICER_RACE)) as usize;
            let skills = std::array::from_fn(|k| ram.u16(a.work(OFFICER_SKILLS) + 2 * k as i32));
            port.races.get(race).filter(|r| r.rate > 0 && at < 5)?;
            return Some(Choice { room, id: "train".into(), options: vec![choice::lesson(port, now.mu, race, skills, at)], pick: 0 });
        }
        // The innermost list on the stack, from where the game waits up.
        let list = (wait.slot..=a.ram.stack_top).step_by(2).find_map(|at| {
            let ret = ram.address(at);
            self.lists.iter().find(|l| l.0 == ret).map(|l| l.1)
        });
        let Some(list) = list else {
            self.settled = true;
            return None;
        };
        let made = |id: String, options: Vec<Comparison>, pick: usize| (pick < options.len()).then_some(Choice { room, id, options, pick });
        // The rows of a list that leaves out what is not on offer.
        let listed = (0..=ram.u16(a.work(TOTAL)).min(8)).map(|i| ram.u8(a.work(LISTED) + i) as usize);
        let guns = listed.filter(|&i| i < port.weapons.len());
        let classes = |part: Part| (1..=5).map(|to| choice::class(port, now, part, to, &self.had)).collect();
        // The rows of the lists to buy and to sell.
        let part = Part::ALL.get(at.wrapping_sub(1)).copied();
        const PODS: usize = 0;
        const WEAPONS: usize = 4;
        match list {
            List::Buy => match (at, part) {
                (PODS, _) => made("buy:pods".into(), vec![choice::pod(now)], 0),
                (WEAPONS, _) => {
                    let left = (0..port.weapons.len()).filter(|i| now.weapons >> i & 1 == 0);
                    made("buy:weapons".into(), left.map(|i| choice::weapon(port, now, i)).collect(), 0)
                }
                (_, Some(part)) => {
                    let had = self.had.classes[part as usize];
                    let fitted = if now.class(part) > 0 { now.class(part) } else { had };
                    made(format!("buy:{}", part.id()), classes(part), fitted.min(4) as usize)
                }
                _ => None,
            },
            List::Classes => {
                let table = ram.address(a.work(PRICES));
                let part = Part::ALL.into_iter().find(|p| a.code(p.table()) == table)?;
                made(format!("class:{}", part.id()), classes(part), at)
            }
            List::Weapons => made("weapons".into(), guns.map(|i| choice::weapon(port, now, i)).collect(), at),
            List::Sell => match (at, part) {
                (PODS, _) => made("sell:pods".into(), vec![choice::pod_sale(now)], 0),
                (_, Some(part)) => made(format!("sell:{}", part.id()), vec![choice::class_sale(port, now, part)?], 0),
                _ => None,
            },
            List::SellWeapons => made("sellWeapons".into(), guns.map(|i| choice::weapon_sale(port, now, i)).collect(), at),
            List::Kit | List::SellKit => {
                let selling = list == List::SellKit;
                let rows = (0..port.kit.len()).filter(|i| (now.kit >> i & 1 != 0) == selling);
                let id = if selling { "sellKit" } else { "kit" };
                made(id.into(), rows.map(|i| choice::kit(port, now, i, selling)).collect(), at)
            }
            List::Repair => made("repair".into(), (0..6).map(|i| choice::repair(port, now, i)).collect(), at),
            List::Race => made("race".into(), (0..port.races.len()).map(|i| choice::race(port, i)).collect(), at),
            List::Post | List::Officer => {
                let crew = crew(ram, a);
                let posts: Vec<i32> = (0..5).map(|k| ram.u8(a.at.station_assignments + k)).collect();
                let post = if list == List::Post { at } else { ram.u16(a.work(SECOND_ROW)) as usize };
                if post > 4 {
                    return None;
                }
                // With the posts listed: whoever is best at the one marked.
                let best = (0..crew.len()).rev().max_by_key(|&i| crew[i].skills[post])?;
                let options = (0..crew.len()).map(|i| choice::post(&crew, &posts, post, i)).collect();
                made(format!("post:{post}"), options, if list == List::Post { best } else { at })
            }
        }
    }
}

/// Which of the three rooms that share a loop the player is in. None in a frame that cannot say.
pub fn room(ram: &[u8], a: &Addresses) -> Option<Room> {
    let table = ram.address(a.ram.button_table);
    ROOMS.iter().find(|r| a.code(r.0) == table).map(|r| r.1)
}

fn port_now(ram: &[u8], a: &Addresses) -> PortNow {
    let classes = a.work(CLASSES);
    let date = [a.at.date_month_bcd, a.at.date_day_bcd].map(|at| bcd(ram.u8(at)).unwrap_or(0));
    PortNow {
        mu: ram.address(a.work(MU)),
        fuel: ram.u16(a.work(FUEL_NOW)),
        used: ram.u16(a.work(USED)),
        pods: ram.u8(classes + 5),
        fitted: [0, 1, 2].map(|i| ram.u8(classes + i)),
        weapons: ram.u8(classes + 3),
        kit: ram.u16(a.work(KIT)) >> 7,
        shield_points: ram.u16(a.work(SHIELD_POINTS)),
        armor_points: ram.u16(a.at.armor_points),
        systems: (0..6).map(|i| ram.u8(a.at.system_efficiency + i)).collect(),
        items: (0..ITEMS).map(|i| ram.u16(a.work(ITEMS_AT) + 2 * i)).collect(),
        fuel_price: fuel_price(date[0], date[1]),
    }
}

fn crew(ram: &[u8], a: &Addresses) -> Vec<Officer> {
    let name = |i: i32| -> String {
        let bytes = (0..8).map(|k| ram.u8(a.at.crew_names + 8 * i + k) as u8);
        bytes.map(|b| if (32..96).contains(&b) { b as char } else { ' ' }).collect()
    };
    let read = |i: i32| Officer {
        name: title_case(name(i).trim()),
        race: RACES.get(ram.u8(a.at.crew_race + i) as usize).copied().unwrap_or(""),
        health: ram.u8(a.at.crew_vitality + i),
        skills: std::array::from_fn(|k| ram.u8(a.at.crew_skills + 5 * i + k as i32)),
    };
    (0..ram.u8(a.at.crew_count).min(CREW)).map(read).collect()
}

/// The game at one of its waits.
struct Look<'a> {
    rom: &'a [u8],
    ram: &'a [u8],
    a: &'a Addresses,
    port: &'a Port,
    now: &'a PortNow,
    wait: Wait,
}

impl Look<'_> {
    /// The marked load of the Trade Depot.
    fn load(&self) -> Option<Choice> {
        let Look { rom, ram, a, port, now, wait } = *self;
        let entry = wait.ret == a.rom.amount_loop_wait;
        // While it asks how much, the loop's caller, six bytes up the stack, tells buying from selling.
        let ret = if entry { ram.address(wait.slot + 6) } else { wait.ret };
        let buying = a.rom.trade_buy_waits.contains(&ret) || entry && ret == a.rom.amount_buy_return;
        let selling = a.rom.trade_sell_waits.contains(&ret) || entry && ret == a.rom.amount_sell_return;
        if !buying && !selling {
            return None;
        }
        let n = if entry { ram.u16(a.ram.amount_record) } else { ram.u16(a.ram.trade_scroll) + ram.u16(a.ram.row_index) };
        let record = a.ram.trade_records + GOOD * n;
        let name = ram.address(record);
        if n >= a.facts.trade_records || !(0x200..rom.len() as i32).contains(&name) {
            return None;
        }
        let (held, number) = (ram.u16(record + 4), ram.u16(record + 8));
        let kind = match number {
            _ if (number as usize) <= FUEL => Kind::Element(number as usize),
            _ if number & 0xc000 == 0x4000 => Kind::Found((number & 0x3fff) as usize),
            _ if number & 0x8000 != 0 => Kind::Whole(rom.u16(a.code(SIZES) + 2 * (number & 0x7fff))),
            _ => Kind::Whole(10),
        };
        let (name, price) = match kind {
            Kind::Element(n) => (trade::NAMES[n].to_string(), ram.u16(record + 6)),
            Kind::Found(n) => port.items.get(n).map(|i| (i.name.clone(), i.price))?,
            Kind::Whole(_) => (title_case(words(rom, name, 24).trim()), ram.u16(record + 6)),
        };
        // A found thing with nothing in its row has just been bought or sold: the row stays, the offer is over.
        if price == 0 || matches!(kind, Kind::Found(_)) && held == 0 {
            return None;
        }
        let amount = entry.then(|| ram.u16(a.ram.entry_value));
        let options = vec![choice::load(now, &Goods { name, held, price, kind }, selling, amount)];
        Some(Choice { room: Room::Depot, id: format!("{}:{n}", if selling { "sell" } else { "buy" }), options, pick: 0 })
    }
}
