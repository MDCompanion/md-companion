// SPDX-License-Identifier: GPL-3.0-only
//! Gunstar Heroes' widescreen: in a scrolling stage, the stage drawn past the console's picture from the tables the game keeps
//! unpacked in work RAM. The title, the menus, the stage select, the dice maze and cut scenes keep the console's size, and
//! so do the two scenes of the third stage in which columns scroll by themselves: the ship there is no wider.
//!
//! While a stage runs, the game's own column streamer (ROM $9C02, $9CA6, $9E30) reads three tables:
//!   layout $FF7000, 32 by 32 bytes, one chunk number per 256 x 256 pixels, row by row;
//!   chunks $FF6000, 64 bytes each, 8 by 8 block numbers (32 x 32 pixels each);
//!   blocks $FF4000, 32 bytes each, 4 by 4 name-table words (the chip's own format).
//! Camera: the high words of the 16.16 longs at $FFA900 (plane A x) and $FFA904 (plane A y).
//! In the opening stage every tile the blocks name stays in video memory while the stage runs. Plane B is a fixed
//! 512 x 256 picture that only scrolls: it is repeated sideways, never wrapped up or down.
//! The top panel is the window plane (lines 0-23): its halves go to the top corners. The half of a player who is not
//! there is one plain blue with nothing but the words that ask for that player, 32 frames on and 32 off: only the words
//! are kept, and the stage shows around them.
//! Above and below: above the stage lies the backdrop's colour where it is a sky, and otherwise the picture's top mirrored.
//! Below the picture the stage goes on as its tables have it, with the rows of the far plane's page that the picture does
//! not reach. From the first row in which the stage draws nothing, all is black: no cell is drawn twice to fill it.
//! What stands in front at the bottom of the fortress and the road (gold rails, signs) is on the far plane.

use crate::map::part_of;
use crate::waiting::Waiting;
use core::ops::Range;
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{
    before, h_scroll, is_dark, nearest, plane_cell, plane_row, v_scroll, Corners, Ends, Grow, Layer, Machine, Margins, Panel, Place, Round, Scene, Sprite, To,
    BLACK,
};

pub const SCREEN_WIDTH: i32 = 320;
pub const SCREEN_HEIGHT: i32 = 224;
/// The picture grows at a dark frame, or after this many frames of a stage in a row.
pub const GROW_AFTER: i32 = 60;
/// Cells of plane A at the picture's sides that may differ from the map (the column being streamed in).
pub const MISMATCH_LIMIT: i32 = 28;
/// So many frames in a row they may differ more.
const ODD_FRAMES: i32 = 20;
/// Columns at each side that must be the map's. In the middle a guardian may be drawn on the plane.
const SIDE: usize = 8;
/// The first line under the top panel whose scroll is the stage's own: the game changes it one line late.
const FIRST_LINE: i32 = 25;
/// A line of the stage's distance, where the ground in front may scroll by itself.
const STAGE_LINE: i32 = 100;
/// The camera's place in the core's room.
const CORE: i32 = 3072;
/// The rows of the far plane with the sky over the road.
const ROAD_SKY: i32 = 16;
/// How far the picture moves in a frame when the end of a stage comes or goes.
const PAN: i32 = 4;
pub const LAYOUT: i32 = 0x7000;
pub const CHUNKS: i32 = 0x6000;
pub const BLOCKS: i32 = 0x4000;
pub const CAMERA_X: i32 = 0xa900;
pub const CAMERA_Y: i32 = 0xa904;
/// High byte of player one's screen Y (biased by 128). Nonzero on the ground (play and the
/// title's demo), 0 on the title, the intro, the weapon choice and the stage select. The weapon
/// choice is a room drawn from the same tables, so the tables alone do not tell it from a stage.
pub const PLAYER_IN_STAGE: i32 = 0xa414;
/// The layout is 32 by 32 chunks of 256 pixels: 1,024 cells each way.
pub const CELLS: i32 = 1024;
pub const STAGE: i32 = 0xa204;
/// $EC48 and $EC5E set the players' bits individually on entry or rejoin.
/// Both vitality words are initialised even when just one player joins.
pub const ACTIVE: i32 = 0xa200;
/// What the main loop is running. ROM $EC90 and $ED1A test for $38 themselves, on every difficulty and rank.
pub const SCENE: i32 = 0xa284;
pub const STAGE_PLAY: i32 = 0x38;
pub const WALL_LEFT: i32 = 96;
pub const WALL_END: i32 = 160;
pub const WALL_ROWS: i32 = 20;
/// The routine that builds the sprite list starts a fresh one here, even if the previous one lasted several frames.
const FRESH_LIST: u32 = 0x1e6e;
/// The sprites the game sets up for the top panel ($A7D0), by number: Y, size and X as the chip has them.
const PANEL_SPRITES: [(usize, (i32, i32, i32)); 5] =
    [(0, (136, 5, 240)), (1, (136, 5, 256)), (2, (136, 5, 400)), (3, (136, 5, 416)), (5, (128, 6, 0))];
