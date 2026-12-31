// SPDX-License-Identifier: GPL-3.0-only
//! Chuck Rock II (Mega-CD, Europe). Optional scenery beyond the picture in stage 1-1.
//! Creatures and moving platforms still depend on the game's own sprite list. The status display goes to the edges.

pub mod added;
mod pages;

use mdengine::game::{Game, Watches};
use mdengine::genesis::Mem;
use mdengine::renderer::Image;
use mdengine::vdp::Vdp;
use shared::facts::{self, Table};
use shared::pages::Look;
use shared::{Bytes, LiveLook, Module, View};
use std::any::Any;
use widescreen::{
    before, h_scroll, is_dark, plane_cell, plane_row, Asked, Layer, Machine, Margins, Picture, Place, Round, Scene, Spot,
    Sprite, Wide, BLACK,
};

pub const DISC_MARK: &str = "E592F01BB3786A2153EB08F296F685531E76C820";

pub static MODULE: Module = Module {
    game: &facts::Game {
        id: "cd-fed4e38c",
        title: "Chuck Rock II: Son of Chuck",
        six_button: false,
        speed_steps: false,
        tall_table: false,
        button_names: Table(&[]),
        touch_names: Table(&[]),
        right_stick: Table(&[]),
        title_buttons: &[],
        buttons_help: None,
        pad: Table(&[]),
        keys: Table(&[]),
        settings: Table(&[("view", "original")]),
        save: None,
        no_save: false,
        eeprom: None,
    },
    cartridges: &[],
    tweaks: &[],
    picture: || Box::new(DiscPicture::default()),
    view: || Box::new(Nothing),
    pages: Some(&pages::PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

struct Nothing;

impl View for Nothing {
    type Seen = ();
    fn read(&mut self, _rom: &[u8], _ram: &[u8], _frame: u64) {}

    fn live_look(&self) -> Option<LiveLook> {
        Some(card)
    }
}

/// The stone letters while a stage card is up, read as from the cartridge game's card. The disc has no known figures.
/// Nothing is taken unless all 26 letters differ.
fn card(v: &Vdp) -> Option<Look> {
    let look = chuck_rock_2::card(v, &[])?;
    let letters: Vec<_> = look.wide.iter().filter(|l| l.0.is_ascii_uppercase()).map(|l| l.1).collect();
    let differ = letters.iter().enumerate().all(|(n, rows)| !letters[..n].contains(rows));
    differ.then_some(look)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_letters_of_the_card_must_all_differ() {
        const FIRST: usize = 0x794;
        let mut v = Vdp::new(false);
        (v.reg[1], v.reg[2], v.reg[7], v.reg[16]) = (0x40, 0x30, 0, 1);
        (v.cram[0], v.cram[16 + 4]) = (0, 0x0eee);
        // One dot of the face for each letter, in a row of its own or further along.
        for n in 0..26 {
            v.vram[(FIRST + 4 * n) * 32 + 4 * (n / 8) + n % 8 / 2] = if n % 2 == 0 { 0x40 } else { 0x04 };
        }
        for (from, text) in [(10, "GET"), (18, "READY")] {
            for (n, letter) in text.bytes().enumerate() {
                for part in 0..4 {
                    let at = 0xc000 + 2 * ((21 + part % 2) * 64 + from + 2 * n + part / 2);
                    let cell = 0xa000 | (FIRST + 4 * usize::from(letter - b'A') + part) as u16;
                    v.vram[at..at + 2].copy_from_slice(&cell.to_be_bytes());
                }
            }
        }
        assert!(card(&v).is_some());
        // B made like A.
        v.vram.copy_within(FIRST * 32..(FIRST + 4) * 32, (FIRST + 4) * 32);
        assert!(card(&v).is_none());
    }

    /// A made-up sprite table with the status display: figures of `tile`.
    fn table(tile: i32) -> Vdp {
        let mut v = Vdp::new(false);
        v.reg[5] = 0x78;
        for (n, &(x, y, size)) in STATUS.iter().enumerate() {
            let tile = match n {
                FACE => FACE_TILE,
                BOTTLE => BOTTLE_TILE,
                _ => tile,
            };
            let words = [y + 128, size << 8 | (n as i32 + 1), 0xe000 | tile, x + 128];
            for (word, at) in words.iter().zip((0xf000 + n * 8..).step_by(2)) {
                v.vram[at..at + 2].copy_from_slice(&(*word as u16).to_be_bytes());
            }
        }
        v
    }

    /// Where the status display's first figure, face, lives and bottle are after `pictures` pictures; None for those
    /// left to the game.
    fn placed(v: &Vdp, margins: (i32, i32), columns: std::ops::Range<i32>, edges: bool, pictures: u32) -> [Option<i32>; 4] {
        let mut slope = Slope { columns, ..Slope::default() };
        let mut round = Round::default();
        (round.margins.left, round.margins.right) = margins;
        round.asked.displays_at_edges = edges;
        for _ in 0..pictures {
            round.sprites.fill(Place::Game);
            slope.place_status(v, &mut round, 800);
        }
        [0, FACE, 9, BOTTLE].map(|n| match round.sprites[n] {
            Place::Moved(s) => Some(s.x),
            _ => None,
        })
    }

    #[test]
    fn the_status_display_goes_to_the_edges_of_what_is_drawn() {
        // Columns 88 to 151 are all of a picture with 96 more on each side of map column 800.
        let v = table(0x7b4);
        let out = [Some(94), Some(-80), Some(-42), Some(356)];
        assert_eq!(placed(&v, (96, 96), 88..152, true, 51), out);
        assert_eq!(placed(&table(0x7c0), (96, 96), 88..152, true, 51), out);
        // Not before a second: until then they are the game's own.
        assert_eq!(placed(&v, (96, 96), 88..152, true, 50), [Some(94), None, None, None]);
        // Near an end, with uneven margins: the same places in the whole picture as above.
        assert_eq!(placed(&v, (32, 160), 96..160, true, 51), [Some(158), Some(-16), Some(22), Some(420)]);
        // A black strip at the left: only the bottle goes out.
        assert_eq!(placed(&v, (96, 96), 90..152, true, 51), [Some(94), None, None, Some(356)]);
        // "In the middle".
        assert_eq!(placed(&v, (96, 96), 88..152, false, 51), [None; 4]);
        // At the start of the stage, with the chip two dots behind the camera: the face goes out all the same.
        let mut slope = Slope { columns: 0..60, ..Slope::default() };
        let mut round = Round::default();
        (round.margins.left, round.margins.right) = (32, 128);
        for _ in 0..51 {
            slope.place_status(&v, &mut round, 30);
        }
        assert!(matches!(round.sprites[FACE], Place::Moved(s) if s.x == -16));
    }

    /// `table` with the registers of the playfield and something to see in each sprite.
    fn in_play() -> Vdp {
        let mut v = table(0x7b4);
        for (n, value) in [(0, 0x14), (1, 0x64), (2, 0x30), (4, 7), (11, 3), (12, 0x81), (13, 0x34), (16, 1)] {
            v.reg[n] = value;
        }
        v.cram[49] = 0x0eee;
        v.vram[FACE_TILE as usize * 32..(*FIGURES.end() as usize + 4) * 32].fill(0x11);
        v
    }

    #[test]
    fn only_what_the_page_shows_is_left_out() {
        let v = in_play();
        assert!(playfield(&v));
        assert_eq!([0, CORNERS, SCORE, CORNERS | SCORE].map(|below| pieces(&v, below).len()), [0, 3, 8, 11]);
        assert_eq!(pieces(&v, CORNERS)[0], [16 + 128, 184 + 128, 15, 0xe000 | FACE_TILE]);
        // One piece is another: none is taken for the display.
        let mut other = in_play();
        other.vram[0xf000 + BOTTLE * 8 + 5] ^= 4;
        assert!(pieces(&other, CORNERS | SCORE).is_empty());
        // Paused, the word stays in the picture.
        let mut paused = in_play();
        for n in 0..FACE {
            let words = [14 + 128, n as i32 + 1, 0xe000 | (PAUSE_TILE + n as i32), 132 + 8 * n as i32 + 128];
            for (word, at) in words.iter().zip((0xf000 + n * 8..).step_by(2)) {
                paused.vram[at..at + 2].copy_from_slice(&(*word as u16).to_be_bytes());
            }
        }
        assert_eq!(pieces(&paused, CORNERS | SCORE), pieces(&v, CORNERS));
    }

    #[test]
    fn the_page_tells_which_parts_it_shows() {
        use mdpages::Game as _;
        let read = |v: &Vdp| {
            let mut page = pages::Status::default();
            let console = mdpages::Console { rom: &[], ram: &[], more: &[], vdp: v, battery: &[], frame: 1 };
            page.after_frame(&console, &mut mdpages::Kept::default());
            page.status_shown("status")
        };
        let mut v = in_play();
        assert_eq!(read(&v), CORNERS | SCORE);
        // No values: a picture without the display, as in a menu.
        v.vram[0xf000..0xf400].fill(0);
        assert_eq!(read(&v), 0);
    }

    #[test]
    fn nothing_moves_unless_all_eleven_are_there() {
        let mut v = table(0x7b4);
        // The lives' figure gone.
        v.vram[0xf000 + 9 * 8..][..8].fill(0);
        assert!(status(&v).is_none());
        assert_eq!(placed(&v, (96, 96), 88..152, true, 51), [None; 4]);
        // Paused, the word stands where the figures were, and nothing else moves.
        let mut v = table(0x7b4);
        for n in 0..FACE {
            let words = [14 + 128, n as i32 + 1, 0xe000 | (PAUSE_TILE + n as i32), 132 + 8 * n as i32 + 128];
            for (word, at) in words.iter().zip((0xf000 + n * 8..).step_by(2)) {
                v.vram[at..at + 2].copy_from_slice(&(*word as u16).to_be_bytes());
            }
        }
        assert_eq!(placed(&v, (96, 96), 88..152, true, 51), [Some(132), Some(-80), Some(-42), Some(356)]);
        // A tile that is no figure.
        assert!(status(&table(0x700)).is_none());
        // Another bottle, or something else in its place.
        let mut v = table(0x7b4);
        v.vram[0xf000 + BOTTLE * 8 + 5] ^= 4;
        assert!(status(&v).is_none());
    }
}

// The disc's second processor sets A5 at $13F60. Stage setup at $160BE counts
// seven blocks of border on each side. The two maps are in 2M Word RAM.
const BASE: i32 = 0xb510;
const BLOCKS: usize = 0xd792;
const STRIDE: usize = 253 * 2;
const GROUND: usize = 0xa62be - 0x80000 + 7 * STRIDE;
const WIDTH: i32 = (253 - 14) * 16;
const HEIGHT: i32 = (42 - 14) * 16;

#[derive(Default)]
struct DiscPicture {
    wide: Wide<Slope>,
    wanted: bool,
}

impl Picture for DiscPicture {
    fn ask(&mut self, asked: Asked) {
        self.wanted = asked.width > 320;
        self.wide.ask(asked);
    }

    fn spot(&self, x: i32, y: i32) -> Spot {
        self.wide.spot(x, y)
    }
}

impl Game for DiscPicture {
    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        self.wide.power_on(mem, watches);
    }

    fn before_frame(&mut self, vdp: &mut Vdp, mem: &Mem) {
        let slope = &mut self.wide.scene;
        slope.camera = None;
        if self.wanted && playfield(vdp) {
            if let Some(cd) = mem.addon().and_then(|a| (a as &dyn Any).downcast_ref::<mdcd::Cd>()) {
                slope.camera = slope.read(&cd.unit.program, &cd.unit.word);
            }
        }
        self.wide.before_frame(vdp, mem);
    }

    fn render_line(&mut self, vdp: &mut Vdp, mem: &Mem, y: i32) {
        self.wide.render_line(vdp, mem, y);
    }

    fn image(&self) -> Image<'_> {
        self.wide.image()
    }
}

