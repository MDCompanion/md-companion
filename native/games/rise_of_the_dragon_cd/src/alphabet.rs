// SPDX-License-Identifier: GPL-3.0-only
//! The game's own letters, capitals and small ones, for the pages. The game never writes text: every line in it is a ready
//! picture, all drawn with one typeface. So each letter is cut out of a picture that holds it: 31 come from eight sectors of
//! the disc as the pages open, and 37 from the pictures of the menus, which the program keeps packed in work RAM. A letter
//! must stand free in its picture. The pages get all of them or none.

use shared::pages::Sectors;

/// A character and its rows, the highest bit on the left, the baseline under the seventh.
pub type Letter = (char, [u8; 16]);

/// All capitals, small letters and figures, and `.` `,` `'` `-` `!` `:`.
const TOTAL: usize = 68;

/// A letter in a picture made of sprites, whose tiles run down each column first: the sprite's first tile, how many tiles high
/// it is (1 for a plain row of tiles), the letter's place in it, and its width.
type Cut = (char, usize, usize, usize, usize, usize);

/// Pictures on the disc: first sector, sectors, place in them, tiles, whether they are packed, the letters' colour number.
struct Block {
    sector: i32,
    sectors: usize,
    at: usize,
    tiles: usize,
    packed: bool,
    ink: u8,
    letters: &'static [Cut],
}

static BLOCKS: [Block; 6] = [
    Block {
        sector: 2357, sectors: 1, at: 0x20, tiles: 126, packed: true, ink: 9,
        letters: &[
            ('D', 0, 1, 23, 0, 7), ('\'', 0, 1, 39, 0, 3), ('O', 0, 1, 71, 0, 7), ('T', 0, 1, 79, 0, 6),
            ('f', 30, 4, 25, 0, 6), ('y', 30, 4, 12, 18, 6), ('h', 46, 4, 18, 0, 7), (',', 62, 4, 21, 18, 3),
            ('!', 90, 3, 19, 13, 4), ('w', 102, 3, 4, 4, 7),
        ],
    },
    Block {
        sector: 3492, sectors: 1, at: 0x278, tiles: 63, packed: true, ink: 12,
        letters: &[('J', 0, 3, 24, 13, 7), ('Q', 0, 3, 68, 13, 6), ('W', 0, 3, 75, 13, 7), ('G', 0, 3, 99, 13, 7), ('.', 0, 3, 37, 4, 2)],
    },
    Block {
        sector: 2353, sectors: 2, at: 0x2dc, tiles: 174, packed: true, ink: 10,
        letters: &[('-', 44, 4, 22, 9, 6), ('p', 76, 4, 16, 4, 7), ('j', 124, 4, 9, 13, 6)],
    },
    Block {
        sector: 2368, sectors: 2, at: 0x6ba, tiles: 93, packed: true, ink: 13,
        letters: &[('z', 37, 4, 18, 0, 6), ('b', 57, 4, 5, 0, 7)],
    },
    // The names at the end of the game: whole tiles of a row that is not packed.
    Block {
        sector: 43066, sectors: 1, at: 8, tiles: 63, packed: false, ink: 1,
        letters: &[
            ('K', 0, 1, 31, 0, 7), ('U', 0, 1, 52, 0, 6), ('S', 0, 1, 74, 0, 6), ('Z', 0, 1, 81, 0, 7), ('V', 0, 1, 120, 0, 6),
            ('Y', 0, 1, 153, 0, 6), ('H', 0, 1, 265, 0, 6), ('P', 0, 1, 408, 0, 7), ('m', 0, 1, 455, 0, 7),
        ],
    },
    Block { sector: 43071, sectors: 1, at: 8, tiles: 63, packed: false, ink: 1, letters: &[('X', 0, 1, 454, 0, 7)] },
];

/// The one letter that is cut in two, in the first block: five rows at the foot of a sprite, three at the head of the one below.
const Q_HEAD: Cut = ('q', 38, 4, 4, 27, 7);
const Q_FOOT: (usize, usize) = (96, 3);

