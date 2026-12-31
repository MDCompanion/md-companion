// SPDX-License-Identifier: GPL-3.0-only
//! The chip that takes the disc's sectors into a memory of its own and hands their data on. From Sanyo's LC8950/LC8951
//! design manual and LC89510 data sheet.

use crate::disc::SECTOR;
use mdengine::state::keep;

const RAM: usize = 0x4000;

// Bits of the interface control register (1) and of the control registers (10 and 11).
const TRANSFER_INTERRUPT: u8 = 0x40;
const DECODER_INTERRUPT: u8 = 0x20;
const DATA_OUT: u8 = 0x02;
const DECODE: u8 = 0x80;
const STORE: u8 = 0x04;
const SUBHEADER: u8 = 0x01;

pub struct Decoder {
    ram: Vec<u8>,
    /// The register that the next access reaches.
    pub address: u8,
    interface: u8,
    control: [u8; 2],
    /// Bytes still to be handed on, less one, and where they are.
    left: u16,
    from: u16,
    /// Where the current sector's header is, and where the next sector goes.
    block: u16,
    to: u16,
    header: [u8; 4],
    subheader: [u8; 4],
    decoded: bool,
    handed_on: bool,
    pub busy: bool,
    /// The registers about the sector are valid.
    valid: bool,
    /// Its interrupt line has come on, and the processor has not taken that yet. While the line stays on it does not count
    /// again: Sega's start-up program returns from some without a look at the chip.
    pub calls: bool,
}

keep!(Decoder:
    ram, address, interface, control, left, from, block, to, header, subheader, decoded, handed_on, busy, valid, calls
);

fn put(word: &mut u16, high: bool, v: u8) {
    *word = if high { *word & 0xff | (v as u16) << 8 } else { *word & 0xff00 | v as u16 };
}

impl Decoder {
    pub fn new() -> Decoder {
        Decoder {
            ram: vec![0; RAM],
            address: 0,
            interface: 0,
            control: [0; 2],
            left: 0,
            from: 0,
            block: 0,
            to: 0,
            header: [0; 4],
            subheader: [0; 4],
            decoded: false,
            handed_on: false,
            busy: false,
            valid: false,
            calls: false,
        }
    }

    fn line(&self) -> bool {
        self.interface & TRANSFER_INTERRUPT != 0 && self.handed_on || self.interface & DECODER_INTERRUPT != 0 && self.decoded
    }

    fn call(&mut self, before: bool) {
        self.calls |= !before && self.line();
    }

    /// Every register but the first moves on to the next.
    fn step(&mut self) -> u8 {
        let address = self.address & 15;
        if address != 0 {
            self.address = (address + 1) & 15;
        }
        address
    }

    pub fn read(&mut self) -> u8 {
        match self.step() {
            // The four flags are low when they are set; there are no commands and no status bytes here.
            1 => {
                let busy = !self.busy as u8;
                0x95 | (!self.handed_on as u8) << 6 | (!self.decoded as u8) << 5 | busy << 3 | busy << 1
            }
            2 => self.left as u8,
            3 => (self.left >> 8) as u8 & 15 | if self.handed_on { 0xf0 } else { 0 },
            n @ 4..=7 if self.control[1] & SUBHEADER != 0 => self.subheader[n as usize - 4],
            n @ 4..=7 => self.header[n as usize - 4],
            8 => self.block as u8,
            9 => (self.block >> 8) as u8,
            10 => self.to as u8,
            11 => (self.to >> 8) as u8,
            // The check codes were right.
            12 => 0x80,
            15 => {
                self.decoded = false;
                (!self.valid as u8) << 7
            }
            _ => 0,
        }
    }

    /// True when the write asks for data.
    pub fn write(&mut self, v: u8) -> bool {
        let before = self.line();
        let asks = self.set(v);
        self.call(before);
        asks
    }

    fn set(&mut self, v: u8) -> bool {
        match self.step() {
            1 => {
                self.interface = v;
                self.busy &= v & DATA_OUT != 0;
            }
            2 => put(&mut self.left, false, v),
            3 => put(&mut self.left, true, v & 15),
            4 => put(&mut self.from, false, v),
            5 => put(&mut self.from, true, v),
            6 if self.interface & DATA_OUT != 0 => {
                self.busy = true;
                return true;
            }
            7 => self.handed_on = false,
            8 => put(&mut self.to, false, v),
            9 => put(&mut self.to, true, v),
            10 => {
                self.control[0] = v;
                self.decoded &= v & DECODE != 0;
            }
            11 => self.control[1] = v,
            12 => put(&mut self.block, false, v),
            13 => put(&mut self.block, true, v),
            15 => {
                self.interface = 0;
                self.control = [0; 2];
                (self.decoded, self.handed_on, self.busy, self.valid) = (false, false, false, false);
            }
            _ => {}
        }
        false
    }

    /// A sector has come from the drive.
    pub fn sector(&mut self, sector: &[u8; SECTOR]) {
        if self.control[0] & DECODE == 0 {
            return;
        }
        if self.control[0] & STORE != 0 {
            for (n, byte) in sector.iter().enumerate() {
                self.ram[(self.to as usize + n) % RAM] = *byte;
            }
            self.block = self.to.wrapping_add(12);
            self.to = self.to.wrapping_add(SECTOR as u16);
        }
        self.header.copy_from_slice(&sector[12..16]);
        self.subheader.copy_from_slice(&sector[16..20]);
        let before = self.line();
        (self.decoded, self.valid) = (true, true);
        self.call(before);
    }

    /// The next byte of a transfer. The last one ends it.
    pub fn take(&mut self) -> Option<u8> {
        if !self.busy {
            return None;
        }
        let byte = self.ram[self.from as usize % RAM];
        self.from = self.from.wrapping_add(1);
        self.left = self.left.wrapping_sub(1) & 0xfff;
        if self.left == 0xfff {
            let before = self.line();
            (self.busy, self.handed_on) = (false, true);
            self.call(before);
        }
        Some(byte)
    }
}
