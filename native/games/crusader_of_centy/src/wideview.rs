// SPDX-License-Identifier: GPL-3.0-only
//! Widescreen: the area goes on past the console's picture from the game's own blocks and loaded map. Health, money and
//! speech are given out to be drawn at a size of their own; without that, health and money go to the corners. The field's
//! addresses were first pointed out by the public Crusader of Centy Recomp
//! (github.com/OriginalSwayze/crusader-of-centy-recomp) and checked against both planes.

use shared::Bytes;
use widescreen::{h_scroll, is_dark, plane_cell, Layer, Machine, Margins, OwnPiece, OwnSizes, Place, Round, Scene, Sprite, BLACK};

/// The loaded map: a word an entry, `stride` bytes a row of blocks. The camera's words stand behind it.
const MAP: i32 = 0x2c04;
const MAP_END: i32 = 0xa4d0;
/// Frames a lit screen must want the other size before it changes.
const HOLD: i32 = 45;
/// The attribute of the piece, 8 by 32, at the speech box's top left corner. The other corners are the same, mirrored.
const CORNER: i32 = 0x80e0;
const ACROSS: i32 = 0x800;
const DOWN: i32 = 0x1000;

/// The part of the map under the console's picture.
#[derive(Clone, Copy)]
struct Field {
    /// 0 is the world map.
    area: i32,
    plane: usize,
    stride: i32,
    rows: i32,
    x: i32,
    y: i32,
    hs: i32,
    vs: i32,
}

/// The entry of a cell: a map word names a block, and the block's four entries stand in reading order.
pub fn entry(ram: &[u8], stride: i32, rows: i32, x: i32, y: i32) -> i32 {
    if x < 0 || y < 0 || x >= stride || y >= rows * 2 {
        return 0;
    }
    let block = ram.u16(MAP + (y >> 1) * stride + (x >> 1) * 2) & 0x3ff;
    ram.u16(block * 8 + ((y & 1) * 2 + (x & 1)) * 2)
}

fn name_table(m: &Machine, plane: usize) -> i32 {
    let reg = &m.vdp.reg;
    if plane == 0 {
        i32::from(reg[2] & 0x38) << 10
    } else {
        i32::from(reg[4] & 7) << 13
    }
}

/// The world map has the same blocks on plane A, but its routine keeps no block registers. The plane stands a whole number
/// of blocks from the world, so the camera's rounding finds the place.
fn world(m: &Machine, stride: i32, rows: i32) -> Field {
    let hs = h_scroll(m.vdp, 0, 0) & 511;
    let vs = i32::from(m.vdp.vsram[0]) & 255;
    let x = (m.ram.s16(0xa4f2) + hs + 8).div_euclid(16) * 16 - hs;
    let y = (m.ram.s16(0xa4f6) - vs + 8).div_euclid(16) * 16 + vs;
    Field { area: 0, plane: 0, stride, rows, x, y, hs, vs }
}

fn field(m: &Machine) -> Option<Field> {
    let (ram, reg) = (m.ram, &m.vdp.reg);
    let area = ram.u16(0xfe76);
    if area == 0xffff || ram.u16(0xac00) == 0 || ram.u16(0xa4de) != 0 || reg[12] & 1 == 0 || reg[16] != 1 || reg[11] & 7 != 0 {
        return None;
    }
    let (stride, rows) = (ram.u16(0xa518), ram.u16(0xa51c) + 1);
    if stride == 0 || stride & 1 != 0 || ram.u16(0xa51a) != stride - 2 || MAP + stride * rows > MAP_END {
        return None;
    }
    let field = if area == 0 {
        world(m, stride, rows)
    } else {
        let (px, py) = (ram.u16(0xa50c), ram.u16(0xa50e));
        if px >= 32 || py >= 16 {
            return None;
        }
        // The town streams plane B. Rooms indoors can stream plane A: the game's own pointer into video memory tells which.
        let at = ram.u16(0xa502) - py * 256 - px * 4;
        let plane = (0..2).find(|&plane| at == name_table(m, plane))?;
        let hs = m.vdp.vram[..].u16(((i32::from(reg[13] & 63)) << 10) + plane as i32 * 2) & 511;
        let vs = i32::from(m.vdp.vsram[plane]) & 255;
        // The block registers are of the row and column streamed last; the chip owns the fine scroll. Their difference is
        // unwrapped across the ring to the nearest pixel of the world.
        let x = ram.s16(0xa504) * 16 + (((-hs - px * 16 + 256) & 511) - 256);
        let y = ram.s16(0xa506) * 16 + (((vs - py * 16 + 128) & 255) - 128);
        Field { area, plane, stride, rows, x, y, hs, vs }
    };
    let Field { x, y, .. } = field;
    (x >= 0 && y >= 0 && x + 320 <= stride * 8 && y + 224 <= rows * 16).then_some(field)
}

