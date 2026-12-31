// SPDX-License-Identifier: GPL-3.0-only
//! What stands where, from the cartridge's tables: chests, locked doors, stairs and ways out, the towns, and the foes of each
//! stretch with their strength. Addresses and formats are from the public disassembly
//! (RAMPKORV/sword-of-vermilion-disassembly).

use crate::world::{World, CAVE_ROOMS, SECTOR, SECTORS};
use shared::Bytes;

/// What waits on the road: a pointer for each column of sectors, then records of 12 bytes: the row of the sector, the
/// square's x and y, the sides it answers to (1 north, 2 west, 4 south, 8 east) and its routine.
const ROAD_THINGS: i32 = 0x200b6;
/// What waits in the caves: a pointer for each room, then the same records without the row.
const CAVE_THINGS: i32 = 0x20780;
/// Room, x, y and the number of the key, a word each.
const DOORS: i32 = 0x1df86;
/// The group of foes of each sector and of each room, a byte each; a group is four words behind a pointer.
const ROAD_GROUPS: i32 = 0x23a7c;
const CAVE_GROUPS: i32 = 0x23afc;
const GROUPS: i32 = 0x23b28;
/// Of 12 bytes each; the second long points at the foe's record.
const FOES: i32 = 0x23e70;
/// Of a foe's record: HP, harm of a hit, experience, kims, and a bit for each element it resists.
const FOE_HP: i32 = 0x0c;
const FOE_HIT: i32 = 0x0e;
const FOE_EXP: i32 = 0x10;
const FOE_KIMS: i32 = 0x12;
const FOE_RESISTS: i32 = 0x19;
/// The element of each battle book.
pub const ELEMENTS: i32 = 0x226c8;
/// Shared ends of the chests' routines, and the kind of thing they stand for: goods, a piece, kims.
const ENDS: [(i32, i32); 3] = [(0x2141e, 0), (0x21428, 1), (0x21432, 3)];
pub const RINGS: [&str; 8] = ["Wisdom", "Sky", "Wind", "Fire", "Water", "Earth", "Sun", "Power"];

/// RAM: a byte for each ring held, for each cave room with its map, and for each town visited.
pub const RINGS_HELD: i32 = 0xc818;
pub const CAVE_OPEN: i32 = 0xc8b0;
pub const TOWNS_SEEN: i32 = 0xc508;

/// The disassembly's names for the foes: the game itself never writes them.
const FOE_NAMES: [&str; 85] = [
    "Green Slime", "Blue Jelly", "Red Glunk", "Gold Pudding", "Black Glop", "Gray Ooze", "Skeleton", "Zombie",
    "Ghoul", "Cryptmaster", "Dog Kobold", "Coyote Kobold", "Hyena Kobold", "Wolf Kobold", "Fruit Bat", "Cave Bat",
    "Killer Bat", "Vampire Bat", "Eyeball", "Red Eye", "Zap Eye", "Killer Eye", "Needler", "Stinger", "Injector",
    "Poisoner", "Basher", "Smasher", "Crusher", "Obliterator", "Puffball", "Toadstool", "Fungo", "Morel", "Neophyte",
    "Conjurer", "Mage", "Wizard", "Neophyte", "Conjurer", "Mage", "Wizard", "Gargoyle", "Gargoyle", "Gargoyle",
    "Gargoyle", "Orb Shield", "Orb Shield", "Orb Shield", "Orb Shield", "Eyeball", "Red Eye", "Zap Eye", "Killer Eye",
    "Rattler", "Python", "Cobra", "Anaconda", "Flamer", "Melter", "Scorcher", "Incinerator", "Creeper", "Oozer",
    "Slimer", "Slurper", "Neophyte", "Conjurer", "Mage", "Wizard", "Neophyte", "Conjurer", "Mage", "Wizard",
    "Multi Orb", "Multi Orb", "Multi Orb", "Multi Orb", "Orb Ring", "Orb Ring", "Orb Ring", "Orb Ring", "Killer Eye",
    "Killer Eye", "Zombie",
];