/// The program's own archive in work RAM ($FF7F38): seven offsets, then its parts. The second part is the menus' tiles.
const ARCHIVE: usize = 0x7f38;
const OFFSETS: [u8; 8] = [0, 0, 0, 0x1c, 0, 0, 0, 0x3a];
const MENUS: usize = ARCHIVE + 4 + 0x3a;
const MENU_TILES: usize = 0x18e;

/// In the row of the menus' tiles: the letter, its colour number, the row it begins in, its first column and its width.
static MENU_LETTERS: [(char, u8, usize, usize, usize); 37] = [
    ('0', 1, 0, 112, 6), ('1', 1, 0, 120, 6), ('2', 1, 0, 128, 6), ('3', 1, 0, 136, 6), ('4', 1, 0, 144, 6),
    ('5', 1, 0, 152, 6), ('6', 1, 0, 160, 6), ('7', 1, 0, 168, 6), ('8', 1, 0, 176, 6), ('9', 1, 0, 184, 6),
    (':', 1, 0, 2208, 2),
    ('A', 14, 0, 1750, 6), ('B', 14, 1, 2018, 7), ('C', 14, 0, 1770, 7), ('E', 1, 0, 410, 7), ('F', 1, 0, 2158, 7),
    ('I', 1, 0, 2166, 4), ('L', 1, 0, 2171, 7), ('M', 14, 0, 1757, 7), ('N', 1, 0, 384, 7), ('R', 14, 0, 1742, 7),
    ('a', 14, 0, 1724, 7), ('c', 14, 1, 2034, 6), ('d', 14, 0, 1813, 7), ('e', 14, 0, 1702, 6), ('g', 1, 0, 456, 7),
    ('i', 1, 0, 426, 4), ('k', 14, 1, 2041, 7), ('l', 14, 0, 1732, 4), ('n', 1, 0, 449, 6), ('o', 1, 0, 392, 6),
    ('r', 14, 0, 1709, 7), ('s', 1, 0, 431, 6), ('t', 1, 0, 399, 5), ('u', 14, 1, 2049, 7), ('v', 11, 0, 657, 6),
    ('x', 1, 0, 418, 7),
];

/// The letters of the disc in the drive, until those in work RAM make the set whole.
#[derive(Default)]
pub struct Alphabet {
    disc: Option<Vec<Letter>>,
    pub whole: Option<Vec<Letter>>,
}

impl Alphabet {
    pub fn open(disc: Option<&Sectors>) -> Self {
        Alphabet { disc: disc.and_then(from_disc), whole: None }
    }

    /// Looks in work RAM until the set is whole, and never again: the letters of one disc do not change.
    pub fn follow(&mut self, ram: &[u8]) {
        if let (None, Some(disc)) = (&self.whole, &self.disc) {
            self.whole = from_work_ram(ram).and_then(|work| whole(disc, &work));
        }
    }
}

/// Unpacks a block of `tiles` tiles as the program does ($FF25E6): its tiles as they are, a tree of symbols (4), or that tree
/// with runs of equal bytes (5). None for any other block, and for one that ends early.
fn unpack(data: &[u8], tiles: usize) -> Option<Vec<u8>> {
    let size = tiles * 32;
    let first = usize::from(u16::from_be_bytes([*data.first()?, *data.get(1)?]));
    if first & 0x7fff != tiles {
        return None;
    }
    if first & 0x8000 != 0 {
        return Some(data.get(2..2 + size)?.to_vec());
    }
    let mode = *data.get(2)?;
    let symbols = usize::from(u16::from_le_bytes([*data.get(3)?, *data.get(4)?]));
    let table = data.get(9..9 + symbols)?;
    let mut bits = data[9 + symbols..].iter().flat_map(|byte| (0..8).rev().map(move |n| usize::from(byte >> n & 1)));
    let mut symbol = || -> Option<u8> {
        let mut at = 0usize;
        while bits.next()? == 1 {
            at = (at + 1 + bits.next()?) << 1;
            if at >= table.len() {
                return None;
            }
        }
        table.get(at + bits.next()?).copied()
    };
    let mut out = Vec::with_capacity(size);
    match mode {
        4 => {
            while out.len() < size {
                out.push(symbol()?);
            }
        }
        5 => {
            let run = symbol()?;
            while out.len() < size {
                let value = symbol()?;
                if value != run {
                    out.push(value);
                    continue;
                }
                // A run of none ends the block.
                let count = usize::from(symbol()?);
                if count == 0 || out.len() + count > size {
                    return None;
                }
                let value = symbol()?;
                out.resize(out.len() + count, value);
            }
        }
        _ => return None,
    }
    Some(out)
}