/// Where the builders clear a clipped piece's Y, and the data register that still holds its X: single pieces use D5, composed
/// frames finish each piece with it in D0. A3 is 6 past the start of its entry.
const CLIPS: [(u32, usize); 4] = [(0x1f3c, 5), (0x1ff8, 0), (0x20be, 0), (0x2184, 0)];

/// The stage's entries from cell `x` of row `y` on, 0 outside the layout.
pub fn stage_row(ram: &[u8], x: i32, y: i32, row: &mut [i32]) {
    if !(0..CELLS).contains(&y) {
        return;
    }
    let (layout, chunk_row, line) = (LAYOUT + (y >> 5) * 32, (y >> 2 & 7) * 8, (y & 3) * 8);
    for (x, cell) in (x..CELLS).zip(row).filter(|(x, _)| *x >= 0) {
        let chunk = CHUNKS + ram.u8(layout + (x >> 5)) * 64 + chunk_row;
        *cell = ram.u16(BLOCKS + ram.u8(chunk + (x >> 2 & 7)) * 32 + line + (x & 3) * 2);
    }
}

/// Whether the tile of an entry has no pixel.
fn blank(vram: &[u8], entry: i32) -> bool {
    vram[(entry as usize & 0x7ff) << 5..][..32].iter().all(|&b| b == 0)
}

/// Whether the stage draws something in these columns of row `y`. Entry 0 is not the test: under stage 1's floor some
/// columns hold entries whose tiles are empty.
fn draws(ram: &[u8], vram: &[u8], columns: Range<i32>, y: i32) -> bool {
    let mut cells = vec![0; columns.len()];
    stage_row(ram, columns.start, y, &mut cells);
    cells.iter().any(|&cell| !blank(vram, cell))
}

/// The first of `rows` that is empty, or the one after them.
fn first_empty(rows: Range<i32>, draws: impl Fn(i32) -> bool) -> i32 {
    rows.clone().find(|&y| !draws(y)).unwrap_or(rows.end.max(rows.start))
}

/// The first and the last row of the far plane, by the pixel row at the picture's top. Its page has 32 rows: below the
/// picture come those left of them, but not the ones that stand at the top already.
fn far_rows(top: i32) -> (i32, i32) {
    let first = top >> 3;
    (first, ((top + SCREEN_HEIGHT - 1) >> 3).max(31 + first.min(0)))
}

/// How many of `spare` rows go under the console's picture: half, or the fewest the stage has had left there, so that
/// its ground stands on the picture's lower edge. `low`: that number and its stage. `now`: the same for this frame,
/// where it is known. It never grows within a stage, so that neither a shake nor a climb moves the picture back.
fn rows_below(spare: i32, low: &mut Option<(i32, i32)>, stage: i32, now: Option<i32>) -> i32 {
    let before = low.filter(|(of, _)| *of == stage).map(|(_, rows)| rows);
    let least = before.into_iter().chain(now.map(|rows| rows.max(0))).min();
    *low = least.map(|rows| (stage, rows));
    least.unwrap_or(spare).min(spare - (spare >> 1))
}

/// True in the dice maze, which keeps the console's size: nothing lies beside its rooms.
pub fn dice_room(ram: &[u8]) -> bool {
    // The script advances during the maze. The first corridor is on Y zero.
    ram.u16(STAGE) == 12 && matches!(ram.u32(0xa20e), 0x1b0a6 | 0x1b0aa) && ram.u16(CAMERA_Y) == 256
}

