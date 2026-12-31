// SPDX-License-Identifier: GPL-3.0-only
//! The 140 areas as the cartridge lists them: where each way on leads, which chests stand where, what each is called
//! here, and the shortest way from one to another. It names places of the story.

use crate::cart::ROOM;
use crate::wideview::AREAS;
use shared::Bytes;

pub const AREA_COUNT: i32 = 140;

/// During a room change the number alone does not identify the ground under Adol.
pub fn loaded_area(rom: &[u8], ram: &[u8]) -> Option<i32> {
    let id = ram.u16(ROOM);
    (id < AREA_COUNT && ram.u32(0xe22e) == rom.u32(AREAS + 36 * id)).then_some(id)
}

/// Two bytes an area: where its ways on are listed, 12 bytes each, ended by a byte with bit 7.
const WAYS: i32 = 0x4800;
/// Four bytes an area: the routine that puts its people, foes and chests there.
const THINGS_OF: i32 = 0xdf2a;
/// Four bytes a kind of thing: its routine.
const KIND: i32 = 0xf72a;
/// The routine all chests end in, and one byte a thing Adol may own (bit 7).
const CHEST: i32 = 0xfd46;
const OWNED: i32 = 0xe2b6;
/// The miners' lamp stone: the one thing after the names the comparison knows.
pub const CRYSTAL: i32 = 36;
const CHEST_ROOMS: [i32; 10] = [6, 14, 17, 19, 20, 42, 97, 102, 113, 114];
/// The end of the bridge that opens the travel map, and the first area of each place with the bit of $E2E7 that puts it
/// there.
const TRAVEL_SPOT: (i32, i32) = (456, 96);
const TRAVEL: [(i32, i32); 5] = [(2, 1), (34, 2), (64, 3), (83, 4), (122, 5)];

/// Whether something in the story lets a way through.
type Open = fn(&[u8]) -> bool;

pub fn flag(ram: &[u8], at: i32, bit: i32) -> bool {
    ram.u8(at) & 1 << bit != 0
}

pub fn has(ram: &[u8], thing: i32) -> bool {
    ram.u8(OWNED + thing) & 0x80 != 0
}

#[derive(Clone, Copy)]
pub struct Way {
    pub from: i32,
    pub to: i32,
    /// Where the sign stands, in pixels of the area.
    pub x: i32,
    pub y: i32,
    /// A fall that cannot be climbed back.
    pub fall: bool,
    pub open: Open,
}
say::fields!(Way { from, to, x, y, fall });

impl PartialEq for Way {
    fn eq(&self, other: &Way) -> bool {
        (self.from, self.to, self.x, self.y) == (other.from, other.to, other.x, other.y)
    }
}

impl std::fmt::Debug for Way {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        write!(f, "way {} to {}", self.from, self.to)
    }
}

const ALWAYS: Open = |_| true;

/// Ways the program sends on by a number of its own ($1376), and what each waits for ($47AC).
fn special(number: i32) -> Option<(i32, Open)> {
    Some(match number {
        1 => (25, |r| flag(r, 0xe2ec, 2)),
        2 => (26, |r| has(r, 25)),
        3 => (79, ALWAYS),
        4 => (78, ALWAYS),
        5 => (109, |r| has(r, 31)),
        6 => (105, |r| flag(r, 0xe2f0, 3)),
        _ => return None,
    })
}

/// Ways barred inside an area until something is done there.
fn barred(from: i32, to: i32) -> Open {
    match (from, to) {
        (55, 56) => |r| flag(r, 0xe2ed, 3) || has(r, 27),
        (72, 78) => |r| flag(r, 0xe2ef, 3) || has(r, 29),
        (100, 101) => |r| flag(r, 0xe2f0, 4) || has(r, 30),
        (111, 112) => |r| flag(r, 0xe2e9, 6),
        (112, 113) => |r| has(r, 32),
        _ => ALWAYS,
    }
}

