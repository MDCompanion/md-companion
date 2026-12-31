// SPDX-License-Identifier: GPL-3.0-only
//! Dune's build options as buttons: what a building's menu offers, read from work RAM and the
//! ROM, and the presses that choose one.
//!
//! While a building's menu is open, $FFC614 is 1, $BF85 is the building's type and $BF8E-$BF9F hold its items, 3 to a row
//! and 6 rows ($FF Exit, $FC Fix, $FB Stop, then the type of each thing it can build, $80 an empty place;
//! the items fill the places in order with no gap). The highlight is the column $BF8B and row $BF8D;
//! the highlighted item's line (name, cost and two more numbers) is at $C5B0-$C5D4 as characters.
//! Names and costs of the others come from the ROM's own tables: the structure records listed by
//! the pointers at $6B954 and the unit records listed at $6C5BC (name pointer at +2, cost at +$16:
//! the same first fields as the PC game's object records in OpenDUNE, src/table/structureinfo.c).
//! The construction yard builds structures; every other factory builds units.
//!
//! Choosing an item is done with the pad only, as the player would: the direction buttons move the
//! highlight to the item's place, then A. The highlight never stops on an empty place, and every
//! row with items has one in its first column, so the way is: along the row when it is the item's
//! row, otherwise to the first column, then up or down, then along.
//!
//! With the menu closed, what a construction yard can build is worked out from memory the way the
//! game does it when the menu opens ($FE5C). Only for the yard: the routine's branches for factories are not covered.
//! Once the menu is open, the game's own list is used.

use crate::menuinput::Step;
use crate::panels::{CAMERA_X, CAMERA_Y, PLAYER_HOUSE};
use crate::tapselect::TapSelector;
use crate::wideview::play_layout;
use shared::touch::Moment;
use shared::Bytes;
use widescreen::is_dark;

pub const MENU_OPEN: i32 = 0xc614;
pub const MENU_BUILDING: i32 = 0xbf85;
pub const MENU_COLUMN: i32 = 0xbf8b;
pub const MENU_ROW: i32 = 0xbf8d;
pub const MENU_ITEMS: i32 = 0xbf8e;
pub const MENU_PLACES: i32 = 18;
/// The highlighted item's byte, sign-extended to a word.
const MENU_SELECTED: i32 = 0xbfa0;
pub const MENU_TEXT: i32 = 0xc5b0;
pub const MENU_TEXT_BYTES: i32 = 0x25;
pub const ITEM_EXIT: i32 = 0xff;
pub const ITEM_FIX: i32 = 0xfc;
pub const ITEM_STOP: i32 = 0xfb;
pub const ITEM_EMPTY: i32 = 0x80;
/// Buildings: records of $62 bytes from $4EB8 (type +2, linked thing +3, flags +4, house +8, y +$A, x +$C in 256ths of a square).
pub const BUILDINGS: i32 = 0x4eb8;
pub const BUILDING_BYTES: i32 = 0x62;
pub const BUILDING_COUNT: i32 = 78;
pub const YARD: i32 = 8;
/// The campaign's number (word, 0 on mission 1).
pub const CAMPAIGN: i32 = 0xc050;
/// ROM: the pointers to the structure and unit records, and the per-house pointers the yard's rule reads.
pub const STRUCTURE_TABLE: i32 = 0x6b954;
pub const UNIT_TABLE: i32 = 0x6c5bc;
pub const HOUSE_EXTRA_TABLE: i32 = 0x4a9fa;
pub const STRUCTURE_TYPES: i32 = 19;
pub const UNIT_TYPES: i32 = 19;
/// The menu's places on the console's picture: the highlight's top left is $BF80 = 32 + 32 x column,
/// $BF82 = 48 + 24 x row (read while moving it), and its frame is one place, 32 by 24 pixels.
pub const MENU_LEFT: i32 = 32;
pub const MENU_TOP: i32 = 48;
pub const MENU_CELL_W: i32 = 32;
pub const MENU_CELL_H: i32 = 24;
/// Frames between two presses of one frame each: the menu ignores presses for about 7 frames after the highlight moves.
pub const GAP_FRAMES: i32 = 12;
/// Frames without the highlight moving before a choice is given up.
pub const STUCK_FRAMES: i32 = 90;
/// Long: the building whose menu is open ($00FF4EB8 for record 0), set as the menu opens.
pub const MENU_RECORD: i32 = 0xc578;
/// Frames to wait for a building's menu to open after its tap (it took 35).
pub const OPEN_PATIENCE: i32 = 240;
/// Bits of the pad's buttons.
pub const UP: u32 = 1;
pub const DOWN: u32 = 2;
pub const LEFT: u32 = 4;
pub const RIGHT: u32 = 8;
pub const A: u32 = 64;

