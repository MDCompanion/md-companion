// SPDX-License-Identifier: GPL-3.0-only
//! Sound output. Each frame writes its sound straight into the device's ring buffer, without a callback thread. Opening
//! a device can be slow and runs on a thread of its own, while the game goes on.

use crate::note;
use crate::sound::{Pending, Reserve};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

/// Frames without sound before a pause, or frames the device took nothing of before it is opened again.
const LONG: u32 = 60;

/// A sound device that plays `crate::RATE` pairs a second.
pub trait Device: Sized + Send + 'static {
    /// Opens the device, fills it with silence and starts it.
    fn open() -> Option<Self>;
    /// Sets the size of the buffer, in pairs.
    fn resize(&self, room: usize);
    /// How many pairs the hardware reads at once.
    fn burst(&self) -> usize;
    /// The largest possible size of the buffer.
    fn capacity(&self) -> usize;
    /// Never blocks. Returns how many pairs were taken, or an error below 0.
    fn write(&self, sound: &[[i16; 2]]) -> i32;
    fn waiting(&self) -> usize;
    fn pause(&self);
    fn resume(&self) -> bool;
    /// Buffer underruns since it was opened.
    fn underruns(&self) -> i32;
}

enum State<D> {
    Closed,
    Opening(JoinHandle<Option<D>>),
    Playing(D),
    Paused(D),
}

pub struct Speaker<D> {
    state: State<D>,
    reserve: Reserve,
    pending: Pending,
    failed: Option<Instant>,
    /// Frames in a row without sound.
    silent: u32,
    /// Frames in a row of which the device took nothing.
    stuck: u32,
}

impl<D: Device> Speaker<D> {
    pub fn new() -> Speaker<D> {
        Speaker {
            state: State::Closed,
            reserve: Reserve::default(),
            pending: Pending::default(),
            failed: None,
            silent: 0,
            stuck: 0,
        }
    }

    /// Plays the sound of one frame.
    pub fn push(&mut self, sound: &[[i16; 2]]) {
        if sound.is_empty() {
            self.silent = self.silent.saturating_add(1);
            if self.silent == LONG {
                self.pause();
            }
            return;
        }
        if self.silent > 0 {
            // The device ran low because there was nothing to play, not because a frame was late.
            self.reserve.resumed();
        }
        self.silent = 0;
        self.state = match core::mem::replace(&mut self.state, State::Closed) {
            State::Closed if self.failed.is_some_and(|at| at.elapsed() < Duration::from_secs(1)) => State::Closed,
            State::Closed => {
                let opening = std::thread::Builder::new().name("sound".into()).spawn(D::open);
                opening.map_or(State::Closed, State::Opening)
            }
            State::Opening(thread) if thread.is_finished() => match thread.join() {
                Ok(Some(stream)) => {
                    self.reserve.opened(stream.burst(), stream.capacity());
                    stream.resize(self.reserve.room());
                    self.failed = None;
                    self.stuck = 0;
                    State::Playing(stream)
                }
                _ => {
                    if self.failed.is_none() {
                        note("sound: no device; tried again every second");
                    }
                    self.failed = Some(Instant::now());
                    State::Closed
                }
            },
            State::Paused(stream) if stream.resume() => {
                self.reserve.resumed();
                State::Playing(stream)
            }
            State::Paused(_) => State::Closed,
            other => other,
        };
        let State::Playing(stream) = &self.state else {
            self.pending.clear();
            return self.pending.lost(sound.len());
        };
        let room = self.reserve.room();
        let out = self.reserve.take(sound, stream.waiting() + self.pending.waiting());
        if out.is_empty() {
            // Too much is waiting already, so the sound of this frame is dropped.
            self.pending.lost(sound.len());
        }
        let taken = self.pending.write(out, |pairs| stream.write(pairs));
        self.stuck = if taken > 0 { 0 } else { self.stuck + 1 };
        if self.reserve.room() != room {
            stream.resize(self.reserve.room());
        }
        if taken < 0 || self.stuck > LONG {
            // Usually the output has changed, for example to headphones. The next frame opens the new one.
            note(&format!("sound: the device went away ({taken})"));
            self.pending.clear();
            self.state = State::Closed;
        }
    }

    /// AAudio keeps the buffer's contents and plays them after the pause; ALSA drops them.
    pub fn pause(&mut self) {
        self.state = match core::mem::replace(&mut self.state, State::Closed) {
            State::Playing(stream) => {
                stream.pause();
                State::Paused(stream)
            }
            // Its thread is not waited for, because opening can be slow. The device closes when the thread ends.
            State::Opening(_) => State::Closed,
            other => other,
        };
    }

    /// Closes the device.
    pub fn close(&mut self) {
        self.pause();
        self.state = State::Closed;
        self.pending.clear();
    }

    /// The pairs waiting now, the underruns since the device was opened, and the pairs dropped since the start, including
    /// those that came while a device was being opened.
    pub fn report(&self) -> (usize, i32, u64) {
        let (waiting, underruns) = match &self.state {
            State::Playing(stream) => (stream.waiting(), stream.underruns()),
            _ => (0, 0),
        };
        (waiting + self.pending.waiting(), underruns, self.pending.dropped())
    }
}
