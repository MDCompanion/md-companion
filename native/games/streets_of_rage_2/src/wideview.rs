// SPDX-License-Identifier: GPL-3.0-only
//! Streets of Rage 2's widescreen: in the streets, played alone, both planes are continued past the console's picture from
//! the level's screens of 256 x 256 pixels, unpacked in work RAM from its start, and the stage's rows of screen numbers in
//! the cartridge. The opening, the title, the menus, Stage 7's lift, play in twos and the ending keep the console's size.
//!
//! The game has two layers, a front and the street, normally on plane A and plane B. For each stage a table in the
//! cartridge leads to a list with an entry for each scene of the stage: where the layer's screen numbers are, how the
//! layer scrolls, where the camera stops.
//! The counters are alone on the window, its top five rows, so only their own pixels are moved to the edges.

use crate::facts;
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use shared::figures::{ends, hide_masks, shows_map, FigureCode, Figures, Room, Test, Whose, Write};
use shared::Bytes;
use widescreen::{
    h_scroll, is_dark, nearest, v_scroll, Corners, Grow, Layer, Line, Machine, Margins, Panel, Round, Scene, To, BLACK,
};

const SCREEN_WIDTH: i32 = 320;
const SCREEN_HEIGHT: i32 = 224;
/// Lines the counters take.
const COUNTERS: i32 = 40;
/// Where they part for the corners.
const SPLIT: i32 = 144;
/// No stage has more scenes than this many past its first.
const LAST_SCENE: i32 = 9;
/// Screens unpacked in work RAM.
const SCREENS: i32 = 20;
/// The number of the game's own empty screen. Its tile is blank, which tile 0 is not.
const EMPTY_SCREEN: i32 = 20;

pub const TWO_PLAYERS: i32 = 0xfc18;
/// $FFFF while there is no second player.
pub const P2_LIVES: i32 = 0xf082;
/// The scrolls of the front and of the street: across, negative; and down.
const SCROLL_X: [i32; 2] = [0xfc1a, 0xfc22];
const SCROLL_Y: [i32; 2] = [0xfc1e, 0xfc26];
/// The map's width in screens, or 0 for one row of them.
const WIDTH: i32 = 0xfc2c;
/// The stage and its scene, each from 0 and times two.
const STAGE: i32 = 0xfc42;
const SCENE: i32 = 0xfc44;
/// Not 0: the two layers have changed places, and the street is on plane A.
const SWAPPED: i32 = 0xfc55;
/// Stage 7: the factory, and from scene 3 on the lift.
const FACTORY: i32 = 12;
const LIFT: i32 = 6;

/// Where a copy has its tables.
pub struct Tables {
    /// The first of `STREAMER`'s bytes, by which the copy is known.
    streamer: i32,
    front: i32,
    street: i32,
    /// The address of each unpacked screen.
    screens: i32,
    /// Eight bytes for each scene, the first word minus the street camera's furthest x.
    limits: i32,
    /// Where each scene's scroll routine is, a word for each scene.
    scrolls: i32,
    /// How a scene starts, in four bytes. The second is not 0 when the front is drawn afresh.
    starts: i32,
}

const STREAMER: [u8; 10] = [0x40, 0xe7, 0x00, 0x7c, 0x07, 0x00, 0x30, 0x38, 0xfc, 0x44];
static KNOWN: [Tables; 2] = [
    // American.
    Tables { streamer: 0x3be0, front: 0x3df6, street: 0x3de4, screens: 0x4092, limits: 0x3996, scrolls: 0x3178, starts: 0x9384 },
    // Japanese and European.
    Tables { streamer: 0x3be4, front: 0x3dfa, street: 0x3de8, screens: 0x4096, limits: 0x399a, scrolls: 0x317c, starts: 0x93a2 },
];

