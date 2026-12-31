// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show: the play as it stands, and the game's own pictures of the ground and of the units, taken from video
//! memory while the picture stands still.

use crate::ear::{menu, Menu};
use crate::facts::{buying, field_chests, promotions, shop, town_chests, Chest, Promotion, Shop};
use crate::field::{field, fighters, leader, Field};
use crate::ground::{area_key, is_field, Follower, Ground, CHAPTER, FIELD_HEIGHT, FIELD_WIDTH, HEIGHT, NOBODY, SIDE, SQUARE, UNIT, UNITS, WIDTH};
use crate::story::{self, Place};
use crate::tables::{fits, Tables};
use crate::units::{joined, members, Member};
use mdengine::vdp::Vdp;
use mdpages::artmap::brightness;
use mdpages::console::{colour, tile};
use mdpages::explored::{cells_shown, Cells};
use mdpages::fog::Fog;
use mdpages::ui::{Colour, Land, Unseen};
use mdpages::Console;
use shared::{fnv, Bytes};
use std::collections::{BTreeSet, HashMap};
use std::sync::Arc;

/// Long: the Force's coins.
const GOLD: i32 = 0x9c8e;
/// The byte of ApplyLandEffect that the Land effect Tweak changes, and what it becomes.
const LAND_FIX: (i32, i32) = (0x211ad, 0x2f);
/// Frames between two looks at the memory, and between two at the picture.
const EVERY: u64 = 4;
const STILL_EVERY: u64 = 6;
/// The tile words of the field, and the least one of the blocks of a town that a picture shows.
const TILES: i32 = 0x5000;
const BLOCKS: usize = 0x52ea;
/// The sprite of the first unit in the chip's list, and the size of 24 by 24.
const FIRST_SPRITE: i32 = 22;
const UNIT_SIZE: i32 = 10;

#[derive(Clone, Debug, PartialEq)]
pub struct Views {
    pub on: bool,
    pub gold: i32,
    pub members: Vec<Member>,
    pub field: Option<Field>,
    /// The next step in the first chapter.
    pub goal: Option<&'static str>,
    pub place: Option<Place>,
    /// A bit for each member who has joined.
    pub joined: u32,
    pub chests: Vec<Chest>,
    pub promotions: Vec<Promotion>,
    /// While a shop's menu is open.
    pub shop: Option<Shop>,
    pub priest: bool,
}
say::fields!(Views { on, gold, members, field, goal, place, joined, chests, promotions, shop, priest });

impl Views {
    fn read(rom: &[u8], ram: &[u8], tables: &Tables) -> Option<Views> {
        // Past the opening, with the leader's record written.
        if !(1..=8).contains(&ram.u8(CHAPTER)) || joined(ram) & 1 == 0 {
            return None;
        }
        let members = members(ram, tables);
        let fighters = fighters(ram);
        let place = story::place(ram, fighters.as_ref().map(|_| ram.u8(CHAPTER + 3)));
        let fixed = rom.u8(LAND_FIX.0) == LAND_FIX.1;
        let field = fighters.map(|units| field(rom, ram, tables, units, fixed, place.map_or(0, |p| p.battle)));
        let menu = menu();
        Some(Views {
            on: true,
            gold: ram.u32(GOLD) as i32,
            goal: None,
            place,
            joined: joined(ram),
            chests: if field.is_some() { field_chests(rom, ram) } else { Vec::new() },
            promotions: promotions(rom, ram, &members),
            shop: matches!(menu, Menu::Shop | Menu::List | Menu::Buyer).then(|| {
                let mut open = shop(rom, ram, menu == Menu::List);
                if menu == Menu::Buyer {
                    buying(ram, &mut open);
                }
                open
            }),
            priest: menu == Menu::Priest,
            members,
            field,
        })
    }
}

/// A picture of the ground, in tiles of the game.
pub struct Laid {
    pub key: String,
    pub land: Arc<Land>,
}

fn land(vdp: &Vdp, columns: i32, words: impl Iterator<Item = u16>) -> Option<Arc<Land>> {
    let mut known: HashMap<u16, u16> = HashMap::new();
    let mut tiles: Vec<Colour> = Vec::new();
    let back = vdp.reg[7] & 63;
    let mut grid = Vec::new();
    for word in words {
        let next = known.len() as u16;
        grid.push(*known.entry(word).or_insert_with(|| {
            let line = (word >> 9 & 0x30) as u8;
            tiles.extend(tile(&vdp.vram[..], word).map(|dot| match if dot == 0 { back } else { line + dot } {
                0 => [0, 0, 0, 255],
                n => colour(vdp.cram[usize::from(n)]),
            }));
            next
        }));
    }
    Land::new(columns as usize, grid, tiles).map(Arc::new)
}

