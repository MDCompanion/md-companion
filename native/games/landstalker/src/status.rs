// SPDX-License-Identifier: GPL-3.0-only
//! What work RAM says of the room Nigel is in and of himself, his gear, the foes and what is for sale. Addresses are those
//! of the public US disassembly (code/include/ram.inc). Nigel points at the floor's word underfoot: where that and his
//! cell disagree, the room is changing.

use crate::look::char_of;
use crate::tables::*;
use crate::wideview::ROOM;
use crate::world::{area_of, chest_open, flag, floor_height, World, BAG, CHEST, ITEM, ROOMS};
use shared::Bytes;

/// The room's floor, a word for each cell, and the cells along each side.
const FLOOR: i32 = 0xd192;
const SIDE: i32 = 74;
/// The first word of the status strip: in play, and while the game keeps the strip empty, as in the opening's scenes.
/// There the same tile has priority.
pub const STRIP: i32 = 0x1c00;
pub const STRIP_IN_PLAY: i32 = 0x66b4;
pub const STRIP_EMPTY: i32 = 0xe6b4;

/// The records of what stands in the room. Nigel's is the first; a first byte with the high bit ends the list.
const PLAYER: i32 = 0x5400;
const RECORD: i32 = 0x80;
const RECORDS: i32 = 16;
const HEIGHT: i32 = 0x12;
/// Four words: the box on the floor, x from and to, then y from and to, 16 units a cell.
const BOX: i32 = 0x18;
/// The height of the box's top.
const TOP: i32 = 0x54;
/// Hearts that Nigel can have, less one, and in the low byte parts of a heart.
const MOST: i32 = 0x547e;
const GOLD: i32 = 0x120e;

/// The records beside Nigel's.
fn records(ram: &[u8]) -> impl Iterator<Item = i32> + '_ {
    (1..RECORDS).map(|n| PLAYER + n * RECORD).take_while(|&e| ram.u8(e) & 0x80 == 0)
}

/// Keep the map and the ground calculation in the same order, skipping hidden or carried objects.
fn visible_things(ram: &[u8]) -> impl Iterator<Item = i32> + '_ {
    records(ram).filter(move |e| ram.u8(e + 8) == 0)
}

struct InRoom {
    x: i32,
    y: i32,
    room: i32,
    health: i32,
    max: i32,
}

/// None unless the room, the player's cell and his health all agree. `scenes`: the opening's too.
fn in_room(ram: &[u8], scenes: bool) -> Option<InRoom> {
    let (x, y, room) = (ram.u8(0x5400), ram.u8(0x5401), ram.u16(ROOM));
    let (health, max) = (ram.u8(0x543e) + 1, ram.u8(MOST) + 1);
    let strip = ram.u16(STRIP);
    let play = strip == STRIP_IN_PLAY || scenes && strip == STRIP_EMPTY;
    let agree = room != 0 && x < SIDE && y < SIDE && ram.u16(0x5428) == FLOOR + 2 * (y * SIDE + x);
    (play && agree && health <= max && max != 256).then_some(InRoom { x, y, room, health, max })
}

/// A place on the tilted plan: columns less rows, and columns with rows.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Diamond {
    pub u: i32,
    pub v: i32,
}
say::fields!(Diamond { u, v });

pub fn diamond([x, y]: [i32; 2]) -> Diamond {
    Diamond { u: x - y, v: x + y }
}

#[derive(Clone, Debug)]
pub struct Item {
    pub name: &'static str,
    pub u: i32,
    pub v: i32,
}
say::fields!(Item { name, u, v });

#[derive(Clone, Debug)]
pub struct WayOn {
    pub target: Diamond,
    pub hint: String,
    pub item: Option<Item>,
    /// The pink object's top, or the floor at the ring in rooms without a marked object.
    pub height: Option<i32>,
}
say::fields!(WayOn { target, hint, item, height });

/// A thing's box on the floor in cells, to a quarter, and the height of its top.
#[derive(Clone, Copy, Debug)]
pub struct Boxed {
    pub x0: f64,
    pub x1: f64,
    pub y0: f64,
    pub y1: f64,
    pub top: i32,
}
say::fields!(Boxed { x0, x1, y0, y1, top });