/// The scroll routines that send the front new columns as the camera moves, counted from the scroll table (the same in
/// both copies). With any other the plane keeps what it holds and repeats.
const REDRAW_FRONT: [i32; 9] = [0xa0, 0xc2, 0x1cc, 0x33e, 0x49e, 0x54c, 0x5fe, 0x648, 0x67a];
/// The scroll routine of Stage 2's lorry, which leaves the front still. Past the console's picture the plane holds a hole
/// in the wall, put by until the camera jumps to it.
const STILL_FRONT: i32 = 0x110;

/// Stage 1's bar: a red cap on each pillar of plane A, in the counters' last row and nowhere else in the stage. The
/// console never shows it, for there the counters stand in the plane's place.
const CAP_ROW: i32 = 4;
const CAP: i32 = 0x810d;

/// All the bytes of both copies.
pub static FIGURES: FigureCode = FigureCode {
    start: "4a38fc17660000044e75",
    tests: &[
        Test {
            bytes: "0c40006065360c4001c064300c410060652a0c4101706424",
            branches: &[4, 10, 16, 22],
            count: 1,
        },
        Test {
            bytes: "0c40006065380c4001c064320c410060652c0c4101c06426",
            branches: &[4, 10, 16, 22],
            count: 1,
        },
        Test {
            bytes: "0c40006065220c4001c0641c0c41006065160c4101706410",
            branches: &[4, 10, 16, 22],
            count: 1,
        },
    ],
    writes: &[
        Write { bytes: "36c136c236c336c0", offset: 6, from: 0, count: 2 },
        Write { bytes: "36c136c236c736c0", offset: 6, from: 0, count: 1 },
    ],
    list: 3,
    list_at: 0xec80,
    room: Room { at: 0xfc14, bytes: 2, empty: 0 },
    whose: Whose::Records(facts::drawn),
};

impl Tables {
    pub fn of(rom: &[u8]) -> Option<&'static Tables> {
        KNOWN.iter().find(|t| rom.get(t.streamer as usize..).is_some_and(|b| b.starts_with(&STREAMER)) && rom.u32(t.screens) == 0xff_0000)
    }
}

/// Whether `facts::drawn` holds for this copy. It was measured on the American one, and the bytes in `FIGURES`, by which the
/// routine is found in both, do not include its test of the bit.
fn tells_who_is_drawn(tables: &'static Tables) -> bool {
    tables.streamer == KNOWN[0].streamer
}

/// The current stage's list in one of the tables: each word is relative to itself.
fn stage_list(m: &Machine, table: i32) -> i32 {
    let at = table + m.ram.u16(STAGE);
    at + m.rom.s16(at)
}

/// Which of the game's layers a plane shows: 0 the front, 1 the street.
fn layer_on(ram: &[u8], plane: usize) -> usize {
    if ram.u8(SWAPPED) != 0 { 1 - plane } else { plane }
}

/// A plane's map: a row of screen numbers in the cartridge, or two.
#[derive(Clone, Copy, Default)]
struct Map {
    /// Where the numbers are. None for a plane the game left blank.
    grid: Option<i32>,
    /// Screens in a row.
    width: i32,
    rows: i32,
    /// The first cell past what the game shows.
    end: i32,
    /// Two screens drawn once, repeating for ever.
    repeats: bool,
}