/// Every way on, by the area it leaves.
pub fn ways_of(rom: &[u8]) -> Vec<Vec<Way>> {
    struct Raw {
        from: i32,
        to: i32,
        rect: [i32; 4],
        land: Option<(i32, i32)>,
        fall: bool,
        open: Option<Open>,
    }
    let mut raw = Vec::new();
    for from in 0..AREA_COUNT {
        let mut p = rom.u16(WAYS + 2 * from);
        for _ in 0..12 {
            if rom.u8(p) & 128 != 0 {
                break;
            }
            let number = (rom.u8(p + 5) == 255).then(|| rom.u8(p + 6));
            let (to, open) = match number {
                Some(number) => match special(number) {
                    Some((to, open)) => (Some(to), Some(open)),
                    None => (None, None),
                },
                None => (Some(rom.u8(p + 5)), None),
            };
            if let Some(to) = to {
                let land = number.is_none().then(|| (rom.u8(p + 6) + 8 * rom.u8(p + 8), rom.u8(p + 7) + 8 * rom.u8(p + 9)));
                let rect = [1, 2, 3, 4].map(|k| rom.u8(p + k));
                raw.push(Raw { from, to, rect, land, fall: rom.u8(p) == 4, open });
            }
            p += 12;
        }
    }
    let mut out = vec![Vec::<Way>::new(); AREA_COUNT as usize];
    for w in &raw {
        let [x, y, width, height] = w.rect;
        let here = &out[w.from as usize];
        if here.iter().any(|o| o.to == w.to && (o.x - 8 * x).abs() < 24 && !w.fall) {
            continue;
        }
        // Whoever comes back by the same way lands beside it: that says at which height of the edge it is.
        let mut beside: Vec<_> =
            raw.iter().filter(|b| b.to == w.from && b.from == w.to).filter_map(|b| b.land).collect();
        beside.sort_by_key(|l| (l.0 - 8 * x).abs());
        let beside = beside.into_iter().find(|l| l.1 >= 8 * y && l.1 <= 8 * (y + height) + 8 && (l.0 - 8 * x).abs() < 64);
        let sign_y = if height >= 5 {
            beside.map_or(8 * (y + height).min(y + 14), |l| l.1) - 14
        } else {
            8 * y + 4 * height - if height == 1 && y > 2 && y < 15 { 8 } else { 0 }
        };
        let open = w.open.unwrap_or_else(|| barred(w.from, w.to));
        out[w.from as usize].push(Way { from: w.from, to: w.to, x: 8 * x + 4 * width, y: sign_y, fall: w.fall, open });
    }
    // The bridge's ways by the travel map.
    let travel: [Open; 5] = [
        |r| flag(r, 0xe2e7, 1),
        |r| flag(r, 0xe2e7, 2),
        |r| flag(r, 0xe2e7, 3),
        |r| flag(r, 0xe2e7, 4),
        |r| flag(r, 0xe2e7, 5),
    ];
    for ((to, _), open) in TRAVEL.into_iter().zip(travel) {
        out[0].push(Way { from: 0, to, x: TRAVEL_SPOT.0, y: TRAVEL_SPOT.1, fall: false, open });
    }
    out
}

/// The shortest way over the areas to `goal`, through what is open now: the way to take out of this area and how many
/// ways there are in all. None when there is none or Adol is there.
pub fn route(ways: &[Vec<Way>], ram: &[u8], from: i32, goal: i32) -> Option<(Way, i32)> {
    // Areas that are one place shown with another list of things.
    let start = match from {
        77 => 78,
        80 => 79,
        _ => from,
    };
    if start == goal {
        return None;
    }
    let mut seen = vec![false; AREA_COUNT as usize];
    seen[usize::try_from(start).ok().filter(|&s| s < ways.len())?] = true;
    let mut edge: Vec<(Way, i32, i32)> =
        ways[start as usize].iter().filter(|w| (w.open)(ram)).map(|&w| (w, 1, w.to)).collect();
    while !edge.is_empty() {
        let mut further = Vec::new();
        for (next, steps, here) in edge {
            if here == goal {
                return Some((next, steps));
            }
            let Some(at) = seen.get_mut(here as usize).filter(|at| !**at) else { continue };
            *at = true;
            let on = ways[here as usize].iter().filter(|w| !seen[w.to as usize % seen.len()] && (w.open)(ram));
            further.extend(on.map(|w| (next, steps + 1, w.to)));
        }
        edge = further;
    }
    None
}

/// A chest: the thing inside and where it stands.
pub struct Chest {
    pub area: i32,
    pub thing: i32,
    pub x: i32,
    pub y: i32,
}

/// All chests. Each area's own routine is searched for the lists it may use.
pub fn chests_of(rom: &[u8]) -> Vec<Chest> {
    let long = |at: i32| i64::from(rom.u32(at));
    // A chest's routine: move.b (owned byte),d7 and one or two branches to the one they share.
    let thing_of = |kind: i32| {
        let p = long(KIND + 4 * kind);
        if p + 8 > rom.len() as i64 || rom.u16(p as i32) != 0x1e38 {
            return None;
        }
        let p = p as i32;
        let mut at = p + 4;
        for _ in 0..2 {
            if rom.u8(at) != 0x60 {
                break;
            }
            at += 2 + if rom.u8(at + 1) != 0 { i32::from(rom.u8(at + 1) as i8) } else { rom.s16(at + 2) };
        }
        let thing = rom.u16(p + 2) - OWNED;
        (at == CHEST && (0..=CRYSTAL).contains(&thing)).then_some(thing)
    };
    let mut all: Vec<Chest> = Vec::new();
    for area in CHEST_ROOMS {
        let start = rom.u32(THINGS_OF + 4 * area) as i32;
        let before = all.len();
        for p in (start..start.saturating_add(24)).step_by(2) {
            if rom.u16(p) != 0x43f9 {
                continue; // lea (list).l,a1
            }
            let mut q = (rom.u32(p + 2) as i32).saturating_add(8);
            let count = rom.u16(q);
            q += 2;
            for _ in 0..count.min(16) {
                if let Some(thing) = thing_of(rom.u16(q + 4)) {
                    if !all[before..].iter().any(|c| c.thing == thing) {
                        all.push(Chest { area, thing, x: rom.u16(q + 6), y: rom.u16(q + 8) });
                    }
                }
                q += if rom.u8(q + 2) & 128 != 0 { 18 } else { 30 };
            }
            if all.len() > before {
                break;
            }
        }
    }
    all
}