fn playfield(v: &Vdp) -> bool {
    v.h40()
        && v.picture_lines == 224
        && v.reg[12] & 6 == 0
        && !is_dark(v)
        && v.reg[2] & 0x38 == 0x30
        && v.reg[4] & 7 == 7
        && v.reg[5] == 0x78
        && v.reg[11] & 7 == 3
        && v.reg[13] & 0x3f == 0x34
        && v.reg[16] == 1
        && v.reg[17] == 0
        && v.reg[18] == 0
}

/// The status display: the score's eight figures, the face with the lives and the bottle, entries 0 to 10 of the sprite
/// table, each linked to the next. x and y on the screen, and the size.
const STATUS: [(i32, i32, i32); 11] = [
    (94, 10, 5), (112, 10, 5), (130, 10, 5), (148, 10, 5), (166, 10, 5), (184, 10, 5), (202, 10, 5), (220, 10, 5),
    (16, 184, 15), (54, 192, 5), (260, 184, 15),
];
const FACE: usize = 8;
const BOTTLE: usize = 10;
const FACE_TILE: i32 = 0x794;
/// The disc has its tiles one after the other: the face sixteen, the bottle sixteen, then the ten figures of four tiles
/// each, $7B4 to $7DB. Only 0 ($7B4) and 3 ($7C0) are confirmed on the disc.
const BOTTLE_TILE: i32 = 0x7a4;
const FIGURES: std::ops::RangeInclusive<i32> = 0x7b4..=0x7d8;
/// A second of the console's pictures.
const STEADY: u32 = 50;