pub const UNIT_DOTS: usize = SQUARE as usize;
/// A unit's picture, clear around the figure.
pub type Figure = [Colour; UNIT_DOTS * UNIT_DOTS];

/// The units as they stand on the field: from the chip's own list of sprites.
fn figure(ram: &[u8], vdp: &Vdp, slot: i32) -> Option<Figure> {
    let vram = &vdp.vram[..];
    let at = ((vdp.reg[5] as i32 & 127) << 9) + (FIRST_SPRITE + slot) * 8;
    if ram.u8(UNITS + slot * UNIT) == NOBODY || vram.u8(at + 2) != UNIT_SIZE {
        return None;
    }
    let word = vram.u16(at + 4) as u16;
    let cells: [[u8; 64]; 9] = std::array::from_fn(|n| tile(vram, word & 0xf800 | (word + n as u16) & 0x7ff));
    let line = usize::from(word >> 13 & 3) * 16;
    Some(std::array::from_fn(|i| {
        let (x, y) = (i % UNIT_DOTS, i / UNIT_DOTS);
        let column = if word & 0x800 != 0 { 2 - x / 8 } else { x / 8 };
        match cells[column * 3 + y / 8][y % 8 * 8 + x % 8] {
            0 => [0; 4],
            dot => colour(vdp.cram[line + usize::from(dot)]),
        }
    }))
}

#[derive(Default)]
pub struct Reader {
    /// None before the first frame, and for a cartridge whose tables lie elsewhere.
    pub tables: Option<Tables>,
    pub views: Option<Views>,
    pub fog: Fog,
    follower: Follower,
    /// The place walked through, and what of it was seen.
    pub town: Option<Laid>,
    pub unseen: Option<Arc<Unseen>>,
    /// All of a battle's field, of which nothing is hidden.
    battlefield: Option<Cells>,
    /// The leader's square on it.
    pub leader: (i32, i32),
    area: i32,
    /// How many of its cells were seen when `unseen` was made.
    seen: usize,
    /// The battle's ground, and the units' pictures with a number that is new for each set.
    pub ground: Option<Laid>,
    pub figures: Vec<Option<Figure>>,
    pub set: u32,
    drawn: BTreeSet<(i32, i32)>,
    light: u32,
    town_still: u32,
    field_light: u32,
    field_still: u32,
}

impl Reader {
    fn leave_town(&mut self) {
        (self.town, self.unseen, self.seen) = (None, None, 0);
        self.town_still = 0;
        if let Some(v) = self.views.as_mut().filter(|v| v.field.is_none()) {
            v.goal = None;
            v.chests.clear();
        }
    }

    /// Another moment was loaded.
    pub fn reset(&mut self) {
        self.leave_town();
        self.ground = None;
        self.field_still = 0;
        self.figures.clear();
        self.drawn.clear();
    }

    /// What was seen of the place on the screen.
    pub fn seen(&self) -> Option<&Cells> {
        self.battlefield.as_ref().or_else(|| self.fog.explored().map(self.area))
    }

    /// Called after every frame. True when something the pages show may have changed.
    pub fn after_frame(&mut self, c: &Console) -> bool {
        if self.tables.is_none() {
            if !fits(c.rom) {
                return false;
            }
            self.tables = Some(Tables::read(c.rom));
        }
        self.fog.frame(c.frame, None);
        let shown = self.follower.step(c.rom, c.ram, c.vdp);
        let mut changed = self.walk(c, shown.as_ref());
        changed |= self.fight(c, shown.is_some());
        if c.frame % EVERY == EVERY - 1 {
            let mut views = self.tables.as_ref().and_then(|t| Views::read(c.rom, c.ram, t));
            // A menu can cover the ground while other pages still change. Carry the last map's guide
            // across the comparison without copying it or marking it changed on every refresh.
            let guide = self.views.as_mut().filter(|v| v.field.is_none()).map(|v| (v.goal.take(), std::mem::take(&mut v.chests)));
            changed |= views != self.views;
            if let Some((v, held)) = views.as_mut().filter(|v| v.field.is_none()).zip(guide) {
                (v.goal, v.chests) = held;
            }
            self.views = views;
        }
        changed
    }

