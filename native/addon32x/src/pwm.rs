// SPDX-License-Identifier: GPL-3.0-only
//! The 32X's two pulse-width sound channels, turned into samples at the console's own rate. From Sega's 32X Hardware
//! Manual: one count is one SH-2 cycle, a pulse lasts "cycle register less one" counts, each channel queues up to three
//! widths, and every n-th pulse asks for an interrupt.

use mdengine::state::keep;
use std::collections::VecDeque;

/// Loudness of a full-width pulse against the console's own sound (-1 to 1). A choice: no public source gives a figure.
const GAIN: f32 = 1.0;
/// The most samples that wait to be taken.
const MOST: usize = 0x1000;
/// Silence ahead of the first sample, because the console's sound may be a sample ahead when a frame ends.
const LEAD: usize = 2;
/// What is left after a sample's rounding, in cycles.
const SLACK: f64 = 1e-6;

pub struct Pwm {
    control: u32,
    cycle: u32,
    /// The widths queued by each channel, how many, and the width being played.
    fifo: [[u16; 3]; 2],
    count: [usize; 2],
    width: [u32; 2],
    /// Cycles into the current pulse, and pulses since the last interrupt.
    counter: u32,
    timer: u32,
    /// SH-2 cycles per output sample.
    period: f64,
    /// The sample in progress: cycles so far, and the sum of its levels.
    filled: f64,
    sum: [f64; 2],
    /// The slow average of the level, which is taken off because a pulse has only one side.
    rest: [f32; 2],
    out: VecDeque<[f32; 2]>,
}

keep!(Pwm: control, cycle, fifo, count, width, counter, timer);

impl Pwm {
    pub fn new() -> Pwm {
        let mut pwm = Pwm {
            control: 0,
            cycle: 0,
            fifo: [[0; 3]; 2],
            count: [0; 2],
            width: [0; 2],
            counter: 0,
            timer: 0,
            period: 1.0,
            filled: 0.0,
            sum: [0.0; 2],
            rest: [0.0; 2],
            out: VecDeque::new(),
        };
        pwm.forget_sound();
        pwm
    }

    pub fn set_sample_period(&mut self, cycles: f64) {
        self.period = cycles;
    }

    /// Drops the samples that wait: they belong to the time before a state was loaded.
    pub fn forget_sound(&mut self) {
        self.out.clear();
        self.out.resize(LEAD, [0.0; 2]);
    }

    /// Whether the timer's interrupt comes with a request for DMA.
    pub fn asks_dma(&self) -> bool {
        self.control & 0x80 != 0
    }

    /// `o` from $30 to $38.
    pub fn read(&self, o: u32) -> u32 {
        let [a, b] = self.count;
        let (full, empty) = match o {
            0x30 => return self.control,
            0x32 => return self.cycle,
            0x34 => (a == 3, a == 0),
            0x36 => (b == 3, b == 0),
            _ => (a == 3 || b == 3, a == 0 && b == 0),
        };
        (full as u32) << 15 | (empty as u32) << 14
    }

    pub fn write(&mut self, o: u32, v: u32) {
        match o {
            0x30 => self.control = v & 0x0f8f,
            0x32 => self.cycle = v & 0xfff,
            _ => {
                if o != 0x36 {
                    self.push(0, v);
                }
                if o != 0x34 {
                    self.push(1, v);
                }
            }
        }
    }

    /// From the 68000's side only where each channel goes can be set: the timer and its DMA are the SH-2s'.
    pub fn write_speakers(&mut self, v: u32) {
        self.write(0x30, self.control & !15 | v & 15);
    }

    /// A full queue loses its oldest width.
    fn push(&mut self, c: usize, v: u32) {
        let queue = &mut self.fifo[c];
        if self.count[c] >= 3 {
            queue.copy_within(1.., 0);
            self.count[c] = 2;
        }
        // Like the cycle, a width lasts one count less than is written: 0 is the longest.
        queue[self.count[c]] = (v.wrapping_sub(1) & 0xfff) as u16;
        self.count[c] += 1;
    }

    /// Runs both channels for `cycles`. Returns how many times the timer came round.
    pub fn advance(&mut self, mut cycles: u32) -> u32 {
        let on = self.control & 0x0f != 0;
        let pulse = self.cycle.wrapping_sub(1) & 0xfff;
        // A cycle of 1 stops the timer, the queues and the sound.
        if !on || pulse == 0 {
            self.emit(cycles, [0.0; 2]);
            return 0;
        }
        let mut rounds = 0;
        while cycles > 0 {
            let span = cycles.min(pulse.saturating_sub(self.counter).max(1));
            self.emit(span, self.levels(pulse));
            cycles -= span;
            self.counter += span;
            if self.counter < pulse {
                continue;
            }
            self.counter = 0;
            for c in 0..2 {
                if self.count[c] > 0 {
                    self.width[c] = self.fifo[c][0] as u32;
                    self.fifo[c].copy_within(1.., 0);
                    self.count[c] -= 1;
                }
            }
            self.timer += 1;
            let every = match self.control >> 8 & 15 {
                0 => 16,
                every => every,
            };
            if self.timer >= every {
                self.timer = 0;
                rounds += 1;
            }
        }
        rounds
    }

    /// Each speaker can take its own channel, the other one, or none.
    fn levels(&self, pulse: u32) -> [f64; 2] {
        let [a, b] = self.width.map(|width| width.min(pulse) as f64 / pulse as f64);
        let take = |way: u32, own: f64, other: f64| match way & 3 {
            1 => own,
            2 => other,
            _ => 0.0,
        };
        [take(self.control, a, b), take(self.control >> 2, b, a)]
    }

    /// Adds `span` cycles of a level to the samples being made.
    fn emit(&mut self, span: u32, level: [f64; 2]) {
        let mut span = span as f64;
        while span > 0.0 {
            let part = span.min(self.period - self.filled);
            self.sum = [self.sum[0] + level[0] * part, self.sum[1] + level[1] * part];
            self.filled += part;
            span -= part;
            if self.filled < self.period - SLACK {
                return;
            }
            self.filled = 0.0;
            let sample = std::mem::take(&mut self.sum).map(|sum| (sum / self.period) as f32 * GAIN);
            for (rest, now) in self.rest.iter_mut().zip(sample) {
                *rest += (now - *rest) * 0.0005; // about 4 Hz
            }
            if self.out.len() == MOST {
                self.out.pop_front();
            }
            self.out.push_back([sample[0] - self.rest[0], sample[1] - self.rest[1]]);
        }
    }

    /// Adds the waiting samples to the console's.
    pub fn mix(&mut self, left: &mut [f32], right: &mut [f32]) {
        let count = left.len().min(self.out.len());
        for (at, own) in self.out.drain(..count).enumerate() {
            left[at] = (left[at] + own[0]).clamp(-1.0, 1.0);
            right[at] = (right[at] + own[1]).clamp(-1.0, 1.0);
        }
    }
}