/// Some(true) on the title's menu, the options and the demonstration, Some(false) in a stage, None where it is not known.
pub fn at_title(ram: &[u8]) -> Option<bool> {
    match ram.u16(SCENE) {
        0x08 | 0x0c | 0x14 => Some(true),
        STAGE_PLAY => Some(false),
        _ => None,
    }
}

pub fn playing(ram: &[u8]) -> bool {
    let plays = |bit: i32, y: i32| ram.u8(ACTIVE) & bit != 0 && ram.u16(y) != 0;
    ram.u16(SCENE) == STAGE_PLAY && (plays(1, 0xa414) || plays(2, 0xa614))
}

/// The top panel's halves, by who plays. It goes by the players and not by the pixels, which hold no word half the time.
fn halves(ram: &[u8]) -> Corners {
    let ends = match ram.u8(ACTIVE) & 3 {
        1 => Ends::Clear { right: true },
        2 => Ends::Clear { right: false },
        _ => Ends::None,
    };
    Corners { split: 160, ends, ..Corners::default() }
}

/// The player is in a stage and the tables read as one: a layout this view can extend.
fn stage_tables(m: &Machine) -> bool {
    let (reg, ram) = (&m.vdp.reg, m.ram);
    !dice_room(ram)
        && ram.u16(STAGE) <= 20
        && reg[11] & 4 == 0
        && reg[12] & 0x87 == 0x81
        && reg[16] & 0x33 == 0x01
        && (ram.u8(PLAYER_IN_STAGE) != 0 || playing(ram))
        && ram.u16(CAMERA_X) <= CELLS * 8 - SCREEN_WIDTH
        && ram.u16(CAMERA_Y) <= CELLS * 8 - SCREEN_HEIGHT
        && ram[LAYOUT as usize..][..1024].iter().any(|&chunk| chunk != 0)
}

/// The first fight locks the camera at 896. The upper picture occupies
/// two 256-pixel chunks (columns 96..159). The next chunk would add
/// ground where the game leaves the moving picture empty.
/// Strip 19 is blank and can straddle the split during vertical shake.
fn fortress(m: &Machine) -> bool {
    m.vdp.reg[11] & 7 == 2 && m.ram.u16(STAGE) == 12 && m.ram.u16(CAMERA_X) == 896 && m.ram.u16(CAMERA_Y) == 0
}

/// Camera positions, by stage, at which the game loads the art of what follows over that of what lies behind.
const NEW_ART: [(i32, i32); 4] = [(0, 3296), (0, 6144), (8, 4920), (16, 5376)];

/// The pixels where the stage around the picture begins and ends.
fn ends(ram: &[u8], x: i32, y: i32) -> (i32, i32) {
    let (mut first, mut end) = room(ram, x, y);
    for (_, at) in NEW_ART.into_iter().filter(|(stage, _)| *stage == ram.u16(STAGE)) {
        if x <= at {
            end = end.min(at + SCREEN_WIDTH);
        } else {
            first = first.max(at);
        }
    }
    (first, end)
}

/// Chunk columns with nothing in the rows on the picture belong to no room. The first stage is one open country, and its
/// sky is empty.
fn room(ram: &[u8], x: i32, y: i32) -> (i32, i32) {
    if ram.u16(STAGE) == 0 {
        return (0, CELLS * 8);
    }
    let rows = y >> 8..=((y + SCREEN_HEIGHT - 1) >> 8).min(31);
    let empty = |column: i32| rows.clone().all(|row| ram.u8(LAYOUT + row * 32 + column) == 0);
    let (first, last) = (x >> 8, ((x + SCREEN_WIDTH - 1) >> 8).min(31));
    let left = (0..first).rev().take_while(|&c| !empty(c)).count() as i32;
    let right = (last + 1..32).take_while(|&c| !empty(c)).count() as i32;
    ((first - left) * 256, (last + 1 + right) * 256)
}