/// While the game is paused, its word takes the places of the eight figures: eight letters of one tile each.
const PAUSE_AT: (i32, i32) = (132, 14);
const PAUSE_TILE: i32 = 0x7d0;

/// The eleven sprites of the status display, only while all are where they belong.
fn status(v: &Vdp) -> Option<[Sprite; 11]> {
    let table = (i32::from(v.reg[5]) & 0x7e) << 9;
    let paused = v.vram[..].u8(table + 2) == 0;
    let mut all = [Sprite::default(); 11];
    for (n, (&place, sprite)) in STATUS.iter().zip(&mut all).enumerate() {
        let word = paused && n < FACE;
        let (x, y, size) = if word { (PAUSE_AT.0 + n as i32 * 8, PAUSE_AT.1, 0) } else { place };
        let at = table + n as i32 * 8;
        let attr = v.vram[..].u16(at + 4);
        let tile = attr & 0x7ff;
        let tile_fits = match n {
            FACE => tile == FACE_TILE,
            _ if word => tile == PAUSE_TILE + n as i32,
            BOTTLE => tile == BOTTLE_TILE,
            _ => FIGURES.contains(&tile) && tile % 4 == 0,
        };
        // Priority, palette line 3, not flipped.
        if (v.vram[..].u16(at) & 511) - 128 != y
            || (v.vram[..].u16(at + 6) & 511) - 128 != x
            || v.vram[..].u8(at + 2) != size
            || n != BOTTLE && v.vram[..].u8(at + 3) != n as i32 + 1
            || attr & 0xf800 != 0xe000
            || !tile_fits
        {
            return None;
        }
        *sprite = Sprite { x, y, size, attr, bank: false };
    }
    Some(all)
}

