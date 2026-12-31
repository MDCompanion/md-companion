// SPDX-License-Identifier: GPL-3.0-only
//! What Cannon Fodder keeps of the phase being played, in work RAM: the pointer, the view, the squad, every man, vehicle
//! and door, the aims and the ground.
//!
//! Places are the game's own map pixels, 16 to a square. The console's picture shows them from its 32nd pixel on; the
//! first 48 are the game's own bar.

use crate::ground::{land_colours, square_picture};
use shared::{Bytes, View};
use std::rc::Rc;
use std::sync::atomic::{AtomicU8, Ordering};

/// The number of the screen the game runs, times 16.
const SCREEN: i32 = 0x1b74;
const NEXT_SCREEN: i32 = 0x1b72;
pub const IN_PHASE: i32 = 1;
pub const HILL: i32 = 5;
pub const LOAD: i32 = 13;
/// Set while the directions move the pointer: in play, and not in the bar opened with Start.
const POINTER_LIVE: i32 = 0x1c88;
/// The routine run each frame: `BAR_ROUTINE`, with the pointer not live, is the bar opened with Start.
const EACH_FRAME: i32 = 0x1b76;
const BAR_ROUTINE: i32 = 0x3b84;
/// Frames the pointer still glides to the next thing on the bar.
const GLIDE: i32 = 0x1c70;
/// A Sega Mouse was found at power-on: the pad is not read then.
const MOUSE: i32 = 0x1c8c;
/// The buttons as the game keeps them, a byte each that is not 0 while it is down.
pub const HELD_B: i32 = 0x1b86;
pub const HELD_C: i32 = 0x1b88;
pub const HELD_A: i32 = 0x1b8a;
pub const HELD_START: i32 = 0x1b8c;

const POINTER_X: i32 = 0x2da2;
const POINTER_Y: i32 = 0x2da4;
const WENT_X: i32 = 0x2da6;
const WENT_Y: i32 = 0x2da8;
const SPEED_X: i32 = 0x2daa;
const SPEED_Y: i32 = 0x2dac;
const HELD_FOR: i32 = 0x1c8d;
/// The pointer's tip is this far right of the place the game keeps, in the console's picture.
pub const TIP: i32 = 16;
pub const POINTER_LEFT: i32 = 0x21;
pub const POINTER_RIGHT: i32 = 0x12c;
pub const POINTER_TOP: i32 = 4;
pub const POINTER_BOTTOM: i32 = 0xdf;

const VIEW_X: i32 = 0x285a;
const VIEW_Y: i32 = 0x285e;
/// The console's picture: where the map's left edge would be with the view at 0, and where the bar ends.
pub const FIELD_X: i32 = 32;
pub const BAR_W: i32 = 48;
pub const SCREEN_W: i32 = 320;
pub const SCREEN_H: i32 = 224;

/// A press of A the game has not acted on (-1), or has (1) while the button stays down.
const PRESS_A: i32 = 0x2826;
const FIRING: i32 = 0x2824;
/// A grenade or a rocket was asked for and has not left yet.
const THROW_ASKED: i32 = 0x282a;
const SQUAD: i32 = 0x2906;
const LEADER: i32 = 0x2904;
/// The vehicle the squad works, as an address; 0 on foot.
const VEHICLE: i32 = 0x2e9e;
const MEN_IN_SQUAD: i32 = 0x2990;
/// Per squad: 3 for rockets, 1 for grenades; how many it has of each.
const WEAPON: i32 = 0x29f4;
const GRENADES: i32 = 0x3910;
const ROCKETS: i32 = 0x3916;
/// Per squad: game steps in which another order is added to the last one instead of taking its place.
const ORDER_FRESH: i32 = 0x37a2;
const ENDED: i32 = 0x3082;
/// The aims, a word each, set or not: in the order the briefing's lines have in the cartridge.
const AIMS: i32 = 0x2ff8;
const HOSTAGES_LEFT: i32 = 0x3924;
const LEADER_CAUGHT: i32 = 0x300c;
const PHASE: i32 = 0x1d66;

