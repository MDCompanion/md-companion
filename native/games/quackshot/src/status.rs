// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show: Donald's figures, where he is, and where the plane flies to.

use crate::wideview::{has_map, state, FLIES, PLAYS};
use shared::{Bytes, View};

/// By the byte at $FF8F35.
static PLACES: [&str; 10] =
    ["", "Duckburg", "Mexico", "Transylvania", "Viking Ship", "South Pole", "Maharajah’s land", "Egypt", "Hideout", "Island"];
static PLUNGERS: [&str; 3] = ["Basic", "Red", "Green"];

#[derive(Clone, Debug, PartialEq)]
pub struct Donald {
    pub area: String,
    /// In pixels of the area.
    pub x: i32,
    pub y: i32,
    pub power: i32,
    pub lives: i32,
    pub temper: i32,
    pub score: i64,
    pub popcorn: i32,
    pub gum: i32,
    pub plunger: &'static str,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Status {
    /// Where he is or flies to; "" where he does neither.
    pub place: String,
    /// In play.
    pub donald: Option<Donald>,
}

impl say::Say for Status {
    fn say(&self, at: &str, out: &mut String) {
        let on = self.donald.is_some();
        let mut all: Vec<(String, &dyn say::Say)> = vec![("on".into(), &on), ("place".into(), &self.place)];
        if let Some(Donald { area, x, y, power, lives, temper, score, popcorn, gum, plunger }) = &self.donald {
            let more: [(&str, &dyn say::Say); 10] = [
                ("area", area), ("x", x), ("y", y), ("power", power), ("lives", lives), ("temper", temper), ("score", score),
                ("popcorn", popcorn), ("gum", gum), ("plunger", plunger),
            ];
            all.extend(more.map(|(name, value)| (name.into(), value)));
        }
        say::named(all, at, out);
    }
}

pub fn area(ram: &[u8]) -> String {
    format!("qs-{}-{}", ram.u8(0x8f35), ram.u16(0x8f36))
}

pub fn status(ram: &[u8]) -> Status {
    let number = ram.u8(0x8f35);
    let place = PLACES.get(number as usize).filter(|name| !name.is_empty());
    let place = place.map_or_else(|| format!("Place {number}"), |name| name.to_string());
    let state = state(ram);
    if state != PLAYS || !has_map(ram, 0) {
        return Status { place: if state == FLIES { place } else { String::new() }, donald: None };
    }
    let donald = Donald {
        area: area(ram),
        x: ram.u16(0xa2d0),
        y: ram.u16(0xa2d4),
        power: ram.u16(0x8f96),
        lives: ram.u16(0x8f98),
        temper: ram.u16(0x8f9a),
        score: ram.u32(0xef34) as i64 * 10,
        popcorn: ram.u16(0x8f90),
        gum: ram.u16(0x8f92),
        plunger: PLUNGERS.get(ram.u8(0xee48) as usize).unwrap_or(&"—"),
    };
    Status { place, donald: Some(donald) }
}

pub struct Seen {
    pub status: Status,
    pub landing: &'static str,
}
say::fields!(Seen { status, landing });

/// The flight cursor changes before the game chooses the arrival point. Read the destination's
/// flag, not the previous room or the entry word that is cleared when moving the cursor.
fn landing(rom: &[u8], ram: &[u8]) -> &'static str {
    let place = ram.u16(0x8f34);
    if state(ram) != FLIES || !(1..=7).contains(&place)
        || ram.u8(0xeef9) != 0 || ram.u8(0xeefa) != 0
        || rom.len() != 0x80000 || rom.u16(0x9d82) != 0xeebf
        || rom.u32(0x9d8c) != 0x31fb0008 || rom.u16(0x9d90) != 0x8f74
        || rom.u16(0x9d96 + place * 2) == 0
    {
        return "";
    }
    match ram.u8(0xeebf + place) {
        0 => "From the beginning",
        0xff => "From the return point",
        _ => "",
    }
}

#[derive(Default)]
pub struct Reader;

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        Seen { status: status(ram), landing: landing(rom, ram) }
    }
}
