// SPDX-License-Identifier: GPL-3.0-only
//! The Ricoh sample player: eight channels on 64 KB of memory of their own. From Ricoh's RF5C68A data sheet.

use mdengine::state::keep;

/// The chip makes a sample every so many cycles of its clock.
pub const SAMPLE_CYCLES: i64 = 384;
/// A place in the sample memory has so many bits after the point.
const POINT: u32 = 11;
const PLACES: u32 = 0x10000 << POINT;
/// Ends a loop.
const STOP: u8 = 0xff;

#[derive(Default)]
struct Channel {
    /// Loudness, and that of the left (low four bits) and right side.
    env: u8,
    pan: u8,
    /// How far each sample moves on, the place of the loop, and the upper byte of the start.
    step: u16,
    again: u16,
    start: u8,
    at: u32,
}

keep!(Channel: env, pan, step, again, start, at);

pub struct Pcm {
    pub ram: Vec<u8>,
    channels: [Channel; 8],
    on: bool,
    /// The channel and the 4 KB of memory that the processor sees.
    channel: u8,
    bank: u8,
    /// A bit for each channel that is silent.
    off: u8,
}

keep!(Pcm: ram, channels, on, channel, bank, off);

impl Pcm {
    pub fn new() -> Pcm {
        Pcm { ram: vec![0; 0x10000], channels: Default::default(), on: false, channel: 0, bank: 0, off: 0xff }
    }

    /// The place in the sample memory of byte `o` of the 4 KB that the processor sees.
    pub fn place(&self, o: u32) -> usize {
        (self.bank as usize & 15) << 12 | (o as usize & 0xfff)
    }

    /// `o`: the chip's own addresses, 0 to $1FFF.
    pub fn read(&self, o: u32) -> u8 {
        match o & 0x1fff {
            0x1000.. => self.ram[self.place(o)],
            o @ 0x10..0x20 => (self.channels[(o as usize & 15) / 2].at >> POINT >> (8 * (o & 1))) as u8,
            _ => 0,
        }
    }

    pub fn write(&mut self, o: u32, v: u8) {
        let o = o & 0x1fff;
        if o >= 0x1000 {
            let place = self.place(o);
            self.ram[place] = v;
            return;
        }
        let channel = &mut self.channels[self.channel as usize & 7];
        match o {
            0 => channel.env = v,
            1 => channel.pan = v,
            2 => channel.step = channel.step & 0xff00 | v as u16,
            3 => channel.step = channel.step & 0xff | (v as u16) << 8,
            4 => channel.again = channel.again & 0xff00 | v as u16,
            5 => channel.again = channel.again & 0xff | (v as u16) << 8,
            6 => channel.start = v,
            7 => {
                self.on = v & 0x80 != 0;
                if v & 0x40 != 0 {
                    self.channel = v & 7;
                } else {
                    self.bank = v & 15;
                }
            }
            8 => self.off = v,
            _ => {}
        }
        self.rest();
    }

    /// A silent channel stands at its start.
    fn rest(&mut self) {
        for (n, channel) in self.channels.iter_mut().enumerate() {
            if self.off & 1 << n != 0 {
                channel.at = (channel.start as u32) << (8 + POINT);
            }
        }
    }

    /// After reading a state: every place is in the memory.
    pub fn bound(&mut self) {
        self.channels.iter_mut().for_each(|channel| channel.at %= PLACES);
    }

    /// The next sample, left and right.
    pub fn sample(&mut self) -> [i32; 2] {
        let mut sum = [0; 2];
        if !self.on {
            return sum;
        }
        for (n, channel) in self.channels.iter_mut().enumerate() {
            if self.off & 1 << n != 0 {
                continue;
            }
            let read = |at: u32| self.ram[(at >> POINT) as usize & 0xffff];
            let mut wave = read(channel.at);
            if wave == STOP {
                channel.at = (channel.again as u32) << POINT;
                wave = read(channel.at);
            }
            if wave == STOP {
                continue;
            }
            channel.at = (channel.at + channel.step as u32) % PLACES;
            let loud = (wave & 0x7f) as i32 * channel.env as i32;
            for (sum, pan) in sum.iter_mut().zip([channel.pan & 15, channel.pan >> 4]) {
                let part = loud * pan as i32 >> 5;
                *sum += if wave & 0x80 != 0 { part } else { -part };
            }
        }
        sum.map(|sum| sum.clamp(-0x8000, 0x7fff))
    }
}
