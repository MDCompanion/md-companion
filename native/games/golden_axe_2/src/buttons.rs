// SPDX-License-Identifier: GPL-3.0-only
//! Running on one button. The game runs on a second press of left or right soon after the first (within 20 turns, the
//! test from $650). With the Tweak on, holding Run with a side makes those presses with the game's own buttons: let go,
//! press, let go, and hold. Player 1 only. A run that ends by itself is not started again, and after two tries without a
//! run the side is left alone, until Run or the side is pressed anew. Another action in between allows a new run.

use crate::status::view;
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;

const LEFT: u32 = 1 << 2;
const RIGHT: u32 = 1 << 3;
/// The app's own button, which the game never reads.
const RUN: u32 = 1 << 10;
/// Where the Tweak leaves its mark: two spaces of the header's title, outside what the checksum covers.
pub const MARK: usize = 0x140;
pub const ON: [u8; 2] = [0x20, 0x31];
/// Frames of each part.
const STEP: u32 = 4;
/// Frames before it tries again, if the game has not begun to run.
const AGAIN: u32 = 40;
/// The count at which it has tried twice.
const TRIED: u32 = 2 * AGAIN;
/// The game's actions for walking or standing, and for running.
const WALKS: i32 = 0;
const RUNS: i32 = 8;
/// Player 1's record, its action (0 walks or stands, 8 runs), and the flags whose bit 2 the game asks before a run.
const BODY: i32 = 0x7f4;
const ACTION: i32 = BODY + 0x85;
const FLAGS: i32 = BODY + 1;
/// Part of the game's own count between the two presses.
const PRESSES: usize = 0x674;
const CODE: [u8; 10] = [0x52, 0x28, 0x00, 0x87, 0x0c, 0x28, 0x00, 0x14, 0x00, 0x87];

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |rom| known(rom).then(|| Box::<Run>::default() as Box<dyn Hand>),
};

fn known(rom: &[u8]) -> bool {
    rom.get(PRESSES..PRESSES + CODE.len()) == Some(&CODE[..])
}

fn able(ram: &[u8]) -> bool {
    view(ram).is_some_and(|v| v.players.iter().any(|p| p.number == 1))
        && ram.u8(BODY) != 0
        && ram.u8(FLAGS) & 4 != 0
}

fn state(ram: &[u8]) -> i32 {
    ram.u8(ACTION)
}

#[derive(Default)]
struct Run {
    side: u32,
    frames: u32,
    /// The game was already running when this side was pressed: that run is not the side's own.
    old: bool,
    without: u32,
}

impl Run {
    /// What the game is not to see of `held`.
    fn see(&mut self, rom: &[u8], ram: &[u8], held: u32) -> u32 {
        if rom.get(MARK..MARK + 2) != Some(&ON[..]) {
            (self.side, self.frames) = (0, 0);
            return 0;
        }
        let side = held & (LEFT | RIGHT);
        let state = state(ram);
        if side != self.side {
            (self.side, self.frames, self.old) = (side, 0, state == RUNS);
        }
        self.old &= state == RUNS;
        if held & RUN == 0 || (side != LEFT && side != RIGHT) || (state != WALKS && state != RUNS) {
            self.frames = 0;
            return RUN;
        }
        if state == RUNS {
            // Once this run ends by itself, the side is left alone.
            if !self.old {
                self.frames = TRIED;
            }
            return RUN;
        }
        if self.frames >= TRIED || !able(ram) {
            return RUN;
        }
        let part = self.frames % AGAIN / STEP;
        self.frames += 1;
        if part == 0 || part == 2 {
            RUN | side
        } else {
            RUN
        }
    }
}

impl Hand for Run {
    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        self.without = self.see(now.m.rom, now.m.ram, held);
        0
    }

    fn without(&self) -> u32 {
        self.without
    }

    fn cancel(&mut self) {
        *self = Run::default();
    }

    fn said(&mut self) -> Option<String> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn run_and_a_side_press_it_twice() {
        let mut rom = vec![0; 0x200];
        rom[MARK..MARK + 2].copy_from_slice(&ON);
        let mut ram = vec![0; 0x10000];
        // A fight with player 1 standing.
        ram[0x1fed] = 14;
        ram[BODY as usize + 0x8c] = 1;
        ram[BODY as usize] = 1;
        ram[FLAGS as usize] = 4;
        let mut run = Run::default();
        let seen: Vec<_> = (0..14).map(|_| (RUN | LEFT) & !run.see(&rom, &ram, RUN | LEFT)).collect();
        assert_eq!(seen, [0, 0, 0, 0, 4, 4, 4, 4, 0, 0, 0, 0, 4, 4]);
        // Once it runs, the side stays held.
        ram[ACTION as usize] = 8;
        assert_eq!(run.see(&rom, &ram, RUN | LEFT), RUN);
        // The run ends by itself: the side is left alone.
        ram[ACTION as usize] = 0;
        assert!((0..100).all(|_| run.see(&rom, &ram, RUN | LEFT) == RUN));
        // After another action it tries again, twice if no run begins.
        ram[ACTION as usize] = 2;
        run.see(&rom, &ram, RUN | LEFT);
        ram[ACTION as usize] = 0;
        let taken: Vec<_> = (0..100).map(|_| run.see(&rom, &ram, RUN | LEFT) != RUN).collect();
        assert_eq!(taken.iter().filter(|&&taken| taken).count(), 16);
        assert!(taken[80..].iter().all(|&taken| !taken));
        // Pressed anew.
        run.see(&rom, &ram, LEFT);
        assert_eq!(run.see(&rom, &ram, RUN | LEFT), RUN | LEFT);
        // Without the Tweak nothing is taken.
        assert_eq!(run.see(&[0; 0x200], &ram, RUN | LEFT), 0);
    }
}