    /// Notes what the console's own picture shows of a place without a fight, and keeps that place's picture.
    fn walk(&mut self, c: &Console, shown: Option<&Ground>) -> bool {
        let ram = c.ram;
        let area = area_key(ram);
        let mut changed = false;
        if area != self.area {
            self.area = area;
            self.leave_town();
            changed = true;
        }
        let fighting = || (0..32).any(|n| (0x80..NOBODY).contains(&ram.u8(UNITS + n * UNIT)));
        let battle = shown.filter(|g| g.field && fighting());
        self.battlefield = battle.map(|g| (g.columns as usize, g.rows as usize)).map(|(width, height)| match self.battlefield.take() {
            Some(cells) if (cells.width, cells.height) == (width, height) => cells,
            _ => Cells { width, height, seen: vec![true; width * height] },
        });
        let Some(g) = shown.filter(|_| battle.is_none()) else {
            self.town_still = 0;
            return changed;
        };
        self.fog.seen(area, g.columns as usize, g.rows as usize, cells_shown(g.corner(c.vdp), [WIDTH, HEIGHT]));
        let light = brightness(&c.vdp.cram);
        self.town_still = if light == self.light { self.town_still + 1 } else { 0 };
        self.light = light;
        // A fade changes the colours while the ground already fits.
        if self.town_still < 5 || c.frame % STILL_EVERY != 0 {
            return changed;
        }
        let Some(cells) = self.fog.explored().map(area) else { return changed };
        let seen = cells.seen.iter().filter(|s| **s).count();
        if seen != self.seen {
            self.seen = seen;
            self.unseen = unseen(cells);
            changed = true;
        }
        let words = (g.columns / SIDE * (g.rows / SIDE) * 2) as usize;
        let layout = if g.field { &ram[TILES as usize..][..words * 9] } else { &ram[BLOCKS..][..words] };
        let key = format!("{area} {} {:08x}", ram.u16(0xf8d2), fnv(layout.iter().copied()));
        if self.town.as_ref().is_none_or(|t| t.key != key) {
            let cells = (0..g.rows).flat_map(|y| (0..g.columns).map(move |x| (x, y)));
            self.town = land(c.vdp, g.columns, cells.map(|(x, y)| g.tile(c.rom, ram, x, y) as u16)).map(|land| Laid { key, land });
            changed = true;
        }
        // The position and directions may already belong to the next room while the old one fades.
        let here = leader(ram);
        changed |= here != self.leader;
        self.leader = here;
        if let Some(v) = self.views.as_mut().filter(|v| v.field.is_none()) {
            let goal = story::next_step(ram);
            let chests = if g.field { field_chests(c.rom, ram) } else { town_chests(c.rom, ram) };
            changed |= goal != v.goal || chests != v.chests;
            (v.goal, v.chests) = (goal, chests);
        }
        changed
    }

    /// Takes the ground of a battle, again when it changes, and the units' pictures, again when somebody joins.
    fn fight(&mut self, c: &Console, shown: bool) -> bool {
        let ram = c.ram;
        if c.frame % STILL_EVERY != 0 {
            return false;
        }
        let (w, h) = (ram.u16(FIELD_WIDTH), ram.u16(FIELD_HEIGHT));
        let on = ram.u8(CHAPTER) > 0 && ram.u8(CHAPTER + 3) < 0x80 && is_field(ram) && w > 0 && h > 0 && w * h <= 1024;
        let units: BTreeSet<(i32, i32)> = (0..32).map(|n| (n, ram.u8(UNITS + n * UNIT))).filter(|u| on && u.1 != NOBODY).collect();
        if !units.iter().any(|u| u.1 >= 0x80) {
            self.field_still = 0;
            self.drawn.clear();
            self.figures.clear();
            return self.ground.take().is_some();
        }
        // The chosen squares flash in palette line 1; a fade moves the other lines too.
        let cram = &c.vdp.cram;
        let light = brightness(&cram[..16]) + brightness(&cram[32..]);
        self.field_still = if shown && light > 0 && light == self.field_light { self.field_still + 1 } else { 0 };
        self.field_light = light;
        if self.field_still < 4 {
            return false;
        }
        let mut changed = false;
        // The ground is all in palette line 0. A way or an aim is painted in line 1 ($AB9C), and some of them blank every other
        // square: such a field is not the ground.
        let words = || (0..w * h * 9).map(|i| ram.u16(TILES + 2 * i) as u16);
        let painted = words().any(|word| word & 0x6000 != 0) && words().any(|word| word == 0);
        let sum = fnv(words().flat_map(|word| (word & 0x9fff).to_be_bytes()));
        let key = format!("{} {} {sum:08x}", area_key(ram), ram.u8(CHAPTER + 3));
        if !painted && self.ground.as_ref().is_none_or(|g| g.key != key) {
            self.ground = land(c.vdp, w * SIDE, words().map(|word| word & 0x9fff)).map(|land| Laid { key, land });
            changed = true;
        }
        if !units.is_subset(&self.drawn) {
            self.drawn.extend(units);
            self.figures = (0..32).map(|slot| figure(ram, c.vdp, slot)).collect();
            self.set += 1;
            changed = true;
        }
        changed
    }
}

fn unseen(cells: &Cells) -> Option<Arc<Unseen>> {
    Unseen::new(cells.width, cells.seen.iter().copied()).map(Arc::new)
}