/// Whether plane A shows the stage, each row of cells at its own scroll. The picture's top is the stage's row `y`.
fn stage_shown(m: &Machine, y: i32) -> bool {
    let (mut sides, mut bad, mut all) = (0, 0, 0);
    for row in (y + FIRST_LINE + 7) >> 3..(y + SCREEN_HEIGHT) >> 3 {
        let x = nearest(m.ram.u16(CAMERA_X), -h_scroll(m.vdp, 0, row * 8 - y), 512);
        let (mut cells, mut plane) = ([0; 39], [0; 39]);
        let left = (x + 7) >> 3;
        stage_row(m.ram, left, row, &mut cells);
        plane_row(m.vdp, 0, left, row, &mut plane);
        for (n, _) in cells.iter().zip(&plane).enumerate().filter(|(_, (a, b))| a != b) {
            bad += 1;
            sides += (n < SIDE || n >= cells.len() - SIDE) as i32;
        }
        all += cells.len() as i32;
    }
    sides <= MISMATCH_LIMIT && bad <= all / 4
}

/// How many cells of plane A differ from the stage, of columns `x` and rows `y`. It stops counting past the limit.
fn differ(vdp: &Vdp, x: core::ops::Range<i32>, rows: core::ops::Range<i32>, mut stage: impl FnMut(i32, &mut [i32])) -> i32 {
    let mut bad = 0;
    for y in rows {
        let (mut cells, mut plane) = ([0; 64], [0; 64]);
        let count = x.len().min(64);
        stage(y, &mut cells[..count]);
        plane_row(vdp, 0, x.start, y, &mut plane[..count]);
        bad += cells.iter().zip(&plane).filter(|(a, b)| a != b).count() as i32;
        if bad > MISMATCH_LIMIT {
            break;
        }
    }
    bad
}

fn fortress_shown(m: &Machine) -> bool {
    let ground = h_scroll(m.vdp, 0, 27 * 8);
    let strip = |n: i32| if n < 19 { h_scroll(m.vdp, 0, 0) } else { ground };
    if (0..28).any(|n| h_scroll(m.vdp, 0, n * 8) != strip(n)) {
        return false;
    }
    let x = nearest(m.ram.u16(CAMERA_X), -ground, 512);
    let y = nearest(m.ram.u16(CAMERA_Y), v_scroll(m.vdp, 0), 256);
    // Verify the entire moving picture, including the parts out of sight.
    let end = (y + SCREEN_HEIGHT) >> 3;
    let split = end.min(WALL_ROWS);
    let upper = differ(m.vdp, WALL_LEFT..WALL_END, 0..split, |y, row| stage_row(m.ram, WALL_LEFT, y, row));
    let left = (x + 7) >> 3;
    let lower = differ(m.vdp, left..(x + SCREEN_WIDTH) >> 3, split..end, |y, row| stage_row(m.ram, left, y, row));
    upper + lower <= MISMATCH_LIMIT
}

/// The cart can circle the same run of track. In those stretches the two
/// 256-pixel halves agree on every visible row, even when the camera wraps
/// onto coordinates where the ordinary stage table holds different scenery.
fn track_repeats(m: &Machine) -> bool {
    if m.ram.u16(STAGE) != 4 || !playing(m.ram) || m.vdp.vsram[0] & 255 != 0 {
        return false;
    }
    let table = (m.vdp.reg[2] as usize & 56) << 10;
    let rows = m.vdp.vram[table..table + 28 * 128].chunks_exact(128);
    let first = &m.vdp.vram[table..table + 2];
    let varied = rows.clone().any(|row| row.chunks_exact(2).any(|entry| entry != first));
    // The train of the first fight there is drawn on the plane in the middle, on strips that scroll by themselves.
    let track = h_scroll(m.vdp, 0, 0);
    let train = |line: i32| m.vdp.reg[11] & 3 == 2 && h_scroll(m.vdp, 0, line) != track;
    varied && (0..).zip(rows).all(|(n, row)| train(n * 8) || row[..64] == row[64..])
}

/// The shaft where Seven Force ends its fight: a room as wide as the console's picture, between two walls.
fn shaft(m: &Machine) -> bool {
    m.ram.u16(STAGE) == 4 && m.ram.u8(0xa981) & 2 != 0 && playing(m.ram)
}

/// A piece of an object as its builder made it. The single-piece ($1F3C) and composite builders clear Y and mask X outside
/// the chip's coordinate range; here are both as they were.
struct Piece {
    /// Its place in the chip's list.
    index: usize,
    sprite: Sprite,
}

