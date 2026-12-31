// SPDX-License-Identifier: GPL-3.0-only
//! Closed boxes in the Steam copy. A stage's list alone cannot say what is still there.

use crate::plan::Layer;
use shared::Bytes;

/// The sprite routines alone also match other releases. Check the cartridge once when opening the pages.
pub fn steam(rom: &[u8]) -> bool {
    if rom.len() != 0x80000 {
        return false;
    }
    let mut crc = u32::MAX;
    for &byte in rom {
        crc ^= u32::from(byte);
        for _ in 0..8 {
            crc = (crc >> 1) ^ if crc & 1 != 0 { 0xedb8_8320 } else { 0 };
        }
    }
    !crc == 0x5ca2_4f66
}

pub struct Preview {
    pub at: [f32; 2],
    pub label: &'static str,
}

/// The loader at $C9CA copies eight-byte records to $ED00. The spawner at $7EB4 uses one-based numbers.
/// Check the live object against both copies, since slots are reused and the list changes on a hit.
pub fn read(rom: &[u8], ram: &[u8], stage: i32, out: &mut Vec<Preview>) {
    let table = rom.address(0xce12 + stage * 62 + 8);
    if table <= 0 || table >= rom.len() as i32 {
        return;
    }
    let ground = Layer::read(ram, 0);
    for slot in (0xc400..0xcc00).step_by(64) {
        // Kind $2F calls $31B0. State 1 waits for a hit. $321C advances to 2 and $48CC clears the record.
        if ram.u16(slot) != 0x2f || ram.u16(slot + 14) != 1 || ram.u8(slot + 0x24) != 0 {
            continue;
        }
        let id = ram.u8(slot + 0x25);
        if !(1..128).contains(&id) || ram.u8(slot + 2) & 0x15 != 0 || ram.u8(slot + 10) != 0 {
            continue;
        }
        let record = 0xed00 + (id - 1) * 8;
        let source = table + (id - 1) * 8;
        let detail = ram.u8(slot + 0x26);
        let (x, y) = (ram.s16(slot + 0x10), ram.s16(slot + 0x14));
        if ram.u8(record) != id || ram.u8(record + 1) != detail || ram.u16(record + 6) != 0x2f
            || ram.s16(record + 2) != x || ram.s16(record + 4) != y
            || ram.u32(record) != rom.u32(source) || ram.u32(record + 4) != rom.u32(source + 4)
            || !(0..ground.width * 8).contains(&x) || !(0..ground.height * 8).contains(&y)
        {
            continue;
        }
        // $3288 selects the picture, $33E6 grants its effect. Exclude hidden boxes and uncertain rewards. Detail 4
        // decides at $32DE when the box opens between full health and 2 of health, so only "Health" is sure. Bit 6
        // selects the plane ($4984), not the reward.
        let label = match detail & !0x40 {
            1 => "5 knives",
            2 => "20 knives",
            3 => "1-up",
            4 => "Health",
            5 => "Full health",
            8 => "Trap",
            _ => continue,
        };
        out.push(Preview { at: [x as f32, y as f32], label });
    }
}