/// Whether the field's plane shows what the map says, on every whole cell of the console's picture.
fn matches(m: &Machine, f: &Field) -> bool {
    let cells = |from: i32, length: i32| (from + 7) >> 3..(from + length) >> 3;
    cells(f.y, 224).all(|y| {
        cells(f.x, 320).all(|x| {
            let shown = plane_cell(m.vdp, f.plane, (x * 8 - f.x - f.hs) >> 3, (y * 8 - f.y + f.vs) >> 3);
            shown == entry(m.ram, f.stride, f.rows, x, y)
        })
    })
}

/// A sprite of the list, where the console shows it.
#[derive(Clone, Copy)]
struct Shown {
    number: usize,
    sprite: Sprite,
}

/// The chip's sprite list in drawing order.
fn sprites(m: &Machine) -> Vec<Shown> {
    let vram = &m.vdp.vram[..];
    let table = i32::from(m.vdp.reg[5] & 126) << 9;
    let mut list = Vec::new();
    let mut number = 0;
    for _ in 0..80 {
        let at = table + number * 8;
        let (x, y) = ((vram.u16(at + 6) & 511) - 128, (vram.u16(at) & 511) - 128);
        let sprite = Sprite { x, y, size: vram.u8(at + 2), attr: vram.u16(at + 4), bank: false };
        list.push(Shown { number: number as usize, sprite });
        number = vram.u8(at + 3) & 127;
        if number == 0 || number >= 80 {
            break;
        }
    }
    list
}

/// The health and money sprites, or none when the list is not the one of play. They are one run of it: sprite 1, then from
/// the last piece down to 2. It comes first, or behind the speech box's sprites while someone talks.
fn status(list: &[Shown]) -> &[Shown] {
    let is = |s: &Shown, x, y, width, height, attr| {
        let p = &s.sprite;
        (p.x, p.y, p.width(), p.height(), p.attr) == (x, y, width, height, attr)
    };
    let Some(first) = list.iter().position(|s| s.number == 1) else { return &[] };
    let end = list.get(first + 1).map_or(0, |s| s.number);
    let Some(run) = list[first..].get(..end).filter(|_| (5..=14).contains(&end)) else { return &[] };
    // Piece i of the display is sprite i.
    let at = |i: usize| &run[if i == 1 { 0 } else { end - i + 1 }];
    let fixed = is(&run[0], 16, 8, 16, 16, 0x80f0)
        && is(at(2), 32, 16, 16, 8, 0x8082)
        && is(at(end - 1), 120, 8, 16, 16, 0x80ec)
        && is(at(end), 144, 16, 32, 8, 0x8088);
    let bar = |i: usize| {
        let s = &at(i).sprite;
        s.height() == 8 && (0x8080..0x8100).contains(&s.attr) && (s.x, s.y) == (16 + 32 * (i as i32 - 3), 28)
    };
    if fixed && (2..=end).all(|i| at(i).number == i) && (3..end - 1).all(bar) {
        run
    } else {
        &[]
    }
}

/// Whether a sprite is of the first palette and in front, as the speech box, its words and the status are. The town's own
/// are behind.
fn in_front(s: &Sprite) -> bool {
    s.attr & 0xe000 == 0x8000
}

