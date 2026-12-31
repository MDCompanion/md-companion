// SPDX-License-Identifier: GPL-3.0-only
//! The I/O chip ($A10001-$A1001F, odd bytes) with a 3-button or 6-button pad on each controller port, or a mouse on the
//! second.
//!
//! Written from public hardware documentation: Plutiedev (io-ports, controllers), Sega Retro
//! (Six_Button_Control_Pad, Control_Pad_(Mega_Drive), Memory_map) and Charles MacDonald's gen-hw.txt. The mouse answers
//! as the program of Rise of the Dragon (US Sega CD) reads one.

use crate::state::{Keep, Stream};

/// A 6-button pad resets its counter when TH has not changed for this long: 1.5 ms, in master clocks.
const PAD_TIMEOUT_MCLK: i64 = 80_540;

/// A control pad. A 6-button one counts how often the console pulls TH low in quick succession. On the third low all
/// four directions read 0, which identifies the pad; the high after it gives the four extra buttons; on the fourth low
/// all four directions read 1.
pub struct ControlPad {
    pub six_button: bool,
    /// Held buttons: bit 0 Up, 1 Down, 2 Left, 3 Right, 4 B, 5 C, 6 A, 7 Start, 8 Z, 9 Y, 10 X, 11 Mode.
    pub buttons: u32,
    /// The TH (select) line; pulled high while the port's pin is an input, as at power-on.
    th_high: bool,
    /// Falling edges of TH in the current sequence, 0 to 4.
    lows: u32,
    /// When TH last changed, on the console's clock.
    moved: i64,
}

impl ControlPad {
    const fn new(six_button: bool) -> Self {
        ControlPad { six_button, buttons: 0, th_high: true, lows: 0, moved: 0 }
    }

    fn time_out(&mut self, now: i64) {
        if now - self.moved > PAD_TIMEOUT_MCLK {
            self.lows = 0;
        }
    }

    /// The console drives TH.
    fn set_th(&mut self, high: bool, now: i64) {
        self.time_out(now);
        if high == self.th_high {
            return;
        }
        if !high {
            self.lows = if self.lows < 4 { self.lows + 1 } else { 1 };
        } else if self.lows == 4 {
            self.lows = 0;
        }
        self.th_high = high;
        self.moved = now;
    }

    /// The seven port pins: bit 6 TH, bits 0 to 5 the buttons, low when pressed.
    fn pins(&mut self, now: i64) -> u32 {
        self.time_out(now);
        let up = !self.buttons;
        let lows = if self.six_button { self.lows } else { 0 };
        if self.th_high {
            let directions = if lows == 3 { up >> 8 & 0x0f } else { up & 0x0f };
            return 0x40 | (up & 0x30) | directions;
        }
        let directions = match lows {
            3 => 0,
            4 => 0x0f,
            _ => up & 0x03,
        };
        ((up >> 2) & 0x30) | directions
    }
}

/// Sega's mouse. While TH is high its four data lines read 0. When TH falls it sends a packet of nibbles, one more at
/// each change of TR: $B $F $F, signs, buttons, movement across, movement up. TL answers with the level of TR.
pub struct Mouse {
    /// The movement since the last packet, up to 255 pixels each way: right, and down.
    moved: [i32; 2],
    /// Bit 0 the left button, bit 1 the right one.
    buttons: u32,
    packet: [u32; 9],
    /// Nibbles sent since TH fell, the present one included; 0 while TH is high.
    sent: usize,
}

impl Mouse {
    /// What the next packet tells. It tells it once: the packet after that has no movement and no button.
    pub fn new(moved: [i32; 2], buttons: u32) -> Self {
        Mouse { moved: moved.map(|by| by.clamp(-255, 255)), buttons: buttons & 3, packet: [0; 9], sent: 0 }
    }

