// SPDX-License-Identifier: GPL-3.0-only
//! Dynamic rate control: frames follow the screen's refresh rate, so the sound is resampled by up to one percent, to keep
//! the device's buffer short and evenly filled.

/// The lowest and the highest target for the pairs waiting when the next frame's sound comes: 15 and 60 ms.
const LEAST: usize = 720;
const MOST: usize = 2880;
/// Added to the target after each underrun.
const MORE: usize = 240;
/// Fewer pairs than this mean a buffer underrun, or one that is about to happen.
const UNDERRUN: usize = 120;
/// The pairs of one frame at 60 frames a second.
const BLOCK: usize = 800;
/// The pairs that let one frame at 50 frames a second come a whole frame late.
const LATE: usize = 961 + UNDERRUN;
/// The pairs over which sound fades in or out round a silence: 3 ms.
const FADE: usize = 144;
/// The smallest capacity a device must have.
pub const LEAST_CAPACITY: usize = LEAST + 2 * BLOCK;
/// The capacity to ask the device for.
pub const CAPACITY: usize = MOST + 3 * BLOCK;

pub struct Reserve {
    target: usize,
    /// The largest target this device has room for.
    most: usize,
    /// The device has just resumed, so few waiting pairs do not mean that frames are late.
    resumed: bool,
    average: f32,
    /// The last pair of the previous block, and the resampler's position between that one and the next.
    before: [i16; 2],
    at: f32,
    /// The pairs that still have to fade in.
    fade: usize,
    out: Vec<[i16; 2]>,
}

impl Default for Reserve {
    fn default() -> Reserve {
        Reserve { target: LEAST, most: MOST, resumed: false, average: LEAST as f32, before: [0; 2], at: 0.0, fade: 0, out: Vec::new() }
    }
}

impl Reserve {
    /// Starts again for a new device, which takes `burst` pairs at once and holds `capacity`.
    pub fn opened(&mut self, burst: usize, capacity: usize) {
        self.most = capacity.saturating_sub(2 * BLOCK).clamp(LEAST, MOST);
        self.target = (LEAST + 2 * burst).max(LATE + burst).min(self.most);
        self.average = self.target as f32;
        self.fade = FADE;
    }

    /// The device continues after a pause, or after frames without sound.
    pub fn resumed(&mut self) {
        self.resumed = true;
    }

    /// The buffer size the device should use, in pairs. It starts full of silence, which is soon played.
    pub fn room(&self) -> usize {
        self.target + 2 * BLOCK
    }

    /// Resamples the pairs of a frame for the device, in which `left` pairs still wait. Empty if too many wait.
    pub fn take(&mut self, sound: &[[i16; 2]], left: usize) -> &[[i16; 2]] {
        self.out.clear();
        if sound.is_empty() || left > MOST + BLOCK {
            return &self.out;
        }
        let resumed = core::mem::take(&mut self.resumed) && left < self.target;
        if left < UNDERRUN && !resumed {
            self.target = (self.target + MORE).min(self.most);
        }
        // Silence only once the device has nothing left. While pairs wait, the sound simply follows them.
        if left == 0 || resumed {
            self.average = self.target as f32;
            self.out.resize(self.target.saturating_sub(left), [0; 2]);
            if left > 0 {
                // The sound still waiting does not end with a step.
                let n = self.out.len().min(FADE);
                for (i, pair) in self.out[..n].iter_mut().enumerate() {
                    *pair = scaled(self.before, n - 1 - i, n);
                }
            }
            self.fade = FADE;
        } else {
            self.average += (left as f32 - self.average) * 0.03;
        }
        let target = self.target as f32;
        let step = 1.0 + 0.01 * ((self.average - target) / target).clamp(-1.0, 1.0);
        let silence = self.out.len();
        let mut at = self.at;
        while at < sound.len() as f32 {
            let i = at as usize;
            let part = at - i as f32;
            let (from, to) = (if i == 0 { self.before } else { sound[i - 1] }, sound[i]);
            self.out.push([0, 1].map(|side| {
                let from = from[side] as f32;
                (from + (to[side] as f32 - from) * part) as i16
            }));
            at += step;
        }
        self.at = at - sound.len() as f32;
        self.before = sound[sound.len() - 1];
        for pair in self.out[silence..].iter_mut().take(self.fade) {
            *pair = scaled(*pair, FADE - self.fade, FADE);
            self.fade -= 1;
        }
        &self.out
    }
}