const THINGS: i32 = 0x41f4;
const THING_BYTES: i32 = 0x76;
/// The last two of the game's 45 are its own marks over the squad.
const THING_COUNT: i32 = 43;
const NOWHERE: i32 = -0x8000;
/// Places in a thing's record.
const TYPE: i32 = 0x18;
const STATE: i32 = 0x38;
const UP: i32 = 0x1e;
const DOOR_SHUT: i32 = 5;
const GONE: i32 = 7;
const FALLEN: i32 = 0x32;

const MAP: i32 = 0x9628;
const CELLS: i32 = 0x962e;
pub const SQUARE: i32 = 16;

pub fn screen(ram: &[u8]) -> i32 {
    (ram.u16(SCREEN) >> 4) & 15
}
pub fn in_phase(ram: &[u8]) -> bool {
    screen(ram) == IN_PHASE
}
/// Opening the squad bar pauses the pointer but keeps the same phase.
pub fn current_phase(ram: &[u8]) -> Option<i32> {
    (in_phase(ram) && ram.s16(NEXT_SCREEN) < 0 && ram.u16(ENDED) == 0).then(|| ram.u16(PHASE) + 1)
}
pub fn mouse(ram: &[u8]) -> bool {
    ram.u8(MOUSE) != 0
}
/// In a phase, with the bar shut and the pointer the player's.
pub fn in_play(ram: &[u8]) -> bool {
    ram.u8(POINTER_LIVE) != 0 && current_phase(ram).is_some() && !mouse(ram)
}
/// In a phase, with the bar opened by Start.
pub fn bar_open(ram: &[u8]) -> bool {
    in_phase(ram) && ram.u8(POINTER_LIVE) == 0 && ram.u32(EACH_FRAME) == BAR_ROUTINE as u32
}
pub fn gliding(ram: &[u8]) -> bool {
    ram.u16(GLIDE) != 0
}
/// The game has seen this button go down and not up again.
pub fn down(ram: &[u8], held: i32) -> bool {
    ram.u8(held) != 0
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Place {
    pub x: i32,
    pub y: i32,
}
say::fields!(Place { x, y });

pub fn pointer(ram: &[u8]) -> Place {
    Place { x: ram.s16(POINTER_X), y: ram.s16(POINTER_Y) }
}
pub fn view(ram: &[u8]) -> Place {
    Place { x: ram.s16(VIEW_X), y: ram.s16(VIEW_Y) }
}

/// How far the pointer goes in the next frame with these directions held (-1, 0 or 1 each way): 2 pixels, and 2 more
/// every eighth frame a way stays the same, up to 12. One count serves both ways.
pub fn pointer_step(ram: &[u8], x: i32, y: i32) -> Place {
    let mut count = (ram.u8(HELD_FOR) - 1) & 255;
    let mut step = |want: i32, went: i32, speed: i32| {
        if want != went {
            count = 0;
            want
        } else if count & 7 != 0 || (want + speed).abs() > 12 {
            speed
        } else {
            want + speed
        }
    };
    let dx = step(x * 2, ram.s16(WENT_X), ram.s16(SPEED_X));
    let dy = step(y * 2, ram.s16(WENT_Y), ram.s16(SPEED_Y));
    Place { x: dx, y: dy }
}

pub fn press_taken(ram: &[u8]) -> bool {
    ram.s16(PRESS_A) > 0
}
pub fn firing(ram: &[u8]) -> bool {
    ram.u16(FIRING) != 0
}
pub fn throw_asked(ram: &[u8]) -> bool {
    ram.u16(THROW_ASKED) != 0
}

/// The squad under the player's command, 0 to 2; -1 with none left.
pub fn squad(ram: &[u8]) -> i32 {
    ram.s16(SQUAD)
}
/// Another order now would be added to the last one, as the game's way to lay a path.
pub fn order_fresh(ram: &[u8]) -> bool {
    squad(ram) >= 0 && ram.u16(ORDER_FRESH + squad(ram) * 2) != 0
}
pub fn in_vehicle(ram: &[u8]) -> bool {
    ram.u32(VEHICLE) != 0
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Heavy {
    Grenade = 1,
    Rocket = 2,
}

impl Heavy {
    pub fn word(self) -> &'static str {
        match self {
            Heavy::Grenade => "grenade",
            Heavy::Rocket => "rocket",
        }
    }
    pub fn other(self) -> Heavy {
        match self {
            Heavy::Grenade => Heavy::Rocket,
            Heavy::Rocket => Heavy::Grenade,
        }
    }
    pub fn of(number: u8) -> Option<Heavy> {
        [Heavy::Grenade, Heavy::Rocket].into_iter().find(|&h| h as u8 == number)
    }
}

pub fn weapon(ram: &[u8]) -> Heavy {
    if ram.u16(WEAPON + squad(ram).max(0) * 2) == 3 {
        Heavy::Rocket
    } else {
        Heavy::Grenade
    }
}
pub fn count_of(ram: &[u8], what: Heavy) -> i32 {
    let counts = match what {
        Heavy::Grenade => GRENADES,
        Heavy::Rocket => ROCKETS,
    };
    if squad(ram) < 0 {
        0
    } else {
        ram.u16(counts + squad(ram) * 2)
    }
}
/// What B with A throws: the weapon chosen, or the other one when that one is used up.
pub fn heavy(ram: &[u8]) -> Option<Heavy> {
    [weapon(ram), weapon(ram).other()].into_iter().find(|&what| count_of(ram, what) != 0)
}

/// What the player chose to throw with the next tap: one choice for the picture and the page, by `Heavy`'s number.
static ARMED: AtomicU8 = AtomicU8::new(0);

pub fn armed() -> Option<Heavy> {
    Heavy::of(ARMED.load(Ordering::Relaxed))
}
pub fn set_armed(what: Option<Heavy>) {
    ARMED.store(what.map_or(0, |h| h as u8), Ordering::Relaxed);
}

/// What a thing on the map is to the player, by the game's numbers for its things: from public notes on the game,
/// checked against its pictures and its own counts.
fn kind_of(number: i32) -> Option<&'static str> {
    Some(match number {
        0 => "man",
        // 0x24 has a rocket launcher.
        5 | 0x24 => "enemy",
        0x14 | 0x19 | 0x58 | 0x64 | 0x6c..=0x6e => "building",
        0x25 => "grenades",
        0x26 => "rockets",
        // 0x46 throws spears, but to shoot him is to shoot a civilian.
        0x3d | 0x3e | 0x46 => "civilian",
        // 0x6a is the enemy leader who is to be brought in alive: the game counts him with the hostages.
        0x48 | 0x6a => "hostage",
        0x49 => "tent",
        0x31..=0x34 | 0x3f..=0x41 | 0x4e | 0x4f | 0x65..=0x68 => "vehicle",
        0x28 | 0x2a..=0x2c | 0x45 | 0x50..=0x52 | 0x54 | 0x55 | 0x69 | 0x6b => "enemyVehicle",
        0x5d..=0x60 | 0x62 => "bonus",
        _ => return None,
    })
}
/// A vehicle or a gun in a word; every other one of them is a helicopter.
fn vehicle_word(number: i32) -> &'static str {
    match number {
        0x3f | 0x40 | 0x50..=0x52 => "Jeep",
        0x41 | 0x45 => "Tank",
        0x4e | 0x4f | 0x54 | 0x55 | 0x69 => "Gun",
        _ => "Heli",
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Thing {
    /// Its place in the game's list.
    pub at: i32,
    pub number: i32,
    pub kind: &'static str,
    /// The left of its picture and its feet; `up` is how far it is in the air.
    pub x: i32,
    pub y: i32,
    pub up: i32,
}

impl Thing {
    pub fn is_vehicle(&self) -> bool {
        matches!(self.kind, "vehicle" | "enemyVehicle")
    }
}

/// One thing of the game's list; none for an empty place, a thing that is done with, or scenery.
pub fn thing(ram: &[u8], at: i32) -> Option<Thing> {
    if !(0..THING_COUNT).contains(&at) {
        return None;
    }
    let p = THINGS + at * THING_BYTES;
    let x = ram.s16(p);
    if x == NOWHERE || ram.u16(p + 0x24) != 0 {
        return None;
    }
    let (number, state) = (ram.u16(p + TYPE), ram.u16(p + STATE));
    let kind = kind_of(number)?;
    // A building that is destroyed, or a door that never opens again: the game's own count leaves them out.
    if kind == "building" && (state == GONE || (matches!(number, 0x14 | 0x19) && state == DOOR_SHUT)) {
        return None;
    }
    // A man who was hit: the game plays his end in these states and then empties the place.
    if matches!(kind, "man" | "enemy") && state > 0 && state < FALLEN {
        return None;
    }
    Some(Thing { at, number, kind, x, y: ram.s16(p + 4), up: ram.s16(p + UP).max(0) })
}
pub fn things(ram: &[u8]) -> impl Iterator<Item = Thing> + '_ {
    (0..THING_COUNT).filter_map(|at| thing(ram, at))
}
/// The man the squad follows; in a vehicle, its place.
pub fn leader(ram: &[u8]) -> Option<Place> {
    let offset = ram.s16(LEADER);
    if offset < 0 || squad(ram) < 0 || offset % THING_BYTES != 0 || offset / THING_BYTES >= THING_COUNT {
        return None;
    }
    let vehicle = ram.u32(VEHICLE) as i32;
    let p = if vehicle != 0 { vehicle & 0xffff } else { THINGS + offset };
    Some(Place { x: ram.s16(p), y: ram.s16(p + 4) })
}
/// Where the leader was last told to go.
pub fn leader_target(ram: &[u8]) -> Place {
    let p = THINGS + ram.s16(LEADER).max(0);
    Place { x: ram.s16(p + 0x26), y: ram.s16(p + 0x28) }
}

