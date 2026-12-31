// SPDX-License-Identifier: GPL-3.0-only
//! Both planes past the console's picture, from the unpacked stage maps in work RAM.
//!
//! Plane A is always read from its map, less the blocks the player has shot away, which the game clears on the plane only.
//! Plane B follows the game's own switch: either the game sends columns from its map as the camera moves, and the margins
//! are that map; or it never redraws the plane and only slides it round, line by line, and the margins are the plane
//! repeating. The status bar, four rows of the window, stays readable at the top in the middle.

use crate::status::STAGE;
use mdengine::state::{Keep, Stream};
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{h_scroll, is_dark, nearest, plane_cell, plane_row, v_scroll, Layer, Machine, Margins, Panel, Round, Scene, Sprite, To, BLACK};

const SCREEN_WIDTH: i32 = 320;
const SCREEN_HEIGHT: i32 = 224;
const STATUS_LINES: i32 = 32;
/// Cells below the status bar that may differ from the map.
const MISMATCH_LIMIT: i32 = 8;
/// Cells in a row of either map.
const MAP_WIDTH: i32 = 2048;

/// Columns of plane A, counted from the picture's left edge, that the plane holds as the map has them, but for what was
/// shot away: 44 ahead and 4 behind always, 19 behind while the ship flies on. Rows sent whole, and a camera that turns
/// back, overwrite it from 5 behind.
const HELD_FROM: i32 = -19;
const SURE_FROM: i32 = -4;
const HELD_TO: i32 = 44;
/// The camera's fastest is 8 pixels a frame; more is another place in the stage.
const MOST_CELLS_A_FRAME: i32 = 2;

/// 0: columns of plane B come from its map; otherwise the plane repeats.
const BACKDROP: i32 = 0xf150;
/// Bytes that give all of a plane priority.
const PRIORITY: [i32; 2] = [0xf152, 0xf153];
/// The cameras, x and y in quarter pixels.
const CAMERA_A: [i32; 2] = [0xf176, 0xf178];
const CAMERA_B: i32 = 0xf17a;
/// The weapons held. Bit 0 of the low byte is the Sever.
const WEAPONS: i32 = 0xf2bc;

/// The maps: a byte for each block of 4 by 4 cells, column by column.
const MAP_A: i32 = 0x4000;
const MAP_B: i32 = 0x6000;
/// The blocks: 16 name-table entries each.
const BLOCKS_A: i32 = 0x0000;
const BLOCKS_B: i32 = 0x2000;

/// Gorgon's ground fills the map to its last column, and the boss is met 384 pixels short of it. Its last block came once
/// before, three blocks back.
const GORGON: i32 = 1;
const GORGON_REPEAT: i32 = 3 * 4;

/// What the game keeps of a block's entry.
const CELL_MASK: i32 = 0x39ff;
/// The two bits the game asks for in a block's own entry before a shot may clear it.
const BREAKABLE: i32 = 0xc000;

/// The Sever beam: a tail, two middles and a head, each a sprite of 32 by 8, side by side.
const BEAM_TAIL: i32 = 0x50a;
const BEAM_MIDDLE: i32 = 0x50b;
const BEAM_HEAD: i32 = 0x50c;
const BEAM_PIECES: i32 = 4;
const BEAM_STEP: i32 = 32;
/// The chip's number for that size.
const SIZE_32X8: i32 = 0x0c;
const MOST_EXTRAS: usize = 24;

/// One plane A cell as the block table has it, with the game's own bits, or 0 outside the stage.
fn entry_a(ram: &[u8], x: i32, y: i32) -> i32 {
    if !(0..MAP_WIDTH).contains(&x) {
        return 0;
    }
    // The map repeats every 512 pixels down: Ellis keeps scrolling down through it.
    let y = y & 63;
    let block = ram.u8(MAP_A + (x >> 2 << 4) + (y >> 2));
    ram.u16(BLOCKS_A + (block << 5) + ((y & 3) * 4 + (x & 3)) * 2)
}