/// The pair at `part` of `whole` of its level.
fn scaled(pair: [i16; 2], part: usize, whole: usize) -> [i16; 2] {
    pair.map(|side| (side as i32 * part as i32 / whole as i32) as i16)
}

/// The most pairs kept for a device that does not take all at once.
const KEPT: usize = 2 * BLOCK;

/// Pairs the device did not accept at once. They are written first the next time, so that no write has to block.
#[derive(Default)]
pub struct Pending {
    pairs: Vec<[i16; 2]>,
    /// Pairs dropped since the start.
    dropped: u64,
}

impl Pending {
    /// Writes the pending pairs, then `sound`. `device` returns how many pairs it took, or an error below 0. So does this, for
    /// both together.
    pub fn write(&mut self, sound: &[[i16; 2]], mut device: impl FnMut(&[[i16; 2]]) -> i32) -> i32 {
        let mut taken = 0;
        if !self.pairs.is_empty() {
            taken = device(&self.pairs);
            self.pairs.drain(..(taken.max(0) as usize).min(self.pairs.len()));
        }
        let mut left = sound;
        if taken >= 0 && self.pairs.is_empty() && !sound.is_empty() {
            let new = device(sound);
            left = &sound[(new.max(0) as usize).min(sound.len())..];
            taken = if new < 0 { new } else { taken + new };
        }
        let (kept, dropped) = left.split_at(left.len().min(KEPT - self.pairs.len()));
        self.pairs.extend_from_slice(kept);
        self.lost(dropped.len());
        taken
    }

    /// How many pairs are pending.
    pub fn waiting(&self) -> usize {
        self.pairs.len()
    }

    /// Drops the pending pairs, because the device is gone.
    pub fn clear(&mut self) {
        self.lost(self.pairs.len());
        self.pairs.clear();
    }

    /// Counts pairs that were dropped.
    pub fn lost(&mut self, pairs: usize) {
        self.dropped += pairs as u64;
    }

