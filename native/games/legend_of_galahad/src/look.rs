// SPDX-License-Identifier: GPL-3.0-only
//! The shop alphabet and its border pieces, available before entering the shop.

use crate::memory::known_layout;
use mdpages::compare::{GAIN, LOSS};
use mdpages::gamestyle::{from_rom, StyleFacts};
use mdpages::ui::{contrast, Look};
use shared::Bytes;

// $B29E subtracts '!' then adds $4420. The character before '!' is never
// read. Several punctuation slots are parts of the border, not characters.
const SHOP: StyleFacts = StyleFacts {
    capitals: true,
    // The shop shades its letters in four blues on a pale panel. Keep the
    // whole stroke in the darkest ink for the single-colour page font.
    text: 15,
    edges: &[12, 13, 14],
    shadows: &[0],
    back: 2,
    frame_line: Some(2),
    frame: Some([0x429, 0x45a, 0x42a, 0x43b, 0, 0x43c, 0x45b, 0x43d, 0x45c]),
    ..StyleFacts::new(0x41f, 0x3d, |code| {
        let c = (code as u8 + b' ') as char;
        (c.is_ascii_alphanumeric() || "!\"#$%&'(),-./:;?@".contains(c)).then_some(c)
    })
};

pub fn read(rom: &[u8]) -> Option<Look> {
    // The earlier unpack into work RAM is separate. $AE6A calls the DMA
    // routine at $34184 for the letters and $AEBE supplies palette line 2.
    if !known_layout(rom)
        || rom.u32(0xae6c) != 0xeeb00
        || rom.u16(0xae76) != 0x8400
        || rom.u16(0xb296) != 0x4420
        || rom.u32(0xaec0) != 0x37e64
    {
        return None;
    }
    let look = from_rom(&SHOP, rom, 0xeeb00 - 32, 0x37e64)?;
    (contrast(GAIN, look.text) >= 4.5 && contrast(LOSS, look.text) >= 4.5).then_some(look)
}
