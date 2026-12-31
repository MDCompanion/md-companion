// SPDX-License-Identifier: GPL-3.0-only
//! The figures of an act for one player, and everything the pages read together.

use crate::act::{self, ActMap, Guardian, Hunt, Solid, Stage, CLOCK_RUNS, HELD};
use crate::level::{is_act, OBJECTS, ZONE};
use shared::facts::Table;
use shared::{Bytes, View};

/// Places in the first player's record, which is the first of all, also with Tails.
const X: i32 = 0x08;
const ANIMATION: i32 = 0x1c;
const FLAGS: i32 = 0x22;
const ROUTINE: i32 = 0x24;
const AIR: i32 = 0x28;
const UNDER_WATER: i32 = 0x40;
const DROWNING: i32 = 0x17;
const DEAD: i32 = 6;
const LIVES: i32 = 0xfe12;
const MINUTES: i32 = 0xfe23;
const SECONDS: i32 = 0xfe24;
/// A tenth of what the game shows.
const SCORE: i32 = 0xfe26;

static ZONES: Table<i32, &'static str> = Table(&[
    (0, "Emerald Hill"),
    (4, "Metropolis"),
    (5, "Metropolis"),
    (6, "Wing Fortress"),
    (7, "Hill Top"),
    (10, "Oil Ocean"),
    (11, "Mystic Cave"),
    (12, "Casino Night"),
    (13, "Chemical Plant"),
    (14, "Death Egg"),
    (15, "Aquatic Ruin"),
    (16, "Sky Chase"),
]);

#[derive(Clone, Debug, PartialEq)]
pub struct ActView {
    pub title: String,
    pub lives: i32,
    pub rings: i32,
    pub time: String,
    pub score: u32,
    /// Seconds, while the player is under water.
    pub air: Option<i32>,
}
say::fields!(ActView { title, lives, rings, time, score, air });

pub struct Views {
    /// None outside an act for one player.
    pub act: Option<ActView>,
    /// None until the act's picture is there.
    pub map: Option<ActMap>,
    pub hunt: Option<Hunt>,
    pub stage: Option<Stage>,
    pub guardian: Option<Guardian>,
}
say::fields!(Views { act, map, hunt, stage, guardian });

fn active_zone(ram: &[u8]) -> Option<&'static str> {
    let player = OBJECTS.first;
    if !is_act(ram) || ram.u8(player) == 0 || ram.u16(player + X) >= 16384 {
        return None;
    }
    ZONES.get(ram.u8(ZONE)).copied()
}

impl Views {
    pub(crate) fn refresh_guardian(&mut self, ram: &[u8]) {
        if let Some(g) = &self.guardian {
            self.guardian = active_zone(ram).and_then(|_| g.refreshed(ram));
        }
    }
}

fn act_view(ram: &[u8]) -> Option<ActView> {
    let name = active_zone(ram)?;
    let player = OBJECTS.first;
    // Metropolis 3 is a zone of its own in memory.
    let act = if ram.u8(ZONE) == 5 { 3 } else { ram.u8(ZONE + 1) + 1 };
    // The countdown fills the air again as he begins to drown.
    let breathes = ram.u8(player + FLAGS) & UNDER_WATER == 0
        || ram.u8(player + ANIMATION) == DROWNING
        || ram.u8(player + ROUTINE) >= DEAD
        || ram.u8(CLOCK_RUNS) == 0;
    Some(ActView {
        title: format!("{name} {act}"),
        lives: ram.u8(LIVES),
        rings: ram.u16(HELD),
        time: format!("{}:{:02}", ram.u8(MINUTES), ram.u8(SECONDS)),
        score: ram.u32(SCORE).wrapping_mul(10),
        air: (!breathes).then(|| ram.u8(player + AIR)),
    })
}

/// The act in memory, as a name.
pub fn act_key(ram: &[u8]) -> String {
    format!("act {}-{}", ram.u8(ZONE), ram.u8(ZONE + 1))
}

#[derive(Default)]
pub struct Reader {
    /// The act whose picture is there, and which of its tiles hide what is behind them.
    pub drawn: Option<(String, Solid)>,
}

impl View for Reader {
    type Seen = Views;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Views {
        let tables = act::has_tables(rom).then_some(rom);
        let act = act_view(ram);
        let solid = self.drawn.as_ref().filter(|(key, _)| act.is_some() && *key == act_key(ram)).map(|(_, solid)| solid);
        Views {
            map: solid.map(|solid| act::act_map(tables, ram, solid)),
            hunt: act.is_some().then(|| act::hunt(tables, ram)),
            stage: act::special_stage(ram),
            guardian: act::guardian(ram).filter(|_| act.is_some()),
            act,
        }
    }
}
