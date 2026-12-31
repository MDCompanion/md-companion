// SPDX-License-Identifier: GPL-3.0-only
//! Both planes past the console's picture, from the unpacked stage maps in work RAM. The top views go round on all four
//! sides (4,096 by 4,096 pixels of plane A, 2,048 by 2,048 of plane B); the side views widen to the left and right. The
//! status bar, three rows of the window, stays readable at the top in the middle.

use crate::removed::{Removed, EMPTIED};
use crate::sidemap::{side_columns, side_map};
use crate::sprites::{code_earlier, FieldSprites, State, MASK, OUT_OF_SIGHT};
use crate::status::{MODE, STAGE};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{h_scroll, is_dark, nearest, plane_cell, v_scroll, Layer, Machine, Margins, Panel, Place, Round, Scene, Sprite, To, BLACK};

const SCREEN_WIDTH: i32 = 320;
const SCREEN_HEIGHT: i32 = 224;
const STATUS_LINES: i32 = 24;
/// Cells of plane A below the status bar that may differ from the map.
const MISMATCH_LIMIT: usize = 8;
/// The name table of the game's plane A, whichever plane of the chip shows it.
const FIELD_TABLE: i32 = 0xc000;
const SIDE_ROWS: i32 = 32;

/// 0 in play; from 1 on the side view's guardian is there.
const GUARDIAN: i32 = 0x9a3c;
/// 0 in play; stage 5: 1 once the last core on the ground is gone and only the bases are left, over stars.
const SPACE: i32 = 0x9a86;
/// By plane of the game: the camera, x and y.
const CAMERA: [[i32; 2]; 2] = [[0x999e, 0x99a0], [0x99a2, 0x99a4]];

/// The maps, a byte for each block of 4 by 4 cells: in the top view rows of 128 and 64, in the side view columns of 8.
const MAPS: [i32; 2] = [0x4000, 0x3000];
/// The blocks: 16 tile bytes each for plane A, 16 name-table entries for plane B.
const BLOCKS: [i32; 2] = [0x0000, 0x1000];

/// Both planes' name-table entries, read from work RAM or from a copy laid out like it.
#[derive(Clone, Copy)]
struct Map<'a> {
    from: &'a [u8],
    top: bool,
    stage: i32,
}

impl Map<'_> {
    /// `plane` is the game's: 0 the ground, 1 what is behind it.
    fn cell(&self, plane: usize, x: i32, y: i32) -> i32 {
        let map = self.from;
        let place = if self.top {
            let round = [511, 255][plane];
            ((y & round) >> 2 << [7, 6][plane]) + ((x & round) >> 2)
        } else {
            if x < 0 || x >> 2 >= side_columns(plane, self.stage) || !(0..SIDE_ROWS).contains(&y) {
                return 0;
            }
            (x >> 2 << 3) + (y >> 2)
        };
        let block = map.u8(MAPS[plane] + place);
        let within = (y & 3) * 4 + (x & 3);
        if plane == 0 {
            let front = if self.stage == 5 { 0 } else { 0x8000 };
            return front | map.u8(BLOCKS[0] + block * 16 + within);
        }
        let entry = map.u16(BLOCKS[1] + (block * 16 + within) * 2);
        // The game sends the top view's to the chip without the "in front" bit ($00190C, $0019C8); stage 5's map has it.
        if self.top { entry & 0x7fff } else { entry }
    }
}

pub(crate) fn in_play(m: &Machine) -> bool {
    let reg = &m.vdp.reg;
    reg[1] & 0x40 != 0
        && reg[16] == 0x11
        && reg[11] & 7 == 0
        && reg[17] == 0
        && reg[18] == 3
        && (1..=5).contains(&m.ram.u16(STAGE))
        && m.ram.u16(MODE) < 2
}

/// What the game's plane A holds for a cell of the world: it is 64 by 64 cells and goes round.
fn field_cell(vdp: &Vdp, x: i32, y: i32) -> i32 {
    vdp.vram[..].u16(FIELD_TABLE + ((y & 63) * 64 + (x & 63)) * 2)
}

