// SPDX-License-Identifier: GPL-3.0-only
//! The level being played, from work RAM. The game's own map holds blocks of 16 x 8 pixels, with every door, trap and
//! hole as it is now; the console shows 320 x 160 of it.

use shared::{hash_bytes, Bytes, View};
use std::rc::Rc;

pub const VIEW_W: i32 = 320;
pub const VIEW_H: i32 = 160;
/// The line of the console's picture the level starts on.
pub const FIELD_Y: i32 = 8;
/// The furthest the cursor goes; up to `FIELD_HAND_MAX_Y` it is on the level, below on the bar.
pub const HAND_MAX_X: i32 = 0x130;
pub const FIELD_HAND_MAX_Y: i32 = 0x97;
/// The cursor's finger is this far right and down of it.
pub const TIP: i32 = 8;
pub const BLOCK_W: i32 = 16;
pub const BLOCK_H: i32 = 8;
/// A block's picture: two halves of 8 x 8 pixels, four bits a pixel.
pub const BLOCK_BYTES: usize = 64;

/// The pad as the game keeps it: the word it reads each frame.
pub const PAD_READ: i32 = 0x0036;
const HAND_X: i32 = 0x003a;
const HAND_Y: i32 = 0x003c;
/// Frames each way of the cursor was held without a pause, and which way it went last.
pub const HELD_X: i32 = 0x003e;
pub const HELD_Y: i32 = 0x0040;
pub const WAY_X: i32 = 0x0042;
pub const WAY_Y: i32 = 0x0044;
/// Presses the game has not acted on yet, a byte a button, in the order A B C Start X Y Z.
pub const PRESSED: i32 = 0x0048;
const PLAYING: i32 = 0x0051;
const LEMMINGS: i32 = 0x1858;
const LEMMING_BYTES: i32 = 30;
/// More than this many and the records would run into other things: not a level.
const MOST: i32 = 64;
/// The pictures of blocks that were dug or built on; the others are in the cartridge.
const CHANGED_BLOCKS: usize = 0x9900;
const AIM_READY: i32 = 0x2874;
const AIMING: i32 = 0x2875;
const BOMBED: i32 = 0x287a;
const SKILL: i32 = 0x2884;
const OUT: i32 = 0x288c;
const FAN: i32 = 0x28a6;
const SHOTS: i32 = 0x28bc;
const ROPE_POINTS: i32 = 0x2a4e;
const ROPE: i32 = 0x2b50;
const SIX_BUTTONS: i32 = 0x29c2;
const B_LATELY: i32 = 0x29c6;
/// The lemmings under the cursor, up to five addresses.
const UNDER: i32 = 0x29d8;
const PAUSED: i32 = 0x315f;
const BLOCK_PICTURES: i32 = 0x3160;
const LEFTMOST: i32 = 0x316a;
const TOPMOST: i32 = 0x316c;
const RIGHTMOST: i32 = 0x316e;
const BOTTOMMOST: i32 = 0x3170;
const FAST: i32 = 0x3cbb;
const VIEW_X: i32 = 0x3cda;
const VIEW_Y: i32 = 0x3cdc;
const COLOURS: i32 = 0x3cea;
const SAVED: i32 = 0x3dbc;
const MAP: i32 = 0x3fca;
const MAP_WIDTH: i32 = 0x3fd2;
const MAP_HEIGHT: i32 = 0x3fd4;
const MAP_ROW_BYTES: i32 = 0x3fd6;
const CAME_OUT: i32 = 0x3fe0;
const TRIBE: i32 = 0x3fe2;
const MINUTES: i32 = 0x3fe4;
const SECONDS: i32 = 0x3fe6;
const ENTRANCE_COUNT: i32 = 0x4004;
const ENTRANCES: i32 = 0x4010;
const SKILLS: i32 = 0x42b6;
const COUNTS: i32 = 0x42c6;
/// Where every level's map begins, and how many blocks there is room for.
const MAP_START: i32 = 0x42f0;
const MAP_ROOM: i32 = 3091;
/// The cartridge's table of which lemming takes which skill: 8 bytes for each thing a lemming can be doing.
const TAKES: i32 = 0xc382;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Place {
    pub x: i32,
    pub y: i32,
}
say::fields!(Place { x, y });

#[derive(Clone, Debug, PartialEq)]
pub enum Shot {
    Spear(Place),
    Stone,
    Shell,
    Arrow(Place),
    Rope(Vec<Place>),
}