/// Names as the two copies have them: the US cartridge's, or the fan retranslation's.
pub struct Names {
    pub town: &'static str,
    pub mine: &'static str,
    pub ruin: &'static str,
    pub mountain: &'static str,
    pub castle: &'static str,
    pub island: &'static str,
    pub mayor: &'static str,
    pub miner: &'static str,
    pub duran: &'static str,
    pub dragon: &'static str,
    pub merland: &'static str,
    pub king: &'static str,
    pub demon: &'static str,
}
const US: Names = Names {
    town: "Sarina",
    mine: "Tigre Mine",
    ruin: "Alcaino ruin",
    mountain: "Mt. Seko",
    castle: "Valestine Castle",
    island: "Demanicus Island",
    mayor: "Mayor Grady",
    miner: "Harvey",
    duran: "Duran",
    dragon: "Giland",
    merland: "Merland",
    king: "King McGuire",
    demon: "Demanicus",
};
const FAN: Names = Names {
    town: "Redmont",
    mine: "Tigray Quarry",
    ruin: "Illburns Ruins",
    mountain: "Elderm Mountains",
    castle: "Valestein Castle",
    island: "Galbalan's Island",
    mayor: "Mayor Edgar",
    miner: "Dewey",
    duran: "Dularn",
    dragon: "Guilen",
    merland: "Garland",
    king: "Lord McGuire",
    demon: "Galbalan",
};

/// Which copy it is by its own name for the ring of time.
pub fn names_of(things: &[String]) -> &'static Names {
    if things.get(17).is_some_and(|name| name == "Time Ring") {
        &US
    } else {
        &FAN
    }
}

pub fn place_of(area: i32, n: &Names) -> &'static str {
    match area {
        0 | 1 | 28..=33 | 82 => n.town,
        ..28 => n.mine,
        ..64 => n.ruin,
        ..82 => n.mountain,
        ..121 => n.castle,
        _ => n.island,
    }
}

pub fn area_name(area: i32) -> &'static str {
    AREA_NAMES.iter().find(|a| a.0 == area).map_or("", |a| a.1)
}

