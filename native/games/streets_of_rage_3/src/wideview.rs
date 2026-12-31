// SPDX-License-Identifier: GPL-3.0-only
//! Streets of Rage 3's widescreen: in the streets, played alone, each plane is continued past the console's picture from
//! the level's screens of 256 x 256 pixels, unpacked in work RAM from its start. Each plane has a camera and a table of
//! screens of its own. The rows the game does not take from the table (sky, sea, lights) come from the plane itself. The
//! opening, the menus, the scenes between the stages, play in twos and the ending keep the console's size.
//!
//! Either plane can hold the street: both do in Stage 1's warehouses and Stage 2's street, plane B alone on the quay
//! (plane A stands still there, with a boat on it) and in the disco (lights on plane A), plane A alone in the bar.
//!
//! The counters are alone on the top five rows of a plane, which stand still. The other plane goes on behind them, so
//! only the counters' own pixels are moved to the edges.

use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use shared::figures::{ends, hide_masks, shows_map, FigureCode, Figures, Room, Test, Whose, Write};
use shared::Bytes;
use std::ops::Range;
use widescreen::{
    h_scroll, is_dark, nearest, plane_row, v_scroll, Corners, Grow, Layer, Line, Machine, Margins, Panel, Round, Scene, To, BLACK,
};

const SCREEN_WIDTH: i32 = 320;
const SCREEN_HEIGHT: i32 = 224;
/// Lines the counters take, and where they part for the corners: player 1's side goes left with the special's meter.
const COUNTERS: i32 = 40;
const SPLIT: i32 = 160;

/// By plane: the camera across and down, and the table of screens, 16 in a row, each as its offset in work RAM.
const CAMERA_X: [i32; 2] = [0x8890, 0x8880];
const CAMERA_Y: [i32; 2] = [0x8894, 0x8884];
const TABLE: [i32; 2] = [0x8c00, 0x8a00];
const IN_ROW: i32 = 16;
/// The furthest a screen can lie in work RAM.
const LAST_SCREEN: i32 = 0x7800;
/// Rows of cells at the top and at the bottom of the picture that plane B does not take from its table.
const FREE_TOP: i32 = 0x885a;
const FREE_BOTTOM: i32 = 0x885e;
/// Not 0: the counters are on plane A, and plane B has scenery up to the top line.
const COUNTERS_ON_A: i32 = 0x8819;
/// The players' records begin with what they do.
pub const P1_STATE: i32 = 0xdf00;
const P1_WAITS: i32 = 2;
pub const P2_STATE: i32 = 0xe000;
/// There is no second player.
pub const P2_AWAY: i32 = 0x5c;
pub const GAME_MODE: i32 = 0xfb00;
pub const PLAYING: i32 = 0x0e;
/// From 0.
const STAGE: i32 = 0xfb04;

// The quay, Stage 1. From here the game no longer moves plane A, its warehouse just out of sight, and the street goes on
// without it. Seven of its rows then hold the boat, in the plane's last 24 columns.
const QUAY_FIRST_SCREEN: i32 = 0x4800;
const QUAY_FROM: i32 = 0x340;
/// Where the camera next stops, and the boat comes in from the left.
const QUAY_STOP: i32 = 1216;
/// The street's pixel where the last of the warehouse and its ramp ends.
const WAREHOUSE_END: i32 = 840;
const BOAT_ROWS: Range<i32> = 14..21;
const BOAT_CELLS: Range<i32> = 104..128;
/// Two rows of the sea that stand still. The game draws them only as wide as the console: five tiles, over and over.
const SEA_ROWS: Range<i32> = 17..19;
const SEA_TILE: i32 = 0x4118;
const SEA_REPEAT: i32 = 5;
/// A row of cells on the bar's floor, and the blank tile the map holds past its end.
const BAR_FLOOR_ROW: i32 = 27;
const BAR_BLANK_TILE: i32 = 1;
/// Rows the disco's plane B keeps for the lights on the floor.
const DISCO_FLOOR_ROWS: i32 = 12;