/// Both the movement and drawing loops must refer to this table relative to a5.
pub fn shot_tables(rom: &[u8]) -> bool {
    0x8000 + rom.s16(0xd302) == SHOTS && 0x8000 + rom.s16(0xafb2) == SHOTS
}

pub fn rope_tables(rom: &[u8]) -> bool {
    0x8000 + rom.s16(0xaf9e) == ROPE_POINTS && 0x8000 + rom.s16(0xafa2) == ROPE
}

/// The roper can lose the line while the hook is still moving. Use the game's live
/// points only while the line belongs to this slot, as in the drawing loop at $E2A0.
fn rope(rom: &[u8], ram: &[u8], slot: i32) -> Vec<Place> {
    if !rope_tables(rom) {
        return Vec::new();
    }
    let last = ram.u16(ROPE + 0x146);
    let owner = ram.u32(ROPE + 0x14a) & 0xff_ffff;
    if ram.u16(ROPE + 0x144) != 1 || owner != 0xff_0000 + slot as u32 || !(1..64).contains(&last) {
        return Vec::new();
    }
    (0..=last).map(|i| Place { x: ram.s16(ROPE_POINTS + i * 4), y: ram.s16(ROPE_POINTS + i * 4 + 2) }).collect()
}

/// The first two words are the current level position. For shafts, keep the
/// direction of travel at +8/+10, which changes as the shot falls.
fn shots(rom: &[u8], ram: &[u8]) -> Vec<(Place, Shot)> {
    if !shot_tables(rom) {
        return Vec::new();
    }
    let mut flying = Vec::new();
    for i in 0..6 {
        let a = SHOTS + i * 32;
        let motion = || Place { x: ram.s16(a + 8), y: ram.s16(a + 10) };
        // $D308 skips empty slots and weapons still in hand. Aimed shots
        // start in state 2 or 3 and can fall in state 4 like the other shots.
        let shot = match (ram.u16(a + 0x1e), ram.u16(a + 0x1a)) {
            (0, 4) => Shot::Spear(motion()),
            (1, 4) => Shot::Stone,
            (2, 4) => Shot::Shell,
            (3, 2..=4) => Shot::Arrow(motion()),
            (4, 2..=4) => Shot::Rope(rope(rom, ram, a)),
            _ => continue,
        };
        flying.push((Place { x: ram.s16(a), y: ram.s16(a + 2) }, shot));
    }
    flying
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Lemming {
    /// Its place in the game's list, from 0.
    pub at: i32,
    /// Its feet, in level pixels.
    pub x: i32,
    pub y: i32,
    /// What it is doing, the game's own number.
    pub doing: i32,
}

/// The map's size in blocks; None for a map that cannot be a level's.
fn shape(ram: &[u8]) -> Option<(i32, i32)> {
    let (columns, rows) = (ram.u16(MAP_WIDTH), ram.u16(MAP_HEIGHT));
    if ram.u16(MAP + 2) != MAP_START || ram.u16(MAP_ROW_BYTES) != columns * 4 {
        return None;
    }
    (columns * BLOCK_W >= VIEW_W && rows * BLOCK_H >= VIEW_H && columns * rows <= MAP_ROOM).then_some((columns, rows))
}

pub fn in_level(ram: &[u8]) -> bool {
    ram.u8(PLAYING) != 0 && ram.u16(CAME_OUT) <= MOST && shape(ram).is_some()
}
pub fn paused(ram: &[u8]) -> bool {
    ram.u8(PAUSED) != 0
}
pub fn fast(ram: &[u8]) -> bool {
    ram.u8(FAST) != 0
}
pub fn fan(ram: &[u8]) -> bool {
    ram.u8(FAN) != 0
}
pub fn bombed(ram: &[u8]) -> bool {
    ram.u8(BOMBED) != 0
}
/// A lemming is getting ready to shoot, or waits for a place to shoot at: no skill is given meanwhile.
pub fn aiming(ram: &[u8]) -> bool {
    ram.u8(AIMING) != 0
}
pub fn aim_ready(ram: &[u8]) -> bool {
    ram.u8(AIM_READY) != 0
}
pub fn six_buttons(ram: &[u8]) -> bool {
    ram.u16(SIX_BUTTONS) != 0
}
/// The first B of the two that mean "fast forward" to the game is still remembered.
pub fn b_lately(ram: &[u8]) -> bool {
    ram.u16(B_LATELY) != 0
}
/// The hand steps through the eight skill slots.
pub fn chosen(ram: &[u8]) -> i32 {
    ram.u16(SKILL) & 7
}
pub fn kind_of(ram: &[u8], place: i32) -> i32 {
    ram.u16(SKILLS + place * 2)
}
pub fn count_of(ram: &[u8], place: i32) -> i32 {
    ram.u16(COUNTS + place * 2)
}
pub fn view_at(ram: &[u8]) -> Place {
    Place { x: ram.u16(VIEW_X), y: ram.u16(VIEW_Y) }
}
/// The furthest the view goes: left, top, right, bottom. It begins 16 pixels in, where the level's own picture does.
pub fn view_limits(ram: &[u8]) -> [i32; 4] {
    [ram.u16(LEFTMOST).max(16), ram.u16(TOPMOST).max(16), ram.u16(RIGHTMOST), ram.u16(BOTTOMMOST)]
}
pub fn hand_at(ram: &[u8]) -> Place {
    Place { x: ram.u16(HAND_X), y: ram.u16(HAND_Y) }
}

/// None for a place in the list that is empty, or a lemming home or dead.
pub fn lemming(ram: &[u8], at: i32) -> Option<Lemming> {
    if at < 0 || at >= ram.u16(CAME_OUT).min(MOST) {
        return None;
    }
    let a = LEMMINGS + at * LEMMING_BYTES;
    (ram.u8(a + 14) & 1 == 0).then(|| Lemming { at, x: ram.s16(a + 8), y: ram.s16(a + 10), doing: ram.u16(a + 6) })
}
pub fn lemmings(ram: &[u8]) -> impl Iterator<Item = Lemming> + '_ {
    (0..ram.u16(CAME_OUT).min(MOST)).filter_map(|i| lemming(ram, i))
}
/// Whether the game has any lemming under the cursor.
pub fn under_hand(ram: &[u8]) -> bool {
    (0..5).any(|i| ram.u16(UNDER + i * 4 + 2) != 0)
}
/// Whether the game lets a lemming take a kind of skill while it does what it is doing.
pub fn can_take(rom: &[u8], doing: i32, kind: i32) -> bool {
    let bits = rom.u32(TAKES + doing * 8 + if kind < 32 { 4 } else { 0 });
    kind > 0 && bits >> (kind & 31) & 1 != 0
}