/// The bits that make an entry of a map the game's own one on the plane.
fn priority(ram: &[u8], plane: usize) -> i32 {
    if ram.u8(PRIORITY[plane]) != 0 { 0x8000 } else { 0 }
}

/// An entry of plane A as the game writes it.
fn cell_a(ram: &[u8], x: i32, y: i32) -> i32 {
    if (0..MAP_WIDTH).contains(&x) { entry_a(ram, x, y) & CELL_MASK | priority(ram, 0) } else { 0 }
}

fn cell_b(ram: &[u8], x: i32, y: i32) -> i32 {
    if !(0..MAP_WIDTH).contains(&x) {
        return 0;
    }
    let y = y & 31;
    let block = ram.u8(MAP_B + (x >> 2 << 3) + (y >> 2));
    ram.u16(BLOCKS_B + (block << 5) + ((y & 3) * 4 + (x & 3)) * 2) & CELL_MASK | priority(ram, 1)
}

pub(crate) fn in_play(m: &Machine) -> bool {
    let reg = &m.vdp.reg;
    reg[1] & 0x40 != 0 && reg[16] == 1 && reg[11] & 4 == 0 && reg[17] == 0 && reg[18] == 4 && m.ram.u16(STAGE) <= 7
}

/// Whether plane A shows its map below the status bar, with the camera at `x`, `y`. The priority bit is left out: columns
/// drawn before the game changes it keep the old one.
fn plane_a_shown(m: &Machine, x: i32, y: i32) -> bool {
    let differs = |x: i32, y: i32| {
        let got = plane_cell(m.vdp, 0, x, y);
        // A cleared cell is a block the player shot away.
        got != 0 && (got ^ cell_a(m.ram, x, y)) & 0x7fff != 0
    };
    let cells = (4..28).flat_map(|row| (0..40).map(move |column| ((x >> 3) + column, (y >> 3) + row)));
    cells.filter(|&(x, y)| differs(x, y)).nth(MISMATCH_LIMIT as usize).is_none()
}

/// The same of plane B, whose lines scroll one by one.
fn plane_b_shown(m: &Machine, camera: i32, y: i32) -> bool {
    let row_of = |row: i32| nearest(camera, -h_scroll(m.vdp, 1, row * 8), 512) >> 3;
    let cells = (4..28).flat_map(|row| {
        let x = row_of(row);
        (0..40).map(move |column| (x + column, (y >> 3) + row))
    });
    cells.filter(|&(x, y)| plane_cell(m.vdp, 1, x, y) != cell_b(m.ram, x, y)).nth(MISMATCH_LIMIT as usize).is_none()
}

/// The blocks of plane A that the player shot away.
struct Shot {
    /// For each column of the map a bit for each of its 64 rows.
    gone: Box<[u64; MAP_WIDTH as usize]>,
    /// The columns whose bits were kept up to date until they left the sure part of the plane.
    watched: Box<[bool; MAP_WIDTH as usize]>,
    stage: i32,
    /// The camera's column.
    x: i32,
}

impl Default for Shot {
    fn default() -> Self {
        Shot { gone: Box::new([0; MAP_WIDTH as usize]), watched: Box::new([false; MAP_WIDTH as usize]), stage: -1, x: 0 }
    }
}

mdengine::keep!(Shot: gone, watched, stage, x);

/// The rows of plane A that the picture reaches below the status bar.
fn rows(y: i32) -> std::ops::RangeInclusive<i32> {
    y + STATUS_LINES / 8..=y + SCREEN_HEIGHT / 8
}

impl Shot {
    /// Looks at the columns left and right of the picture whose first cell is `x`, `y`, and remembers them as they leave
    /// the plane. Columns not watched as they left are read from the plane as far as it still holds them; further left
    /// the game keeps no trace of a shot.
    fn look(&mut self, m: &Machine, x: i32, y: i32) {
        let stage = m.ram.u16(STAGE);
        if stage != self.stage || (x - self.x).abs() > MOST_CELLS_A_FRAME {
            self.gone.fill(0);
            self.watched.fill(false);
        }
        (self.stage, self.x) = (stage, x);
        // The picture itself is the console's own, but its first column may start left of its edge.
        for column in (HELD_FROM..=0).chain(SCREEN_WIDTH / 8..HELD_TO) {
            let at = x + column;
            let Some(watched) = self.watched.get_mut(at as usize).filter(|_| at >= 0) else { continue };
            if column >= SURE_FROM {
                *watched = true;
            } else if *watched || !column_held(m, at, y) {
                continue;
            }
            let gone = &mut self.gone[at as usize];
            for y in rows(y) {
                let bit = 1 << (y & 63);
                *gone = if plane_cell(m.vdp, 0, at, y) == 0 { *gone | bit } else { *gone & !bit };
            }
        }
    }

