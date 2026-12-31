// SPDX-License-Identifier: GPL-3.0-only
//! The whole land, 352 by 224 squares, read from the cartridge being played: each square as the little picture of the
//! game's own MAP screen, in that screen's colours.
//!
//! The land is 77 blocks of 32 by 32 squares, eleven across (table $43850, 10 bytes each: offset, length, kind; data from
//! $44228, packed as the routine at $DD5C reads it). A square's low nine bits name its ground. The word for that at $1AE98
//! holds two pictures, the low byte while bit 12 of the square is clear, the high byte while it is set (the routine at
//! $163EE): bit 0 turns it left to right, bit 1 upside down, the rest is one of 64 tiles (picture 10 of the table at
//! $96120). Colours: palette 10 of the table at $CC9D8.

use mdpages::ui::{Colour, Land, Unseen};
use shared::Bytes;
use std::sync::Arc;

pub const WIDE: i32 = 352;
pub const HIGH: i32 = 224;
const TILES: usize = 64;

/// The game's own packing: flags a byte, low bit first; 1 is a plain byte, 0 a copy from the last 4 KB. None when what is
/// there is not `most` bytes long.
pub fn unpack(rom: &[u8], at: i32, most: usize) -> Option<Vec<u8>> {
    let size = rom.u8(at) | rom.u8(at + 1) << 8 | rom.u8(at + 2) << 16;
    if size as usize != most {
        return None;
    }
    let mut out = Vec::with_capacity(most);
    let mut past = [0x20u8; 4096];
    let (mut from, mut to) = (at + 4, 0xfee);
    let mut put = |v: u8, out: &mut Vec<u8>, past: &mut [u8; 4096]| {
        out.push(v);
        past[to] = v;
        to = (to + 1) & 4095;
    };
    loop {
        let flags = rom.u8(from);
        from += 1;
        for bit in 0..8 {
            if out.len() == most {
                return Some(out);
            }
            if flags >> bit & 1 != 0 {
                put(rom.u8(from) as u8, &mut out, &mut past);
                from += 1;
                continue;
            }
            let (low, high) = (rom.u8(from), rom.u8(from + 1));
            from += 2;
            let start = (low | (high & 0xf0) << 4) as usize;
            for k in 0..(high as usize & 15) + 3 {
                if out.len() < most {
                    put(past[(start + k) & 4095], &mut out, &mut past);
                }
            }
        }
    }
}

/// The land as a map of 8 by 8 dots a square; none for a cartridge laid out otherwise.
pub fn read(rom: &[u8]) -> Option<Land> {
    if rom.len() < 0x100000 {
        return None;
    }
    let mut grid = vec![0u16; (WIDE * HIGH) as usize];
    for block in 0..77 {
        let cells = unpack(rom, 0x44228 + rom.u32(0x43850 + 10 * block) as i32, 2048)?;
        let (x, y) = (32 * (block % 11), 32 * (block / 11));
        for i in 0..1024 {
            let cell = cells.u16(2 * i);
            let picture = rom.u8(0x1ae98 + 2 * (cell & 511) + i32::from(cell & 0x1000 == 0));
            grid[((y + (i >> 5)) * WIDE + x + (i & 31)) as usize] = picture as u16;
        }
    }
    let tiles = unpack(rom, 0x9638c + rom.u32(0x96120 + 100) as i32, TILES * 32)?;
    let colours: [Colour; 16] = std::array::from_fn(|i| {
        let c = rom.u16(0xcc9d8 + 320 + 2 * i as i32);
        let part = |k: i32| (((c >> (4 * k)) & 14) * 17) as u8;
        [part(0), part(1), part(2), 255]
    });
    let dot = |i: usize| {
        let (picture, x, y) = (i / 64, i % 8, i / 8 % 8);
        let (x, y) = (if picture & 1 != 0 { 7 - x } else { x }, if picture & 2 != 0 { 7 - y } else { y });
        let two = tiles[(picture >> 2) * 32 + y * 4 + x / 2];
        colours[usize::from(if x % 2 != 0 { two & 15 } else { two >> 4 })]
    };
    Land::new(WIDE as usize, grid, (0..256 * 64).map(dot).collect())
}

/// Squares round the party that count as seen: the game's own window shows about this far.
const SIGHT: i32 = 6;