fn block(ram: &[u8], columns: i32, column: i32, row: i32) -> u32 {
    ram.u32(MAP_START + (row * columns + column) * 4)
}

/// Every block that takes a lemming home: the kind of its square is in bits 11, 12 and 22 to 27.
fn exits(ram: &[u8]) -> Vec<Place> {
    let mut all: Vec<Place> = Vec::new();
    let Some((columns, rows)) = shape(ram) else { return all };
    for row in 0..rows {
        for column in 0..columns {
            let block = block(ram, columns, column, row);
            if block & 0x0fc0_1800 != 0x1000 {
                continue;
            }
            let at = Place { x: column * BLOCK_W + (block >> 13 & 15) as i32, y: row * BLOCK_H + (block >> 17 & 7) as i32 };
            if !all.iter().any(|one| (one.x - at.x).abs() <= 32 && (one.y - at.y).abs() <= 16) {
                all.push(at);
            }
        }
    }
    all
}

/// What the page shows of the level.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct LevelView {
    pub out: i32,
    pub to_come: i32,
    pub saved: i32,
    pub minutes: i32,
    pub seconds: i32,
    /// Raw bar position. Positions 8 to 11 are controls and have no skill to highlight.
    pub skill: i32,
    /// The eight places of the bar: the kind (0: empty) and how many are left.
    pub kinds: Vec<i32>,
    pub counts: Vec<i32>,
    pub paused: bool,
    pub fast: bool,
    pub fan: bool,
    pub aim: bool,
    /// The level's place at the left and top of the game's picture.
    pub view: Place,
    /// Two numbers a lemming: x and y of its feet.
    pub lemmings: Vec<i32>,
    /// Native map overlay, independent of the terrain.
    pub shots: Vec<(Place, Shot)>,
    pub ins: Vec<Place>,
    pub outs: Vec<Place>,
}
say::fields!(LevelView { out, to_come, saved, minutes, seconds, skill, kinds, counts, paused, fast, fan, aim, view, lemmings, ins, outs });

/// The level as the game would draw it: the part the view can show, its blocks and their pictures.
#[derive(Debug, PartialEq)]
pub struct Ground {
    /// The level's place at the left and top of the part.
    pub x: i32,
    pub y: i32,
    pub columns: i32,
    pub rows: i32,
    /// The level's sixteen colours, 0xRRGGBB.
    pub colours: Vec<u32>,
    /// For each block the place of its picture in `names`.
    pub blocks: Vec<u16>,
    /// The pictures one after another, `BLOCK_BYTES` each, and the name each is drawn under.
    pub pictures: Vec<u8>,
    pub names: Vec<String>,
}

