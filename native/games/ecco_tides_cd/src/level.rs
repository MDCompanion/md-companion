// SPDX-License-Identifier: GPL-3.0-only
//! Where the CD has its level and Ecco: as the cartridge does, in Word RAM instead of work RAM. The records of the planes and
//! the tables are the ones that `reef` checks for the opening reef.

use shared::ecco::blocks::{self, Level};
use shared::ecco::chart::{part, Status};
use shared::ecco::objects::Facts;
use shared::ecco::{Ecco, BLOCK, WORD};
use shared::Bytes;
use widescreen::{Machine, Round};

const MAP: Level = Level { base: WORD, planes: [0x3daa, 0x3dd4], table: 0x3dfe, pictures: 0x2568 };
/// The level's number, a byte: 0 at the title, and with the highest bit set where no air is lost ($1B29A).
const LEVEL: i32 = 0x4122;
/// Ecco's record at $84328: his health, air and place are at +$42, +$44 and +$46, the way he faces at +$7E.
const HEALTH: i32 = 0x436a;
const AIR: i32 = 0x436c;
const PLACE: i32 = 0x436e;
const AIR_FULL: i32 = 0x380;
const HEALTH_FULL: i32 = 0x38;

/// The levels by number, as in the program's own list at $D7D8, which $190EE reads.
static NAMES: [&str; 49] = [
    "Sea of Green",
    "Deep Ridge",
    "The Eye",
    "Sea of Birds",
    "Secret Cave",
    "The Hungry Ones",
    "Convergence",
    "Globe Holder",
    "Opening bay",
    "Two Tides",
    "The Lost Orcas",
    "Vents of Medusa",
    "Four Islands",
    "Maze of Stone",
    "Home Bay",
    "Sea of Darkness",
    "Crystal Springs",
    "Fault Zone",
    "Gateway",
    "Trellia's Bay",
    "Skyway",
    "Asterite's Cave",
    "Eagle's Bay",
    "Fin to Feather",
    "Skylands",
    "Tube of Medusa",
    "Vortex Arrived",
    "Aqua Tubeway",
    "Sky Tides",
    "Moray Abyss",
    "Asterite's Home",
    "Epilogue",
    "Atlantis",
    "Fish City",
    "City of Forever",
    "Black Clouds",
    "Vortex Future",
    "Gravitorbox",
    "Lunar Bay",
    "Dark Sea",
    "New Machine",
    "Inside",
    "Inter",
    "Innuendo",
    "Trans",
    "Vortex Queen",
    "Big Water",
    "The Pod",
    "Time Machine",
];

pub(super) struct Disc;

impl Ecco for Disc {
    const FACTS: Facts = Facts::NONE;
    const FACING: i32 = 0x43a6;

    fn blocks(ram: &[u8], plane: usize) -> Option<[i32; 2]> {
        MAP.blocks(ram, plane)
    }

    fn position(ram: &[u8], plane: usize) -> [i32; 2] {
        MAP.position(ram, plane)
    }

    fn block_row(rom: &[u8], ram: &[u8], plane: usize, column: i32, row: i32) -> [i32; BLOCK as usize] {
        MAP.block_row(rom, ram, plane, column, row)
    }

    fn is_loaded(m: &Machine) -> bool {
        // A level that scrolls line by line stays without a map.
        m.ram.len() == 0x4_0000 && m.rom.len() == 0x8_0000 && m.ram.u8(LEVEL) != 0 && m.vdp.reg[11] & 7 == 0 && MAP.is_loaded(m)
    }

    fn place(ram: &[u8]) -> [i32; 2] {
        blocks::place(ram, PLACE)
    }

    fn level_key(ram: &[u8]) -> Vec<u32> {
        [ram.u8(LEVEL) as u32].into_iter().chain(MAP.key(ram)).collect()
    }

    fn move_display(_: &Machine, _: &mut Round) {}
}

pub(super) fn status(_: &[u8], ram: &[u8]) -> Status {
    let level = ram.u8(LEVEL) & 0x7f;
    Status {
        level,
        name: NAMES.get(level as usize).copied().unwrap_or_default().into(),
        air: part(ram.s16(AIR), AIR_FULL),
        health: part(ram.s16(HEALTH), HEALTH_FULL),
    }
}