/// The game's field of stars ($001FB4): its whole plane, every cell empty or one of three stars.
fn all_stars(vdp: &Vdp) -> bool {
    vdp.vram[FIELD_TABLE as usize..][..0x2000].chunks_exact(2).all(|entry| entry[0] == 0 && entry[1] <= 3)
}

#[derive(Default)]
pub struct Stage {
    /// How many bytes earlier than in the US release the code lies.
    earlier: Option<u32>,
    sprites: FieldSprites,
    removed: Removed,
    /// Tile 0 is empty and the backdrop black, as in every side view: a cell of tile 0 is then plain black.
    empty_tile: bool,
    /// The map of a guardian's fight, and its stage: the guardian's graphics are unpacked over the one in work RAM.
    fight: Option<(i32, Vec<u8>)>,
    fights: bool,
    top: bool,
    stage: i32,
    /// The chip's plane with the game's plane A. In stage 5 the game swaps the two name tables ($005606), so that the
    /// ground is in front.
    field: usize,
    /// Stage 5's end: the game's plane A is no longer its map but one screenful of stars that goes round.
    stars: bool,
}

impl Stage {
    fn map<'a>(&'a self, m: &Machine<'a>) -> Map<'a> {
        let own = self.fight.as_ref().filter(|_| self.fights);
        Map { from: own.map_or(m.ram, |(_, map)| map), top: self.top, stage: self.stage }
    }

    /// Finds what the game shows now, and where.
    fn place(&mut self, m: &Machine, round: &mut Round) {
        self.top = m.ram.u16(MODE) == 0;
        self.stage = m.ram.u16(STAGE);
        self.fights = !self.top && m.ram.u16(GUARDIAN) != 0;
        if self.fights && self.fight.as_ref().is_none_or(|(stage, _)| *stage != self.stage) {
            self.fight = Some((self.stage, side_map(m.rom, self.stage)));
        }
        self.field = (m.vdp.reg[2] & 0x38 == 0x38) as usize;
        self.stars = self.stage == 5 && self.top && m.ram.u16(SPACE) != 0;
        for (plane, layer) in round.layers.iter_mut().enumerate() {
            let camera = CAMERA[plane ^ self.field].map(|at| m.ram.s16(at));
            let (scroll_x, scroll_y) = (h_scroll(m.vdp, plane, 0), v_scroll(m.vdp, plane));
            // A side view's camera also rises a few pixels above the map's first row: the scroll is then just under 512.
            let y = if self.top { camera[1] } else { 0 };
            *layer = Layer { x: nearest(camera[0], -scroll_x, 512), y: nearest(y, scroll_y, 512), scroll_x, scroll_y };
        }
        if self.stars {
            // The stars drift by themselves: only the scroll says where they are.
            self.removed.clear();
            round.layers[self.field] = Layer::at(0, 0);
        }
    }

    /// Whether the chip shows what the margins would go on with.
    fn matches(&self, m: &Machine, round: &Round) -> bool {
        if self.stars {
            // While the game still draws the stars over the ground, the plane is neither.
            return all_stars(m.vdp);
        }
        let map = self.map(m);
        let Layer { x, y, .. } = round.layers[self.field];
        let cells = (3..28).flat_map(|row| (0..40).map(move |column| ((x >> 3) + column, (y >> 3) + row)));
        let differs = |&(x, y): &(i32, i32)| {
            let got = plane_cell(m.vdp, self.field, x, y);
            // A cleared cell is a block the player shot away.
            got != 0 && got != map.cell(0, x, if self.top { y } else { y & (SIDE_ROWS - 1) })
        };
        cells.filter(differs).nth(MISMATCH_LIMIT).is_none()
    }

    /// Keeps what the player has shot away true to what the chip shows.
    fn look_at_ground(&mut self, m: &Machine, round: &Round) {
        if self.earlier.is_none() || self.stars {
            return;
        }
        let (x, y) = (round.layers[self.field].x >> 3, round.layers[self.field].y >> 3);
        let plane = |x, y| field_cell(m.vdp, x, y);
        let mut removed = std::mem::take(&mut self.removed);
        removed.look(x, y, plane);
        if !self.top {
            let map = self.map(m);
            removed.beside(m.ram, x, plane, |x, y| map.cell(0, x, y));
        }
        self.removed = removed;
    }

