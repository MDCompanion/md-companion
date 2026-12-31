// SPDX-License-Identifier: GPL-3.0-only
//! The things on a planet's surface that the game leaves out of its picture because they lie outside it.
//!
//! Fixed sites, the ruins and what the cartridge's own table puts on the planet: when the ship lands the game makes one
//! list of 50 records for the whole planet, and it stays in work RAM while the ship is down.
//!
//! Mineral deposits, the pick marks: up to 10 records. The game makes them just outside its picture while the vehicle
//! drives, and they stay in the list wherever it goes.
//!
//! Every frame the game's draw loops ask where each record falls on the screen. One outside a window a little bigger than the
//! picture gets the place $3FF, $3FF and no sprite. Those are drawn here, where the game's own sum puts them (ROM $7B26),
//! with the sprite it would use, whose tiles are always in video memory. The addresses, counts and the deposits' sprite are
//! read out of the loops' own instructions, after checking that the loops are where they should be.
//!
//! Life forms are made just outside the picture, at a moment and of a kind that random numbers decide: they do not exist
//! farther out.

use crate::addresses::Addresses;
use shared::Bytes;
use widescreen::{Margins, Sprite};

/// Record: +0 world x, +2 world y in pixels, +4 kind (0: none, or taken), +6 x and +8 y as the chip counts, +10 for a
/// deposit: not 0 while it is there.
const RECORD: i32 = 12;
const LEFT_OUT: i32 = 0x3ff;
/// 16 by 16 pixels.
const SITE_SIZE: i32 = 0x05;
/// The attribute by kind; the loop uses the second for a kind it does not know.
const SITE_ATTR: [i32; 5] = [0, 0x6571, 0x6575, 0x6579, 0x657d];
const MOST_SITES: i32 = 64;
const MOST_DEPOSITS: i32 = 16;

/// Stands for an operand that differs between copies, or is read from here.
const ANY: i32 = -1;
/// Skip when the zoomed-out view is on; the count less 1 in D7; the list; pass over a record of kind 0.
const SITES_LOOP: &[i32] = &[0x0c38, 0x0001, ANY, 0x6700, 0x008a, 0x3e3c, ANY, 0x6b00, 0x0082, 0x41f8, ANY, 0x0c68, 0x0000, 0x0004];
/// Skip when the zoomed-out view is on, and on one planet; the count less 1; the list; pass over a record whose word at +10
/// is 0; ask for the place, and pass over $3FF; the sprite's size, number and attribute.
const DEPOSITS_LOOP: &[i32] = &[
    0x0c38, 0x0000, ANY, 0x6600, ANY, 0x0c78, ANY, ANY, 0x6700, ANY, 0x3e3c, ANY, 0x41f8, ANY, 0x4a68, 0x000a, 0x6700, ANY, 0x2f07,
    0x6100, ANY, 0x0240, 0x03ff, 0x0241, 0x03ff, 0x2e1f, 0xb07c, 0x03ff, 0x6700, ANY, 0x343c, ANY, 0x3638, ANY, 0x3c03, 0x5243, 0x383c,
    ANY,
];

/// The words of a loop when it is the one expected.
fn read_loop(rom: &[u8], at: i32, expected: &[i32]) -> Option<Vec<i32>> {
    let words: Vec<i32> = (0..expected.len() as i32).map(|n| rom.u16(at + n * 2)).collect();
    words.iter().zip(expected).all(|(&word, &e)| e == ANY || word == e).then_some(words)
}

#[derive(Clone, Copy, Default)]
struct SitesList {
    zoomed: i32,
    count: i32,
    table: i32,
}

#[derive(Clone, Copy, Default)]
struct DepositsList {
    zoomed: i32,
    /// The planet without deposits, and where the planet's number is kept.
    not_on: i32,
    planet: i32,
    count: i32,
    table: i32,
    size: i32,
    attr: i32,
}

pub struct Things {
    sites: Option<SitesList>,
    deposits: Option<DepositsList>,
}

