// SPDX-License-Identifier: GPL-3.0-only
//! The wide picture of a stage: more of it on both sides, from the stage's own maps, with what stands there. At an end of
//! the stage the console's picture stands nearer that end, so that the whole width shows the stage.

use crate::map::{self, camera_x, Region, NOTHING};
use crate::sprites::{Far, LIST_SPRITES};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{h_scroll, Corners, Ends, Layer, Machine, Margins, Panel, Round, Scene, To};

const WIDTH: i32 = 320;
const HEIGHT: i32 = 224;
/// The status bar: the window plane's first rows.
const BAR_ROWS: u8 = 4;
/// Where the bar is parted: the damage goes left; the lives, the things carried and the score go right.
const BAR_SPLIT: i32 = 108;
/// The bar's ground repeats every two columns, as its first two show.
const PATTERN: i32 = 2;
/// The scene being shown ($69EE sets it while the screen is black).
pub(super) const SCENE: i32 = 0x0014;
/// The stages. The other scenes (title, story, the card between islands) are drawn for the console's picture.
pub(super) const STAGES: [i32; 17] = [10, 11, 13, 14, 15, 17, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30];
/// How far the camera may go: left and right.
const LIMIT_LEFT: i32 = 0x08ac;
const LIMIT_RIGHT: i32 = 0x08b0;
/// Cells of the picture that may differ from the maps.
const DIFFERENT: usize = 120;
/// Rows of cells that reach into the picture.
const ROWS: i32 = HEIGHT / 8 + 1;

#[derive(Default)]
pub struct Stage {
    /// None for a cartridge that does not hold the code the addresses are of.
    far: Option<Far>,
    regions: Vec<Region>,
    /// The scene of which the ends seen so far are these.
    scene: Option<i32>,
    start: i32,
    end: i32,
    /// For each plane: its row of cells at the picture's top, how far that is cut off, and for each row of cells the
    /// plane's pixel at the picture's left edge.
    first_row: [i32; 2],
    fine: [i32; 2],
    row_x: [[i32; ROWS as usize]; 2],
    /// Play has gone on from the last frame: no other moment was loaded.
    running: bool,
}

/// Pixels before the console's picture, `spare` wider, `at` pixels into a stage `length` long. Always one at least on
/// each side: the status bar's parts need both.
fn before(spare: i32, length: i32, at: i32) -> i32 {
    let half = spare >> 1;
    if length <= WIDTH + spare {
        return half;
    }
    (at + WIDTH + spare - length).max(at.min(half)).min(spare - 1).max(1)
}

impl Stage {
    /// Where the console's picture stands in the bigger one.
    fn place(&mut self, ram: &[u8], scene: i32, spare: i32) -> i32 {
        if self.scene != Some(scene) {
            (self.scene, self.start, self.end) = (Some(scene), 0x7fff, -0x8000);
        }
        self.start = self.start.min(ram.s16(LIMIT_LEFT));
        self.end = self.end.max(ram.s16(LIMIT_RIGHT) + WIDTH);
        before(spare, self.end - self.start, camera_x(ram) - self.start)
    }

    /// Reads where every row of cells stands, from the chip's own scroll.
    fn place_rows(&mut self, vdp: &Vdp) -> bool {
        if vdp.reg[12] & 0x81 != 0x81 || vdp.reg[16] != 1 || self.regions.is_empty() {
            return false;
        }
        for plane in 0..2 {
            let v = ((i32::from(vdp.vsram[plane]) + 128) & 255) - 128;
            (self.first_row[plane], self.fine[plane]) = (v >> 3, v & 7);
            for row in 0..ROWS {
                let line = (row * 8 - (v & 7) + 4).clamp(0, HEIGHT - 1);
                self.row_x[plane][row as usize] = ((256 - h_scroll(vdp, plane, line)) & 511) - 256;
            }
        }
        true
    }

    fn tile(&self, m: &Machine, plane: usize, x: i32, y: i32) -> i32 {
        let row = y - self.first_row[plane];
        if !(0..ROWS).contains(&row) {
            return NOTHING;
        }
        let px = x * 8 - self.row_x[plane][row as usize];
        let py = (row * 8 - self.fine[plane] + 4).clamp(0, HEIGHT - 1);
        map::cell(&self.regions, m.rom, m.ram, plane, x, px, py)
    }

    /// Compares the cells in the console's picture with the maps, below the status bar.
    fn matches(&self, m: &Machine) -> bool {
        let reg = &m.vdp.reg;
        let base = [i32::from(reg[2] & 0x38) << 10, i32::from(reg[4] & 7) << 13];
        let vram = &m.vdp.vram[..];
        let differs = (0..2).flat_map(|plane| {
            (i32::from(BAR_ROWS) + 1..ROWS - 1).flat_map(move |row| {
                let y = self.first_row[plane] + row;
                let from = (self.row_x[plane][row as usize] + 7) >> 3;
                (from..from + 39).map(move |x| (plane, x, y))
            })
        });
        let wrong = |&(plane, x, y): &(usize, i32, i32)| {
            self.tile(m, plane, x, y) != vram.u16(base[plane] + (y & 31) * 128 + (x & 63) * 2)
        };
        differs.filter(wrong).nth(DIFFERENT).is_none()
    }
}

impl Scene for Stage {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let far = self.far.as_mut()?;
        // The scene's number is set while the screen is black, and kept until the next.
        let scene = m.ram.u16(SCENE);
        let spare = round.asked.width - WIDTH;
        let jumped = !std::mem::replace(&mut self.running, true);
        if spare <= 0 || !STAGES.contains(&scene) {
            far.forget();
            self.scene = None;
            return None;
        }
        if jumped {
            far.forget();
        }
        map::read(m.ram, &mut self.regions);
        let left = self.place(m.ram, scene, spare);
        if let Some(far) = &mut self.far {
            far.step(left, spare - left);
        }
        Some(Margins { left, right: spare - left, top: 0, bottom: 0 })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        round.layers = [Layer::at(0, 0); 2];
        round.extras.clear();
        round.panel = None;
        if !self.place_rows(m.vdp) || !self.matches(m) {
            return false;
        }
        if let Some(far) = &self.far {
            round.extras.extend_from_slice(&far.shown);
        }
        if m.vdp.reg[18] & 0x9f == BAR_ROWS {
            let corners = Corners { split: BAR_SPLIT, below: 0, blank: 0, ends: Ends::Woven(PATTERN) };
            let to = if round.asked.displays_at_edges { To::Corners(corners) } else { To::Across };
            round.panel = Some(Panel { lines: i32::from(BAR_ROWS) * 8, bottom: false, to });
        }
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        for (x, cell) in (x..).zip(row) {
            *cell = self.tile(m, layer, x, y);
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        *self = Stage { far: Far::new(mem.rom()), ..Stage::default() };
        if self.far.is_some() {
            watches.code(LIST_SPRITES);
        }
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        if let Some(far) = self.far.as_mut().filter(|_| cpu.pc == LIST_SPRITES) {
            far.list(board.mem.rom(), &board.mem.ram[..], cpu.r[15]);
        }
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.running = false;
        }
    }
}
