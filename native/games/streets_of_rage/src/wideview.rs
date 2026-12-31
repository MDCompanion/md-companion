// SPDX-License-Identifier: GPL-3.0-only
//! Streets of Rage's widescreen: in the streets, played alone, both planes are continued past the console's picture from the
//! level's map, unpacked in work RAM. The opening, the title, the menus, Round 7's elevator, play in twos and the ending
//! keep the console's size.
//!
//! Work RAM has a record for each plane, plane A's at $FFE000 and plane B's at $FFE100:
//!   +$06 the camera's x; +$0A its y, signed (-3 for a moment as the picture shakes);
//!   +$2A the map, a byte for each block of 16 x 16 pixels, row by row; +$2E its width and +$30 its height in blocks;
//!   +$32 the blocks, 8 bytes each: four name-table entries.
//! The counters are the top four rows of the window, or five while a guardian is on, for the bar of its strength.

use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use shared::figures::{ends, shows_map, FigureCode, Figures, Room, Test, Whose, Write, NOWHERE};
use shared::Bytes;
use widescreen::{
    h_scroll, is_dark, nearest, plane_row, v_scroll, Corners, Ends, Grow, Layer, Line, Machine, Margins, Panel, Place, Round, Scene, To,
    BLACK,
};

const SCREEN_WIDTH: i32 = 320;
const SCREEN_HEIGHT: i32 = 224;
/// Lines the counters take, without and with a guardian (register 18 of the video chip: 4 or 5).
const COUNTERS: i32 = 32;
const GUARDIAN_COUNTERS: i32 = 40;
/// Where the counters part for the corners: after the time and the guardian's label (columns 17 to 22), before the prompt
/// for a second player.
const SPLIT: i32 = 184;
/// A column of the counters with nothing on it but the frame's two lines and the ground between them.
const PLAIN: i32 = 4;
/// The planes' records.
const RECORDS: [i32; 2] = [0xe000, 0xe100];
pub const MODE: i32 = 0xff00;
pub const PLAYING: i32 = 0x16;
/// The stage, from 0.
const STAGE: i32 = 0xff02;
const ELEVATOR: i32 = 6;
/// Round 3 scrolls the upper part of the street at half speed: rows of cells above `PAVEMENT`.
const HALVES: i32 = 2;
const PAVEMENT: i32 = 12;
/// Bit 0 the first player, bit 1 the second.
pub const PLAYERS: i32 = 0xff18;
/// The first piece of the pair that keeps figures off the counters, as the game copies it from $AF36 of the cartridge.
const MASK: [u32; 2] = [0x0080_0301, 0x0000_0040];

/// Both World releases.
pub static FIGURES: FigureCode = FigureCode {
    start: "11fc0000fa0211fc004ffa03",
    tests: &[
        Test { bytes: "0c400060650a0c4001806404", branches: &[4, 10], count: 1 },
        Test { bytes: "0c400060650a0c4001e06404", branches: &[4, 10], count: 1 },
    ],
    writes: &[Write { bytes: "34c05338fa03", offset: 0, from: 0, count: 2 }],
    list: 2,
    list_at: 0xda00,
    room: Room { at: 0xfa03, bytes: 1, empty: 0x4f },
    whose: Whose::Register(0),
};

struct Map<'a> {
    ram: &'a [u8],
    at: i32,
    blocks: i32,
    /// In blocks.
    width: i32,
    height: i32,
}

impl<'a> Map<'a> {
    /// None when the plane's record cannot be that of a street.
    fn of(ram: &'a [u8], layer: usize) -> Option<Self> {
        let record = RECORDS[layer];
        let (at, blocks) = (ram.u32(record + 0x2a), ram.u32(record + 0x32));
        let (width, height) = (ram.u16(record + 0x2e), ram.u16(record + 0x30));
        let in_ram = (at | 0xff00_0000) >> 16 == 0xffff && (blocks | 0xff00_0000) >> 16 == 0xffff;
        let sane = in_ram && (24..=512).contains(&width) && (14..=64).contains(&height);
        sane.then_some(Map { ram, at: at as i32 & 0xffff, blocks: blocks as i32 & 0xffff, width, height })
    }

    /// The entries from cell `x` of row `y` on, 0 outside the map.
    fn row(&self, x: i32, y: i32, row: &mut [i32]) {
        if !(0..self.height * 2).contains(&y) {
            return;
        }
        let line = self.at + (y >> 1) * self.width;
        for (x, cell) in (x..self.width * 2).zip(row).filter(|(x, _)| *x >= 0) {
            let block = self.ram.u8(line + (x >> 1) & 0xffff);
            *cell = self.ram.u16(self.blocks + block * 8 + (y & 1) * 4 + (x & 1) * 2 & 0xffff);
        }
    }
}

/// In a street played alone, not on the title, in a menu, on the elevator or in twos.
fn in_play(m: &Machine) -> bool {
    let (reg, ram) = (&m.vdp.reg, m.ram);
    ram.u16(MODE) == PLAYING
        && ram.u8(PLAYERS) & 2 == 0
        && ram.u16(STAGE) != ELEVATOR
        && reg[12] & 0x81 == 0x81
        && reg[16] & 0x33 == 1
        && reg[11] & 4 == 0
        && reg[17] == 0
        && matches!(reg[18], 4 | 5)
        && Map::of(ram, 0).is_some()
}

