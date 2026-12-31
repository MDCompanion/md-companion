// SPDX-License-Identifier: GPL-3.0-only
//! What the second screen reads from work RAM and the cartridge's own tables.

use crate::memory::*;
use shared::{Bytes, View};

/// The guns in the game's own order. The game shows them as small marks only, so the names are ours; `mark` is where the
/// mark's four tiles lie in the cartridge. `balls` is how many shots one pull sends out.
pub struct Kind {
    pub name: &'static str,
    pub does: &'static str,
    pub mark: i32,
    pub balls: i32,
}

const fn kind(name: &'static str, does: &'static str, mark: i32, balls: i32) -> Kind {
    Kind { name, does, mark, balls }
}

pub static KINDS: [Kind; 8] = [
    kind("Pistol", "The one he starts with", 0x106d48, 1),
    kind("ED gun", "A stream of bullets", 0x106dc8, 1),
    kind("Pulse gun", "Slow, with the hardest hit", 0x68d80, 1),
    kind("Rockets", "Straight ahead", 0x106ec8, 1),
    kind("White beam", "Straight ahead", 0x69400, 1),
    kind("Seekers", "Find the enemy by themselves", 0xfd178, 1),
    kind("Red laser", "Fast, straight ahead", 0x107048, 1),
    kind("Fireballs", "Three at once, spreading out", 0x68d00, 3),
];
/// The colours of the marks, from the second on, as the chip takes them.
const COLOURS: i32 = 0x1011e6;
/// The kind of thing that puts gun 1 into the free hand; the others follow.
const FIRST_PICK_UP: i32 = 0x72;
const THING_COUNT: i32 = 33;
/// A gun's mark is so many pixels across and down.
pub const MARK: i32 = 16;

#[derive(Clone)]
pub struct Gun {
    pub id: i32,
    pub name: &'static str,
    pub does: &'static str,
    /// What one hit takes, and how many go out at a time.
    pub hit: i32,
    pub balls: i32,
    /// Shots a second with fire held, and what they take in that time; tenths.
    pub speed: f64,
    pub damage: f64,
}
say::fields!(Gun { id, name, does, hit, balls, speed, damage });

#[derive(Clone)]
pub struct Status {
    pub health: i32,
    pub full: i32,
    pub lives: i32,
    pub hand: Gun,
    pub other: Gun,
    /// A gun lying in the picture now.
    pub near: Option<Gun>,
    pickup_at: Option<i32>,
    /// Only one pickup in view and three different guns.
    pub(crate) switch_choice: bool,
}
say::fields!(Status { health, full, lives, hand, other, near });

#[derive(Clone, Default)]
pub struct Seen {
    /// None where no status display stands: before the first level, and between two.
    pub game: Option<Status>,
}
say::fields!(Seen { game });

pub fn gun(rom: &[u8], id: i32) -> Gun {
    let Kind { name, does, balls, .. } = KINDS[id as usize];
    let hit = rom.u8(HITS + id);
    // The game counts the wait down to 0 and shoots on the next turn; it takes a turn a picture, 50 a second in Europe.
    let pictures = if rom.u8(0x1f0) == i32::from(b'E') { 50.0 } else { 60.0 };
    let speed = pictures / f64::from(rom.u8(WAITS + id) + 1);
    let tenths = |n: f64| (n * 10.0).round() / 10.0;
    Gun { id, name, does, hit, balls, speed: tenths(speed), damage: tenths(speed * f64::from(hit * balls)) }
}

/// The colours of a gun's mark, 0xRRGGBB, None where it is open.
pub fn mark_pixels(rom: &[u8], id: i32) -> Vec<Option<u32>> {
    let mark = KINDS[id as usize].mark;
    let pixel = |n: i32| {
        let (x, y) = (n % MARK, n / MARK);
        // Two tiles down, then the two beside them.
        let two = rom.u8(mark + (x >> 3) * 64 + y * 4 + ((x & 7) >> 1));
        let ink = if x & 1 != 0 { two & 15 } else { two >> 4 };
        (ink != 0).then(|| {
            let colour = rom.u16(COLOURS + (ink - 1) * 2);
            let part = |shift: i32| (colour >> shift & 7) as u32 * 36;
            part(1) << 16 | part(5) << 8 | part(9)
        })
    };
    (0..MARK * MARK).map(pixel).collect()
}

fn pickup(ram: &[u8], at: i32) -> Option<i32> {
    let id = ram.u8(at) - FIRST_PICK_UP + 1;
    let x = ram.u16(at + 2) - ram.u16(CAMERA_X);
    let y = ram.u16(at + 4) - ram.u16(CAMERA_Y) - 0x100;
    ((1..KINDS.len() as i32).contains(&id) && x > -16 && x < 320 && y > -32 && y < 224).then_some(id)
}

impl Seen {
    /// A paused page can reopen before the next full read. Recheck only the
    /// recorded pickup and the pair it was compared with, never search for a new one.
    pub(crate) fn expire_offer(&mut self, ram: &[u8], guns: &[Gun]) {
        let Some(game) = &mut self.game else { return };
        let (Some(at), Some(near)) = (game.pickup_at, &game.near) else { return };
        let hand = ram.u8(HAND);
        if hand <= 1 {
            let mine = ram.u8(GUNS + hand);
            let spare = ram.u8(GUNS + (hand ^ 1));
            if (mine, spare) != (game.hand.id, game.other.id) {
                if let (Some(a), Some(b)) = (guns.get(mine as usize), guns.get(spare as usize)) {
                    game.hand = a.clone();
                    game.other = b.clone();
                }
            } else if pickup(ram, at) == Some(near.id) && (!game.switch_choice || (ram.u8(HEALTH) > 0 && ram.u8(FLIES) == 0)) {
                return;
            }
        }
        game.near = None;
        game.switch_choice = false;
    }
}

pub fn status(ram: &[u8], rom: &[u8]) -> Option<Status> {
    let (full, health) = (ram.u8(FULL_HEALTH), ram.u8(HEALTH));
    let shown = DISPLAY.iter().zip((SPRITES..).step_by(2)).all(|(&part, at)| ram.u16(at) == part);
    if full == 0 || health > full || !shown {
        return None;
    }
    let selected = ram.u8(HAND);
    let hand = selected & 1;
    let (mine, other) = (ram.u8(GUNS + hand), ram.u8(GUNS + (hand ^ 1)));
    let kinds = KINDS.len() as i32;
    if mine >= kinds || other >= kinds {
        return None;
    }
    let mut pickups = (0..THING_COUNT).map(|i| THINGS + i * THING_SIZE).filter_map(|at| Some((at, pickup(ram, at)?)));
    let (pickup_at, near) = pickups.next_back().unzip();
    let switch_choice = near.is_some_and(|id| id != mine && id != other)
        && mine != other
        && selected == hand
        && health > 0
        && ram.u8(FLIES) == 0
        && pickups.next().is_none();
    Some(Status {
        health,
        full,
        lives: ram.u8(LIVES),
        hand: gun(rom, mine),
        other: gun(rom, other),
        near: near.map(|id| gun(rom, id)),
        pickup_at,
        switch_choice,
    })
}

#[derive(Default)]
pub struct Reader {
    /// Whether the cartridge is one that is read, once looked at.
    pub(crate) known: Option<bool>,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let known = *self.known.get_or_insert_with(|| known_code(rom));
        Seen { game: known.then(|| status(ram, rom)).flatten() }
    }
}
