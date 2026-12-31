// SPDX-License-Identifier: GPL-3.0-only
//! Ecco's air and health, and the level's name.

use shared::ecco::chart::{part, Status};
use shared::ecco::heard::Speech;
use shared::Bytes;

/// The level's number: 254 at the title, 255 in the first bay after it.
const LEVEL: i32 = 0xa61c;
/// Two words of Ecco's record at $FFB610, and what they are when full (ROM $4EC0C, $4EC1C).
const AIR: i32 = 0xb636;
const HEALTH: i32 = 0xb634;
const AIR_FULL: i32 = 0x380;
const HEALTH_FULL: i32 = 0x38;

/// The level cards' names by the level's number, in the ROM table's order ("" where the card is empty).
static NAMES: &[&str] = &[
    "Home Bay",
    "Undercaves",
    "The Vents",
    "The Lagoon",
    "Island Zone",
    "Ridge Water",
    "Deep Water",
    "Medusa Bay",
    "Open Ocean",
    "",
    "",
    "",
    "Jurassic Beach",
    "Pteranodon Pond",
    "Origin Beach",
    "Trilobite Circle",
    "Dark Water",
    "Welcome to the Machine",
    "The Tube",
    "",
    "Deep City",
    "The Marble Sea",
    "The Library",
    "City of Forever",
    "Cold Water",
    "Hard Water",
    "Ice Zone",
    "The Last Fight",
];

pub const SPEECH: Speech = Speech {
    number: 0xb7c5,
    speaker: 0xb7c6,
    texts: 0x61bc,
    messages: 51,
    record: |address| {
        let record = (address & 0xffff) as i32;
        (address >> 16 & 0xff == 0xff && record <= 0xff80).then_some(record)
    },
};

pub fn is_title(ram: &[u8]) -> bool {
    level(ram) == 254
}

pub(crate) fn level(ram: &[u8]) -> i32 {
    ram.u8(LEVEL)
}

pub fn status(_rom: &[u8], ram: &[u8]) -> Status {
    let level = ram.u8(LEVEL);
    let name = if level == 255 { NAMES[0] } else { NAMES.get(level as usize).copied().unwrap_or_default() };
    Status { level, name: name.into(), air: part(ram.u16(AIR), AIR_FULL), health: part(ram.u16(HEALTH), HEALTH_FULL) }
}
