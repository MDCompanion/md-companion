// SPDX-License-Identifier: GPL-3.0-only
//! One button for the somersault, always by the game's own jump button. The game takes the second press only in a jump
//! that still rises and has come 88 pixels above where it began ($B9AC in revision 03), which a jump reaches only with the
//! button held. So the extra button holds the jump through its rise, lets go, and presses again once the game would take
//! the press. It has no place on the pad until the player gives it one. Player 1 only.

use crate::pieces::same_code;
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;

/// As `Genesis::set_buttons` takes them.
const DOWN: u32 = 1 << 1;
const B: u32 = 1 << 4;
const C: u32 = 1 << 5;
const A: u32 = 1 << 6;
const START: u32 = 1 << 7;
const X: u32 = 1 << 10;

/// What the game is doing: 2 is a stage.
const DOING: i32 = 0xe100;
const STAGE: i32 = 2;
/// The control type of the game's options, 0 to 3, and the pad's button that jumps in each.
const CONTROL: i32 = 0xff36;
const JUMPS: [u32; 4] = [C, B, A, B];
/// The buttons as the game read them last, put in one order whatever the control type: bit 5 is the jump.
const READ: i32 = 0xe108;
const READ_JUMP: i32 = 0x20;
/// The player's thing: its flags (bit 5: no somersault to be had, bit 6: in the air), place down the stage, speed down
/// in whole pixels, the place the jump began at, and life.
const FLAGS: i32 = 0xc003;
const SPENT: i32 = 0x20;
const AIR: i32 = 0x40;
const DOWN_AT: i32 = 0xc014;
const SPEED: i32 = 0xc01c;
const FROM: i32 = 0xc034;
const LIFE: i32 = 0xc03e;
/// The game's own figure for how far above `FROM` the second press counts.
const HIGH: i32 = 0x58;
/// A jump starts with 4 pixels up a turn and keeps that while the held button lifts it. At 3 the lift is over for sure.
const RISE: i32 = -4;
const LIFTED: i32 = -3;
/// The press is made near the top: 2 pixels up a turn or less.
const NEAR_TOP: i32 = -2;
/// Frames given to leave the ground, and for the game to read the second press.
const LEAVE: u32 = 30;
const HEARD: u32 = 6;

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |rom| same_code(rom).then(|| Box::<Somersault>::default() as Box<dyn Hand>),
};

#[derive(Default, Clone, Copy)]
enum Phase {
    #[default]
    Idle,
    /// The button is a plain jump button: pressed in the air, or with Down.
    Plain,
    Jumps { frames: u32, risen: bool },
    LetGo,
    Again(u32),
}

#[derive(Default)]
struct Somersault {
    phase: Phase,
    was: bool,
    life: i32,
}

impl Somersault {
    fn give(&mut self, ram: &[u8], held: u32) -> u32 {
        let pressed = held & X != 0;
        let new = pressed && !self.was;
        self.was = pressed;
        let control = ram.u16(CONTROL) as usize;
        let Some(&jump) = JUMPS.get(control).filter(|_| ram.u16(DOING) == STAGE && held & START == 0) else {
            self.phase = Phase::Idle;
            return 0;
        };
        let air = ram.u8(FLAGS) & AIR != 0;
        let speed = ram.s16(SPEED);
        if new {
            self.life = ram.u8(LIFE);
            self.phase = if air || held & DOWN != 0 { Phase::Plain } else { Phase::Jumps { frames: 0, risen: false } };
        }
        if ram.u8(LIFE) < self.life && !matches!(self.phase, Phase::Plain) {
            self.phase = Phase::Idle;
        }
        let (phase, out) = match self.phase {
            Phase::Idle => (Phase::Idle, 0),
            Phase::Plain if pressed => (Phase::Plain, jump),
            Phase::Plain => (Phase::Idle, 0),
            Phase::Jumps { frames, risen } => {
                let risen = risen || (air && speed <= RISE);
                if (risen && !air) || (!risen && frames >= LEAVE) {
                    (Phase::Idle, 0)
                } else if risen && speed >= LIFTED {
                    (Phase::LetGo, 0)
                } else {
                    (Phase::Jumps { frames: frames + 1, risen }, jump)
                }
            }
            // At the top, or fallen or landed before it was high enough.
            Phase::LetGo if !air || speed >= 0 => (Phase::Idle, 0),
            Phase::LetGo => {
                let ready = speed >= NEAR_TOP
                    && ram.s16(DOWN_AT) <= ram.s16(FROM) - HIGH
                    && ram.u8(FLAGS) & SPENT == 0
                    && ram.u8(READ) & READ_JUMP == 0;
                if ready {
                    (Phase::Again(0), jump)
                } else {
                    (Phase::LetGo, 0)
                }
            }
            Phase::Again(frames) if frames >= HEARD || ram.u8(READ) & READ_JUMP != 0 => (Phase::Idle, 0),
            Phase::Again(frames) => (Phase::Again(frames + 1), jump),
        };
        self.phase = phase;
        out
    }
}

impl Hand for Somersault {
    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        self.give(now.m.ram, held)
    }

    /// The game reads three buttons only: the fourth is this hand's.
    fn without(&self) -> u32 {
        X
    }

    fn cancel(&mut self) {
        // A button still held starts nothing until it is pressed anew.
        *self = Somersault { was: true, ..Somersault::default() };
    }

    fn said(&mut self) -> Option<String> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn put(ram: &mut [u8], at: i32, word: i32) {
        ram[at as usize..][..2].copy_from_slice(&(word as u16).to_be_bytes());
    }

    #[test]
    fn one_press_jumps_and_presses_again_near_the_top() {
        let mut ram = vec![0; 0x10000];
        put(&mut ram, DOING, STAGE);
        put(&mut ram, CONTROL, 2);
        put(&mut ram, FROM, 200);
        put(&mut ram, DOWN_AT, 200);
        let mut hand = Somersault::default();
        assert_eq!(hand.give(&ram, X), A);
        ram[FLAGS as usize] = AIR as u8;
        put(&mut ram, SPEED, -4);
        assert_eq!(hand.give(&ram, 0), A);
        put(&mut ram, SPEED, -3);
        assert_eq!(hand.give(&ram, 0), 0);
        // Near the top, but not yet high enough.
        put(&mut ram, SPEED, -2);
        put(&mut ram, DOWN_AT, 113);
        assert_eq!(hand.give(&ram, 0), 0);
        put(&mut ram, DOWN_AT, 112);
        assert_eq!(hand.give(&ram, 0), A);
        ram[READ as usize] = READ_JUMP as u8;
        assert_eq!([hand.give(&ram, 0), hand.give(&ram, 0)], [0, 0]);
    }

    #[test]
    fn a_hit_or_a_press_in_the_air_gets_no_second_press() {
        let mut ram = vec![0; 0x10000];
        put(&mut ram, DOING, STAGE);
        ram[LIFE as usize] = 8;
        let mut hand = Somersault::default();
        assert_eq!(hand.give(&ram, X), C);
        ram[LIFE as usize] = 6;
        assert_eq!(hand.give(&ram, 0), 0);
        ram[FLAGS as usize] = AIR as u8;
        assert_eq!([hand.give(&ram, X), hand.give(&ram, X), hand.give(&ram, 0)], [C, C, 0]);
    }
}