impl Map {
    fn of(m: &Machine, tables: &Tables, plane: usize) -> Map {
        let (rom, ram) = (m.rom, m.ram);
        let street = layer_on(ram, plane) == 1;
        let list = stage_list(m, if street { tables.street } else { tables.front });
        let grid_of = |scene: i32| list + rom.s16(list + scene * 2);
        let scene = ram.u16(SCENE) >> 1;
        if !street {
            let scrolls = stage_list(m, tables.scrolls);
            let routine = |n: i32| scrolls + n * 2 + rom.s16(scrolls + n * 2) - tables.scrolls;
            let redraws = |n: i32| REDRAW_FRONT.contains(&routine(n));
            if !redraws(scene) {
                let starts = stage_list(m, tables.starts);
                let drawn = (1..=scene).rev().find(|n| rom.u8(starts + n * 4 + 1) != 0).unwrap_or(0);
                // Stage 1's alley follows a street that ended in empty screens, and they are what is left.
                if redraws(drawn) {
                    return Map::default();
                }
                let still = routine(scene) == STILL_FRONT;
                let end = if still { (camera_x(ram, plane) + SCREEN_WIDTH) >> 3 } else { 64 };
                return Map { grid: Some(grid_of(drawn)), width: 2, rows: 1, end, repeats: !still };
            }
        }
        let grid = grid_of(scene);
        let step = ram.u16(WIDTH);
        if step != 0 {
            return Map { grid: Some(grid), width: step, rows: 2, end: step * 32, repeats: false };
        }
        // The game gives no width for a map of one row. The street's then ends where its camera can show no more: at the
        // limit of the last scene that shares its numbers. The front's ends where the next scene's begin.
        let last = (scene..LAST_SCENE).find(|n| grid_of(n + 1) != grid).unwrap_or(scene.max(LAST_SCENE));
        let width = if street {
            (SCREEN_WIDTH - rom.s16(stage_list(m, tables.limits) + last * 8) + 255) >> 8
        } else {
            grid_of(last + 1) - grid
        };
        let width = width.max(0);
        Map { grid: Some(grid), width, rows: 1, end: width * 32, repeats: false }
    }

    /// The entries from cell `x` of row `y` on; the game's own empty one outside the map.
    fn row(&self, m: &Machine, tables: &Tables, x: i32, y: i32, row: &mut [i32]) {
        let screens = if self.repeats { 0 } else { y >> 5 };
        for (x, cell) in (x..).zip(row) {
            let x = if self.repeats { x & 63 } else { x };
            let inside = (0..self.end).contains(&x) && (0..self.rows).contains(&screens);
            let id = match self.grid.filter(|_| inside) {
                Some(grid) => m.rom.u8(grid + screens * self.width + (x >> 5)) & 0x3f,
                None => EMPTY_SCREEN,
            };
            let at = m.rom.address(tables.screens + id * 4);
            *cell = if id >= SCREENS { m.rom.u16(at) } else { m.ram.u16((at & 0xffff) + ((y & 31) * 32 + (x & 31)) * 2) };
        }
    }
}

fn camera_x(ram: &[u8], plane: usize) -> i32 {
    -ram.u16(SCROLL_X[layer_on(ram, plane)]) & 0xffff
}

/// The map position nearest to the camera that the chip shows on a picture line.
fn position(m: &Machine, plane: usize, line: i32) -> (i32, i32) {
    let x = nearest(camera_x(m.ram, plane), -h_scroll(m.vdp, plane, line), 512);
    (x, nearest(m.ram.s16(SCROLL_Y[layer_on(m.ram, plane)]), v_scroll(m.vdp, plane), 256))
}

/// In a street played alone, not on the title, in a menu, on the lift or in twos.
fn in_play(m: &Machine, tables: &Tables) -> bool {
    let (reg, ram) = (&m.vdp.reg, m.ram);
    let (stage, scene, width) = (ram.u16(STAGE), ram.u16(SCENE), ram.u16(WIDTH));
    let lift = stage == FACTORY && (scene >= LIFT || width != 0);
    let grid = |table: i32| {
        let list = stage_list(m, table);
        list + m.rom.s16(list + scene)
    };
    ram.u16(TWO_PLAYERS) == 0
        && ram.u8(P2_LIVES) & 0x80 != 0
        && stage & 1 == 0
        && stage <= 14
        && scene & 1 == 0
        && scene <= 16
        && !lift
        && width != 1
        && width <= 64
        && reg[12] & 0x81 == 0x81
        && reg[16] & 0x33 == 1
        && reg[11] & 4 == 0
        && reg[17] == 0
        && reg[18] == 5
        && [tables.front, tables.street].into_iter().all(|table| (0..m.rom.len() as i32).contains(&grid(table)))
}

