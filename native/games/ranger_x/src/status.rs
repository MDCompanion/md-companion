// SPDX-License-Identifier: GPL-3.0-only
//! What the second screen reads from work RAM.

use crate::buttons::types;
use crate::memory::*;
use shared::{Bytes, View};

/// The kinds of thing that are listed: a repair dock (as often as wanted), a repair of one use, a weapon to pick up.
const DOCK: i32 = 43;
const REPAIR: i32 = 200;
const FIND: i32 = 163;

#[derive(Clone, Copy, PartialEq)]
enum Unit {
    Shots,
    Seconds { start: i32 },
    Full,
    Free,
}

/// A special weapon. The game shows them as pictures only, so the names are ours. `needs` is the least power the game
/// fires one at, `takes` what a use takes, both from its own code; full power is `FULL_POWER`.
struct Kind {
    name: &'static str,
    does: &'static str,
    needs: i32,
    takes: i32,
    unit: Unit,
}

const fn kind(name: &'static str, does: &'static str, needs: i32, takes: i32, unit: Unit) -> Kind {
    Kind { name, does, needs, takes, unit }
}

/// In the game's own order.
const KINDS: [Kind; 8] = [
    kind("Flame", "short range", 32, 32, Unit::Shots),
    kind("Ground blast", "runs along the ground", 256, 256, Unit::Shots),
    kind("Homing laser", "turns to its targets", 64, 32, Unit::Shots),
    // 4 a turn of the game's clock, which runs at half the picture's speed, and 64 a hit.
    kind("Falcon", "flies out and hunts", 1, 4 * 30, Unit::Seconds { start: 0 }),
    kind("Burst", "wide, all ways ahead", 256, 256, Unit::Shots),
    kind("Great beam", "fires after about 2 s", FULL_POWER, FULL_POWER, Unit::Full),
    kind("Shield", "on and off, no damage", 512, 16 * 30, Unit::Seconds { start: 128 }),
    kind("Plasma", "balls that seek", 128, 0, Unit::Free),
];

impl Kind {
    /// What the power there is now is good for.
    fn left(&self, power: i32, running: bool) -> String {
        if running {
            // The shield can keep running below the minimum needed to start it again.
            if matches!(self.unit, Unit::Seconds { start } if start > 0) && power < self.needs {
                return "In use · too low to restart".into();
            }
            return "In use".into();
        }
        match self.unit {
            Unit::Full if power >= self.needs => "Full power".into(),
            Unit::Full => "Needs full power".into(),
            _ if power < self.needs => format!("{}% charged", power * 100 / self.needs),
            Unit::Free => "Takes no power".into(),
            Unit::Seconds { start } => {
                let seconds = (power - start) / self.takes;
                if seconds == 0 { "<1 s".into() } else { format!("~{seconds} s") }
            }
            Unit::Shots => {
                // The homing laser needs 64 to fire even though each shot spends only 32.
                let shots = 1 + (power - self.needs) / self.takes;
                if shots == 1 { "1 shot".into() } else { format!("{shots} shots") }
            }
        }
    }
}

#[derive(Clone)]
pub struct Weapon {
    pub name: &'static str,
    pub does: &'static str,
    pub chosen: bool,
    /// There is power enough to use it.
    pub ready: bool,
    pub left: String,
}
say::fields!(Weapon { name, does, chosen, ready, left });