#[derive(Default)]
pub struct Stage {
    grow: Grow<GROW_AFTER>,
    /// On a stretch of track that loops: plane A itself is repeated.
    repeats: bool,
    /// In the shaft: the walls go on.
    shaft: bool,
    /// Where the stage begins and ends, in pixels.
    ends: (i32, i32),
    /// At the fortress: the upper picture slides by itself, and nothing lies beside it.
    wall: bool,
    /// The first row under the stage: black from there on.
    end: i32,
    /// A row past the stage's end that a shake brings onto the console's last lines: the one above it is shown.
    shaken: Option<i32>,
    /// The far plane's first and last row (`far_rows`).
    far: (i32, i32),
    /// For how many frames the plane has not shown the stage.
    odd: i32,
    /// The left and the top margin of the last picture, while there is one.
    last: Option<(i32, i32)>,
    /// `rows_below`.
    low: Option<(i32, i32)>,
    pieces: Vec<Piece>,
    waiting: Waiting,
}

impl Stage {
    /// Plane A shows the stage, whose pixel row `y` is at the picture's top.
    fn shown(&mut self, m: &Machine, y: i32) -> bool {
        self.wall = fortress(m);
        if self.wall {
            return fortress_shown(m);
        }
        self.shaft = shaft(m);
        self.repeats = track_repeats(m);
        self.shaft || self.repeats || stage_shown(m, y)
    }

    /// The plane may differ for a moment, while new columns are on their way. The picture keeps its size meanwhile.
    fn held(&self) -> bool {
        self.grow.on && self.odd <= ODD_FRAMES
    }

    /// The margins, with the picture at the stage's end where that is near.
    fn margins(&mut self, m: &Machine, round: &Round) -> Margins {
        let mut margins = round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT);
        let spare = margins.left + margins.right;
        self.ends = (0, CELLS * 8);
        if !self.repeats && !self.wall && !self.shaft {
            let Layer { x, y, .. } = round.layers[0];
            self.ends = ends(m.ram, x, y);
            let (first, end) = self.ends;
            margins.left = before(SCREEN_WIDTH, spare, end - first, x - first);
        }
        // Over the parts that have a map lies open sky. Elsewhere the rows above are the picture's own once more, and
        // the picture stays in the middle.
        let rows = margins.top + margins.bottom;
        let known = self.low.is_some();
        // On a dark screen the tiles may not be there yet, and without them every row is empty.
        let looks = self.odd == 0 && !is_dark(m.vdp) && part_of(m.ram).is_some();
        let Layer { x, y, .. } = round.layers[0];
        let under = y + SCREEN_HEIGHT;
        let room = looks.then(|| self.find_end(m, round, (x, y), margins.bottom, (under + 7) >> 3) * 8 - under);
        margins.top = rows - rows_below(rows, &mut self.low, m.ram.u16(STAGE), room);
        if let Some((left, top)) = self.last {
            margins.left = margins.left.clamp(left - PAN, left + PAN).clamp(0, spare);
            // The first time the rows are counted, as the screen lights up, the picture goes to its place at once.
            let pan = if known { PAN } else { rows };
            margins.top = margins.top.clamp(top - pan, top + pan).clamp(0, rows);
        }
        margins.right = spare - margins.left;
        margins.bottom = rows - margins.top;
        margins
    }

    /// Where the stage ends below the picture, whose top left pixel is `x`, `y`: `from` or a later row, up to those that
    /// `below` pixels under it reach. Looked for again in each picture, as tiles may still be arriving, and wider than
    /// the view, so that it seldom moves.
    fn find_end(&self, m: &Machine, round: &Round, (x, y): (i32, i32), below: i32, from: i32) -> i32 {
        let vram = &m.vdp.vram[..];
        let seen = ((y + SCREEN_HEIGHT + below) >> 3) + 1;
        if self.repeats || self.shaft {
            // The plane itself is shown: its page has 32 rows, and on the track those that loop are the track's.
            return first_empty(from..seen.min((y >> 3) + 32), |row| {
                let mut cells = [0; 64];
                plane_row(m.vdp, 0, 0, row, &mut cells);
                self.shaft || cells[..32] == cells[32..] && cells.iter().any(|&cell| !blank(vram, cell))
            });
        }
        let columns = ((x >> 3) - 100).max(self.ends.0 >> 3)..((x >> 3) + 140).min(self.ends.1 >> 3);
        if !draws(m.ram, vram, columns.clone(), ((y + SCREEN_HEIGHT) >> 3) - 1) {
            // No ground at all, as in space: the far plane alone.
            return (((self.far.1 + 1) * 8 - round.layers[1].y + y) >> 3).max(from);
        }
        // Another place may lie below on the same layout.
        let last = part_of(m.ram).map_or(CELLS, |(parts, n)| parts[n].bottom * 32);
        first_empty(from..seen.min(last), |row| draws(m.ram, vram, columns.clone(), row))
    }

    /// Where each layer's world sits at the picture's top-left, with the scroll the chip has now.
    fn place(&mut self, m: &Machine, round: &mut Round) {
        let (h, v) = (h_scroll(m.vdp, 0, STAGE_LINE), v_scroll(m.vdp, 0));
        let (x, y) = (nearest(m.ram.u16(CAMERA_X), -h, 512), nearest(m.ram.u16(CAMERA_Y), v, 256));
        let (far_h, far_v) = (h_scroll(m.vdp, 1, STAGE_LINE), v_scroll(m.vdp, 1));
        round.lines = FIRST_LINE..i32::MAX;
        // Rows from the bottom of the page can stand at the top.
        let top = if far_v & 255 >= 256 - 32 { (far_v & 255) - 256 } else { far_v & 255 };
        self.far = far_rows(top);
        round.layers =
            [Layer { x, y, scroll_x: h, scroll_y: v }, Layer { x: -far_h & 511, y: top, scroll_x: far_h, scroll_y: far_v }];
    }

    /// The pieces the game clipped, where they are still those of the chip's list.
    fn restore_pieces(&self, vdp: &Vdp, round: &mut Round) {
        let table = (vdp.reg[5] as i32 & 126) << 9;
        let vram = &vdp.vram[..];
        for Piece { index, sprite } in &self.pieces {
            let at = table + *index as i32 * 8;
            // The game changes X zero to one.
            let x = ((sprite.x + 128) & 511).max(1);
            if (vram.u16(at), vram.u8(at + 2), vram.u16(at + 4), vram.u16(at + 6)) == (0, sprite.size, sprite.attr, x) {
                round.sprites[*index] = Place::Round(*sprite);
            }
        }
    }
}