    /// The sprites the game put away because they lie past the console's screen, back at their places.
    fn place_sprites(&self, m: &Machine, round: &mut Round) {
        round.extras.clear();
        if self.earlier.is_none() {
            return;
        }
        let shown = self.sprites.shown(m.vdp);
        for (place, (sprite, state)) in round.sprites.iter_mut().zip(&self.sprites.list) {
            *place = if shown && *state == State::Elsewhere { Place::Round(*sprite) } else { Place::Game };
        }
        if !shown {
            // Until the game sends its next list, only the mask is known not to belong in the margins.
            let table = (m.vdp.reg[5] as i32 & 0x7e) << 9;
            if m.vdp.vram[..].u16(table + MASK as i32 * 8 + 6) == 0 {
                round.sprites[MASK] = Place::Round(Sprite { y: OUT_OF_SIGHT, ..Sprite::default() });
            }
            return;
        }
        if !self.top {
            return;
        }
        // In the top view of stages 2 and 4 the game cuts its list short beside the status bar, its own way to keep the
        // sprites off it: the whole list again, behind itself, fills those lines.
        if self.stage & 1 == 0 {
            round.extras.extend(self.sprites.list.iter().filter(|(_, state)| *state != State::Empty).map(|(sprite, _)| *sprite));
        }
        // Ground enemies come last in the game's list too, so they stay behind the flying ones and the shots.
        let behind = round.layers[self.field ^ 1];
        let beyond = [(round.asked.width - SCREEN_WIDTH + 1) >> 1, (round.asked.height - SCREEN_HEIGHT + 1) >> 1];
        self.sprites.ground.waiting(m.rom, [behind.x, behind.y], beyond, &mut round.extras);
    }
}

impl Scene for Stage {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let playing = round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT) && in_play(m) && !is_dark(m.vdp);
        if playing {
            self.place(m, round);
        }
        if !playing || !self.matches(m, round) {
            self.removed.clear();
            return None;
        }
        round.panel = Some(Panel { lines: STATUS_LINES, bottom: false, to: To::Middle });
        let all = round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT);
        // The side view's map is 256 pixels tall, little more than the picture.
        Some(if self.top { all } else { Margins { top: 0, bottom: 0, ..all } })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        if !in_play(m) || is_dark(m.vdp) {
            return false;
        }
        self.place(m, round);
        if !self.matches(m, round) {
            return false;
        }
        let backdrop = m.vdp.cram[m.vdp.reg[7] as usize & 0x3f];
        self.empty_tile = backdrop == 0 && m.vdp.vram[..32].iter().all(|&byte| byte == 0);
        self.place_sprites(m, round);
        self.look_at_ground(m, round);
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, plane: usize, x: i32, y: i32, row: &mut [i32]) {
        let map = self.map(m);
        let own = plane == self.field;
        for (x, cell) in (x..).zip(row) {
            *cell = match own {
                true if self.stars => field_cell(m.vdp, x, y),
                true if self.removed.has(x, y) => 0,
                _ => map.cell(plane ^ self.field, x, y),
            };
        }
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        // Past a side view's ends the map gives tile 0. Where that is empty, sprites show over black.
        if self.top || self.empty_tile {
            return;
        }
        let map = 0..side_columns(0, self.stage) * 4;
        for (_, cell) in (x..).zip(row).filter(|(x, _)| !map.contains(x) || !(0..SIDE_ROWS).contains(&y)) {
            *cell = BLACK;
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        self.earlier = code_earlier(mem.rom());
        if let Some(earlier) = self.earlier {
            FieldSprites::watch(earlier, watches);
            EMPTIED.into_iter().for_each(|at| watches.code(at - earlier));
        }
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        let Some(earlier) = self.earlier else { return };
        let at = cpu.pc + earlier;
        if let Some(mode) = EMPTIED.iter().position(|&own| own == at) {
            // clr.w (a2)
            if board.mem.rom().u16(cpu.pc as i32) == 0x4252 {
                self.removed.emptied(&board.mem.ram[..], mode as i32, cpu.r[10]);
            }
            return;
        }
        self.sprites.reached(at, cpu, board);
    }

    /// What was shot away cannot all be read from the console again.
    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.sprites.clear();
        }
        self.removed.keep_all(s);
    }
}