/// The cover over what is not seen from any of these squares (x, y, x, y, ...).
pub fn cover(cells: &[i32]) -> Option<Arc<Unseen>> {
    let mut seen = vec![false; (WIDE * HIGH) as usize];
    for at in cells.chunks_exact(2) {
        let (x0, x1) = ((at[0] - SIGHT).max(0), (at[0] + SIGHT + 1).min(WIDE));
        for y in (at[1] - SIGHT).max(0)..(at[1] + SIGHT + 1).min(HIGH) {
            if x0 < x1 {
                seen[(y * WIDE + x0) as usize..(y * WIDE + x1) as usize].fill(true);
            }
        }
    }
    Unseen::new(WIDE as usize, seen.into_iter()).map(Arc::new)
}

pub struct Named {
    pub name: &'static str,
    pub x: i32,
    pub y: i32,
    pub town: bool,
}

/// Towns by the doors and signs the cartridge places there; the rest by their own door.
pub static PLACES: &[Named] = &[
    Named { name: "Mind", x: 119, y: 112, town: true },
    Named { name: "Division", x: 168, y: 113, town: true },
    Named { name: "Speed", x: 12, y: 87, town: true },
    Named { name: "Blood", x: 149, y: 173, town: true },
    Named { name: "Kaos", x: 109, y: 84, town: true },
    Named { name: "Perfection", x: 39, y: 140, town: true },
    Named { name: "Cathedral", x: 54, y: 76, town: true },
    Named { name: "Doggania", x: 133, y: 152, town: true },
    Named { name: "Commerce", x: 150, y: 18, town: true },
    Named { name: "Sunrise", x: 34, y: 217, town: true },
    Named { name: "Richi", x: 213, y: 47, town: true },
    Named { name: "Oxbridge", x: 251, y: 55, town: true },
    Named { name: "Sparta", x: 114, y: 212, town: true },
    Named { name: "Shard", x: 176, y: 203, town: true },
    Named { name: "Mesa", x: 243, y: 140, town: true },
    Named { name: "Necropolis", x: 308, y: 124, town: true },
    Named { name: "Magicnia", x: 311, y: 28, town: true },
    Named { name: "Thieves Haven", x: 242, y: 180, town: true },
    Named { name: "Protectors", x: 79, y: 23, town: true },
    Named { name: "Fenopolis", x: 81, y: 167, town: true },
    Named { name: "Temple of the Sun", x: 268, y: 154, town: false },
    Named { name: "Temple of the Moon", x: 258, y: 152, town: false },
    Named { name: "Magic B Us", x: 243, y: 25, town: false },
    Named { name: "Observatory", x: 204, y: 46, town: false },
    Named { name: "Lobotomy Club", x: 107, y: 123, town: false },
    Named { name: "Mines of Misery", x: 36, y: 80, town: false },
    Named { name: "Fire Cave", x: 54, y: 108, town: false },
    Named { name: "Drunken Dragon", x: 137, y: 189, town: false },
    Named { name: "Shady Rest", x: 60, y: 177, town: false },
    Named { name: "Belmont", x: 204, y: 117, town: false },
    Named { name: "Theatre", x: 274, y: 97, town: false },
    Named { name: "Tower of Tutu", x: 331, y: 91, town: false },
    Named { name: "Temple of Variation", x: 330, y: 62, town: false },
    Named { name: "Asylum", x: 312, y: 82, town: false },
    Named { name: "Casino", x: 244, y: 210, town: false },
    Named { name: "Power Lord", x: 280, y: 182, town: false },
    Named { name: "Bandits", x: 307, y: 181, town: false },
    Named { name: "Chamber of Perfection", x: 329, y: 184, town: false },
    Named { name: "Fount of Heaven", x: 12, y: 184, town: false },
];

/// The nearest named place within a dozen squares, or nothing.
pub fn near(x: i32, y: i32, towns_only: bool) -> &'static str {
    let mut best = ("", 13);
    for p in PLACES.iter().filter(|p| p.town || !towns_only) {
        let far = (p.x - x).abs().max((p.y - y).abs());
        if far < best.1 {
            best = (p.name, far);
        }
    }
    best.0
}

/// As the game writes a place: 117 is 11'7".
pub fn written(n: i32) -> String {
    format!("{}'{}\"", n / 10, n % 10)
}