/// The camera's x for a picture line.
fn camera_x(ram: &[u8], layer: usize, line: i32) -> i32 {
    let x = ram.u16(RECORDS[layer] + 6);
    if layer == 0 && ram.u16(STAGE) == HALVES && line < PAVEMENT * 8 { x >> 1 } else { x }
}

/// The map position nearest to the camera that the chip shows on a picture line.
fn position(m: &Machine, layer: usize, line: i32) -> (i32, i32) {
    let x = nearest(camera_x(m.ram, layer, line), -h_scroll(m.vdp, layer, line), 512);
    (x, nearest(m.ram.s16(RECORDS[layer] + 10), v_scroll(m.vdp, layer), 256))
}

fn shown(m: &Machine, layer: usize) -> bool {
    let Some(map) = Map::of(m.ram, layer) else { return false };
    let cells = |x: i32, y: i32, row: &mut [i32]| {
        map.row(x, y, row);
        true
    };
    shows_map(m, layer, COUNTERS, position(m, layer, 0).1, |line| position(m, layer, line).0, cells)
}

#[derive(Default)]
pub struct Stage {
    grow: Grow,
    figures: Figures,
    /// The map's size in cells.
    width: i32,
    height: i32,
    /// Plane B shows its map; otherwise the plane itself repeats.
    far_map: bool,
    /// Round 3: how many cells the pavement's map is ahead of the upper part's.
    ahead: i32,
}

impl Stage {
    fn place(&mut self, m: &Machine, round: &mut Round) {
        for layer in 0..2 {
            let (x, y) = position(m, layer, COUNTERS);
            round.layers[layer] = Layer { x, y, scroll_x: h_scroll(m.vdp, layer, COUNTERS), scroll_y: v_scroll(m.vdp, layer) };
        }
        self.ahead = 0;
        if m.ram.u16(STAGE) == HALVES {
            let line = PAVEMENT * 8;
            let way = ((round.layers[0].scroll_x - h_scroll(m.vdp, 0, line) + 256) & 511) - 256;
            self.ahead = (position(m, 0, line).0 - round.layers[0].x - way) >> 3;
        }
        (self.width, self.height) = Map::of(m.ram, 0).map_or((0, 0), |map| (map.width * 2, map.height * 2));
        self.far_map = shown(m, 1);
    }

    /// The cells of row `y` that the street has, in the coordinates of plane A.
    fn street(&self, y: i32) -> std::ops::Range<i32> {
        let from = if y >= PAVEMENT { -self.ahead } else { 0 };
        if (0..self.height).contains(&y) { from..from + self.width } else { 0..0 }
    }
}

/// Two entries of the game's sprite list are no figures', and the console never shows them. One is the first half of the
/// fixed pair that keeps figures off the counters: 8 x 32, beside the picture at the counters' height. The other closes the
/// list: the game clears its first four bytes ($AEEA) and leaves an old tile and place in the rest. A figure's piece is
/// never like either: the game drops one whose place is below $60 across or down ($B0E8, $B0FE).
fn hide_parked(vdp: &Vdp, round: &mut Round) {
    let table = (vdp.reg[5] as i32 & 0x7e) << 9;
    for (n, place) in (0..).zip(&mut round.sprites) {
        let entry = [vdp.vram[..].u32(table + n * 8), vdp.vram[..].u32(table + n * 8 + 4)];
        if entry[0] == 0 || entry == MASK || entry[1] & 0x1ff == 0 {
            *place = NOWHERE;
        }
    }
}

impl Scene for Stage {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let wanted = round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT);
        self.figures.begin(wanted);
        let good = wanted && in_play(m) && shown(m, 0);
        if !self.grow.step(good, is_dark(m.vdp), || true) {
            return None;
        }
        self.place(m, round);
        Some(round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT))
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        if is_dark(m.vdp) || !in_play(m) || !shown(m, 0) {
            return false;
        }
        round.sprites.fill(Place::Game);
        hide_parked(m.vdp, round);
        self.figures.place(m.vdp, round);
        let lines = if m.vdp.reg[18] == 5 { GUARDIAN_COUNTERS } else { COUNTERS };
        let corners = Corners { split: SPLIT, ends: Ends::Filled(PLAIN), ..Corners::default() };
        let to = if round.asked.displays_at_edges { To::Corners(corners) } else { To::Middle };
        round.panel = Some(Panel { lines, bottom: false, to });
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        match Map::of(m.ram, layer).filter(|_| layer == 0 || self.far_map) {
            Some(map) => map.row(x + if layer == 0 && y >= PAVEMENT { self.ahead } else { 0 }, y, row),
            None => plane_row(m.vdp, layer, x, y, row),
        }
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let street = self.street(y);
        for (_, cell) in (x..).zip(row).filter(|(x, _)| !street.contains(x)) {
            *cell = BLACK;
        }
    }

    fn lines(&self, _m: &Machine) -> Option<u64> {
        Some((self.width as u64) << 32 | (self.height as u64) << 16 | self.ahead as u64 & 0xffff)
    }

    /// Fighters past the street's ends still show, over the black.
    fn line(&mut self, _m: &Machine, round: &Round, y: i32, line: &mut Line) {
        let (street, x) = (self.street((round.at[0].y + y) >> 3), round.at[0].x);
        ends(line, round, street.start * 8 - x..street.end * 8 - x, y >= GUARDIAN_COUNTERS);
    }

    fn figures(&self) -> &[i32] {
        self.figures.drawn()
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        self.figures.power_on(mem, watches, &FIGURES);
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.figures.reached(cpu, board);
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.figures.forget();
        }
    }
}
