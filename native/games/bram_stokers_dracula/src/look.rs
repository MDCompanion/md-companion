// SPDX-License-Identifier: GPL-3.0-only
//! The US continue prompt draws its letters as individual sprites, sixteen pixels apart.

use crate::stage::same_code;
use mdpages::console::{colour, tile, Bytes};
use mdpages::ui::{contrast, Look};
use shared::twin::Twin;

const PACK: usize = 0xe6ec2;
const LINE: usize = 0x6b618;
const OUT: usize = 0x307e;
const PACKED: usize = 950;
const SIZE: usize = 5248;

/// The two checksums in the RNC header cover the stream and the result separately.
fn crc(bytes: &[u8]) -> i32 {
    let mut sum = 0u16;
    for &byte in bytes {
        sum ^= u16::from(byte);
        for _ in 0..8 {
            sum = (sum >> 1) ^ if sum & 1 == 1 { 0xa001 } else { 0 };
        }
    }
    i32::from(sum)
}

pub(super) fn read(rom: &[u8]) -> Option<Look> {
    // Check the stage layout, palette loader, unpack call and RNC block before running
    // the cartridge's routine. The European edition keeps different addresses.
    if rom.len() != 0x100000
        || !same_code(rom)
        || rom.address(0x239c8) != LINE
        || rom.address(0x23a0e) != PACK
        || rom.address(0x23a14) != 0xff0000 + OUT
        || rom.address(0x23a1a) != 0xdbca
        || rom.u32(PACK) != 0x524e4301
        || rom.u32(PACK + 4) != SIZE as u32
        || rom.u32(PACK + 8) != PACKED as u32
        || crc(&rom[PACK + 18..PACK + 18 + PACKED]) != rom.u16(PACK + 14)
    {
        return None;
    }
    // A private processor and stack. Stop on return, before the transfer to video memory.
    let mut twin = Twin::new(rom.to_vec());
    let mut registers = [0; 16];
    registers[15] = 0xff_fff0;
    twin.start(0x23a0c, registers);
    if !twin.run(0x23a1e, 400_000, |_, _| {}) || twin.strayed() || twin.cpu.r[0] != SIZE as u32 {
        return None;
    }
    let bank = &twin.ram()[OUT..OUT + SIZE];
    if crc(bank) != rom.u16(PACK + 12) {
        return None;
    }
    let mut wide = Vec::new();
    // Tile $400 starts the digits, $428 the capitals. $490 is the selector, not a letter.
    for (slot, ch) in ('0'..='9').chain('A'..='Z').enumerate() {
        let mut rows = [0u16; 16];
        for part in 0..4 {
            let pixels = tile(bank, (slot * 4 + part) as u16);
            for (i, index) in pixels.into_iter().enumerate() {
                let x = (part / 2) * 8 + i % 8;
                let y = (part % 2) * 8 + i / 8;
                match index {
                    // Some stems (notably N) rely on the second red. Leave out the dark fringe.
                    2 | 8 => rows[y] |= 0x8000 >> x,
                    0 | 9..=11 => (),
                    _ => return None,
                }
            }
        }
        if rows == [0; 16] {
            return None;
        }
        wide.push((ch, rows, 16));
    }
    let mut palette = std::array::from_fn(|i| colour(rom.u16(LINE + 2 * i) as u16));
    palette[0] = [0; 4];
    // Use the prompt's red on black for emphasis, its lighter ink for sustained reading.
    let (back, text, red, gold) = (palette[15], palette[1], palette[2], palette[7]);
    if [text, red, gold].iter().any(|&ink| contrast(ink, back) < 4.5) {
        return None;
    }
    Some(Look {
        text,
        back,
        palette,
        frame: vec![0; 24 * 24], // Free-standing sprites, no window tiles in the alphabet.
        accents: vec![("red".into(), red), ("gold".into(), gold)],
        letters: Vec::new(),
        wide,
        tall: true,
        slant: [0; 8],
    })
}