/// The aims of the phase in the order the cartridge has them.
const AIM_NAMES: [&str; 8] = ["enemy", "buildings", "hostages", "civilians", "enemyLeader", "factory", "computer", "civilianHome"];
/// What the game's own check for the end of the phase counts as enemies.
const COUNTED: [i32; 13] = [0x05, 0x24, 0x28, 0x2a, 0x2b, 0x2c, 0x45, 0x50, 0x51, 0x52, 0x54, 0x55, 0x69];

#[derive(Clone, Debug, PartialEq)]
pub struct Mark {
    pub kind: &'static str,
    pub x: i32,
    pub y: i32,
    /// What a vehicle is, in a word.
    pub word: Option<&'static str>,
}
say::fields!(Mark { kind, x, y, word });

#[derive(Clone, Debug, PartialEq)]
pub struct PhaseView {
    /// 1 to 72.
    pub phase: i32,
    pub aims: Vec<&'static str>,
    /// Enemies there now, buildings still to destroy and hostages still to bring home.
    pub enemies: i32,
    pub buildings: i32,
    pub hostages: i32,
    pub caught: bool,
    pub men: i32,
    pub squad: i32,
    pub grenades: i32,
    pub rockets: i32,
    pub weapon: &'static str,
    pub vehicle: bool,
    pub view: Place,
    pub leader: Option<Place>,
    pub marks: Vec<Mark>,
    /// What the next tap throws.
    pub armed: Option<&'static str>,
}
say::fields!(PhaseView { phase, aims, enemies, buildings, hostages, caught, men, squad, grenades, rockets, weapon, vehicle, view, leader, marks, armed });