/// The speech box, its frame and all that is written in it. Empty unless all four corners stand.
fn speech(list: &[Shown], status: &[Shown]) -> Vec<Shown> {
    let corner = |turned: i32| {
        let mut all = list.iter().map(|s| s.sprite);
        all.find(|s| (s.attr, s.width(), s.height()) == (CORNER | turned, 8, 32))
    };
    let corners = (corner(0), corner(ACROSS), corner(DOWN), corner(DOWN | ACROSS));
    let (Some(first), Some(right), Some(below), Some(last)) = corners else { return Vec::new() };
    let level = right.y == first.y && last.y == below.y && below.x == first.x && last.x == right.x;
    if !level || right.x <= first.x || below.y <= first.y {
        return Vec::new();
    }
    let (across, down) = (first.x..right.x + 8, first.y..below.y + 40);
    let written = |s: &&Shown| in_front(&s.sprite) && across.contains(&s.sprite.x) && down.contains(&s.sprite.y);
    list.iter().filter(written).filter(|s| status.iter().all(|other| other.number != s.number)).copied().collect()
}

/// Takes the status and the speech box out of the picture.
fn take_out(m: &Machine, list: &[Shown], places: &mut [Place; 80]) -> OwnSizes {
    let status = status(list);
    let speech = speech(list, status);
    let mut own = OwnSizes::default();
    for (all, bottom) in [(status, false), (&speech[..], true)] {
        let sprites: Vec<Sprite> = all.iter().map(|s| s.sprite).collect();
        own.pieces.extend(OwnPiece::new(m.vdp, &sprites, bottom));
        all.iter().for_each(|s| places[s.number] = Place::OwnSize);
    }
    // A box that is not whole yet, or a second one, stays in the picture. In plain play there is none.
    if list.iter().any(|s| s.sprite.attr & !(ACROSS | DOWN) == CORNER && s.sprite.height() == 32) {
        let seen = |s: &Sprite| s.x < 320 && s.x + s.width() > 0 && s.y < 224 && s.y + s.height() > 0;
        let left = list.iter().filter(|s| places[s.number] != Place::OwnSize).map(|s| s.sprite);
        own.words = Sprite::around(&left.filter(|s| in_front(s) && seen(s)).collect::<Vec<_>>());
    }
    own
}

#[derive(Default)]
pub struct Area {
    wide: bool,
    waited: i32,
    field: Option<Field>,
    own_sizes: OwnSizes,
}

impl Scene for Area {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        self.own_sizes = OwnSizes::default();
        let requested = round.asked.beyond(320, 224);
        let want = requested && field(m).is_some();
        // On a dark screen nothing can be seen to jump.
        if want == self.wide {
            self.waited = 0;
        } else {
            self.waited += 1;
            if !requested || is_dark(m.vdp) || self.waited > HOLD {
                (self.wide, self.waited) = (want, 0);
            }
        }
        (self.wide && requested).then(|| round.asked.centred(320, 224))
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        round.sprites = [Place::Game; 80];
        self.field = field(m).filter(|f| matches(m, f));
        let Some(f) = self.field else { return false };
        round.primary = f.plane;
        round.layers[f.plane] = Layer { x: f.x, y: f.y, scroll_x: f.hs, scroll_y: f.vs };
        // The other layer (shadows, clouds, snow) stands whole in its plane and scrolls at its own speed.
        let other = 1 - f.plane;
        let hs = h_scroll(m.vdp, other, 0) & 511;
        let vs = i32::from(m.vdp.vsram[other]) & 255;
        round.layers[other] = Layer { x: -hs, y: vs, scroll_x: hs, scroll_y: vs };

        let Margins { left, top, .. } = round.margins;
        if round.asked.displays_at_edges && (left > 0 || top > 0) {
            let list = sprites(m);
            if round.asked.own_sizes {
                self.own_sizes = take_out(m, &list, &mut round.sprites);
                return true;
            }
            for &Shown { number, mut sprite } in status(&list) {
                // The coin and the money go to the right edge, the rest to the left.
                sprite.x += if sprite.x >= 120 && sprite.y < 28 { left + 128 } else { -left };
                sprite.y -= top;
                round.sprites[number] = Place::Moved(sprite);
            }
        }
        true
    }

    fn own_sizes(&self) -> Option<&OwnSizes> {
        Some(&self.own_sizes)
    }

    fn cells(&mut self, m: &Machine, _round: &Round, plane: usize, x: i32, y: i32, row: &mut [i32]) {
        let Some(f) = self.field else { return };
        for (x, cell) in (x..).zip(row) {
            *cell = if plane == f.plane {
                entry(m.ram, f.stride, f.rows, x, y)
            } else if f.area == 0 && !console_cells(h_scroll(m.vdp, plane, 0) & 511).contains(&x) {
                // The world map's other layer (the roads found, the names) is written for the console's own picture
                // only, with old scraps around it: the land beside it goes without.
                0
            } else {
                plane_cell(m.vdp, plane, x, y)
            };
        }
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let Some(f) = self.field else { return };
        for (x, cell) in (x..).zip(row) {
            if x < 0 || x >= f.stride || y < 0 || y >= f.rows * 2 {
                *cell = BLACK;
            }
        }
    }
}

