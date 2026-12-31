// SPDX-License-Identifier: GPL-3.0-only
//! Turns sound made at one rate into samples at the console's own: each is the average of what sounds during it.

use crate::CLOCK;
use mdengine::sound::SAMPLE_RATE;
use std::collections::VecDeque;

/// The length of a sample, in cycles of the Sega CD's clock.
const PERIOD: f64 = CLOCK as f64 / SAMPLE_RATE as f64;
/// The most samples that wait to be taken.
const MOST: usize = 0x1000;
/// Silence ahead of the first sample, because the console's sound may be a sample ahead when a frame ends.
const LEAD: usize = 2;
/// What is left after a sample's rounding, in cycles.
const SLACK: f64 = 1e-6;

pub struct Output {
    /// The sample in progress: cycles so far, and the sum of its levels.
    filled: f64,
    sum: [f64; 2],
    ready: VecDeque<[f32; 2]>,
}

impl Output {
    pub fn new() -> Output {
        Output { filled: 0.0, sum: [0.0; 2], ready: VecDeque::from([[0.0; 2]; LEAD]) }
    }

    /// The left and right level for the next `cycles`.
    pub fn push(&mut self, level: [f32; 2], mut cycles: f64) {
        while cycles > SLACK {
            let part = cycles.min(PERIOD - self.filled);
            for (sum, level) in self.sum.iter_mut().zip(level) {
                *sum += level as f64 * part;
            }
            self.filled += part;
            cycles -= part;
            if self.filled < PERIOD - SLACK {
                return;
            }
            self.filled = 0.0;
            if self.ready.len() == MOST {
                self.ready.pop_front();
            }
            self.ready.push_back(std::mem::take(&mut self.sum).map(|sum| (sum / PERIOD) as f32));
        }
    }

    /// Adds the waiting samples to the console's.
    pub fn mix(&mut self, left: &mut [f32], right: &mut [f32]) {
        let count = left.len().min(self.ready.len());
        for (at, own) in self.ready.drain(..count).enumerate() {
            left[at] = (left[at] + own[0]).clamp(-1.0, 1.0);
            right[at] = (right[at] + own[1]).clamp(-1.0, 1.0);
        }
    }
}