/// The colour number of a dot of a sprite; 0 below it.
fn dot(tiles: &[u8], first: usize, high: usize, x: usize, y: usize) -> Option<u8> {
    if y >= 8 * high {
        return Some(0);
    }
    let two = *tiles.get((first + x / 8 * high + y / 8) * 32 + y % 8 * 4 + x % 8 / 2)?;
    Some(if x % 2 == 0 { two >> 4 } else { two & 15 })
}

/// Cuts out a letter. None if nothing is there, or if anything stands in the column before or after it, for the
/// sides that `asked` names.
fn cut(lit: impl Fn(usize, usize) -> Option<bool>, x: usize, y: usize, wide: usize, asked: [bool; 2]) -> Option<[u8; 16]> {
    let mut rows = [0; 16];
    for (down, row) in rows[..8].iter_mut().enumerate() {
        if asked[0] && lit(x - 1, y + down)? || asked[1] && lit(x + wide, y + down)? {
            return None;
        }
        for across in 0..wide {
            if lit(x + across, y + down)? {
                *row |= 0x80u8 >> across;
            }
        }
    }
    (rows != [0; 16]).then_some(rows)
}

fn from_disc(disc: &Sectors) -> Option<Vec<Letter>> {
    let mut letters = Vec::new();
    for (n, block) in BLOCKS.iter().enumerate() {
        let data = disc(block.sector, block.sectors)?;
        let data = data.get(block.at..)?;
        let tiles = if block.packed { unpack(data, block.tiles)? } else { data.get(..block.tiles * 32)?.to_vec() };
        for &(letter, first, high, x, y, wide) in block.letters {
            let lit = |x: usize, y: usize| Some(dot(&tiles, first, high, x, y)? == block.ink);
            letters.push((letter, cut(lit, x, y, wide, [true; 2])?));
        }
        if n == 0 {
            let (letter, first, high, x, y, wide) = Q_HEAD;
            let lit = |x: usize, y: usize| {
                let (first, high, y) = if y < 8 * high { (first, high, y) } else { (Q_FOOT.0, Q_FOOT.1, y - 8 * high) };
                Some(dot(&tiles, first, high, x, y)? == block.ink)
            };
            letters.push((letter, cut(lit, x, y, wide, [true; 2])?));
        }
    }
    Some(letters)
}

/// None until the program is loaded.
fn from_work_ram(ram: &[u8]) -> Option<Vec<Letter>> {
    if ram.get(ARCHIVE..ARCHIVE + 8)? != OFFSETS {
        return None;
    }
    let tiles = unpack(ram.get(MENUS..)?, MENU_TILES)?;
    let letter = |&(letter, ink, y, x, wide): &(char, u8, usize, usize, usize)| {
        let lit = |x: usize, y: usize| Some(dot(&tiles, 0, 1, x, y)? == ink);
        // The tile beside the letter's own may belong to another picture.
        Some((letter, cut(lit, x, y, wide, [x % 8 != 0, (x + wide) % 8 != 0])?))
    };
    MENU_LETTERS.iter().map(letter).collect()
}