/// The cells of a layer that the console's picture shows, for one that begins at minus its scroll.
fn console_cells(hs: i32) -> std::ops::RangeInclusive<i32> {
    -hs >> 3..=(319 - hs) >> 3
}

#[cfg(test)]
mod tests {
    use super::*;
    use mdengine::vdp::Vdp;

    /// The status as in play with two pieces of health, by sprite number from 1: left, top, size and attribute.
    const STATUS: [[i32; 4]; 6] = [
        [16, 8, 5, 0x80f0], [32, 16, 4, 0x8082], [16, 28, 12, 0x8090], [48, 28, 12, 0x8094], [120, 8, 5, 0x80ec], [144, 16, 12, 0x8088],
    ];
    /// A speech box with a word in it, and somebody of the town who stands behind it.
    const SPEECH: [[i32; 4]; 6] = [
        [40, 140, 3, 0x80e0], [272, 140, 3, 0x88e0], [40, 172, 3, 0x90e0], [272, 172, 3, 0x98e0], [64, 156, 12, 0x8100], [100, 150, 5, 0x2200],
    ];

    /// A chip whose list has these sprites, `(number, sprite)` in drawing order.
    fn chip(list: &[(usize, [i32; 4])]) -> Box<Vdp> {
        let mut vdp = Box::new(Vdp::new(false));
        vdp.reg[5] = 0x78;
        // The list begins at sprite 0, which the game keeps out of sight.
        let mut from = 0;
        for &(number, [x, y, size, attr]) in list {
            vdp.vram[0xf000 + from * 8 + 3] = number as u8;
            let words = [y + 128, size << 8, attr, x + 128];
            for (n, word) in words.into_iter().enumerate() {
                vdp.vram[0xf000 + number * 8 + n * 2..][..2].copy_from_slice(&(word as u16).to_be_bytes());
            }
            from = number;
        }
        vdp
    }

    fn status_run() -> Vec<(usize, [i32; 4])> {
        [1, 6, 5, 4, 3, 2].map(|number| (number, STATUS[number - 1])).to_vec()
    }

    fn taken_out(list: &[(usize, [i32; 4])]) -> (OwnSizes, Vec<usize>) {
        let (vdp, ram) = (chip(list), vec![0; 0x10000]);
        let m = Machine { rom: &[], ram: &ram, vdp: &vdp };
        let mut places = [Place::Game; 80];
        let own = take_out(&m, &sprites(&m), &mut places);
        (own, (0..80).filter(|&n| places[n] == Place::OwnSize).collect())
    }

    #[test]
    fn status_and_speech_are_taken_out_whole() {
        let boxes = |own: &OwnSizes| own.pieces.iter().map(|p| (p.at, p.bottom)).collect::<Vec<_>>();
        let status = ([16, 8, 160, 28], false);
        let (own, gone) = taken_out(&status_run());
        assert_eq!((boxes(&own), own.words, gone), (vec![status], None, (1..7).collect()));

        let speech: Vec<_> = (20..).zip(SPEECH).collect();
        let (own, gone) = taken_out(&[speech.clone(), status_run()].concat());
        assert_eq!((boxes(&own), own.words), (vec![status, ([40, 140, 240, 64], true)], None));
        // Whoever stands behind the box stays in the picture.
        assert_eq!(gone, (1..7).chain(20..25).collect::<Vec<_>>());

        // A box without its last corner stays, and is not to be covered.
        let part = [&speech[..3], &speech[4..], &status_run()[..]].concat();
        let (own, gone) = taken_out(&part);
        assert_eq!((boxes(&own), own.words, gone), (vec![status], Some([40, 140, 240, 64]), (1..7).collect()));
    }

    #[test]
    fn another_list_leaves_everything_in_the_picture() {
        let mut other = status_run();
        other[1].1[0] += 1;
        assert_eq!(taken_out(&other), (OwnSizes::default(), vec![]));
    }
}