/// The towns in the order the game remembers them, and their gates on the land.
pub const TOWNS: [(&str, [i32; 2]); 14] = [
    ("Wyclif", [8, 108]),
    ("Parma", [23, 69]),
    ("Watling", [104, 83]),
    ("Deepdale", [68, 119]),
    ("Stow", [186, 116]),
    ("Keltwick", [228, 68]),
    ("Malaga", [196, 37]),
    ("Barrow", [233, 4]),
    ("Tadcaster", [154, 21]),
    ("Helwig", [102, 14]),
    ("Swaffham", [23, 6]),
    ("Excalabria", [90, 36]),
    ("Hastings", [149, 35]),
    ("Cartahena", [168, 87]),
];

/// A town by the game's number for it: Stow and Hastings have two each, before and after their story.
pub fn town_of(id: i32) -> usize {
    (match id {
        15.. => 13,
        14 => 12,
        6..=13 => id - 1,
        5 => 4,
        _ => id,
    }) as usize
}

/// The caves in our words: a name, the first room and the number of floors, a room each.
const CAVES: [(&str, i32, i32); 22] = [
    ("Peak Cave", 0x00, 1),
    ("Cave of Troy", 0x01, 2),
    ("Verlin's Cave", 0x03, 2),
    ("Bremen's Cave", 0x05, 2),
    ("Sanguios Cave", 0x07, 2),
    ("Asti's Cave", 0x09, 2),
    ("Blazon's Cave", 0x0b, 2),
    ("Harmony Cave", 0x0d, 2),
    ("Cave of Burgandy", 0x0f, 3),
    ("Darmon's Cave, near part", 0x12, 1),
    ("Darmon's Cave, far part", 0x13, 1),
    ("Methuen's Cave", 0x14, 2),
    ("Ivory Cave", 0x16, 1),
    ("First cave to Excalabria", 0x17, 2),
    ("Second cave to Excalabria", 0x19, 1),
    ("Third cave to Excalabria", 0x1a, 2),
    ("Whisby Cave", 0x1e, 2),
    ("Thule Cave", 0x20, 3),
    ("Sapphire Cave", 0x23, 5),
    ("Ruby Cave", 0x28, 2),
    ("Secret Cave", 0x2a, 1),
    ("Cave to Malaga", 0x2b, 1),
];

pub struct Cave {
    pub name: &'static str,
    /// From 1.
    pub floor: i32,
    pub floors: i32,
}

pub fn cave_of(room: i32) -> Option<Cave> {
    let (name, first, floors) = CAVES.into_iter().find(|c| (c.1..c.1 + c.2).contains(&room))?;
    Some(Cave { name, floor: room - first + 1, floors })
}

pub fn cave_name(room: i32) -> String {
    match cave_of(room) {
        None => format!("Cave {room}"),
        Some(Cave { name, floors: 1, .. }) => name.into(),
        Some(cave) => format!("{}, floor {}", cave.name, cave.floor),
    }
}

/// A chest, a map or a thing on the ground.
struct Chest {
    /// Its room, or none on the road: `at` is then a square of the whole land.
    room: Option<i32>,
    /// Where the hero stands to take it, and the way he faces.
    at: [i32; 2],
    side: &'static str,
    name: String,
    /// The byte in RAM that is set once it is taken.
    flag: i32,
    /// The byte that must be set before it is there at all.
    needs: Option<i32>,
}

struct Door {
    room: i32,
    at: [i32; 2],
    key: String,
}

#[derive(Clone, Copy)]
pub struct Foe {
    pub name: &'static str,
    pub hp: i32,
    pub hit: i32,
    pub exp: i32,
    pub kims: i32,
    /// A bit for each element of whose harm only an eighth gets through.
    pub resists: i32,
}

pub struct Atlas {
    chests: Vec<Chest>,
    doors: Vec<Door>,
    pub foes: Vec<Foe>,
    /// The foes met in each sector of the road, and in each room.
    pub roads: Vec<Vec<usize>>,
    pub caves: Vec<Vec<usize>>,
}