/// All four releases.
pub static FIGURES: FigureCode = FigureCode {
    start: "4a38f518675245f8f200",
    tests: &[
        Test { bytes: "0c4000606d3a0c4001706e34", branches: &[4, 10], count: 1 },
        Test { bytes: "0c4100606d260c4101c06e20", branches: &[4, 10], count: 1 },
        Test { bytes: "0c400060654e0c4001706448", branches: &[4, 10], count: 1 },
        Test { bytes: "0c410060652a0c4101c06424", branches: &[4, 10], count: 1 },
        Test {
            bytes: "0c40006065420c4001c0643c0c41006065360c4101706430",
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
        Write { bytes: "d068000a36c036c1", offset: 6, from: 1, count: 2 },
        Write { bytes: "36c136c236c336c0", offset: 6, from: 0, count: 1 },
        Write { bytes: "36c136c236c636c0", offset: 6, from: 0, count: 1 },
    ],
    list: 3,
    list_at: 0xf200,
    room: Room { at: 0xf606, bytes: 2, empty: 0 },
    whose: Whose::Register(0),
};

/// The width in screens of a row of screens in a plane's table; 0 when it is empty or no table.
fn screens(ram: &[u8], plane: usize, row: i32) -> i32 {
    if !(0..8).contains(&row) {
        return 0;
    }
    let mut width = 0;
    for x in 0..IN_ROW {
        let at = ram.u16(TABLE[plane] + (row * IN_ROW + x) * 2);
        if at & 0x7ff != 0 || at > LAST_SCREEN {
            return 0;
        }
        if at != 0 {
            width = x + 1;
        }
    }
    width
}

/// Stage 5 starts with a single foreground screen that repeats. It lies at offset 0, so that all the table is zero.
fn endless(ram: &[u8]) -> bool {
    ram.u16(STAGE) == 4 && ram.u16(GAME_MODE) == PLAYING && screens(ram, 0, 0) == 0
}

/// Whether both halves of the planes are Stage 5's, with the parts outside the console's picture. Plane B scrolls more
/// slowly and has two different screens below the counters.
fn endless_shown(m: &Machine) -> bool {
    let mut distinct = false;
    for y in COUNTERS >> 3..SCREEN_HEIGHT >> 3 {
        let screen = |n: i32| std::array::from_fn::<i32, 32, _>(|x| m.ram.u16(n * 0x800 + y * 64 + x as i32 * 2));
        let half = |plane: usize, n: i32| {
            let mut row = [0; 32];
            plane_row(m.vdp, plane, n * 32, y, &mut row);
            row
        };
        let (front, left, right) = (screen(0), screen(1), screen(2));
        if [half(0, 0), half(0, 1), half(1, 0), half(1, 1)] != [front, front, left, right] {
            return false;
        }
        distinct |= left != right;
    }
    distinct
}

/// The entries of a plane's screens from cell `x` of row `y` on, 0 outside the level.
fn map_row(ram: &[u8], plane: usize, x: i32, y: i32, row: &mut [i32]) {
    let screen_row = y >> 5;
    let endless = plane == 0 && screen_row == 0 && endless(ram);
    let width = screens(ram, plane, screen_row);
    for (x, cell) in (x..).zip(row) {
        let screen = match x >> 5 {
            _ if endless => 0,
            across if (0..width).contains(&across) => ram.u16(TABLE[plane] + (screen_row * IN_ROW + across) * 2),
            _ => {
                *cell = 0;
                continue;
            }
        };
        *cell = ram.u16(screen + ((y & 31) * 32 + (x & 31)) * 2);
    }
}

/// In a street played alone, not on the title, in a menu, between stages or in twos.
fn in_play(m: &Machine) -> bool {
    let (reg, ram) = (&m.vdp.reg, m.ram);
    // The word also says that he walks, hits or is hit, which ends nothing.
    let state = ram.u16(P1_STATE);
    state != 0
        && (state == P1_WAITS || ram.u16(GAME_MODE) == PLAYING)
        && ram.u16(P2_STATE) == P2_AWAY
        && reg[12] & 0x81 == 0x81
        && reg[16] & 0x33 == 1
        && reg[11] & 4 == 0
        && (screens(ram, 0, 0) >= 2 || endless(ram) && endless_shown(m))
}

/// The planes' cameras. The game may clear and work out these words while a frame is drawn, so a frame goes by what they
/// were before it.
#[derive(Clone, Copy, Default)]
struct Cameras {
    x: [i32; 2],
    y: [i32; 2],
}

impl Cameras {
    fn of(ram: &[u8]) -> Cameras {
        Cameras { x: CAMERA_X.map(|at| ram.u16(at)), y: CAMERA_Y.map(|at| ram.u16(at)) }
    }

    /// Whether plane B takes this row of cells from its table. The rows are counted down the picture.
    fn in_table(&self, ram: &[u8], y: i32) -> bool {
        let row = y - ((self.y[1] >> 3) - 1).max(0);
        (ram.u16(FREE_TOP)..32 - ram.u16(FREE_BOTTOM)).contains(&row)
    }

    fn shown(&self, m: &Machine, plane: usize) -> bool {
        let y = nearest(self.y[plane], v_scroll(m.vdp, plane), 256);
        let x_at = |line: i32| nearest(self.x[plane], -h_scroll(m.vdp, plane, line), 512);
        let cells = |x: i32, y: i32, row: &mut [i32]| {
            let there = plane == 0 || self.in_table(m.ram, y);
            if there {
                map_row(m.ram, plane, x, y, row);
            }
            there
        };
        shows_map(m, plane, COUNTERS, y, x_at, cells)
    }
}

/// Where a plane's cells past the console's picture come from.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
enum Source {
    #[default]
    Map,
    /// Video memory as it stands.
    Plane,
    /// The quay's plane A.
    Quay,
}

/// Stage 1's second area: the warehouse on the water, the quay and the pier.
fn at_sea(ram: &[u8]) -> bool {
    ram.u16(STAGE) == 0 && ram.u16(TABLE[0]) == QUAY_FIRST_SCREEN
}

/// Which planes hold this frame's street, or none when it keeps the console's size: not in play, or the planes are not the
/// map's. Plane A may differ from its table only in the two places known to.
fn street(m: &Machine, camera: &Cameras) -> Option<[Source; 2]> {
    if !in_play(m) {
        return None;
    }
    let back = camera.shown(m, 1);
    if camera.shown(m, 0) {
        return Some([Source::Map, if back { Source::Map } else { Source::Plane }]);
    }
    let front = if at_sea(m.ram) && camera.x[1] >= QUAY_FROM {
        Source::Quay
    } else if m.ram.u16(STAGE) == 1 && m.ram.u16(FREE_BOTTOM) == DISCO_FLOOR_ROWS {
        Source::Plane
    } else {
        return None;
    };
    back.then_some([front, Source::Map])
}

#[derive(Default)]
pub struct Stage {
    grow: Grow,
    figures: Figures,
    camera: Cameras,
    sources: [Source; 2],
    /// The street's pixel at the left of the console's picture, and where the street begins and ends.
    at: i32,
    street: Range<i32>,
    /// On the quay: the line under way shows the boat on plane A, not the warehouse.
    boat: bool,
}

impl Stage {
    /// Where each plane stands, by a line that goes with the street, and where the street ends.
    fn place(&mut self, m: &Machine, round: &mut Round) {
        let map = self.sources[1] == Source::Map;
        for plane in 0..2 {
            let line = if plane == 1 && map { COUNTERS.max(m.ram.u16(FREE_TOP) * 8) } else { COUNTERS };
            let (h, v) = (h_scroll(m.vdp, plane, line), v_scroll(m.vdp, plane));
            let moves = self.sources[plane] != Source::Plane;
            let x = if moves { nearest(self.camera.x[plane], -h, 512) } else { -h & 511 };
            let y = if moves || plane == 0 { nearest(self.camera.y[plane], v, 256) } else { v & 255 };
            round.layers[plane] = Layer { x, y, scroll_x: h, scroll_y: v };
        }
        round.primary = map as usize;
        let Layer { x, y, .. } = round.layers[round.primary];
        self.at = x;
        let mut end = screens(m.ram, round.primary, y.max(0) >> 8) * 256;
        // Stage 2's bar ends part of the way across its last screen: its floor is not drawn past there.
        if !map && m.ram.u16(STAGE) == 1 {
            let floor = |end: i32| {
                let mut cell = [0];
                map_row(m.ram, 0, (end >> 3) - 1, BAR_FLOOR_ROW, &mut cell);
                cell[0] & 0x7ff
            };
            while end > 0 && floor(end) == BAR_BLANK_TILE {
                end -= 8;
            }
        }
        self.street = if endless(m.ram) { i32::MIN / 2..i32::MAX / 2 } else { 0..end };
    }

    /// The plane with the counters.
    fn counters(m: &Machine) -> usize {
        (m.ram.u8(COUNTERS_ON_A) == 0) as usize
    }
}

impl Scene for Stage {
    const ROWS_OUTSIDE: bool = true;

    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let wanted = round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT);
        self.figures.begin(wanted);
        self.camera = Cameras::of(m.ram);
        let good = wanted && street(m, &self.camera).is_some();
        self.grow.step(good, is_dark(m.vdp), || true).then(|| round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT))
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        let Some(sources) = street(m, &self.camera).filter(|_| !is_dark(m.vdp)) else { return false };
        self.sources = sources;
        self.place(m, round);
        self.before_line(m, round, 0);
        hide_masks(m.vdp, round);
        self.figures.place(m.vdp, round);
        // As the ground shakes, the counters go up and down with their plane.
        let plane = Self::counters(m);
        let lines = (COUNTERS - i32::from(v_scroll(m.vdp, plane) as i8)).clamp(0, COUNTERS + 8);
        let to = if round.asked.displays_at_edges {
            Some(To::Corners(Corners { split: SPLIT, ..Corners::default() }))
        } else {
            // In the middle the console's picture has them already, unless the screen cuts the top off.
            (round.cut.1 > round.margins.top).then_some(To::Middle)
        };
        round.panel = to.map(|to| Panel { lines, bottom: false, to });
        round.panel_plane = Some(plane);
        true
    }

    /// On the quay each line of plane A shows one of two things past the console's picture: the warehouse, which slides
    /// away with the street, or the boat. The boat waits out of sight to the left; until the camera stops, it is held
    /// further back, so that it comes alongside, and not before the warehouse is gone, which on a very wide picture takes
    /// longer.
    fn before_line(&mut self, m: &Machine, round: &mut Round, y: i32) {
        if self.sources[0] != Source::Quay {
            return;
        }
        let row = (y + v_scroll(m.vdp, 0) & 255) >> 3;
        let side = round.margins.left;
        let pace = (side as f32 / (QUAY_STOP - WAREHOUSE_END - side).max(1) as f32).max(1.0);
        let back = ((QUAY_STOP - self.at).max(0) as f32 * pace).ceil() as i32;
        self.boat = BOAT_ROWS.contains(&row) && back < side;
        let layer = &mut round.layers[0];
        layer.scroll_x = h_scroll(m.vdp, 0, y);
        layer.x = match -layer.scroll_x & 0x3ff {
            _ if !self.boat => self.at,
            0 => 0x400 + back,
            x => x + back,
        };
    }

    fn cells(&mut self, m: &Machine, round: &Round, plane: usize, x: i32, y: i32, row: &mut [i32]) {
        // The counters' own rows hold nothing else. They are never repeated as scenery. Tile 0 is blank.
        if plane == Self::counters(m) && y & 31 < COUNTERS >> 3 {
            return row.fill(0);
        }
        if plane == 1 && SEA_ROWS.contains(&(y & 31)) && at_sea(m.ram) {
            // Counted from the console's left edge, wherever the street's own cells begin.
            let layer = &round.layers[1];
            let first = (layer.x + ((layer.scroll_x + 256) & 511) - 256) >> 3;
            for (x, cell) in (x - first..).zip(row) {
                *cell = SEA_TILE + ((y & 31) - SEA_ROWS.start) * SEA_REPEAT + x.rem_euclid(SEA_REPEAT);
            }
            return;
        }
        let on_map = self.sources[plane] != Source::Plane && (plane == 0 || self.camera.in_table(m.ram, y));
        if plane == 0 && self.sources[0] == Source::Quay && self.boat {
            plane_row(m.vdp, 0, x, y, row);
            for (_, cell) in (x..).zip(row).filter(|(x, _)| !BOAT_CELLS.contains(x)) {
                *cell = 0;
            }
        } else if on_map {
            map_row(m.ram, plane, x, y, row);
        } else {
            plane_row(m.vdp, plane, x, y, row);
        }
    }

    /// Above and below the street. `line` draws the black past its left and right ends.
    fn cover(&mut self, m: &Machine, round: &Round, _x: i32, y: i32, row: &mut [u8]) {
        let there = if endless(m.ram) { (0..32).contains(&y) } else { screens(m.ram, round.primary, y >> 5) != 0 };
        if !there {
            row.fill(BLACK);
        }
    }

    fn lines(&self, _m: &Machine) -> Option<u64> {
        Some((self.street.end as u64) << 32 | self.at as u32 as u64)
    }

    /// The planes' rows scroll apart, so the ends go by the street and not by a plane.
    fn line(&mut self, _m: &Machine, round: &Round, y: i32, line: &mut Line) {
        ends(line, round, self.street.start - self.at..self.street.end - self.at, (0..SCREEN_HEIGHT).contains(&y));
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