impl Scene for Stage {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let good = round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT) && stage_tables(m) && {
            self.place(m, round);
            let shown = self.shown(m, round.layers[0].y);
            self.odd = if shown { 0 } else { self.odd + 1 };
            shown || self.held()
        };
        let margins = self.grow.step(good, is_dark(m.vdp), || true).then(|| self.margins(m, round));
        self.last = margins.map(|m| (m.left, m.top));
        if margins.is_none() {
            self.low = None;
        }
        margins
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        if is_dark(m.vdp) || !stage_tables(m) {
            return false;
        }
        round.sprites.fill(Place::Game);
        // A piece out of the picture has Y zero.
        round.parked = Some(0);
        self.restore_pieces(m.vdp, round);
        round.panel = None;
        if round.asked.displays_at_edges && m.vdp.reg[17] == 0 && m.vdp.reg[18] == 3 {
            round.panel = Some(Panel { lines: 24, bottom: false, to: To::Corners(halves(m.ram)) });
            // The first four sprites are the panel's icons and go with its lines. In the map drawn there they are not wanted.
            // The sixth, at X zero, hides all that flies behind the panel's lines ($A7D0): not in the map either.
            let table = (m.vdp.reg[5] as i32 & 126) << 9;
            let vram = &m.vdp.vram[..];
            for (n, own) in PANEL_SPRITES {
                let at = table + n as i32 * 8;
                if (vram.u16(at), vram.u8(at + 2), vram.u16(at + 6)) == own {
                    round.sprites[n] = Place::Round(Sprite { y: -1024, ..Sprite::default() });
                }
            }
        }
        // The row of cells that a shake uncovers below the picture is not always the stage's.
        let (x, y) = (round.at[0].x, round.at[0].y);
        let (row, mut cells, mut plane) = ((y + SCREEN_HEIGHT) >> 3, [0; 40], [0; 40]);
        stage_row(m.ram, x >> 3, row, &mut cells);
        plane_row(m.vdp, 0, x >> 3, row, &mut plane);
        let own = self.repeats || cells == plane;
        round.lines.end = if own { i32::MAX } else { row * 8 - y };
        round.extras.clear();
        self.waiting.add(m.rom, m.ram, (x, y), SCREEN_WIDTH + round.margins.right, self.ends.1, &mut round.extras);
        let shown = self.shown(m, y) || self.held();
        let from = if own { (y + SCREEN_HEIGHT + 7) >> 3 } else { row };
        self.end = self.find_end(m, round, (x, y), round.margins.bottom, from);
        self.shaken = (!own && self.end == row && y & 7 != 0).then_some(row);
        self.end += self.shaken.is_some() as i32;
        shown
    }

    fn cells(&mut self, m: &Machine, round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        // Above the stage: the backdrop's colour, a sky, or else the picture's top mirrored.
        let top = if layer == 1 { self.far.0 } else { 0 };
        let dark = m.vdp.cram[m.vdp.reg[7] as usize & 0x3f] & 0x0eee == 0;
        if y < top && dark && !self.repeats {
            self.cells(m, round, layer, x, 2 * top - 1 - y, row);
            return row.iter_mut().filter(|cell| **cell != 0).for_each(|cell| *cell ^= 0x1000);
        }
        if layer == 1 {
            // Repeated sideways, with the backdrop above and below.
            if y > self.far.1 {
                return;
            }
            if y >= self.far.0 {
                plane_row(m.vdp, 1, x, y.min(31), row);
            }
            // The floor and the ceiling around the core end on the plane: mirrored there.
            if m.ram.u16(STAGE) == 20 && m.ram.u16(CAMERA_X) >= CORE {
                let mut plane = [0; 64];
                plane_row(m.vdp, 1, 0, y.clamp(self.far.0, 31), &mut plane);
                let end = plane.iter().rposition(|&cell| !blank(&m.vdp.vram[..], cell)).map_or(0, |n| n + 1);
                for (x, cell) in (x..).zip(row.iter_mut()).filter(|(x, _)| (32..64).contains(&end) && x & 63 >= end as i32) {
                    *cell = plane[(2 * end - 1).saturating_sub((x & 63) as usize)] ^ 0x800;
                }
            }
            // The sky over the road is only as wide as the console's picture: mirrored.
            if m.ram.u16(STAGE) == 16 && y < ROAD_SKY && h_scroll(m.vdp, 1, STAGE_LINE) == 0 {
                let first = round.layers[1].x >> 3;
                for (x, cell) in (x - first..).zip(row).filter(|(x, _)| !(0..40).contains(x)) {
                    let from = if x < 0 { -1 - x } else { 79 - x };
                    *cell = plane_cell(m.vdp, 1, first + from, y.max(self.far.0)) ^ 0x800;
                }
            }
        } else if self.wall && (0..WALL_ROWS).contains(&y) {
            plane_row(m.vdp, 0, x, y, row);
            for (_, cell) in (x..).zip(row).filter(|(x, _)| !(WALL_LEFT..WALL_END).contains(x)) {
                *cell = 0;
            }
        } else if self.repeats {
            plane_row(m.vdp, 0, x, y.max(round.layers[0].y >> 3), row);
        } else if self.shaft {
            let first = round.layers[0].x >> 3;
            for (x, cell) in (x - first..).zip(row) {
                let at = if x < 0 { x & 3 } else if x < 40 { x } else { 36 + (x & 3) };
                *cell = plane_cell(m.vdp, 0, first + at, y);
            }
        } else {
            stage_row(m.ram, x, if self.shaken == Some(y) { y - 1 } else { y }, row);
            let (first, end) = (self.ends.0 >> 3, self.ends.1 >> 3);
            for (_, cell) in (x..).zip(row).filter(|(x, _)| !(first..end).contains(x)) {
                *cell = 0;
            }
        }
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, _x: i32, y: i32, row: &mut [u8]) {
        if y >= self.end {
            row.fill(BLACK);
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        let rom = mem.rom();
        self.waiting.power_on(rom);
        // `clr.w -6(a3)`, a piece out of the picture.
        let clears = |at: u32| rom.u16(at as i32) == 0x426b && rom.u16(at as i32 + 2) == 0xfffa;
        if rom.u16(FRESH_LIST as i32) != 0x743f || !clears(0x1ff8) {
            return;
        }
        watches.code(FRESH_LIST);
        CLIPS.iter().filter(|(at, _)| clears(*at)).for_each(|(at, _)| watches.code(*at));
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        if cpu.pc == FRESH_LIST {
            return self.pieces.clear();
        }
        let Some((_, register)) = CLIPS.iter().find(|(at, _)| *at == cpu.pc) else { return };
        let ram = &board.mem.ram[..];
        let at = (cpu.r[11] as i32 - 6) & 0xffff;
        let y = ram.s16(at);
        if (0xe000..0xe280).contains(&at) && at & 7 == 0 && y != 0 {
            let x = cpu.r[*register] as i16 as i32;
            let sprite = Sprite { x: x - 128, y: y - 128, size: ram.u8(at + 2), attr: ram.u16(at + 4), bank: false };
            self.pieces.push(Piece { index: (at as usize - 0xe000) >> 3, sprite });
        }
    }

    fn keep(&mut self, s: &mut Stream) {
        // They belong to the moment before the state was loaded.
        if s.reading() {
            self.pieces.clear();
            self.waiting.forget();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_half_of_an_absent_player_shows_the_stage() {
        let mut ram = vec![0; 0x10000];
        let mut ends = |players| {
            ram[ACTIVE as usize] = players;
            halves(&ram).ends
        };
        assert_eq!(ends(1), Ends::Clear { right: true });
        assert_eq!(ends(2), Ends::Clear { right: false });
        assert_eq!([ends(3), ends(0)], [Ends::None; 2]);
    }

    #[test]
    fn the_stage_ends_at_its_first_empty_row() {
        let (mut ram, mut vram) = (vec![0; 0x10000], vec![0; 0x10000]);
        // Chunk 1 at the layout's top left. Block 1 fills it but for its last row of blocks, where an entry names tile 2,
        // which has no pixel.
        ram[LAYOUT as usize] = 1;
        ram[CHUNKS as usize + 64..][..56].fill(1);
        ram[CHUNKS as usize + 64 + 56..][..8].fill(2);
        (0..16).for_each(|n| ram[BLOCKS as usize + 32 + n * 2 + 1] = 1);
        (0..16).for_each(|n| ram[BLOCKS as usize + 64 + n * 2 + 1] = 2);
        vram[32] = 0x10;
        let end = |rows| first_empty(rows, |y| draws(&ram, &vram, 0..64, y));
        assert_eq!(end(20..40), 28);
        assert_eq!(end(28..40), 28);
        // What the view or the place on the layout does not reach is not looked at.
        assert_eq!([end(20..24), end(30..20)], [24, 30]);
    }

    #[test]
    fn the_far_plane_goes_on_to_the_end_of_its_page_and_never_round_it() {
        assert_eq!(far_rows(0), (0, 31));
        assert_eq!(far_rows(20), (2, 31));
        // Two rows of the page's end stand at the top.
        assert_eq!(far_rows(-16), (-2, 29));
        // The console's own picture goes round the page.
        assert_eq!(far_rows(64), (8, 35));
    }

    #[test]
    fn the_ground_stands_on_the_lower_edge_and_stays_there() {
        let mut low = None;
        // The wood: no row is left under the console's picture. A shake or a climb changes nothing.
        assert_eq!([0, 3, -3, 900].map(|now| rows_below(46, &mut low, 0, Some(now))), [0; 4]);
        assert_eq!(rows_below(46, &mut low, 0, None), 0);
        // The fortress has 32: half of the rows, or all of those in a tall picture.
        assert_eq!(rows_below(46, &mut low, 12, Some(32)), 23);
        assert_eq!(rows_below(136, &mut low, 12, Some(32)), 32);
        // Not known: the middle, the odd row below as in `Asked::centred`.
        assert_eq!(rows_below(47, &mut low, 4, None), 24);
        // From high up down to the ground.
        assert_eq!([100, 10, 0].map(|now| rows_below(46, &mut low, 0, Some(now))), [23, 10, 0]);
    }
}