/// What supports Nigel now. A shadow below him doesn't mean he's standing there.
#[derive(Clone, Copy, PartialEq)]
pub(crate) enum Footing {
    Floor,
    Object,
    Air,
    Ladder,
    Unknown,
}

#[derive(Clone)]
pub struct RoomView {
    pub guide: Option<WayOn>,
    pub room: i32,
    pub x: i32,
    pub y: i32,
    pub health: i32,
    pub max: i32,
    pub gold: i32,
    /// The floor's heights as digits, a space where there is none.
    pub rows: Vec<String>,
    /// The height of the ground straight under Nigel.
    pub ground: i32,
    pub things: Vec<Boxed>,
    /// Index in things when one object alone supports Nigel above the floor.
    pub support: Option<usize>,
    pub(crate) footing: Footing,
    us: bool,
}
say::fields!(RoomView { guide, room, x, y, health, max, gold, rows, ground, things, support });

impl RoomView {
    fn footing(ram: &[u8]) -> (i32, Footing, Option<usize>) {
        let (z, ground, contact) = ground_under(ram);
        // Neither the outline nor the comparison belongs in a scene, fade, climb, jump or fall.
        let active = ram.u16(STRIP) == STRIP_IN_PLAY && ram.u16(0x12de) == 0 && ram.u16(0x0f50) == 0xfe00 && ram.u16(PLAYER + 0x0e) != 0;
        let action = ram.u16(0x542c);
        let moving = action & 0x30 != 0 || (ram.u8(PLAYER + 0x20) | ram.u8(PLAYER + 0x21)) & 0x1f != 0;
        let (footing, support) = match contact {
            _ if !active => (Footing::Unknown, None),
            _ if action & 0x1000 != 0 => (Footing::Ladder, None),
            _ if moving && z > ground => (Footing::Air, None),
            _ if moving => (Footing::Unknown, None),
            Some(Contact::Object(i)) => (Footing::Object, Some(i)),
            Some(Contact::Floor) => (Footing::Floor, None),
            None => (Footing::Unknown, None),
        };
        (ground, footing, support)
    }

    /// Compare only the floor at the dot with a single object covering that cell's centre.
    /// The plan can be several frames old, so require the same footing in live memory.
    pub(crate) fn levels_above_floor(&self, ram: &[u8]) -> Option<i32> {
        let index = self.support?;
        if !self.us || !(1..ROOMS).contains(&self.room) || self.guide.as_ref().is_some_and(|way| way.height.is_some()) {
            return None;
        }
        let InRoom { x, y, room, .. } = in_room(ram, false)?;
        if (room, x, y) != (self.room, self.x, self.y) || Self::footing(ram) != (self.ground, Footing::Object, Some(index)) {
            return None;
        }
        let floor = floor_height(ram.u16(FLOOR + 2 * (y * SIDE + x)))?;
        let top = surface_height(ram, x, y, Some(index))?;
        let rise = top - floor;
        (top == self.ground && rise % 16 == 0).then_some(rise / 16)
    }

    pub fn read(ram: &[u8], us: bool) -> Option<RoomView> {
        let InRoom { x, y, room, health, max } = in_room(ram, true)?;
        let (ground, footing, support) = Self::footing(ram);
        let cell = |cell: i32| if cell & 0x40 != 0 { ' ' } else { char::from_digit(cell as u32 & 15, 16).unwrap_or(' ') };
        let row = |row: i32| (0..SIDE).map(|column| cell(ram.u8(FLOOR + 2 * (row * SIDE + column)))).collect();
        Some(RoomView {
            us,
            guide: way_on(ram, room, us && matches!(footing, Footing::Floor | Footing::Object)),
            room,
            x,
            y,
            health,
            max,
            gold: ram.u16(GOLD),
            rows: (0..SIDE).map(row).collect(),
            ground,
            things: things(ram),
            support,
            footing,
        })
    }

    /// Every cell with a floor: column, row and height.
    pub fn cells(&self) -> impl Iterator<Item = (i32, i32, i32)> + '_ {
        let rows = (0..).zip(&self.rows);
        rows.flat_map(|(y, row)| (0..).zip(row.bytes()).filter_map(move |(x, c)| Some((x, y, char::from(c).to_digit(16)? as i32))))
    }
}