/// The parts of the status display that the page shows, as `Asked::status_below` counts them: the face with the lives and
/// the bottle, and the score.
const CORNERS: u8 = 1;
const SCORE: u8 = 2;

/// The sprites of the parts `below`, as the table has them. The word that stands for the score in a pause is none of them.
fn pieces(v: &Vdp, below: u8) -> Vec<[i32; 4]> {
    let all = playfield(v).then(|| status(v)).flatten();
    let wanted = |n: usize, s: &Sprite| if n < FACE { below & SCORE != 0 && s.size != 0 } else { below & CORNERS != 0 };
    let sprites = all.iter().flatten().enumerate().filter(|(n, s)| wanted(*n, s));
    sprites.map(|(_, s)| [s.x + 128, s.y + 128, s.size, s.attr]).collect()
}

#[derive(Default)]
struct Slope {
    camera: Option<(i32, i32)>,
    blocks: Vec<u8>,
    ground: Vec<u8>,
    columns: std::ops::Range<i32>,
    /// Pictures for which the whole left and the whole right margin have been drawn.
    whole: [u32; 2],
}

impl Slope {
    /// The score goes to the middle of the wider picture, the face with the lives to its left edge and the bottle to
    /// its right one. `x` is the map column at the left of the console's picture.
    fn place_status(&mut self, v: &Vdp, round: &mut Round, x: i32) {
        let Margins { left, right, .. } = round.margins;
        // The drawn part can end at another column from one picture to the next while blocks load. A piece goes out
        // only after a second with its whole margin drawn, and back at once, so that it neither creeps nor stands on
        // black. Near an end of the stage the chip can trail the camera that the margins come from by a few dots: what lies
        // before the first column or after the last does not count.
        let drawn = [self.columns.start * 8 <= (x - left).max(0), self.columns.end * 8 >= (x + 320 + right).min(WIDTH)];
        for (count, drawn) in self.whole.iter_mut().zip(drawn) {
            *count = if drawn { count.saturating_add(1) } else { 0 };
        }
        if !round.asked.displays_at_edges {
            return;
        }
        let Some(sprites) = status(v) else { return };
        for (n, sprite) in sprites.into_iter().enumerate() {
            // The middle of the wider picture is always drawn, and stays where it is as the margins change. Where a zoom
            // cuts the sides, every moved display is taken inwards by the cut; the score is not at a side, so the cut is
            // added first.
            let across = match n {
                BOTTLE if self.whole[1] > STEADY => right,
                FACE | 9 if self.whole[0] > STEADY => -left,
                FACE | 9 | BOTTLE => continue,
                _ => ((right - left) >> 1) + round.cut.0,
            };
            round.sprites[n] = Place::Moved(Sprite { x: sprite.x + across, ..sprite });
        }
    }