fn shown(m: &Machine, tables: &Tables, plane: usize) -> bool {
    let map = Map::of(m, tables, plane);
    let cells = |x: i32, y: i32, row: &mut [i32]| {
        map.row(m, tables, x, y, row);
        true
    };
    shows_map(m, plane, COUNTERS, position(m, plane, 0).1, |line| position(m, plane, line).0, cells)
}

fn both_shown(m: &Machine, tables: &Tables) -> bool {
    in_play(m, tables) && shown(m, tables, 1) && shown(m, tables, 0)
}

#[derive(Default)]
pub struct Stage {
    tables: Option<&'static Tables>,
    grow: Grow,
    figures: Figures,
    maps: [Map; 2],
}

impl Scene for Stage {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let tables = self.tables?;
        let wanted = round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT);
        self.figures.begin(wanted);
        let good = wanted && both_shown(m, tables);
        if !self.grow.step(good, is_dark(m.vdp), || true) {
            return None;
        }
        for plane in 0..2 {
            let (x, y) = position(m, plane, COUNTERS);
            round.layers[plane] = Layer { x, y, scroll_x: h_scroll(m.vdp, plane, COUNTERS), scroll_y: v_scroll(m.vdp, plane) };
        }
        Some(round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT))
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        let Some(tables) = self.tables.filter(|t| !is_dark(m.vdp) && both_shown(m, t)) else { return false };
        round.primary = layer_on(m.ram, 1);
        self.maps = [0, 1].map(|plane| Map::of(m, tables, plane));
        hide_masks(m.vdp, round);
        self.figures.place(m.vdp, round);
        let edges = round.asked.displays_at_edges;
        let to = if edges { To::Corners(Corners { split: SPLIT, ..Corners::default() }) } else { To::Middle };
        round.panel = Some(Panel { lines: COUNTERS, bottom: false, to });
        round.panel_plane = edges.then_some(0);
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, plane: usize, x: i32, y: i32, row: &mut [i32]) {
        let Some(tables) = self.tables else { return };
        self.maps[plane].row(m, tables, x, y, row);
        if plane == 0 && y == CAP_ROW && m.ram.u16(STAGE) == 0 && row.contains(&CAP) {
            for (x, cell) in (x..).zip(row).filter(|(_, cell)| **cell == CAP) {
                self.maps[plane].row(m, tables, x, y - 1, std::slice::from_mut(cell));
            }
        }
    }

    fn cover(&mut self, _m: &Machine, round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let street = self.street(round, y);
        for (_, cell) in (x..).zip(row).filter(|(x, _)| !street.contains(x)) {
            *cell = BLACK;
        }
    }

    fn lines(&self, _m: &Machine) -> Option<u64> {
        let [a, b] = self.maps.map(|map| (map.end as u64) << 3 | map.rows as u64);
        Some(a << 32 | b)
    }

    /// Fighters past the street's ends still show, over the black.
    fn line(&mut self, _m: &Machine, round: &Round, y: i32, line: &mut Line) {
        let at = round.at[round.primary];
        let street = self.street(round, (at.y + y) >> 3);
        ends(line, round, street.start * 8 - at.x..street.end * 8 - at.x, y >= COUNTERS);
    }

    fn figures(&self) -> &[i32] {
        if self.tables.is_some_and(tells_who_is_drawn) { self.figures.drawn() } else { &[] }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        self.tables = Tables::of(mem.rom());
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

impl Stage {
    /// The cells of row `y` that the street has.
    fn street(&self, round: &Round, y: i32) -> std::ops::Range<i32> {
        let map = &self.maps[round.primary];
        if y >= 0 && y >> 5 < map.rows { 0..map.end } else { 0..0 }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_american_copy_tells_who_is_drawn() {
        assert_eq!([&KNOWN[0], &KNOWN[1]].map(tells_who_is_drawn), [true, false]);
    }
}