/// The way on through the first cave.
fn way_on(ram: &[u8], room: i32, compare: bool) -> Option<WayOn> {
    let &(x, y, hint) = WAYPOINTS.get(room)?;
    let (column, row, kind) = (ram.u8(0x5480), ram.u8(0x5481), ram.u8(0x54bb));
    let name = match (room, kind) {
        (151, 18) => Some("Chest"),
        (157, 22) => Some("Box"),
        _ => None,
    };
    let there = column < SIDE && row < SIDE && ram.u16(0x54a8) == FLOOR + 2 * (row * SIDE + column)
        && visible_things(ram).next() == Some(PLAYER + RECORD);
    let Diamond { u, v } = diamond([column, row]);
    let item = name.filter(|_| there).map(|name| Item { name, u, v });
    let height = match (compare, name, &item) {
        (true, Some(_), Some(_)) => surface_height(ram, column, row, Some(0)),
        (true, None, _) => surface_height(ram, x, y, None),
        _ => None,
    };
    Some(WayOn { target: diamond([x, y]), hint: hint.into(), item, height })
}

/// Use unrounded footprints. A ring on an occupied cell doesn't tell us which surface is meant.
/// The pink mark names the first record, never another object in the same place.
fn surface_height(ram: &[u8], column: i32, row: i32, object: Option<usize>) -> Option<i32> {
    let floor = floor_height(ram.u16(FLOOR + 2 * (row * SIDE + column)))?;
    let (x, y) = (column * 16, row * 16);
    let mut over = visible_things(ram).enumerate().filter(|&(_, e)| {
        let at = |n: i32| ram.u16(e + BOX + n);
        at(0) < x + 16 && x <= at(2) && at(4) < y + 16 && y <= at(6)
    });
    let Some(index) = object else {
        return over.next().is_none().then_some(floor);
    };
    let (i, e) = over.next()?;
    if i != index || over.next().is_some() {
        return None;
    }
    let at = |n: i32| ram.u16(e + BOX + n);
    let centred = (at(0)..=at(2)).contains(&(x + 8)) && (at(4)..=at(6)).contains(&(y + 8));
    let top = ram.u16(e + TOP) + 1;
    (centred && top > floor).then_some(top)
}

#[derive(Clone, Copy)]
enum Contact {
    Floor,
    Object(usize),
}

/// Nigel's height, and that of the ground straight under him, worked out the way the game does when he falls (the public
/// disassembly, code/gamelogic/gravity.asm, GetDropDistance): the higher of the tallest floor under his box that is not
/// above him, and the top of anything under his box that he is above. The game's own copy of the floor's part still holds
/// the floor he left while he rises, so the floor is read here.
fn ground_under(ram: &[u8]) -> (i32, i32, Option<Contact>) {
    let z = ram.u16(PLAYER + HEIGHT);
    let [x0, x1, y0, y1] = [0, 2, 4, 6].map(|n| ram.u16(PLAYER + BOX + n));
    let mut under = 0;
    let mut contact = None;
    for row in y0 >> 4..=(y1 >> 4).min(SIDE - 1) {
        for column in x0 >> 4..=(x1 >> 4).min(SIDE - 1) {
            let cell = ram.u16(FLOOR + 2 * (row * SIDE + column));
            let height = (cell >> 8 & 15) * 16;
            if height <= z {
                under = under.max(height);
            }
            if height == z && floor_height(cell).is_some() {
                contact = Some(Contact::Floor);
            }
        }
    }
    for (i, e) in visible_things(ram).enumerate() {
        let at = |n: i32| ram.u16(e + BOX + n);
        if x0 > at(2) || x1 < at(0) || y0 > at(6) || y1 < at(4) {
            continue;
        }
        let top = ram.u16(e + TOP);
        if z > top {
            // Only exact contact counts. A tie with the floor or a second object is ambiguous.
            if top + 1 == z {
                contact = (under < z).then_some(Contact::Object(i));
            }
            under = under.max(top + 1);
        }
    }
    (z, under, contact)
}