#[derive(Clone)]
pub struct Find {
    pub what: &'static str,
    /// Screens of the console's width to the side; above or below.
    pub r#where: String,
}
say::fields!(Find { what, r#where });

#[derive(Clone)]
pub struct Status {
    pub health: i32,
    /// None in a stage without the bike.
    pub bike: Option<i32>,
    pub power: i32,
    /// Flight left before the booster overheats.
    pub flight: i32,
    /// Per cent left of the time the used-up thrust stays dead; 0 when there is none, and on copies not traced.
    pub cooling: i32,
    /// Joined to the bike or the dock: the only time weapons change.
    pub joined: bool,
    pub dock: bool,
    pub lost: bool,
    pub changing: bool,
    /// The selected weapon is already running, even if it now lacks power to start again.
    pub active: bool,
    pub weapons: Vec<Weapon>,
    /// The repairs and weapons lying in the stage, the nearest three.
    pub finds: Vec<Find>,
}
say::fields!(Status { health, bike, power, flight, joined, dock, lost, changing, active, weapons, finds });

/// Per cent of the whole, rounded up.
fn share(now: i32, full: i32) -> i32 {
    ((now * 100 + full - 1) / full).clamp(0, 100)
}

fn finds(ram: &[u8]) -> Vec<Find> {
    let [x, y] = [ram.u16(PLAYER_X), ram.u16(PLAYER_Y)];
    let mut found = Vec::new();
    for i in 0..THING_COUNT {
        let at = THINGS + i * THING_SIZE;
        let thing = ram.u16(at);
        if ![DOCK, REPAIR, FIND].contains(&thing) {
            continue;
        }
        let what = match thing {
            DOCK => "Repair dock",
            REPAIR => "Repair, once",
            _ => {
                // A weapon picked up shrinks into the bike for a second before it is gone.
                let n = ram.u16(at + 0x14);
                match KINDS.get(n as usize) {
                    Some(weapon) if ram.u8(WEAPONS + n) == 0 => weapon.name,
                    _ => continue,
                }
            }
        };
        let across = ram.u16(at + 2) - x;
        let down = ram.u16(at + 6) - y;
        // Tenths of a screen of 320 pixels.
        let tenths = (across.abs() + 16) / 32;
        let side = if across < 0 { "left" } else { "right" };
        let mut place = match tenths {
            _ if across.abs() < 32 => "Here".to_string(),
            ..=1 => format!("Just {side}"),
            10 => format!("1 screen {side}"),
            _ if tenths % 10 == 0 => format!("{} screens {side}", tenths / 10),
            _ => format!("{}.{} screens {side}", tenths / 10, tenths % 10),
        };
        if down.abs() >= 48 {
            place += if down < 0 { ", above" } else { ", below" };
        }
        found.push((across.abs() + down.abs(), Find { what, r#where: place }));
    }
    found.sort_by_key(|&(away, _)| away);
    found.into_iter().take(3).map(|(_, find)| find).collect()
}

/// Only the US release's countdown and letters have been traced.
pub fn us(rom: &[u8]) -> bool {
    rom.len() == 0x100000 && say::crc32(rom) == 0x5591_5915
}

/// Only outside the bike and the dock, the machine not lost.
fn cooling(ram: &[u8]) -> i32 {
    let left = ram.u16(BOOST_LOCK);
    let apart = ram.u16(LOST) == 0 && ram.u16(JOINED) == 0 && ram.u16(BIKE_STATE) == 0;
    if apart && (1..=LOCK_STEPS).contains(&left) { share(left, LOCK_STEPS) } else { 0 }
}

/// None outside a stage, and before there is a weapon.
fn status(ram: &[u8], us: bool) -> Option<Status> {
    if ram.u8(SCENE) != STAGE_PLAY {
        return None;
    }
    let power = ram.s16(POWER).clamp(0, FULL_POWER);
    let selected = ram.u16(WEAPON);
    let lost = ram.u16(LOST) != 0;
    let changing = ram.u16(CHANGING) != 0;
    // The laser uses this word for aiming. Only sustained weapons and the beam stay in use.
    let active = ram.u16(USING) != 0
        && KINDS.get(selected as usize).is_some_and(|kind| matches!(kind.unit, Unit::Seconds { .. } | Unit::Full));
    let weapons: Vec<Weapon> = KINDS
        .iter()
        .zip(0..)
        .filter(|&(_, n)| ram.u8(WEAPONS + n) == 1)
        .map(|(kind, n)| Weapon {
            name: kind.name,
            does: kind.does,
            chosen: selected == n,
            ready: power >= kind.needs,
            left: kind.left(power, selected == n && active && !lost && !changing),
        })
        .collect();
    (!weapons.is_empty()).then(|| Status {
        health: share(ram.u16(HEALTH), FULL_HEALTH),
        bike: (ram.u16(HAS_BIKE) != 0).then(|| share(ram.u16(BIKE_HEALTH), FULL_HEALTH)),
        // Only a genuinely full gauge can launch the beam.
        power: if power == FULL_POWER { 100 } else { share(power, FULL_POWER).min(99) },
        flight: share(ram.u16(COOL), ALL_COOL),
        cooling: if us { cooling(ram) } else { 0 },
        joined: ram.u16(JOINED) != 0,
        dock: ram.u16(HAS_DOCK) != 0,
        lost,
        changing,
        active,
        weapons,
        finds: finds(ram),
    })
}

#[derive(Clone, Default)]
pub struct Seen {
    pub game: Option<Status>,
}
say::fields!(Seen { game });

#[derive(Default)]
pub struct Reader {
    /// Whether the cartridge is one that is read, and whether it is the US one, once looked at.
    known: Option<(bool, bool)>,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let (known, us) = *self.known.get_or_insert_with(|| (types(rom).is_some(), us(rom)));
        Seen { game: known.then(|| status(ram, us)).flatten() }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn power_to_start_is_different_from_power_spent() {
        let laser = &KINDS[2];
        assert_eq!(laser.left(63, false), "98% charged");
        assert_eq!(laser.left(64, false), "1 shot");
        assert_eq!(laser.left(96, false), "2 shots");
        let shield = &KINDS[6];
        assert_eq!(shield.left(511, false), "99% charged");
        assert_eq!(shield.left(511, true), "In use · too low to restart");
        assert_eq!(shield.left(512, true), "In use");
    }

    #[test]
    fn thrust_cooling_counts_down_on_the_us_copy_outside_the_bike() {
        let mut ram = vec![0; 65536];
        ram[SCENE as usize] = STAGE_PLAY as u8;
        ram[WEAPONS as usize] = 1;
        let cooling = |ram: &[u8], us| status(ram, us).unwrap().cooling;
        assert_eq!(cooling(&ram, true), 0);
        ram[BOOST_LOCK as usize + 1] = 64;
        assert_eq!(cooling(&ram, true), 100);
        assert_eq!(cooling(&ram, false), 0);
        ram[BOOST_LOCK as usize + 1] = 1;
        assert_eq!(cooling(&ram, true), 2);
        ram[JOINED as usize + 1] = 1;
        assert_eq!(cooling(&ram, true), 0);
        ram[JOINED as usize + 1] = 0;
        ram[BIKE_STATE as usize + 1] = 1;
        assert_eq!(cooling(&ram, true), 0);
    }
}