#[derive(Clone)]
pub struct MenuItem {
    /// The place in the menu (0-17): column = place % 3, row = place / 3.
    pub place: i32,
    /// "exit", "fix", "stop" or "build".
    pub kind: &'static str,
    /// The thing's type for "build" (a structure's for the yard, a unit's for a factory), else -1.
    pub r#type: i32,
    pub name: String,
    /// Credits, or -1 when not known.
    pub cost: i32,
}
say::fields!(MenuItem { place, kind, r#type, name, cost });

pub struct BuildMenuView {
    pub open: bool,
    /// The building's type and name.
    pub building: i32,
    pub building_name: String,
    pub items: Vec<MenuItem>,
    /// The highlighted place, or -1.
    pub highlight: i32,
    /// The game's own line for the highlighted item (name, cost, two more numbers), spaces squeezed.
    pub line: String,
}
say::fields!(BuildMenuView { open, building, building_name, items, highlight, line });

const MENU_CLOSED: BuildMenuView =
    BuildMenuView { open: false, building: -1, building_name: String::new(), items: Vec::new(), highlight: -1, line: String::new() };

pub struct BuildableInfo {
    pub name: String,
    pub cost: i32,
}

pub struct Catalogue {
    pub structures: Vec<BuildableInfo>,
    pub units: Vec<BuildableInfo>,
    /// ROM address of each structure record, for the yard's rule.
    structure_at: Vec<i32>,
}

/// Printable ASCII up to a 0 or `most` bytes, runs of spaces made one. None when other bytes are in it.
fn text(bytes: &[u8], at: i32, most: i32) -> Option<String> {
    let text: Vec<u8> = bytes.get(at as usize..)?.iter().copied().take(most as usize).take_while(|&c| c != 0).collect();
    let plain = text.iter().all(|c| (32..=126).contains(c));
    plain.then(|| String::from_utf8_lossy(&text).split_whitespace().collect::<Vec<_>>().join(" "))
}

/// The ROM's names and costs, or None when its tables are not where they are on the known cartridge.
pub fn read_catalogue(rom: &[u8]) -> Option<Catalogue> {
    let read = |table: i32, count: i32| {
        (0..count)
            .map(|t| {
                let record = rom.address(table + t * 4);
                if !(0..rom.len() as i32 - 0x40).contains(&record) {
                    return None;
                }
                let name = text(rom, rom.address(record + 2), 24).filter(|name| !name.is_empty())?;
                Some((record, BuildableInfo { name, cost: rom.u16(record + 0x16) }))
            })
            .collect::<Option<Vec<_>>>()
    };
    let (structure_at, structures) = read(STRUCTURE_TABLE, STRUCTURE_TYPES)?.into_iter().unzip();
    let units = read(UNIT_TABLE, UNIT_TYPES)?.into_iter().map(|(_, info)| info).collect();
    Some(Catalogue { structures, units, structure_at })
}

/// The menu place (0-17) at pixel (x, y) of the console's picture, or None outside the grid.
pub fn menu_place_at(x: i32, y: i32) -> Option<i32> {
    let (column, row) = ((x - MENU_LEFT).div_euclid(MENU_CELL_W), (y - MENU_TOP).div_euclid(MENU_CELL_H));
    ((0..3).contains(&column) && (0..MENU_PLACES / 3).contains(&row)).then_some(row * 3 + column)
}

pub fn menu_open(ram: &[u8]) -> bool {
    ram.u8(MENU_OPEN) == 1 && ram.u8(MENU_ITEMS) == ITEM_EXIT
}

pub(crate) fn highlight(ram: &[u8]) -> i32 {
    let (column, row) = (ram.u16(MENU_COLUMN - 1), ram.u16(MENU_ROW - 1));
    if column < 3 && row < MENU_PLACES / 3 { row * 3 + column } else { -1 }
}

fn item(place: i32, kind: &'static str, name: &str) -> MenuItem {
    MenuItem { place, kind, r#type: -1, name: name.into(), cost: -1 }
}

/// The open menu's item at a place; None for an empty one.
pub fn menu_item(ram: &[u8], place: i32, cat: Option<&Catalogue>) -> Option<MenuItem> {
    match ram.u8(MENU_ITEMS + place) {
        ITEM_EXIT => Some(item(place, "exit", "Exit")),
        ITEM_FIX => Some(item(place, "fix", "Repair")),
        ITEM_STOP => Some(item(place, "stop", "Stop")),
        0x80.. => None,
        r#type => {
            let table = cat.map(|c| if ram.u8(MENU_BUILDING) == YARD { &c.structures } else { &c.units });
            let (name, cost) = match table.and_then(|t| t.get(r#type as usize)) {
                Some(info) => (info.name.clone(), info.cost),
                None => (format!("Type {type}"), -1),
            };
            Some(MenuItem { place, kind: "build", r#type, name, cost })
        }
    }
}

/// Name and cost from the menu's line, which is a name and three numbers.
fn line_parts(line: &str) -> Option<(&str, i32)> {
    let parts: Vec<&str> = line.rsplitn(4, ' ').collect();
    let &[last, third, cost, name] = &parts[..] else { return None };
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|c| c.is_ascii_digit());
    (digits(last) && digits(third.strip_prefix('-').unwrap_or(third)) && digits(cost)).then_some((name, cost.parse().ok()?))
}

impl MenuItem {
    pub(crate) fn quoted_price(&self, line: &str) -> Option<i32> {
        let (name, cost) = line_parts(line)?;
        name.eq_ignore_ascii_case(&self.name).then_some(cost)
    }
}

pub fn read_build_menu(ram: &[u8], cat: Option<&Catalogue>) -> BuildMenuView {
    if !menu_open(ram) {
        return MENU_CLOSED;
    }
    let building = ram.u8(MENU_BUILDING);
    let mut items: Vec<_> = (0..MENU_PLACES).filter_map(|place| menu_item(ram, place, cat)).collect();
    let highlight = highlight(ram);
    let line = text(ram, MENU_TEXT, MENU_TEXT_BYTES).unwrap_or_default();
    // The highlighted item's cost from the game's own line where it reads plainly.
    let lit = items.iter_mut().find(|i| i.place == highlight && i.kind == "build");
    if let Some(lit) = lit {
        if let Some(cost) = lit.quoted_price(&line) {
            lit.cost = cost;
        }
    }
    let known = cat.and_then(|c| c.structures.get(building as usize));
    let building_name = known.map_or_else(|| format!("Building {building}"), |s| s.name.clone());
    BuildMenuView { open: true, building, building_name, items, highlight, line }
}

pub struct PlayerBuilding {
    /// The record's number.
    pub number: i32,
    pub r#type: i32,
    pub name: String,
    /// The world pixel of its first square's middle (the grid's pixels, as the camera counts).
    pub x: i32,
    pub y: i32,
    /// Building something now: +3 of its record links to it ($FF: nothing).
    pub busy: bool,
    /// For a construction yard with the menu closed: what it can build, worked out as the game does.
    pub options: Option<Vec<MenuItem>>,
}
say::fields!(PlayerBuilding { number, r#type, name, x, y, busy, options });

/// Number and address of the records of a house's buildings.
fn buildings_of(ram: &[u8], house: i32) -> impl Iterator<Item = (i32, i32)> + '_ {
    let all = (0..BUILDING_COUNT).map(|n| (n, BUILDINGS + n * BUILDING_BYTES));
    all.filter(move |&(_, at)| belongs_to(ram, at, house))
}

fn belongs_to(ram: &[u8], at: i32, house: i32) -> bool {
    ram.u8(at + 4) != 0 && ram.u8(at + 8) == house
}

/// A linked order can still be waiting for placement. It says nothing about which buttons will work.
fn has_order(ram: &[u8], at: i32) -> bool {
    ram.u8(at + 3) != 0xff
}

/// Both the record number and its type matter: yards and unit factories share item codes.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Factory {
    pub number: i32,
    pub kind: i32,
}

impl Factory {
    /// The first of the two numbers a Build button sends.
    pub(crate) fn key(self) -> i32 {
        self.number << 8 | self.kind
    }

    pub(crate) fn from_key(key: i32, ram: &[u8]) -> Option<Self> {
        let factory = Self { number: key >> 8, kind: key & 0xff };
        ((0..BUILDING_COUNT).contains(&factory.number) && factory.mine(ram)).then_some(factory)
    }

    fn at(self) -> i32 {
        BUILDINGS + self.number * BUILDING_BYTES
    }

    fn mine(self, ram: &[u8]) -> bool {
        let at = self.at();
        belongs_to(ram, at, ram.u16(PLAYER_HOUSE)) && ram.u8(at + 2) == self.kind
    }

    pub(crate) fn pending(self, ram: &[u8]) -> bool {
        has_order(ram, self.at())
    }

    pub(crate) fn menu(ram: &[u8]) -> Option<Self> {
        let offset = ram.u32(MENU_RECORD).checked_sub(0xff0000 + BUILDINGS as u32)?;
        if offset >= (BUILDING_COUNT * BUILDING_BYTES) as u32 || offset % BUILDING_BYTES as u32 != 0 {
            return None;
        }
        let factory = Self { number: offset as i32 / BUILDING_BYTES, kind: ram.u8(MENU_BUILDING) };
        factory.mine(ram).then_some(factory)
    }
}

/// Exit can leave both the menu flag and its list in memory on the battlefield.
pub(crate) fn live_menu(now: &Moment) -> Option<Factory> {
    let m = &now.m;
    if !menu_open(m.ram) || play_layout(m) || is_dark(m.vdp) {
        return None;
    }
    Factory::menu(m.ram)
}

/// The world pixel of the middle of a building's first square.
fn first_square(ram: &[u8], at: i32) -> (i32, i32) {
    let middle = |at: i32| (ram.u16(at) >> 8) * 32 + 16;
    (middle(at + 0xc), middle(at + 0xa))
}

/// The structures the house has (one bit a type), as the game counts them before it makes a yard's list ($FA2C).
fn structures_built(ram: &[u8], house: i32) -> u32 {
    let standing = buildings_of(ram, house).filter(|&(_, at)| ram.u16(at + 4) & 4 == 0);
    let bits = standing.map(|(_, at)| ram.u8(at + 2)).filter(|&t| t < 32).fold(0, |bits, t| bits | 1u32 << t);
    if bits & 1 << 4 != 0 { bits | 1 << 3 } else { bits }
}

/// What the player's construction yard (record at `at`) can build, one bit a structure type, worked
/// out as the game's routine at $FE5C does it for a yard: each type needs the structures its record
/// names (+$1C) already built, a campaign at least its own (+$1A) less one, the house among those it
/// allows (+$32), and the yard upgraded to its level (+$21); a few types are never offered, or only
/// to some houses, and the large slab always is. A yard being upgraded offers slabs and walls only;
/// the palace and the starport go once the house's extra record says so. `also`: structures counted
/// as built too, one bit a type.
fn yard_buildable(ram: &[u8], rom: &[u8], cat: &Catalogue, at: i32, also: u32) -> u32 {
    let house = ram.u8(at + 8);
    let player = ram.u16(PLAYER_HOUSE);
    let built = structures_built(ram, house) | also;
    let campaign = ram.s16(CAMPAIGN);
    let mut mask = 0u32;
    for (t, &info) in (0..).zip(&cat.structure_at) {
        let (mut need_campaign, mut needs) = (rom.s16(info + 0x1a), rom.u32(info + 0x1c));
        if t == 7 && house == 0 && campaign >= 1 {
            needs &= !(1 << 10);
            need_campaign = 2;
        }
        if house != 0 && t == 3 {
            need_campaign = 2;
        }
        let missing = built & needs != needs && house == player;
        let never = t == 4 || t == 6 || t == 7 && player == 2;
        if missing || never || campaign < need_campaign - 1 || 1i32.wrapping_shl(house as u32) & rom.u8(info + 0x32) == 0 {
            continue;
        }
        let level = rom.u8(info + 0x21) as i8 as i32;
        if level <= ram.u8(at + 0x54) || house != player {
            mask |= 1 << t;
        }
    }
    mask |= 1 << 1;
    if ram.u16(at + 6) & 0x100 != 0 {
        return mask & 0x4002;
    }
    if mask & 0x0804 != 0 {
        let extra = rom.u32(HOUSE_EXTRA_TABLE + house * 4);
        if extra >= 0xff0000 {
            let e = extra as i32 & 0xffff;
            if ram.u8(e + 2) != 0 {
                mask &= !(1 << 2);
            }
            if ram.u8(e + 0xb) != 0 {
                mask &= !(1 << 11);
            }
        }
    }
    mask
}

/// The menu's items in its own order for a yard whose buildable types are `mask`: Exit, Repair, Stop, then each type.
fn yard_items(mask: u32, cat: &Catalogue) -> Vec<MenuItem> {
    let mut items = vec![item(0, "exit", "Exit"), item(1, "fix", "Repair"), item(2, "stop", "Stop")];
    for (t, s) in (0..).zip(&cat.structures).filter(|(t, _)| mask & 1 << t != 0).take(MENU_PLACES as usize - 3) {
        items.push(MenuItem { place: items.len() as i32, kind: "build", r#type: t, name: s.name.clone(), cost: s.cost });
    }
    items
}

/// The player's buildings that can build (bit 1 of +$C in the ROM's record), a construction yard with its options.
pub fn player_factories(ram: &[u8], rom: &[u8], cat: &Catalogue) -> Vec<PlayerBuilding> {
    let factory = |(number, at): (i32, i32)| {
        let r#type = ram.u8(at + 2);
        let record = *cat.structure_at.get(r#type as usize)?;
        if rom.u16(record + 0xc) & 2 == 0 {
            return None;
        }
        let options = (r#type == YARD).then(|| yard_items(yard_buildable(ram, rom, cat, at, 0), cat));
        let (x, y) = first_square(ram, at);
        let name = cat.structures[r#type as usize].name.clone();
        Some(PlayerBuilding { number, r#type, name, x, y, busy: has_order(ram, at), options })
    };
    buildings_of(ram, ram.u16(PLAYER_HOUSE)).filter_map(factory).collect()
}

/// By structure type: the names it would add to the yard's list once it stands.
pub fn yard_opens(ram: &[u8], rom: &[u8], cat: &Catalogue) -> Vec<Vec<String>> {
    let yard = buildings_of(ram, ram.u16(PLAYER_HOUSE)).find(|&(_, at)| ram.u8(at + 2) == YARD);
    let Some((_, at)) = yard else { return Vec::new() };
    let now = yard_buildable(ram, rom, cat, at, 0);
    let opened = |t: usize| {
        let more = yard_buildable(ram, rom, cat, at, 1 << t) & !now;
        let new = cat.structures.iter().enumerate().filter(|&(i, _)| i != t && more & 1 << i != 0);
        new.map(|(_, s)| s.name.clone()).collect()
    };
    (0..cat.structures.len()).map(opened).collect()
}

/// One press toward another place and the only place it can bring the highlight to.
fn step_toward(from: i32, to: i32) -> (u32, i32) {
    let ((fc, fr), (tc, tr)) = ((from % 3, from / 3), (to % 3, to / 3));
    if fr == tr {
        return if fc < tc { (RIGHT, from + 1) } else { (LEFT, from - 1) };
    }
    if fc != 0 { (LEFT, from - 1) } else if fr < tr { (DOWN, from + 3) } else { (UP, from - 3) }
}

struct Target {
    factory: Factory,
    place: i32,
    code: i32,
    name: String,
    /// Tell the page when it is chosen.
    page: bool,
}

/// Chooses one item of the open menu with the pad. Gives way at once to any button the player holds.
#[derive(Default)]
pub struct MenuChooser {
    target: Option<Target>,
    wait: i32,
    still: i32,
    last: Option<i32>,
    expected: i32,
    /// The message for the page, once the item is chosen.
    pub chose: Option<String>,
}

impl MenuChooser {
    pub fn busy(&self) -> bool {
        self.target.is_some()
    }

    /// Aim at the current offer at `place`, checked again before every press.
    pub fn choose(&mut self, ram: &[u8], factory: Factory, place: i32, name: String, page: bool) {
        let target = Target { factory, place, code: ram.u8(MENU_ITEMS + place), name, page };
        *self = MenuChooser { target: Some(target), expected: highlight(ram), ..MenuChooser::default() };
    }

    pub fn cancel(&mut self) {
        self.target = None;
    }

    /// Once a frame while busy: the buttons to press, or why it was given up. After A it is no longer busy.
    pub fn frame(&mut self, now: &Moment, held: u32) -> Step {
        let Some(t) = &self.target else { return Ok(0) };
        let ram = now.m.ram;
        let at = highlight(ram);
        // The game can ignore a press or take one step. Any other move belongs to a different choice.
        let moved = self.last != Some(at) && at != self.expected;
        // Counted every frame, the waits included, so a menu that does not move gives up after STUCK_FRAMES.
        self.still = if self.last == Some(at) { self.still + 1 } else { 0 };
        self.last = Some(at);
        let stopped = if held != 0 {
            Some("Stopped: you pressed a button.".into())
        } else if live_menu(now) != Some(t.factory) {
            Some("Stopped: the building's menu changed.".into())
        } else if ram.u8(MENU_ITEMS + t.place) != t.code {
            Some(format!("Not in this menu now: {}.", t.name))
        } else if at < 0 || moved || ram.u8(MENU_ITEMS + at) == ITEM_EMPTY {
            Some("Stopped: the selection changed.".into())
        } else {
            (self.still > STUCK_FRAMES).then(|| format!("Could not reach {}: the menu did not move.", t.name))
        };
        if let Some(why) = stopped {
            self.target = None;
            return Err(why);
        }
        if self.wait > 0 {
            self.wait -= 1;
            return Ok(0);
        }
        if at == t.place {
            // Only the final A needs the selected item to match. Earlier steps pass other offers.
            if ram.s16(MENU_SELECTED) != t.code as i8 as i32 {
                self.target = None;
                return Err("Stopped: the selection changed.".into());
            }
            self.chose = t.page.then(|| format!("Chose {}.", t.name));
            self.target = None;
            return Ok(A);
        }
        let (step, next) = step_toward(at, t.place);
        self.expected = next;
        self.wait = GAP_FRAMES;
        Ok(step)
    }
}

/// An item asked for while its building's menu is closed.
struct Opening {
    factory: Factory,
    /// None: only open the menu.
    r#type: Option<i32>,
    name: String,
    tapped: bool,
    waited: i32,
}

/// Carries out what the Build page asks for. An item of the open menu: the pad only (`MenuChooser`). A building's item
/// with its menu closed: first its menu is opened the game's own way, by tap to select (the cursor
/// on the building and A, `tapselect`, which changes the game's memory), and then the item is chosen
/// with the pad once the game's own list holds it.
#[derive(Default)]
pub struct BuildRunner {
    opening: Option<Opening>,
    pub chooser: MenuChooser,
}

impl BuildRunner {
    pub fn busy(&self) -> bool {
        self.opening.is_some() || self.chooser.busy()
    }

    pub fn cancel(&mut self) {
        *self = BuildRunner::default();
    }

    /// The factory's menu and its item of type `type` once it is open. Below 0 only the menu.
    pub fn open(&mut self, factory: Factory, r#type: i32, cat: &Catalogue) {
        let kind = |list: &[BuildableInfo], t: i32| list.get(t as usize).map_or_else(|| format!("Type {t}"), |i| i.name.clone());
        let name = match r#type {
            ..0 => kind(&cat.structures, factory.kind),
            t if factory.kind == YARD => kind(&cat.structures, t),
            t => kind(&cat.units, t),
        };
        self.chooser.cancel();
        self.opening = Some(Opening { factory, r#type: (r#type >= 0).then_some(r#type), name, tapped: false, waited: 0 });
    }

    /// Once a frame, before the presses. Gives a message for the player, if there is one.
    pub fn frame(&mut self, now: &Moment, selector: &mut TapSelector, held: u32) -> Option<String> {
        let o = self.opening.as_mut()?;
        let ram = now.m.ram;
        let menu = live_menu(now);
        // A tap at the pacer can still have its A pending. Once sent, allow the normal fade into the menu.
        let pending = o.tapped && selector.waiting();
        let left = pending && menu.is_none() && (!play_layout(&now.m) || is_dark(now.m.vdp));
        if held != 0 || !o.factory.mine(ram) || menu.is_some_and(|f| f != o.factory) || left {
            if o.tapped {
                selector.cancel_opening();
            }
            self.opening = None;
            let why = if held != 0 { "Stopped: you pressed a button." } else { "Stopped: the building changed." };
            return Some(why.into());
        }
        if menu == Some(o.factory) {
            let o = self.opening.take()?;
            selector.cancel();
            let Some(r#type) = o.r#type else { return Some(format!("{}'s menu is open.", o.name)) };
            let Some(place) = (0..MENU_PLACES).rev().find(|p| ram.u8(MENU_ITEMS + p) == r#type) else {
                return Some(format!("The menu does not offer {} now.", o.name));
            };
            self.chooser.choose(ram, o.factory, place, o.name, true);
            return None;
        }
        let ended = if !o.tapped {
            o.tapped = true;
            // The building's first square, in the console's screen pixels from the camera drawn with.
            let (x, y) = first_square(ram, o.factory.at());
            selector.tap(now, x - ram.u16(CAMERA_X), y - ram.u16(CAMERA_Y)).err().map(String::from)
        } else {
            o.waited += !selector.waiting() as i32;
            (o.waited > OPEN_PATIENCE).then(|| "The building's menu did not open.".into())
        };
        if ended.is_some() {
            self.opening = None;
        }
        ended
    }
}