    fn has(&self, x: i32, y: i32) -> bool {
        x >= 0 && self.gone.get(x as usize).is_some_and(|column| column >> (y & 63) & 1 != 0)
    }
}

/// Whether a column of the plane is the map's, less blocks a shot can clear, and not the one 64 further on.
fn column_held(m: &Machine, x: i32, y: i32) -> bool {
    let mut another = true;
    for y in rows(y) {
        let got = plane_cell(m.vdp, 0, x, y) & CELL_MASK;
        let own = entry_a(m.ram, x, y);
        if got != own & CELL_MASK && (got != 0 || own & BREAKABLE != BREAKABLE) {
            return false;
        }
        another &= got == entry_a(m.ram, x + 64, y) & CELL_MASK;
    }
    !another
}

#[derive(Default)]
pub struct Stage {
    shot: Shot,
    /// The margins of plane B are its map.
    b_from_map: bool,
    /// The map pixel of plane A at the picture's corner.
    x: i32,
    y: i32,
}

impl Stage {
    fn ground(&self, m: &Machine, x: i32, y: i32) -> i32 {
        let past = x - MAP_WIDTH;
        if past >= 0 && m.ram.u16(STAGE) == GORGON {
            // The ground goes on with the blocks that followed its last one there.
            return cell_a(m.ram, MAP_WIDTH - GORGON_REPEAT + past % GORGON_REPEAT, y);
        }
        // Columns not drawn yet may still carry marks from an earlier flight through the stage.
        if x < (self.x >> 3) + HELD_TO && self.shot.has(x, y) { 0 } else { cell_a(m.ram, x, y) }
    }

    /// Finds the camera, what was shot away and the missing pieces of beams.
    fn place(&mut self, m: &Machine, round: &mut Round) {
        let scroll = |plane| (h_scroll(m.vdp, plane, STATUS_LINES), v_scroll(m.vdp, plane));
        let camera = |at| m.ram.u16(at) >> 2;
        let (scroll_x, scroll_y) = scroll(0);
        self.x = nearest(camera(CAMERA_A[0]), -scroll_x, 512);
        self.y = nearest(camera(CAMERA_A[1]), scroll_y + STATUS_LINES, 256) - STATUS_LINES;
        round.layers[0] = Layer { x: self.x, y: self.y, scroll_x, scroll_y };
        self.shot.look(m, self.x >> 3, self.y >> 3);
        self.finish_beams(m, &mut round.extras);

        let (scroll_x, scroll_y) = scroll(1);
        let y = ((scroll_y + STATUS_LINES) & 255) - STATUS_LINES;
        // While a stage loads the plane is still empty and does not match the map: it is shown as it is.
        self.b_from_map = m.ram.u16(BACKDROP) == 0 && plane_b_shown(m, camera(CAMERA_B), y);
        round.layers[1] = if self.b_from_map {
            Layer { x: nearest(camera(CAMERA_B), -scroll_x, 512), y, scroll_x, scroll_y }
        } else {
            Layer::at(0, 0)
        };
    }