#[rustfmt::skip]
const AREA_NAMES: &[(i32, &str)] = &[
    (0, "Bridge"),
    (1, "Street"),
    (2, "Hanging bridge"),
    (3, "First tunnel"),
    (4, "Shaft"),
    (5, "Lower tunnel"),
    (6, "Pendant cave"),
    (7, "Plank stairs"),
    (8, "Waterfall"),
    (9, "Foot of the falls"),
    (10, "Dome cave"),
    (11, "Brick room"),
    (12, "Guardian's hall"),
    (13, "Mayor's prison"),
    (14, "Gate room"),
    (15, "Old mine, entrance"),
    (16, "Old mine, shaft"),
    (17, "Crystal cave"),
    (18, "Old mine, gallery"),
    (19, "Tablet cave"),
    (20, "Armor cave"),
    (21, "Old mine, deep shaft"),
    (22, "Old mine, last cave"),
    (23, "Guardian's cave"),
    (24, "Storehouse door"),
    (25, "Behind the lock"),
    (26, "Storehouse"),
    (27, "Miner's cave"),
    (28, "Weapon shop"),
    (29, "Medicine shop"),
    (30, "Old woman's house"),
    (31, "Mayor's house"),
    (32, "Lodge"),
    (33, "Lodge"),
    (34, "Ruin, outside"),
    (35, "Candle hall"),
    (36, "Stair hall"),
    (37, "Walled garden"),
    (38, "Broken wall"),
    (39, "Slope, top"),
    (40, "Slope, foot"),
    (41, "Second hall"),
    (42, "Shield room"),
    (43, "Gallery"),
    (44, "Third hall"),
    (45, "Middle hall"),
    (46, "East hall"),
    (47, "Lava bridge"),
    (48, "Lava guardian"),
    (49, "Altar"),
    (50, "Hall by the altar"),
    (51, "Stairs out of the lava"),
    (52, "Lava pit"),
    (53, "Lava, west shelf"),
    (54, "Lava, first bank"),
    (55, "Lava flow"),
    (56, "Lava, long cave"),
    (57, "Lava, rock cave"),
    (58, "Lava, climb"),
    (59, "Lava, deep cave"),
    (60, "Lava, fire arcs"),
    (61, "Dragon's den"),
    (62, "Curtain hall"),
    (63, "Lava, high ledge"),
    (64, "Foothills"),
    (65, "Snow slope 1"),
    (66, "Snow slope 2"),
    (67, "Snow slope 3"),
    (68, "Snow slope 4"),
    (69, "Ice cave"),
    (70, "Frozen falls"),
    (71, "Hermit's cabin"),
    (72, "Stone statue"),
    (73, "Ridge 1"),
    (74, "Ridge 2"),
    (75, "Ridge 3"),
    (76, "Summit"),
    (77, "Second ice cave"),
    (78, "Second ice cave"),
    (79, "Ice guardian"),
    (80, "Ice guardian"),
    (83, "Shore"),
    (84, "Cellar"),
    (85, "Cellar, stairs"),
    (86, "Cellar, plants"),
    (87, "First hall"),
    (88, "Second hall"),
    (89, "Third hall"),
    (90, "Side hall"),
    (91, "Fourth hall"),
    (92, "Fork"),
    (93, "Upper hall"),
    (94, "Arcade"),
    (95, "Upper stairs"),
    (96, "Two stairs"),
    (97, "Shield hall"),
    (98, "Long hall"),
    (99, "Bracelet guardian"),
    (100, "Barrier"),
    (101, "Hall past the barrier"),
    (102, "Armor hall"),
    (103, "Castle yard"),
    (104, "Chapel"),
    (105, "Chapel stairs"),
    (106, "Dungeon, way in"),
    (107, "Dungeon, stairs"),
    (108, "Dungeon, plants"),
    (109, "Cells"),
    (110, "Dungeon, hall"),
    (111, "Key guardian"),
    (112, "Dungeon, barrier"),
    (113, "Clock tower 1"),
    (114, "Clock tower 2"),
    (115, "Clock tower 3"),
    (116, "Bell loft"),
    (117, "Bell arches"),
    (118, "Battlements"),
    (119, "Throne room"),
    (120, "Roof"),
    (121, "Sea"),
    (122, "Statue door"),
    (123, "Cave"),
    (124, "Dark cave 1"),
    (125, "Dark cave 2"),
    (126, "Dark cave 3"),
    (127, "Dark cave 4"),
    (128, "Dark cave 5"),
    (129, "Dark cave 6"),
    (130, "Red halls"),
    (131, "Moving steps"),
    (132, "Steps"),
    (133, "Last steps"),
];

/// The area Adol is in and where, in its pixels.
#[derive(Clone, Copy)]
pub struct Whereabouts {
    pub area: i32,
    pub x: i32,
    pub y: i32,
    /// Where the picture of the area begins.
    pub left: i32,
    pub width: i32,
    pub height: i32,
}

/// None outside play.
pub fn whereabouts(ram: &[u8]) -> Option<Whereabouts> {
    let area = ram.u16(ROOM);
    if area >= AREA_COUNT || ram.u16(0xe298) == 0 {
        return None;
    }
    let column = ram.u16(0xe23a);
    // One screen where the picture is locked, else from the first to the last the camera may reach.
    let still = ram.u8(0xe239) & 16 != 0;
    let from = if still { column } else { ram.u16(0xe246) };
    let to = if still { column } else { from.max(ram.u16(0xe242)) };
    if to - from > 224 {
        return None;
    }
    let tall = ram.u16(0xe27a) == 6;
    Some(Whereabouts {
        area,
        x: ram.s16(0xe25c) + 8 * column + (ram.u16(0xd8c4) & 7) - 8 * from,
        y: ram.s16(0xe25e) + if tall { ram.u16(0xdc48) } else { 0 },
        left: 8 * from,
        width: 8 * (to - from + 32),
        height: if tall { 512 } else { 128 },
    })
}

/// A number for the ground as it stands: a wall that opens gives another.
pub fn ground_sum(ram: &[u8]) -> u32 {
    (0..0x2000).step_by(2).fold(0u32, |sum, a| sum.wrapping_mul(31).wrapping_add(ram.u16(a) as u32 & 0xf9ff))
}

/// Which picture of the ground it is: the area, the screen of a house it is, and whether there is light. None outside
/// play.
pub fn area_key(ram: &[u8]) -> String {
    let Some(at) = whereabouts(ram) else { return String::new() };
    let dark = if crate::level::unlit(ram) { "dark " } else { "" };
    format!("ys {} {} {dark}{:x}", at.area, at.left, ground_sum(ram) & 0xffff)
}