impl Things {
    pub fn new(rom: &[u8], a: &Addresses) -> Things {
        let sites = read_loop(rom, a.rom.sites_draw, SITES_LOOP);
        let deposits = read_loop(rom, a.rom.deposits_draw, DEPOSITS_LOOP);
        Things {
            sites: sites.map(|w| SitesList { zoomed: w[2], count: MOST_SITES.min(w[6] + 1), table: w[10] }),
            deposits: deposits.map(|w| DepositsList {
                zoomed: w[2],
                not_on: w[6],
                planet: w[7],
                count: MOST_DEPOSITS.min(w[11] + 1),
                table: w[13],
                size: w[31] & 0xff,
                attr: w[37],
            }),
        }
    }

    pub fn lists_sites(&self) -> bool {
        self.sites.is_some()
    }

    /// Every fixed site of the planet: x, y, kind, and a word that is not 0 where there is a message to read.
    pub fn sites<'a>(&self, ram: &'a [u8]) -> impl Iterator<Item = [i32; 4]> + 'a {
        let list = self.sites.unwrap_or_default();
        let read = move |n: i32| [0, 2, 4, 10].map(|at| ram.u16(list.table + n * RECORD + at));
        (0..list.count).map(read).filter(|r| r[2] != 0)
    }

    /// Every deposit that is there now.
    pub fn deposits<'a>(&self, ram: &'a [u8]) -> impl Iterator<Item = [i32; 2]> + 'a {
        let list = self.deposits.unwrap_or_default();
        let records = (0..list.count).map(move |n| list.table + n * RECORD);
        records.filter(|r| ram.u16(r + 10) != 0).map(|r| [ram.u16(r), ram.u16(r + 2)])
    }

    /// Adds to `out` what the game has left out and a picture with these margins shows. Only on a surface.
    pub fn collect(&self, ram: &[u8], a: &Addresses, margins: Margins, out: &mut Vec<Sprite>) {
        let mask = [ram.u16(a.ram.pixel_mask_x), ram.u16(a.ram.pixel_mask_y)];
        if mask.contains(&0) {
            return;
        }
        let origin = [ram.u16(a.ram.fine_x) & mask[0], ram.u16(a.ram.fine_y) & mask[1]];
        let place = |record: i32| [0, 1].map(|n| wrapped((ram.u16(record + n as i32 * 2) & mask[n]) - origin[n], mask[n]));
        let left_out = |record: i32| ram.u16(record + 6) == LEFT_OUT && ram.u16(record + 8) == LEFT_OUT;
        let shows = |[x, y]: [i32; 2]| {
            x + 16 > -margins.left && x < 320 + margins.right && y + 16 > -margins.top && y < 224 + margins.bottom
        };
        // The zoomed-out view draws them by another rule.
        if let Some(list) = self.sites.filter(|l| ram.u8(l.zoomed) != 1) {
            for record in (0..list.count).map(|n| list.table + n * RECORD) {
                let (kind, at) = (ram.u16(record + 4), place(record));
                if kind != 0 && left_out(record) && shows(at) {
                    let attr = SITE_ATTR.get(kind as usize).copied().unwrap_or(SITE_ATTR[2]);
                    out.push(Sprite { x: at[0], y: at[1], size: SITE_SIZE, attr, bank: false });
                }
            }
        }
        if let Some(list) = self.deposits.filter(|l| ram.u8(l.zoomed) == 0 && ram.u16(l.planet) != l.not_on) {
            for record in (0..list.count).map(|n| list.table + n * RECORD) {
                let at = place(record);
                // A record made after the draw loop ran still holds an old place: then the loop's window decides
                // (ROM $7A80, both ends counted).
                let in_window = (-32..=320).contains(&at[0]) && (-32..=224).contains(&at[1]);
                if ram.u16(record + 10) != 0 && (left_out(record) || !in_window) && shows(at) {
                    out.push(Sprite { x: at[0], y: at[1], size: list.size, attr: list.attr, bank: false });
                }
            }
        }
    }
}

/// A difference of two wrapped coordinates, the nearer way round.
pub fn wrapped(d: i32, mask: i32) -> i32 {
    let half = (mask + 1) >> 1;
    ((d + half) & mask) - half
}
