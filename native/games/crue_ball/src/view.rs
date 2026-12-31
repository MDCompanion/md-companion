// SPDX-License-Identifier: GPL-3.0-only
//! What the Table page is given from work RAM: what to hit next, and where the ball and the creatures are.

use crate::mission::{mission, Mission};
use crate::picture::family;
use crate::table::*;
use shared::{Bytes, View};

#[derive(Clone, Debug, PartialEq)]
pub struct Creature {
    /// The first kind of its family.
    pub is: i32,
    pub x: i32,
    pub y: i32,
}
say::fields!(Creature { is, x, y });

#[derive(Clone, Default)]
pub struct Seen {
    pub mission: Option<Mission>,
    /// Another picture is up on the console: a bonus stage.
    pub away: bool,
    /// Current ball on the level 7 bonus table, only while in play.
    pub bonus_ball: Option<i32>,
    pub ball: Option<Spot>,
    pub creatures: Vec<Creature>,
}
say::fields!(Seen { mission, away, bonus_ball, ball, creatures });

/// Frames without a ball after which the game is taken to be over; between two balls it is far less.
const OVER: u64 = 600;

#[derive(Default)]
pub struct Reader {
    known: Option<bool>,
    mission: Option<Mission>,
    seen: u64,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> Seen {
        if !*self.known.get_or_insert_with(|| same_code(rom)) {
            return Seen::default();
        }
        let away = ram.u8(AWAY) != 0;
        let now = mission(ram, rom);
        let mut creatures = Vec::new();
        if now.is_some() {
            for thing in things(ram) {
                if let Some(is) = family(thing.kind) {
                    if is != 1 && thing.x > 0 && thing.x < WIDTH && thing.y > 0 && thing.y < HEIGHT {
                        creatures.push(Creature { is, x: thing.x, y: thing.y });
                    }
                }
            }
            self.seen = frame;
            self.mission = now;
        } else if away
            || frame < self.seen
            || frame - self.seen > OVER
            || self.mission.as_ref().is_some_and(|m| m.level != ram.u16(LEVEL) + 1)
        {
            // Keep the last goals between balls only on the same table.
            self.mission = None;
        }
        // Only state $94 counts misses past the left edge. The third ends the bonus ($64E8E).
        let bonus_ball = if away && ram.u16(LEVEL) == 6 && ram.u16(0x83fe) == 0x94 && ball(ram).is_some() {
            let misses = ram.u16(0x83f2);
            (misses < 3).then_some(misses + 1)
        } else {
            None
        };
        Seen { mission: self.mission.clone(), away, bonus_ball, ball: if away { None } else { ball(ram) }, creatures }
    }
}