    /// The console changed TH or TR: each as it was, then as it is.
    fn driven(&mut self, before: [bool; 2], now: [bool; 2]) {
        if now[0] {
            self.sent = 0;
        } else if before[0] {
            let [right, down] = core::mem::take(&mut self.moved);
            let up = -down;
            let nibbles = |by: i32| [(by >> 4 & 0xf) as u32, (by & 0xf) as u32];
            let ([x1, x0], [y1, y0]) = (nibbles(right), nibbles(up));
            let signs = (up < 0) as u32 * 2 + (right < 0) as u32;
            self.packet = [0xb, 0xf, 0xf, signs, core::mem::take(&mut self.buttons), x1, x0, y1, y0];
            self.sent = 1;
        } else if before[1] != now[1] {
            self.sent += 1;
        }
    }

    fn pins(&self, [th, tr]: [bool; 2]) -> u32 {
        // Some games ask for more nibbles than there are.
        let nibble = self.sent.checked_sub(1).and_then(|n| self.packet.get(n)).copied().unwrap_or(0);
        (th as u32) << 6 | (tr as u32) * 0x30 | nibble
    }
}

/// Registers by offset = (address >> 1) & 15: 0 version; 1 to 3 data of port 1, port 2 and the expansion port; 4 to 6
/// their direction (control); then transmit, receive and serial control of each.
pub struct IoChip {
    regs: [u32; 16],
    pub pads: [ControlPad; 2],
    /// A mouse on port 2 in place of the pad. It is not part of a saved state.
    pub mouse: Option<Mouse>,
}

impl IoChip {
    pub fn new(version: u32, six_button: bool) -> Self {
        let mut regs = [0; 16];
        regs[0] = version & 0xff;
        regs[7] = 0xff;
        regs[10] = 0xff;
        regs[13] = 0xff;
        IoChip { regs, pads: [ControlPad::new(six_button), ControlPad::new(six_button)], mouse: None }
    }

    /// `now` is the console's clock.
    pub fn read(&mut self, offset: u32, now: i64) -> u32 {
        let reg = (offset & 15) as usize;
        match reg {
            1 | 2 => {
                let pins = match &self.mouse {
                    Some(mouse) if reg == 2 => mouse.pins(self.lines(1)),
                    _ => self.pads[reg - 1].pins(now),
                };
                self.data_port(reg, pins)
            }
            3 => self.data_port(reg, 0x7f), // nothing connected: the pins float high
            _ => self.regs[reg],
        }
    }

    pub fn write(&mut self, offset: u32, value: u32, now: i64) {
        let reg = (offset & 15) as usize;
        let byte = value & 0xff;
        let before = self.lines(1);
        match reg {
            0 | 8 | 11 | 14 => return, // read only
            9 | 12 | 15 => self.regs[reg] = byte & 0xf8, // the low three bits are status
            _ => self.regs[reg] = byte,
        }
        if let 1 | 2 | 4 | 5 = reg {
            let port = (reg - 1) % 3;
            let lines = self.lines(port);
            self.pads[port].set_th(lines[0], now);
            if let Some(mouse) = self.mouse.as_mut().filter(|_| port == 1) {
                mouse.driven(before, lines);
            }
        }
    }

    /// TH and TR of a port (0 or 1). As an input a line is pulled high; as an output its data bit drives it.
    fn lines(&self, port: usize) -> [bool; 2] {
        [0x40, 0x20].map(|line| self.regs[port + 4] & line == 0 || self.regs[port + 1] & line != 0)
    }

    fn data_port(&self, reg: usize, pins: u32) -> u32 {
        let ctrl = self.regs[reg + 3];
        // Bit 7 is a latch without a pin; the others follow the direction register.
        (self.regs[reg] & (0x80 | (ctrl & 0x7f))) | (pins & !ctrl & 0x7f)
    }
}

crate::state::keep!(ControlPad:
    buttons, th_high, lows, moved
);

impl Keep for IoChip {
    fn keep(&mut self, s: &mut Stream) {
        s.field("regs", |s| self.regs.keep(s));
        s.field("pads", |s| self.pads.keep(s));
        // What a mouse was about to tell belongs to the moment left, not to the one loaded.
        if s.reading() && self.mouse.is_some() {
            self.mouse = Some(Mouse::new([0, 0], 0));
        }
    }
}