    /// The rest of each Sever beam cut by the console's right edge: the game drops the pieces past it.
    fn finish_beams(&self, m: &Machine, extras: &mut Vec<Sprite>) {
        extras.clear();
        if m.ram.u16(WEAPONS) & 1 == 0 {
            return;
        }
        let pieces = beam_pieces(m.vdp);
        let tile = |s: &Sprite| s.attr & 0x7ff;
        for (n, tail) in pieces.iter().enumerate().filter(|(_, s)| tile(s) == BEAM_TAIL && s.x <= SCREEN_WIDTH) {
            // A beam leaving the ship still has several tails on one spot.
            let same = |s: &&Sprite| tile(s) == BEAM_TAIL && (s.x, s.y) == (tail.x, tail.y);
            if pieces[..n].iter().any(|s| same(&s)) {
                continue;
            }
            let tails = pieces.iter().filter(same).count() as i32;
            let drawn = (SCREEN_WIDTH - tail.x).div_euclid(BEAM_STEP) + 1;
            // A beam that ends before the edge struck something.
            if !pieces.iter().any(|s| s.y == tail.y && s.x == tail.x + (drawn - 1) * BEAM_STEP) {
                continue;
            }
            let length = BEAM_PIECES + 1 - tails;
            for piece in drawn..length {
                let x = tail.x + piece * BEAM_STEP;
                if extras.len() == MOST_EXTRAS || self.ground_at(m, x, tail.y) {
                    break;
                }
                let tile = if piece == length - 1 { BEAM_HEAD } else { BEAM_MIDDLE };
                extras.push(Sprite { x, attr: tail.attr & 0xf800 | tile, ..*tail });
            }
        }
    }

    /// Whether ground stands where a beam piece at this position of the picture would be.
    fn ground_at(&self, m: &Machine, x: i32, y: i32) -> bool {
        let row = (self.y + y + 4) >> 3;
        (x..x + BEAM_STEP).step_by(8).any(|x| self.ground(m, (self.x + x) >> 3, row) & 0x7fff != 0)
    }
}

/// The sprites of the chip's list that are pieces of Sever beams.
fn beam_pieces(vdp: &Vdp) -> Vec<Sprite> {
    let table = (vdp.reg[5] as i32 & 0x7f) << 9;
    let vram = &vdp.vram[..];
    let (mut pieces, mut n) = (Vec::new(), 0);
    for _ in 0..80 {
        let at = table + n * 8;
        let attr = vram.u16(at + 4);
        if vram.u8(at + 2) == SIZE_32X8 && (BEAM_TAIL..=BEAM_HEAD).contains(&(attr & 0x7ff)) {
            let (x, y) = ((vram.u16(at + 6) & 511) - 128, (vram.u16(at) & 1023) - 128);
            pieces.push(Sprite { x, y, size: SIZE_32X8, attr, bank: false });
        }
        n = vram.u8(at + 3) & 0x7f;
        if n == 0 {
            break;
        }
    }
    pieces
}

impl Scene for Stage {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        if round.asked.width <= SCREEN_WIDTH || !in_play(m) || is_dark(m.vdp) {
            return None;
        }
        self.place(m, round);
        round.panel = Some(Panel { lines: STATUS_LINES, bottom: false, to: To::Middle });
        let margins = Margins { top: 0, bottom: 0, ..round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT) };
        plane_a_shown(m, self.x, self.y).then_some(margins)
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        if !in_play(m) || is_dark(m.vdp) {
            return false;
        }
        self.place(m, round);
        plane_a_shown(m, self.x, self.y)
    }

    fn cells(&mut self, m: &Machine, _round: &Round, plane: usize, x: i32, y: i32, row: &mut [i32]) {
        if plane == 1 && !self.b_from_map {
            return plane_row(m.vdp, 1, x, y, row);
        }
        for (x, cell) in (x..).zip(row) {
            *cell = if plane == 0 { self.ground(m, x, y) } else { cell_b(m.ram, x, y) };
        }
    }

    fn cover(&mut self, m: &Machine, _round: &Round, x: i32, _y: i32, row: &mut [u8]) {
        // A repeating backdrop goes on past both ends of the ground.
        if m.ram.u16(BACKDROP) == 0 {
            for (_, cell) in (x..).zip(row).filter(|(x, _)| !(0..MAP_WIDTH).contains(x)) {
                *cell = BLACK;
            }
        }
    }

    /// What was shot away left of the plane cannot be read from the console again.
    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.shot = Shot::default();
        }
        s.field("shot", |s| self.shot.keep(s));
    }
}