/// What stands in the room: boxes, chests, platforms, people, monsters. Hidden ones and the one Nigel carries are left
/// out, as the game leaves them out of what can be stood on.
fn things(ram: &[u8]) -> Vec<Boxed> {
    let cell = |units: i32| (f64::from(units) / 4.0 + 0.5).floor() / 4.0;
    let read = |e: i32| {
        let at = |n: i32| ram.u16(e + BOX + n);
        Boxed { x0: cell(at(0)), x1: cell(at(2) + 1), y0: cell(at(4)), y1: cell(at(6) + 1), top: ram.u16(e + TOP) + 1 }
    };
    visible_things(ram).map(read).collect()
}

/// Where the ground straight under Nigel is on the console's picture while he is in the air. None on the ground, on a
/// ladder and outside play. The game keeps his place on the picture, one pixel up for each unit of height; the ground is
/// that many pixels below.
pub fn jump_shadow(ram: &[u8]) -> Option<(i32, i32)> {
    in_room(ram, false)?;
    let action = ram.u16(0x542c);
    let climbing = action & 0x1000 != 0;
    // The game plays a scene by itself; or the picture fades in or out, and Nigel hangs where he is until it is up.
    if climbing || ram.u16(0x12de) != 0 || ram.u16(0x0f50) != 0xfe00 {
        return None;
    }
    // The action's word is blank for a frame as a fall begins; the frames risen or fallen are counted beside it.
    if action & 0x30 == 0 && (ram.u8(PLAYER + 0x20) | ram.u8(PLAYER + 0x21)) & 0x1f == 0 {
        return None;
    }
    let (x, y) = (ram.u16(PLAYER + 0x0e), ram.u16(PLAYER + 0x10));
    let (z, under, _) = ground_under(ram);
    (x != 0 && z > under).then_some((x - 128, y - 128 + z - under))
}

/// How high a jump rises: the sum of the game's twelve steps up. One level of floor is 16.
const JUMP_RISE: i32 = 28;

/// What a floor or a thing's top is to Nigel on the ground he is over.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Step {
    Level,
    /// Within one jump up.
    Up,
    Wall,
    Drop,
}

pub fn step_kind(height: i32, ground: i32) -> Step {
    match height - ground {
        0 => Step::Level,
        ..0 => Step::Drop,
        1..=JUMP_RISE => Step::Up,
        _ => Step::Wall,
    }
}

/// Items by the game's own number.
const EKE: i32 = 0;
const BROAD_SWORD: i32 = 58;
const NO_BREAST: i32 = 59;
const PLAIN_BOOTS: i32 = 60;
pub const LIFE_STOCK: i32 = 62;
/// Hearts are kept as 256 parts each.
const HEART: i32 = 256;
/// What is worn: the sword, then the armour, the boots and the ring, by item; 0 for the plain ones.
const WORN: i32 = 0x114e;

/// How many of an item the bag holds. The game keeps one more than that, and 0 for never had.
pub fn held(ram: &[u8], item: i32) -> i32 {
    let two = ram.u8(BAG + (item >> 1));
    ((if item & 1 != 0 { two >> 4 } else { two & 15 }) - 1).max(0)
}

/// An item's name as the cartridge has it.
pub fn item_name(w: &World, item: i32) -> String {
    let at = (0..item).fold(w.p.names, |at, _| at + 1 + w.rom.u8(at));
    // A space where the line may break, a break inside a word, and a hyphen: the French letters moved them.
    let [space, soft, hyphen] = if w.p.french { [0x79, 0x78, 0x7a] } else { [0x6a, 0x69, 0x6b] };
    let mut out = String::new();
    let count = w.rom.u8(at);
    for n in 1..=count {
        let next = if n < count { w.rom.u8(at + n + 1) } else { 0 };
        match w.rom.u8(at + n) {
            c if c == space || c == 0 => out.push(' '),
            // Before a small letter it only divides the word.
            c if c == hyphen => out.push_str(if next >= 0x25 { "" } else { "-" }),
            c if c == soft => {}
            c => out.extend(char_of(c as usize)),
        }
    }
    out
}