pub fn phase_view(ram: &[u8]) -> Option<PhaseView> {
    let phase = current_phase(ram)?;
    let (mut enemies, mut buildings) = (0, 0);
    for i in 0..=THING_COUNT {
        let p = THINGS + i * THING_BYTES;
        if ram.s16(p) < 0 {
            continue;
        }
        let (number, state) = (ram.u16(p + TYPE), ram.u16(p + STATE));
        if matches!(number, 0x14 | 0x19) {
            buildings += i32::from(state != DOOR_SHUT && state != GONE);
        } else if kind_of(number) == Some("building") {
            buildings += i32::from(state != GONE);
        } else if COUNTED.contains(&number) {
            enemies += 1;
        }
    }
    let now = squad(ram);
    let marks = things(ram)
        .map(|t| Mark { kind: t.kind, x: t.x, y: t.y - t.up, word: t.is_vehicle().then(|| vehicle_word(t.number)) })
        .collect();
    Some(PhaseView {
        phase,
        aims: (0..).zip(AIM_NAMES).filter(|&(i, _)| ram.u16(AIMS + i * 2) != 0).map(|(_, aim)| aim).collect(),
        enemies,
        buildings,
        hostages: ram.u16(HOSTAGES_LEFT),
        caught: ram.u16(LEADER_CAUGHT) != 0,
        men: if now < 0 { 0 } else { ram.u8(MEN_IN_SQUAD + now) },
        squad: now,
        grenades: count_of(ram, Heavy::Grenade),
        rockets: count_of(ram, Heavy::Rocket),
        weapon: weapon(ram).word(),
        vehicle: in_vehicle(ram),
        view: view(ram),
        leader: leader(ram),
        marks,
        armed: armed().map(Heavy::word),
    })
}

