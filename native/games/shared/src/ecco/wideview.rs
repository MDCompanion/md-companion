// SPDX-License-Identifier: GPL-3.0-only
//! Widescreen: while Ecco swims in a level, both planes go on past the console's picture from the level's map, with the far
//! animals and objects (`objects`). Everything else keeps the console's picture.

use super::objects::Watch;
use super::{in_play, layout_row, shown, Ecco, SCREEN_HEIGHT, SCREEN_WIDTH};
use crate::Bytes;
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use std::marker::PhantomData;
use widescreen::{is_dark, Grow, Layer, Machine, Margins, Place, Round, Scene};

struct Dialogue {
    key: (i32, i32, i32),
    draw: Draw,
}

enum Draw {
    Waiting,
    Started,
    Finished,
}

pub struct Level<E> {
    grow: Grow<60>,
    dialogue: Option<Dialogue>,
    objects: Watch,
    /// For each plane `shown` before the frame.
    seen: [[i32; 2]; 2],
    game: PhantomData<E>,
}

impl<E> Default for Level<E> {
    fn default() -> Self {
        Level {
            grow: Grow::default(),
            dialogue: None,
            objects: Watch::default(),
            seen: Default::default(),
            game: PhantomData,
        }
    }
}

impl<E: Ecco> Scene for Level<E> {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let wanted = round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT);
        let good = wanted && in_play::<E>(m);
        // Only skip the usual settling time after a full new object loop in the same swim.
        // Both planes must still agree with the map, as on any other frame.
        let mut resumed = false;
        if let Some(d) = &mut self.dialogue {
            if !wanted || E::speech_key(m.ram) != Some(d.key) {
                self.dialogue = None;
            } else if matches!(d.draw, Draw::Finished) {
                resumed = good;
                d.draw = Draw::Waiting;
            }
        }
        let was_wide = self.grow.on;
        let on = self.grow.step(good, is_dark(m.vdp) || resumed, || true);
        if on && !was_wide {
            self.dialogue = None;
        }
        self.objects.before_frame::<E>(m.ram);
        if !on {
            return None;
        }
        for plane in 0..2 {
            self.seen[plane] = shown::<E>(m, plane);
            let [x, y] = E::position(m.ram, plane);
            round.layers[plane] = Layer::at(x, y);
        }
        self.objects.place::<E>(m.rom, m.ram, round);
        Some(round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT))
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        round.sprites.fill(Place::Game);
        if round.asked.displays_at_edges {
            E::move_display(m, round);
        }
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        layout_row::<E>(m.rom, m.ram, layer, self.seen[layer], x, y, row);
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        self.objects.power_on::<E>(mem, watches);
        if let Some(pc) = E::DIALOGUE {
            if E::FACTS.expect.iter().all(|&(at, word)| mem.rom().u16(at as i32) == word) {
                watches.code(pc);
            }
        }
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.objects.reached::<E>(cpu, board);
        if E::DIALOGUE == Some(cpu.pc) && self.grow.on {
            self.dialogue = E::speech_key(&board.mem.ram[..]).map(|key| Dialogue { key, draw: Draw::Waiting });
        } else if let Some(d) = &mut self.dialogue {
            if cpu.pc == E::FACTS.loop_start {
                // The text may not have reached the planes on the very next blank.
                // If play carries on without shrinking, do not keep a pass for a later scene.
                if self.grow.on {
                    self.dialogue = None;
                } else {
                    d.draw = Draw::Started;
                }
            } else if cpu.pc == E::FACTS.loop_end && matches!(d.draw, Draw::Started) {
                d.draw = Draw::Finished;
            }
        }
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.dialogue = None;
            self.objects.forget();
        }
    }
}