/// Both parts together, if no letter is missing or like another.
fn whole(disc: &[Letter], work: &[Letter]) -> Option<Vec<Letter>> {
    let all = [disc, work].concat();
    let good = |n: usize| all[..n].iter().all(|other| other.0 != all[n].0 && other.1 != all[n].1);
    (all.len() == TOTAL && (0..TOTAL).all(good)).then_some(all)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Made-up letters: a stroke down seven rows, and beside it the letter's number in dots.
    fn made(number: usize) -> [u8; 16] {
        std::array::from_fn(|y| if y < 7 { 0x80 | (number >> y & 1) as u8 * 0x40 } else { 0 })
    }

    fn draw(tiles: &mut [u8], (first, high): (usize, usize), x: usize, y: usize, ink: u8) {
        tiles[(first + x / 8 * high + y / 8) * 32 + y % 8 * 4 + x % 8 / 2] |= if x % 2 == 0 { ink << 4 } else { ink };
    }

    fn dots(number: usize) -> impl Iterator<Item = (usize, usize)> {
        (0..8).flat_map(move |y| (0..8).filter(move |x| made(number)[y] >> (7 - x) & 1 == 1).map(move |x| (x, y)))
    }

    /// Packs tiles of one colour with a tree of four symbols.
    fn pack(tiles: &[u8], ink: u8) -> Vec<u8> {
        let table = [0, ink << 4, ink, ink * 0x11];
        let mut bits = String::new();
        for byte in tiles {
            bits += ["00", "01", "1000", "1001"][table.iter().position(|t| t == byte).unwrap()];
        }
        let mut out = ((tiles.len() / 32) as u16).to_be_bytes().to_vec();
        out.extend([4, 4, 0]);
        out.extend((tiles.len() as u16).to_le_bytes());
        out.extend([0, 0]);
        out.extend(table);
        out.extend(bits.as_bytes().chunks(8).map(|eight| (0..8).fold(0, |all, n| all << 1 | u8::from(eight.get(n) == Some(&b'1')))));
        out
    }

    /// The sectors of a made-up disc, a block each.
    fn disc() -> Vec<(i32, Vec<u8>)> {
        let mut number = 0;
        let mut sectors = Vec::new();
        for (n, block) in BLOCKS.iter().enumerate() {
            let mut tiles = vec![0; block.tiles * 32];
            for &(_, first, high, x, y, _) in block.letters {
                dots(number).for_each(|(dx, dy)| draw(&mut tiles, (first, high), x + dx, y + dy, block.ink));
                number += 1;
            }
            if n == 0 {
                let (_, first, high, x, y, _) = Q_HEAD;
                for (dx, dy) in dots(number) {
                    let (sprite, y) = if y + dy < 8 * high { ((first, high), y + dy) } else { (Q_FOOT, y + dy - 8 * high) };
                    draw(&mut tiles, sprite, x + dx, y, block.ink);
                }
                number += 1;
            }
            let data = if block.packed { pack(&tiles, block.ink) } else { tiles };
            let mut all = vec![0; block.sectors * 2048];
            all[block.at..][..data.len()].copy_from_slice(&data);
            sectors.push((block.sector, all));
        }
        sectors
    }

    fn read(sectors: &[(i32, Vec<u8>)]) -> Option<Vec<Letter>> {
        from_disc(&|first: i32, count: usize| {
            let data = &sectors.iter().find(|s| s.0 == first)?.1;
            (data.len() == count * 2048).then(|| data.clone())
        })
    }

    /// Work RAM with the menus' tiles, not packed. The letters go on from the disc's 31.
    fn ram() -> Vec<u8> {
        let mut ram = vec![0; 0x10000];
        ram[ARCHIVE..][..8].copy_from_slice(&OFFSETS);
        ram[MENUS..][..2].copy_from_slice(&(0x8000 | MENU_TILES as u16).to_be_bytes());
        for (n, &(_, ink, y, x, _)) in MENU_LETTERS.iter().enumerate() {
            dots(31 + n).for_each(|(dx, dy)| draw(&mut ram[MENUS + 2..], (0, 1), x + dx, y + dy, ink));
        }
        ram
    }

    #[test]
    fn every_letter_comes_from_its_own_place_and_small_ones_stay_small() {
        let mut alphabet = Alphabet { disc: read(&disc()), whole: None };
        // Before the program is loaded.
        alphabet.follow(&[0; 0x10000]);
        assert!(alphabet.whole.is_none());
        alphabet.follow(&ram());
        let all = alphabet.whole.clone().unwrap();
        for (n, (letter, rows)) in all.iter().enumerate() {
            assert_eq!(*rows, made(n), "{letter}");
        }
        let mut signs: Vec<char> = all.iter().map(|l| l.0).collect();
        signs.sort_unstable();
        let mut wanted: Vec<char> = ('A'..='Z').chain('a'..='z').chain('0'..='9').chain(".,'-!:".chars()).collect();
        wanted.sort_unstable();
        assert_eq!(signs, wanted);
        // Once whole, it stays when the memory holds something else.
        alphabet.follow(&[0xff; 0x10000]);
        assert_eq!(alphabet.whole, Some(all));
    }

    #[test]
    fn the_pages_read_no_more_of_the_disc_than_they_may() {
        assert_eq!(BLOCKS.iter().map(|block| block.sectors).sum::<usize>(), 8);
    }

    #[test]
    fn one_letter_missing_or_not_free_means_none() {
        let part = read(&disc()).unwrap();
        let try_ram = |ram: &[u8]| from_work_ram(ram).and_then(|work| whole(&part, &work));
        assert!(try_ram(&ram()).is_some());
        let at = |x: usize, y: usize| MENUS + 2 + x / 8 * 32 + y * 4 + x % 8 / 2;
        // `v` is gone.
        let mut gone = ram();
        (0..8).for_each(|y| gone[at(657, y)] = 0);
        (0..8).for_each(|y| gone[at(658, y)] = 0);
        assert!(try_ram(&gone).is_none());
        // Something stands right before `v`.
        let mut close = ram();
        close[at(656, 3)] |= 0xb0;
        assert!(try_ram(&close).is_none());
        // Two alike, or one twice.
        let work = from_work_ram(&ram()).unwrap();
        let mut alike = work.clone();
        alike[5].1 = part[0].1;
        assert!(whole(&part, &alike).is_none());
        let mut twice = work.clone();
        twice[5].0 = part[0].0;
        assert!(whole(&part, &twice).is_none());
        assert!(whole(&part[1..], &work).is_none());
    }

    #[test]
    fn a_disc_that_is_not_as_known_gives_no_letters() {
        assert!(from_disc(&|_: i32, _: usize| None).is_none());
        for fill in [0, 0xff] {
            assert!(from_disc(&|_: i32, count: usize| Some(vec![fill; count * 2048])).is_none());
        }
        assert!(from_disc(&|_: i32, _: usize| Some(Vec::new())).is_none());
        for n in 0..BLOCKS.len() {
            let mut one = disc();
            one[n].1.fill(0xff);
            assert!(read(&one).is_none());
        }
    }

    #[test]
    fn runs_are_unpacked() {
        // 00, 01, 1000 and 1001 are the four symbols; the first one read, $fe, announces a run: 32 of $11.
        let head = [0, 1, 5, 4, 0, 5, 0, 0, 0, 0xfe, 0x11, 32, 0];
        let with = |stream: &[u8]| unpack(&[&head[..], stream].concat(), 1);
        assert_eq!(with(&[0b0000_1000, 0b0100_1001]), Some(vec![0x11; 32]));
        // A run of none before the tiles are full.
        assert_eq!(with(&[0b0000_1001, 0, 0]), None);
        // A run that goes past the end: $11 first, then 32 more.
        assert_eq!(with(&[0b0001_0010, 0b0001_0000]), None);
    }

    #[test]
    fn damaged_blocks_are_refused_without_a_fault() {
        let good = pack(&[0x99; 64], 9);
        assert_eq!(unpack(&good, 2), Some(vec![0x99; 64]));
        assert!(unpack(&good, 3).is_none());
        for length in 0..good.len() {
            assert!(unpack(&good[..length], 2).is_none(), "{length}");
        }
        for (at, value) in [(2, 0), (2, 8), (3, 0), (4, 0xff)] {
            let mut bad = good.clone();
            bad[at] = value;
            assert!(unpack(&bad, 2).is_none(), "{at}");
        }
        // Any bytes at all, behind a header that fits.
        let mut seed = 1u32;
        for round in 0..500 {
            let mut data: Vec<u8> = (0..300)
                .map(|_| {
                    seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12_345);
                    (seed >> 16) as u8
                })
                .collect();
            data[..5].copy_from_slice(&[0, 2, 4 + (round % 2) as u8, (round % 100) as u8, 0]);
            assert!(unpack(&data, 2).is_none_or(|tiles| tiles.len() == 64));
        }
    }
}