    // Snapshot just the ground and its block definitions before the next picture.
    fn read(&mut self, program: &[u8], word: &[u8]) -> Option<(i32, i32)> {
        let vars = program.get(BASE as usize..)?;
        let (x, y) = (vars.u16(0xa78), vars.u16(0xa76));
        if vars.u16(0x3d6) != 1
            || vars.u16(0x3d8) != 1
            || vars.u32(0x32e) != BLOCKS as u32
            || vars.u16(0xa6c) != 253
            || vars.u16(0xa6e) != 42
            || vars.u32(0xa70) != STRIDE as u32
            || x > WIDTH - 320
            || y > HEIGHT - 224
        {
            return None;
        }
        self.blocks.clear();
        self.blocks.extend_from_slice(program.get(BLOCKS..BLOCKS + 0xf00)?);
        self.ground.clear();
        self.ground.extend_from_slice(word.get(GROUND..GROUND + 28 * STRIDE)?);
        Some((x, y))
    }

    // $1701C streams one column. Each word selects four tiles in reading order.
    fn tile(&self, x: i32, y: i32) -> Option<i32> {
        if !(0..WIDTH / 8).contains(&x) || !(0..HEIGHT / 8).contains(&y) {
            return None;
        }
        let index = self.ground.u16((y / 2) * STRIDE as i32 + (x / 2) * 2);
        let at = index * 8 + (y & 1) * 4 + (x & 1) * 2;
        (at < self.blocks.len() as i32).then(|| self.blocks.u16(at))
    }
}

impl Scene for Slope {
    fn before_frame(&mut self, _m: &Machine, round: &mut Round) -> Option<Margins> {
        let Some((x, y)) = self.camera else {
            self.whole = [0; 2];
            return None;
        };
        round.layers = [Layer::at(x, y), Layer::default()];
        // The clouds scroll separately. Show at most one full span of their 64-cell plane.
        let extra = (round.asked.width - 320).clamp(0, 64 * 8 - 320);
        let left = before(320, extra, WIDTH, x);
        Some(Margins { left, right: extra - left, ..Margins::default() })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        // The chip can trail the camera. Check the actual scroll and every visible
        // ground cell before using the map, including partial tiles at the edges.
        let v = m.vdp;
        let (x, y) = (round.at[0].x, round.at[0].y);
        // A picture that is the console's alone starts the second again.
        let whole = std::mem::take(&mut self.whole);
        let left = (x - round.margins.left).max(0);
        let right = (x + 320 + round.margins.right).min(WIDTH);
        let scroll = h_scroll(v, 0, 0);
        if !playfield(v)
            || x < 0
            || x + 320 > WIDTH
            || y < 0
            || y + 224 > HEIGHT
            || (1..224).any(|line| h_scroll(v, 0, line) != scroll)
        {
            return false;
        }
        let valid = |col| {
            (y / 8..=(y + 223) / 8).all(|row| {
                self.tile(col, row)
                    .is_some_and(|entry| col < x / 8 || col > (x + 319) / 8 || entry == plane_cell(v, 0, col, row))
            })
        };

        // Keep the original preview even if a more distant block is unavailable.
        // Place it from the same pre-frame camera as the wider margins.
        let extra = round.margins.left + round.margins.right;
        let preview = extra.min(80);
        let start = x - before(320, preview, WIDTH, round.layers[0].x);
        let mut columns = start.max(0) / 8..((start + 320 + preview).min(WIDTH) + 7) / 8;
        if !columns.clone().all(&valid) {
            return false;
        }
        while columns.start > left / 8 && valid(columns.start - 1) {
            columns.start -= 1;
        }
        while columns.end * 8 < right && valid(columns.end) {
            columns.end += 1;
        }
        self.columns = columns;
        // A wider strip can reach sprites parked at the chip's masking position.
        if extra > preview {
            shared::figures::hide_masks(v, round);
        } else {
            round.sprites.fill(Place::Game);
        }
        self.whole = whole;
        self.place_status(v, round, x);
        true
    }

    fn status_pieces(v: &Vdp, below: u8) -> Vec<[i32; 4]> {
        pieces(v, below)
    }

    // Hide everything past a missing block or the stage ends, including sprites.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, _y: i32, row: &mut [u8]) {
        for (col, mask) in (x..).zip(row) {
            if !self.columns.contains(&col) {
                *mask = BLACK;
            }
        }
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if layer == 1 {
            // $16DF2 fills all 64 cells from $A56F8. Keep the chip's own per-line cloud scroll.
            plane_row(m.vdp, layer, x, y, row);
            return;
        }
        for (col, entry) in (x..).zip(row) {
            *entry = self.tile(col, y).unwrap_or(0);
        }
    }
}