/// What a chest's routine writes before its common end: the thing's name, and the bytes `flag` and `needs`. None for people,
/// traps and empty chests.
fn chest(rom: &[u8], world: &World, at: i32, room: Option<i32>) -> Option<(String, i32, Option<i32>)> {
    // The kind of thing, the thing, and its "taken" byte are moved to $FFC570, $FFC572 and $FFC574.
    let (mut kind, mut thing, mut flag) = (-1, None, 0);
    let mut tested = Vec::new();
    for a in (at..at + 80).step_by(2) {
        match (rom.u16(a), rom.u16(a + 4), rom.u16(a + 6)) {
            // rts, tst.b, move.w, move.l, bsr.w
            (0x4e75, ..) => break,
            (0x4a38, ..) => tested.push(rom.u16(a + 2)),
            (0x31fc, 0xc570, _) => kind = rom.u16(a + 2),
            (0x31fc, 0xc572, _) => thing = Some(rom.u16(a + 2)),
            (0x21fc, _, 0xc574) => flag = rom.u16(a + 4),
            (0x6100, ..) => {
                let to = a + 2 + rom.s16(a + 2);
                kind = ENDS.iter().find(|end| end.0 == to).map_or(kind, |end| end.1);
            }
            _ => {}
        }
    }
    if let (5, Some(room)) = (kind, room) {
        return Some(("Map of this floor".into(), CAVE_OPEN + room, None));
    }
    let thing = thing.filter(|_| flag != 0)?;
    let id = (thing & 0xff) as usize;
    let name = match kind {
        0 => world.items.get(id)?.clone(),
        1 => world.equipment.get(id)?.clone(),
        2 => world.spells.get(id)?.clone(),
        // In coded decimal.
        3 => format!("{} kims", mdpages::ui::thousands(format!("{thing:x}"))),
        4 => format!("Ring of {}", RINGS.get(id)?),
        _ => return None,
    };
    Some((name, flag, tested.into_iter().find(|&byte| byte != flag)))
}

fn side(bits: i32) -> &'static str {
    match bits {
        _ if bits & 1 != 0 => "north",
        _ if bits & 2 != 0 => "west",
        _ if bits & 4 != 0 => "south",
        _ if bits & 8 != 0 => "east",
        _ => "north",
    }
}

impl Atlas {
    pub fn read(rom: &[u8], world: &World) -> Atlas {
        let mut chests = Vec::new();
        for (table, count, road) in [(ROAD_THINGS, SECTORS[0], true), (CAVE_THINGS, CAVE_ROOMS, false)] {
            for i in 0..count {
                let size = if road { 12 } else { 10 };
                let from = rom.address(table + i * 4);
                for at in (0..16).map(|n| from + n * size).take_while(|&at| rom.u16(at) < 0x100) {
                    let square = if road { at + 2 } else { at };
                    let room = (!road).then_some(i);
                    let Some((name, flag, needs)) = chest(rom, world, rom.address(square + 6), room) else { continue };
                    let corner = if road { [i * SECTOR, rom.u16(at) * SECTOR] } else { [0, 0] };
                    let at = [corner[0] + rom.u16(square), corner[1] + rom.u16(square + 2)];
                    chests.push(Chest { room, at, side: side(rom.u16(square + 4)), name, flag, needs });
                }
            }
        }
        let doors = (0..32).map(|n| DOORS + n * 8).take_while(|&at| rom.u16(at) < CAVE_ROOMS);
        let door = |at| Door {
            room: rom.u16(at),
            at: [rom.u16(at + 2), rom.u16(at + 4)],
            key: world.items.get((rom.u16(at + 6) & 0xff) as usize).cloned().unwrap_or_default(),
        };
        let foe = |(name, id)| {
            let at = rom.address(FOES + id * 12 + 4);
            Foe {
                name,
                hp: rom.u16(at + FOE_HP),
                hit: rom.u16(at + FOE_HIT),
                exp: rom.u16(at + FOE_EXP),
                kims: rom.u16(at + FOE_KIMS),
                resists: rom.u8(at + FOE_RESISTS),
            }
        };
        let group = |at: i32| {
            let group = rom.address(GROUPS + rom.u8(at) * 4);
            let mut foes: Vec<usize> = Vec::new();
            for foe in (0..4).map(|n| rom.u16(group + n * 2) as usize) {
                if !foes.contains(&foe) {
                    foes.push(foe);
                }
            }
            foes
        };
        Atlas {
            chests,
            doors: doors.map(door).collect(),
            foes: FOE_NAMES.into_iter().zip(0..).map(foe).collect(),
            roads: (0..SECTORS[0] * SECTORS[1]).map(|n| group(ROAD_GROUPS + n)).collect(),
            caves: (0..CAVE_ROOMS).map(|n| group(CAVE_GROUPS + n)).collect(),
        }
    }
}