/// The kind of land, the columns and the rows of the map; none when the numbers are no map.
fn map_shape(ram: &[u8]) -> Option<(i32, i32, i32)> {
    let (terrain, columns, rows) = (ram.u16(MAP), ram.u16(MAP + 2), ram.u16(MAP + 4));
    let fits = i64::from(columns) * i64::from(rows) * 2 <= i64::from(0x10000 - CELLS);
    (terrain < 5 && columns >= 17 && rows >= 14 && fits).then_some((terrain, columns, rows))
}

#[derive(Debug, PartialEq)]
pub struct Ground {
    pub terrain: i32,
    pub columns: i32,
    pub rows: i32,
    pub colours: Vec<u32>,
    /// For each square of the map, its place in `pictures`.
    pub squares: Vec<usize>,
    /// Each square picture used, once: the name it is kept under, and its pixels.
    pub pictures: Vec<(String, [u8; 256])>,
    /// Every square's number, by which a change is seen.
    numbers: Vec<i32>,
}

impl say::Say for Ground {
    fn say(&self, at: &str, out: &mut String) {
        say::named(vec![("columns".into(), &self.columns as &dyn say::Say), ("rows".into(), &self.rows)], at, out);
    }
}

fn ground(rom: &[u8], ram: &[u8], was: Option<&Rc<Ground>>) -> Option<Rc<Ground>> {
    let (terrain, columns, rows) = map_shape(ram)?;
    // The number of the square's picture, as the ground is now.
    let numbers: Vec<i32> = (0..columns * rows).map(|i| ram.u16(CELLS + i * 2) & 0x3ff).collect();
    if let Some(was) = was.filter(|g| (g.terrain, g.columns) == (terrain, columns) && g.numbers == numbers) {
        return Some(was.clone());
    }
    let mut used: Vec<i32> = Vec::new();
    let squares = numbers
        .iter()
        .map(|n| {
            used.iter().position(|u| u == n).unwrap_or_else(|| {
                used.push(*n);
                used.len() - 1
            })
        })
        .collect();
    let pictures = used.iter().map(|&n| (format!("cannon-{terrain}-{n}"), square_picture(rom, terrain, n))).collect();
    Some(Rc::new(Ground { terrain, columns, rows, colours: land_colours(rom, terrain), squares, pictures, numbers }))
}

#[derive(Clone, Default)]
pub struct Seen {
    /// None outside a phase.
    pub phase: Option<PhaseView>,
    pub ground: Option<Rc<Ground>>,
}
say::fields!(Seen { phase, ground });

#[derive(Default)]
pub struct Reader {
    ground: Option<Rc<Ground>>,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let Some(phase) = phase_view(ram) else { return Seen::default() };
        let Some(now) = ground(rom, ram, self.ground.as_ref()) else { return Seen::default() };
        self.ground = Some(now.clone());
        Seen { phase: Some(phase), ground: Some(now) }
    }
}