    pub fn dropped(&self) -> u64 {
        self.dropped
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_a_device_does_not_take_goes_first_the_next_time() {
        let sound: Vec<[i16; 2]> = (0..8000).map(|n| [n; 2]).collect();
        let (mut pending, mut heard) = (Pending::default(), Vec::new());
        // The device takes a whole block, a part, nothing, then more than one block, in turn.
        for (n, block) in sound.chunks(800).enumerate() {
            let mut room = [1600, 500, 0, 2400][n % 4];
            pending.write(block, |pairs| {
                let taken = pairs.len().min(room);
                room -= taken;
                heard.extend_from_slice(&pairs[..taken]);
                taken as i32
            });
        }
        pending.write(&[], |pairs| {
            heard.extend_from_slice(pairs);
            pairs.len() as i32
        });
        assert!(heard == sound && pending.dropped() == 0 && pending.waiting() == 0);

        // A device that takes nothing any more: a limited amount is kept, and the rest is counted as dropped.
        (0..5).for_each(|_| assert_eq!(pending.write(&sound[..800], |_| 0), 0));
        assert_eq!((pending.waiting(), pending.dropped()), (KEPT, 4000 - KEPT as u64));
        assert_eq!(pending.write(&sound[..800], |_| -1), -1);
        pending.clear();
        assert_eq!((pending.waiting(), pending.dropped()), (0, 4800));
    }

    /// Plays frames of `frame` pairs (801 at 60 a second, 961 at 50) on a device that takes `burst` pairs at a time and
    /// holds `capacity`. Every `late`th frame comes together with the next. Returns the most and the fewest pairs that
    /// waited after frame 2000, the underruns, and the silent pairs put in after frame 2000.
    fn play(burst: usize, late: usize, frame_pairs: usize, capacity: usize) -> (usize, usize, usize, usize) {
        let mut reserve = Reserve::default();
        reserve.opened(burst, capacity);
        let sound = vec![[1000, -1000]; frame_pairs];
        let mut silent = 0;
        let mut waiting = reserve.room();
        let (mut most, mut least, mut underruns, mut clock) = (0, usize::MAX, 0, 0);
        for frame in 0..20_000 {
            clock += frame_pairs - 1;
            let played = clock / burst * burst;
            clock -= played;
            if waiting < played {
                underruns += 1;
            }
            waiting = waiting.saturating_sub(played);
            let held = |f: usize| late > 0 && f % late == 0;
            if held(frame) {
                continue;
            }
            for _ in 0..1 + (frame > 0 && held(frame - 1)) as usize {
                let out = reserve.take(&sound, waiting);
                waiting += out.len();
                if frame > 2000 {
                    silent += out.iter().filter(|&&pair| pair == [0, 0]).count();
                }
            }
            if frame > 2000 {
                most = most.max(waiting);
                least = least.min(waiting);
            }
        }
        (most, least, underruns, silent)
    }

    #[test]
    fn the_reserve_stays_short_and_steady() {
        for burst in [96, 192, 480] {
            let (most, least, underruns, _) = play(burst, 0, 801, CAPACITY);
            assert!(underruns == 0 && most < LATE + 4 * burst + BLOCK + 200 && least > BLOCK, "{burst}: {most} {least} {underruns}");
        }
    }

    #[test]
    fn it_grows_until_late_frames_are_not_heard() {
        let (most, _, underruns, _) = play(192, 100, 801, CAPACITY);
        assert!(underruns <= 3 && most < CAPACITY, "{most} {underruns}");
    }

    #[test]
    fn a_frame_a_whole_frame_late_is_not_heard_on_a_small_device() {
        for frame in [801, 961] {
            let (_, _, underruns, silent) = play(96, 100, frame, 3072);
            assert!(underruns == 0 && silent == 0, "{frame}: {underruns} {silent}");
        }
    }

    #[test]
    fn silence_comes_only_to_a_dry_device_and_without_a_step() {
        let mut reserve = Reserve::default();
        reserve.opened(96, 3072);
        let sound = [[9000; 2]; 800];
        let mut heard = reserve.take(&sound, 1177).to_vec();
        // Nearly dry: no silence.
        assert!(reserve.take(&sound, 50).iter().all(|pair| pair[0] == 9000));
        // Dry, then a resume with sound still waiting. The first join is left out: the device had already stopped.
        for left in [0, 300] {
            heard = vec![if left > 0 { *heard.last().unwrap() } else { [0; 2] }];
            if left > 0 {
                reserve.resumed();
            }
            heard.extend_from_slice(reserve.take(&sound, left));
            assert!(heard.contains(&[0; 2]) && heard.last() == Some(&[9000; 2]));
            assert!(heard.windows(2).all(|w| (w[1][0] - w[0][0]).abs() <= 64), "{left}");
        }
    }

    #[test]
    fn a_pause_does_not_make_it_longer() {
        let mut reserve = Reserve::default();
        reserve.opened(96, CAPACITY);
        let room = reserve.room();
        for left in [0, 50, 400, 2000].into_iter().cycle().take(40) {
            reserve.resumed();
            let filled = left + reserve.take(&[[0; 2]; 800], left).len();
            assert!(filled >= LEAST + 700, "{left}: {filled}");
            reserve.take(&[[0; 2]; 800], LEAST);
        }
        assert_eq!(reserve.room(), room);
    }

    #[test]
    fn it_stays_within_the_device_and_begins_anew_with_the_next() {
        let mut reserve = Reserve::default();
        reserve.opened(96, 3072);
        let room = reserve.room();
        for _ in 0..40 {
            reserve.take(&[[0; 2]; 800], 0);
        }
        assert!(reserve.room() > room && reserve.room() <= 3072, "{}", reserve.room());
        reserve.opened(96, 3072);
        assert_eq!(reserve.room(), room);
    }

    #[test]
    fn a_tone_comes_through_whole() {
        let mut reserve = Reserve::default();
        let tone: Vec<[i16; 2]> = (0..8000).map(|i| [((i as f32 * 0.05).sin() * 20_000.0) as i16; 2]).collect();
        let mut out = Vec::new();
        for block in tone.chunks(800) {
            out.extend_from_slice(reserve.take(block, LEAST));
        }
        assert!(out.len().abs_diff(tone.len()) <= 1);
        assert!(out.windows(2).all(|w| (w[1][0] as i32 - w[0][0] as i32).abs() < 1100));
    }

    #[test]
    fn too_much_is_left_out() {
        assert!(Reserve::default().take(&[[0; 2]; 800], CAPACITY).is_empty());
    }
}