/// A mark on the map and its line in the list beside it.
#[derive(Clone, Debug, PartialEq)]
pub struct Sign {
    pub x: i32,
    pub y: i32,
    /// "out", "stairs", "door", "chest" or "seek".
    pub kind: &'static str,
    /// Letters in the mark: a chest's number, the floor stairs lead to, the first letter of a key.
    pub mark: String,
    pub words: String,
}
say::fields!(Sign { x, y, kind, mark, words });

impl Atlas {
    /// The chests not yet taken that are there to be had.
    fn left<'a>(&'a self, ram: &'a [u8], room: Option<i32>) -> impl Iterator<Item = &'a Chest> {
        let is_set = |at: i32| ram.u8(at) != 0;
        self.chests.iter().filter(move |c| c.room == room && !is_set(c.flag) && c.needs.is_none_or(is_set))
    }

    /// Every sign of a room, seen or not.
    pub fn cave_signs(&self, ram: &[u8], squares: &[u8], room: i32) -> Vec<Sign> {
        let mut signs = Vec::new();
        for (i, &square) in (0..).zip(squares) {
            let (x, y) = (i % SECTOR, i / SECTOR);
            if square == 0xff {
                signs.push(Sign { x, y, kind: "out", mark: String::new(), words: "Way out".into() });
            } else if crate::world::letter(square) == b'c' {
                let (mark, words) = match cave_of(i32::from(square & 0x7f) - 0x10) {
                    Some(Cave { floor, .. }) => (floor.to_string(), format!("Stairs to floor {floor}")),
                    None => (String::new(), "Stairs".into()),
                };
                signs.push(Sign { x, y, kind: "stairs", mark, words });
            }
        }
        signs.extend(numbered(self.left(ram, Some(room))));
        signs.extend(self.doors.iter().filter(|door| door.room == room).map(|door| Sign {
            x: door.at[0],
            y: door.at[1],
            kind: "door",
            mark: door.key.chars().take(1).collect(),
            words: format!("Gate: {}", door.key),
        }));
        signs
    }

    /// The chests of the road, nearest first.
    pub fn road_signs(&self, ram: &[u8], hero: Option<[i32; 2]>) -> Vec<Sign> {
        // No way leads to this one.
        let mut chests: Vec<&Chest> = self.left(ram, None).filter(|c| c.at != [187, 33]).collect();
        if let Some([x, y]) = hero {
            chests.sort_by_key(|c| (c.at[0] - x).abs() + (c.at[1] - y).abs());
        }
        numbered(chests.into_iter())
    }
}

fn numbered<'a>(chests: impl Iterator<Item = &'a Chest>) -> Vec<Sign> {
    let signs = chests.zip(1..).map(|(c, n)| Sign {
        x: c.at[0],
        y: c.at[1],
        kind: "chest",
        mark: n.to_string(),
        words: format!("{} ({})", c.name, c.side),
    });
    signs.collect()
}

struct Buried {
    town: i32,
    x: i32,
    y: i32,
    name: &'static str,
    /// The bytes in RAM set once it is found, and once someone told of it.
    flag: i32,
    needs: Option<i32>,
}

/// Things under the streets, found with Seek.
static BURIED: &[Buried] = &[
    Buried { town: 8, x: 33, y: 15, name: "Mega Blast", flag: 0xc7c4, needs: None },
    Buried { town: 11, x: 11, y: 21, name: "Rafael's Stick", flag: 0xc7c5, needs: None },
    Buried { town: 12, x: 10, y: 23, name: "Titania's Mirror", flag: 0xc7c3, needs: Some(0xc7c2) },
];

pub fn town_signs(ram: &[u8], town: i32) -> Vec<Sign> {
    let there = |b: &&Buried| b.town == town && ram.u8(b.flag) == 0 && b.needs.is_none_or(|at| ram.u8(at) != 0);
    let sign = |b: &Buried| Sign {
        x: b.x,
        y: b.y,
        kind: "seek",
        mark: "?".into(),
        words: format!("{}: stand here and choose Seek", b.name),
    };
    BURIED.iter().filter(there).map(sign).collect()
}