#[derive(Clone)]
pub struct GearRow {
    pub name: String,
    pub figure: &'static str,
    pub does: &'static str,
    pub has: bool,
    pub worn: bool,
    /// 1 better than what is worn, -1 worse, 0 the same or not to be compared.
    pub dir: i32,
}
say::fields!(GearRow { name, figure, does, has, worn, dir });

#[derive(Clone)]
pub struct GearGroup {
    pub title: &'static str,
    pub note: &'static str,
    pub rows: Vec<GearRow>,
}
say::fields!(GearGroup { title, note, rows });

#[derive(Clone)]
pub struct Missing {
    pub name: String,
    pub r#where: &'static str,
}

impl say::Say for Missing {
    fn say(&self, at: &str, out: &mut String) {
        say::named(vec![("name".into(), &self.name as &dyn say::Say), ("where".into(), &self.r#where)], at, out);
    }
}

#[derive(Clone)]
pub struct GearView {
    pub groups: Vec<GearGroup>,
    /// Pieces not found yet and where they lie, the next one first.
    pub missing: Vec<Missing>,
    /// Hearts a plain blow takes from a foe that has no guard of its own, now and with four more Life Stocks.
    pub blow: [String; 2],
}
say::fields!(GearView { groups, missing, blow });

/// Rounded as JavaScript's `Math.round` does, to a tenth.
fn tenth(n: f64) -> f64 {
    (n * 10.0 + 0.5).floor() / 10.0
}

fn hearts(parts: f64) -> String {
    tenth(parts / f64::from(HEART)).to_string()
}

/// The least a plain blow takes, in parts of a heart: a quarter of the hearts Nigel can have, less the foe's defence.
fn blow(max: i32, defence: i32) -> i32 {
    ((max >> 2) - defence).max(HEART)
}

impl GearView {
    pub fn read(w: &World, ram: &[u8]) -> GearView {
        let rows = |facts: &[GearFact], worn: i32, plain: i32| -> Vec<GearRow> {
            let row = |f: &GearFact| GearRow {
                name: item_name(w, f.item),
                figure: f.figure,
                does: f.does,
                has: f.item == plain || held(ram, f.item) > 0,
                worn: worn == f.item || worn == 0 && f.item == plain,
                dir: 0,
            };
            facts.iter().map(row).collect()
        };
        // The order of swords and armours is not that of their worth: the figures are.
        let worth = |mut rows: Vec<GearRow>, sign: f64| {
            let of = |r: &GearRow| r.figure.trim_start_matches('x').parse::<f64>().unwrap_or(0.0) * sign;
            if let Some(now) = rows.iter().find(|r| r.worn).map(of) {
                rows.iter_mut().for_each(|r| r.dir = of(r).total_cmp(&now) as i32);
            }
            rows
        };
        let worn = |n: i32| ram.u8(WORN + n);
        let group = |title, note, rows| GearGroup { title, note, rows };
        let missing = LIES.iter().filter(|(item, _)| held(ram, *item) == 0);
        let max = ram.u16(MOST);
        GearView {
            groups: vec![
                group("Swords", "blow with a full bar", worth(rows(SWORDS, worn(0), BROAD_SWORD), 1.0)),
                group("Armour", "harm let through", worth(rows(ARMOURS, worn(1), NO_BREAST), -1.0)),
                group("Boots", "", rows(BOOTS, worn(2), PLAIN_BOOTS)),
                group("Rings", "", rows(RINGS, worn(3), -1)),
            ],
            missing: missing.map(|&(item, lies)| Missing { name: item_name(w, item), r#where: lies }).collect(),
            blow: [0, 4].map(|more| hearts(f64::from(blow(max + more * HEART, 0)))),
        }
    }
}

/// EkeEke left, and the hearts one gives back: half of what Nigel can have, 10 at least.
#[derive(Clone, Copy)]
pub struct Eke {
    pub left: i32,
    pub heals: f64,
}
say::fields!(Eke { left, heals });

impl Eke {
    pub fn read(ram: &[u8]) -> Eke {
        Eke { left: held(ram, EKE), heals: (f64::from(ram.u16(MOST) + 1) / 2.0 / f64::from(HEART)).max(10.0) }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct FoeRow {
    pub name: &'static str,
    pub count: i32,
    /// Hearts left, of how many; blows that takes, at least and at most; hearts its hit takes at most.
    pub left: String,
    pub blows: String,
    pub harm: String,
}
say::fields!(FoeRow { name, count, left, blows, harm });

/// The foes in the room that can be beaten, the hardest first; alike ones share a row.
pub fn foes(ram: &[u8]) -> Vec<FoeRow> {
    let (max, guard) = (ram.u16(MOST), ram.u16(0x547c));
    let mut rows: Vec<(f64, FoeRow)> = Vec::new();
    for e in records(ram) {
        let (kind, life, full) = (ram.u8(e + 0x3b), ram.u16(e + 0x3e), ram.u16(e + 0x7e));
        let hostile = ram.u8(e + 0x0c) & 0x80 != 0 && ram.u8(e) != 0x7f;
        let Some(&(_, _, name)) = FOES.iter().find(|f| (f.0..=f.1).contains(&kind)) else { continue };
        if !hostile || life == 0 || life >= 0xff00 {
            continue;
        }
        // Luck adds up to 95 of 256 parts to a blow and to a hit.
        let least = blow(max, ram.u16(e + 0x7c));
        let most = least + least / HEART * 95;
        let blows = |one: i32| (life + one - 1) / one;
        let (few, many) = (blows(most), blows(least));
        let harm = f64::from(ram.u16(e + 0x3c)) * f64::from(guard) / f64::from(HEART);
        let whole = hearts(f64::from(life));
        let row = FoeRow {
            name,
            count: 1,
            left: if full > life { format!("{whole} of {}", hearts(f64::from(full))) } else { whole },
            blows: if few == many { few.to_string() } else { format!("{few}-{many}") },
            harm: if harm > 0.0 { hearts(harm + (harm / f64::from(HEART)).floor() * 95.0) } else { "0".into() },
        };
        match rows.iter_mut().find(|(_, r)| FoeRow { count: 1, ..r.clone() } == row) {
            Some((_, same)) => same.count += 1,
            None => rows.push((f64::from(life) / f64::from(least), row)),
        }
    }
    rows.sort_by(|a, b| b.0.total_cmp(&a.0));
    rows.into_iter().map(|(_, row)| row).collect()
}

#[derive(Clone)]
pub struct ShopRow {
    pub name: String,
    pub price: i32,
    /// Gold left after it, below 0 for not enough.
    pub after: i32,
    pub held: String,
    pub does: String,
}
say::fields!(ShopRow { name, price, after, held, does });

#[derive(Clone)]
pub struct Shop {
    pub rows: Vec<ShopRow>,
    pub gold: i32,
}
say::fields!(Shop { rows, gold });

fn price_in(w: &World, room: i32, item: i32) -> Option<i32> {
    let (rom, base) = (&w.rom[..], w.base(room));
    let e = w.rows(w.p.prices, 14).find(|&e| rom.u16(e) == base)?;
    let share = rom.u8(e + if item == LIFE_STOCK { 3 } else { 2 });
    Some(rom.u16(w.p.items + item * 4 + 2) * share >> 4)
}

/// What an armour lets through, for the shop's before and after.
fn through(item: i32) -> String {
    let parts = THROUGH.get(item).copied().unwrap_or(HEART);
    format!("x{}", tenth(f64::from(parts) / f64::from(HEART)))
}

/// What stands for sale in the room. The live list says what is still there.
pub fn shop(w: &World, ram: &[u8]) -> Option<Shop> {
    let (room, gold) = (ram.u16(ROOM), ram.u16(GOLD));
    let mut items: Vec<i32> = Vec::new();
    for e in records(ram).filter(|&e| ram.u8(e) != 0x7f && ram.u8(e + 0x3b) >= ITEM) {
        let item = ram.u8(e + 0x3b) - ITEM;
        if !items.contains(&item) {
            items.push(item);
        }
    }
    let row = |item: i32| {
        let does = DOES.get(item)?;
        let price = price_in(w, room, item)?;
        let most = w.rom.u8(w.p.items + item * 4) & 15;
        Some(ShopRow {
            name: item_name(w, item),
            price,
            after: gold - price,
            held: if item == LIFE_STOCK { (ram.u8(MOST) + 1).to_string() } else { format!("{} of {most}", held(ram, item)) },
            does: if item == 9 { format!("Harm let through: {} now, {} after.", through(ram.u8(WORN + 1)), through(item)) } else { does.to_string() },
        })
    };
    let rows: Vec<ShopRow> = items.into_iter().filter_map(row).collect();
    (!rows.is_empty()).then_some(Shop { rows, gold })
}

/// A Life Stock that lies or is sold somewhere, from the cartridge alone.
#[derive(Clone, Copy, Debug)]
pub struct Stock {
    pub room: i32,
    pub x: f64,
    pub y: f64,
    /// Its chest's number, or -1 where it is sold.
    chest: i32,
    pub price: Option<i32>,
    /// The flag that says it is sold; none where the game keeps none.
    sold: Option<i32>,
}

impl Stock {
    /// Whether Nigel has this one.
    pub fn found(&self, ram: &[u8]) -> bool {
        if self.chest >= 0 { chest_open(ram, self.chest) } else { self.sold.is_some_and(|sold| flag(ram, sold)) }
    }
}

pub fn stocks(w: &World) -> Vec<Stock> {
    let mut out: Vec<Stock> = Vec::new();
    let sold = |room: i32| {
        let e = w.rows(w.p.stocks, 4).find(|&e| w.rom.u16(e) == room)?;
        Some(w.rom.u8(e + 2) * 8 + w.rom.u8(e + 3))
    };
    // A room as it is after some event keeps the chests of the room it stands for.
    for room in 0..ROOMS {
        let base = w.base(room);
        for t in w.things(room) {
            let lies = t.kind == CHEST && w.in_chest(t.chest) == LIFE_STOCK && !out.iter().any(|o| o.chest == t.chest);
            let for_sale = t.kind == ITEM + LIFE_STOCK && !out.iter().any(|o| o.room == base && o.price.is_some());
            let one = Stock { room: base, x: t.x, y: t.y, chest: t.chest, price: None, sold: None };
            if lies {
                out.push(one);
            } else if for_sale {
                out.push(Stock { price: price_in(w, room, LIFE_STOCK), sold: sold(room), ..one });
            }
        }
    }
    out
}

#[derive(Clone)]
pub struct StockArea {
    pub name: &'static str,
    pub found: i32,
    pub total: i32,
}
say::fields!(StockArea { name, found, total });

#[derive(Clone)]
pub struct StockShop {
    pub place: &'static str,
    pub price: i32,
    pub sold: bool,
    /// It stands there again after it was bought.
    pub endless: bool,
}
say::fields!(StockShop { place, price, sold, endless });

#[derive(Clone)]
pub struct StocksView {
    pub hearts: i32,
    pub found: i32,
    pub total: i32,
    pub areas: Vec<StockArea>,
    pub shops: Vec<StockShop>,
}
say::fields!(StocksView { hearts, found, total, areas, shops });

impl StocksView {
    pub fn read(all: &[Stock], ram: &[u8]) -> StocksView {
        let mut areas: Vec<StockArea> = Vec::new();
        for s in all.iter().filter(|s| s.price.is_none()) {
            let name = area_of(s.room).unwrap_or("Elsewhere");
            let at = areas.iter().position(|a| a.name == name).unwrap_or_else(|| {
                areas.push(StockArea { name, found: 0, total: 0 });
                areas.len() - 1
            });
            areas[at].total += 1;
            areas[at].found += s.found(ram) as i32;
        }
        // Kazalt's is the one the game keeps no mark for.
        let shop = |s: &Stock| {
            let place = SHOPS.get(s.room).copied().unwrap_or("A shop");
            Some(StockShop { place, price: s.price?, sold: s.found(ram), endless: s.room == 747 })
        };
        StocksView {
            hearts: ram.u8(MOST) + 1,
            found: areas.iter().map(|a| a.found).sum(),
            total: areas.iter().map(|a| a.total).sum(),
            areas,
            shops: all.iter().filter_map(shop).collect(),
        }
    }
}