impl say::Say for Ground {
    fn say(&self, at: &str, out: &mut String) {
        for (name, value) in [("x", self.x), ("y", self.y), ("columns", self.columns), ("rows", self.rows)] {
            value.say(&format!("{at}.{name}"), out);
        }
        self.colours.say(&format!("{at}.colours"), out);
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Seen {
    /// None outside a level.
    pub level: Option<LevelView>,
    pub ground: Option<Rc<Ground>>,
}
say::fields!(Seen { level, ground });

fn level_view(rom: &[u8], ram: &[u8]) -> Option<LevelView> {
    if !in_level(ram) {
        return None;
    }
    Some(LevelView {
        out: ram.u16(OUT),
        to_come: (ram.u16(TRIBE) - ram.u16(CAME_OUT)).max(0),
        saved: ram.u16(SAVED),
        minutes: ram.u16(MINUTES),
        seconds: ram.u16(SECONDS),
        skill: ram.u16(SKILL),
        kinds: (0..8).map(|i| kind_of(ram, i)).collect(),
        counts: (0..8).map(|i| count_of(ram, i)).collect(),
        paused: paused(ram),
        fast: fast(ram),
        fan: fan(ram),
        aim: aiming(ram),
        view: view_at(ram),
        lemmings: lemmings(ram).flat_map(|l| [l.x, l.y]).collect(),
        shots: shots(rom, ram),
        ins: (0..ram.u16(ENTRANCE_COUNT).min(4))
            .map(|i| Place { x: ram.s16(ENTRANCES + i * 8), y: ram.s16(ENTRANCES + i * 8 + 2) })
            .collect(),
        outs: exits(ram),
    })
}

fn ground(rom: &[u8], ram: &[u8]) -> Option<Ground> {
    let (map_columns, map_rows) = shape(ram)?;
    let [left, top, right, bottom] = view_limits(ram);
    let (column, row) = (left >> 4, top >> 3);
    let columns = map_columns.min((right + VIEW_W + BLOCK_W - 1) / BLOCK_W) - column;
    let rows = map_rows.min((bottom + VIEW_H + BLOCK_H - 1) / BLOCK_H) - row;
    let colours = (0..16)
        .map(|i| {
            let c = ram.u16(COLOURS + i * 2) as u32;
            let part = |shift: u32| (c >> shift & 7) * 0x24;
            part(1) << 16 | part(5) << 8 | part(9)
        })
        .collect();
    let mut order: Vec<i32> = Vec::new();
    let mut blocks = Vec::new();
    for r in 0..rows {
        for c in 0..columns {
            // Bit 10: the picture is in work RAM.
            let picture = (block(ram, map_columns, column + c, row + r) & 0x7ff) as i32;
            let n = order.iter().position(|&p| p == picture).unwrap_or_else(|| {
                order.push(picture);
                order.len() - 1
            });
            blocks.push(n as u16);
        }
    }
    let base = ram.u32(BLOCK_PICTURES);
    let mut pictures = Vec::with_capacity(order.len() * BLOCK_BYTES);
    for &picture in &order {
        let at = (picture & 0x3ff) as usize * BLOCK_BYTES;
        let (from, at) = match picture & 0x400 != 0 {
            true => (ram, CHANGED_BLOCKS + at),
            false if base >= 0xff_0000 => (ram, (base & 0xffff) as usize + at),
            false => (rom, base as usize + at),
        };
        let bytes = from.get(at..at + BLOCK_BYTES);
        pictures.extend_from_slice(bytes.unwrap_or(&[0; BLOCK_BYTES]));
    }
    let tint = hash_bytes((0..32).map(|i| ram[COLOURS as usize + i]));
    let names = pictures.chunks_exact(BLOCK_BYTES).map(|b| format!("{tint}{}", hash_bytes(b.iter().copied()))).collect();
    Some(Ground { x: column * BLOCK_W, y: row * BLOCK_H, columns, rows, colours, blocks, pictures, names })
}

#[derive(Default)]
pub struct Reader {
    /// Kept while unchanged, so that pages can tell by the pointer.
    ground: Option<Rc<Ground>>,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let Some((level, now)) = level_view(rom, ram).zip(ground(rom, ram)) else { return Seen::default() };
        if self.ground.as_deref() != Some(&now) {
            self.ground = Some(Rc::new(now));
        }
        Seen { level: Some(level), ground: self.ground.clone() }
    }
}
