// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen picture of a stage: both layers on both sides from the maps the game itself holds in work RAM, and the actors it
//! keeps there. The status bar goes to the top corners. Black past a stage's ends and above its first row. The title, the
//! stories and a stage that is one screen wide keep the console's picture.

use crate::map::Map;
use crate::sprites::{self, Sprites};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use shared::Bytes;
use widescreen::{is_dark, Change, Corners, Layer, Machine, Margins, Panel, Place, Round, Scene, Sprite, To, BLACK};

const WIDTH: i32 = 320;
const HEIGHT: i32 = 224;
/// The status bar: four rows of the window plane, the player's half and the monster's.
const BAR_ROWS: u8 = 4;
const BAR_LINES: i32 = BAR_ROWS as i32 * 8;
const BAR_SPLIT: i32 = 160;
const STAGE: i32 = 0x01a3;
/// The game's table of scroll by line, and where the line under the bar is in it.
const LINES: i32 = 0x07c0;
const LINES_AT: i32 = 0x0558;
/// One cell in eight across and down is compared, 24 rows of 40. So many may differ when a stage's picture begins; later
/// a fight or an animated piece may cover more.
const DIFFERENT: i32 = 24;
const COVERED: i32 = 24 * 40 / 2;
/// The first stage's bridge, by its last column.
const BRIDGE_STAGE: i32 = 0;
const BRIDGE_END: i32 = 80;

/// `v` as a distance round a ring of `size`.
fn signed(v: i32, size: i32) -> i32 {
    ((v + size / 2) & (size - 1)) - size / 2
}

/// What a plane holds, by its own cells.
fn plane(m: &Machine, layer: usize, x: i32, y: i32) -> i32 {
    m.vdp.vram[..].u16(if layer != 0 { 0xe000 } else { 0xc000 } + (y & 31) * 128 + (x & 63) * 2)
}

fn scroll(m: &Machine, layer: usize, line: i32) -> i32 {
    m.vdp.vram[..].u16((i32::from(m.vdp.reg[13] & 0x3f) << 10) + line * 4 + layer as i32 * 2)
}

fn playing(m: &Machine) -> bool {
    let reg = &m.vdp.reg;
    (reg[12] & 0x81) == 0x81
        && reg[16] == 1
        && (reg[11] & 7) == 3
        && (reg[2] & 0x38) == 0x30
        && (reg[4] & 7) == 7
        && reg[18] == BAR_ROWS
}

#[derive(Default)]
pub struct Stage {
    maps: [Map; 2],
    sprites: Sprites,
    size: Change,
    /// The last frame was the one before this; not so after switching on or loading.
    steady: bool,
    colours: i32,
    /// For each colour of the bridge, the pillars' colour nearest to it.
    nearest: [u8; 16],
    /// The bridge's tiles that are in the bank in the pillars' colours, under their own numbers.
    painted: Vec<bool>,
    repaint: bool,
    /// The far layer is not where its map says (it shakes loose in one stage): it goes on as its plane does.
    loose: bool,
    /// Where each layer stands on the lines under the bar, and how far the lines behind the bar differ from that.
    place: [(i32, i32); 2],
    behind: [i32; BAR_LINES as usize],
}

impl Stage {
    fn tile(&self, m: &Machine, layer: usize, mut x: i32, y: i32) -> i32 {
        let map = &self.maps[layer];
        if layer != 0 && (self.loose || map.round()) {
            if self.loose {
                return plane(m, 1, x, y);
            }
            x &= 63;
        }
        map.entry(m, layer, x, y).unwrap_or(0x6400)
    }

    /// Counts the compared cells of a plane that are not the map's, up to `limit`. Up to the first line under the bar the
    /// scroll is stale.
    fn differs(&self, m: &Machine, layer: usize, limit: i32) -> bool {
        let map = &self.maps[layer];
        let down = i32::from(m.vdp.vsram[layer]);
        let mut bad = 0;
        for line in (BAR_LINES + 4..HEIGHT).step_by(8) {
            let across = -scroll(m, layer, line);
            let x0 = map.x + signed(across - map.x, 512);
            let y = map.y - BAR_LINES + signed(down - map.y + BAR_LINES, 256) + line;
            for x in (4..WIDTH).step_by(8) {
                if plane(m, layer, (across + x) >> 3, (down + line) >> 3) != self.tile(m, layer, (x0 + x) >> 3, y >> 3) {
                    bad += 1;
                    if bad > limit {
                        return true;
                    }
                }
            }
        }
        false
    }

    /// A stage of more than one screen's width is loaded.
    fn stage(&mut self, m: &Machine) -> bool {
        playing(m) && self.maps[0].read(m, 0) && self.maps[1].read(m, 1) && self.maps[0].width > 40
    }

    /// The chip shows it.
    fn matches(&mut self, m: &Machine, limit: i32) -> bool {
        self.loose = false;
        if !self.stage(m) || self.differs(m, 0, limit) {
            return false;
        }
        self.loose = self.differs(m, 1, limit);
        true
    }

    /// Paints the tiles of the bridge's cells into the bank, colour for nearest colour.
    fn paint(&mut self, m: &Machine, round: &mut Round) {
        self.painted.resize(0x800, false);
        for y in 0..self.maps[0].height {
            for x in 0..BRIDGE_END {
                let Some(entry) = self.maps[0].entry(m, 0, x, y).filter(|entry| entry & 0x6000 == 0x4000) else { continue };
                let tile = (entry & 0x7ff) as usize;
                if std::mem::replace(&mut self.painted[tile], true) {
                    continue;
                }
                let at = tile * 32..tile * 32 + 32;
                let bank = &mut round.bank.tiles_mut()[at.clone()];
                for (to, &from) in bank.iter_mut().zip(&m.vdp.vram[at]) {
                    *to = self.nearest[usize::from(from >> 4)] << 4 | self.nearest[usize::from(from & 15)];
                }
            }
        }
    }

    /// Behind the bar the game leaves an old scroll: those lines go on with the one under it.
    fn place_line(&self, m: &Machine, round: &mut Round, line: i32) {
        for i in 0..2 {
            let own = line < BAR_LINES;
            let behind = if own && i == 1 { self.behind[line as usize] } else { 0 };
            let layer = &mut round.layers[i];
            layer.x = self.place[i].0 + behind;
            layer.scroll_x = scroll(m, i, if own { line } else { BAR_LINES }) & 0x3ff;
        }
    }

    fn true_sprites(&self, m: &Machine, round: &mut Round) {
        let vram = &m.vdp.vram[..];
        let table = i32::from(m.vdp.reg[5] & 0x7f) << 9;
        round.sprites.fill(Place::Game);
        // The pair that hides everything behind the bar has no place in the wider picture: the first would show beside it.
        round.sprites[..2].fill(Place::Round(Sprite { y: -4096, ..Sprite::default() }));
        for n in 2..sprites::PIECES {
            let at = table + n as i32 * 8;
            let Some(x) = self.sprites.sent.x[n].filter(|x| ((x + 128) & 511).max(1) == vram.u16(at + 6)) else { continue };
            let sprite = Sprite { x, y: (vram.u16(at) & 0x3ff) - 128, size: vram.u8(at + 2), attr: vram.u16(at + 4), bank: false };
            round.sprites[n] = Place::Round(sprite);
        }
        round.extras.clone_from(&self.sprites.sent.extra);
    }
}

impl Scene for Stage {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        if !round.asked.beyond(WIDTH, HEIGHT) || self.colours == 0 {
            return None;
        }
        let dark = is_dark(m.vdp);
        // In the dark the planes are filled last, just before the light.
        let wide = if dark || self.size.on { self.stage(m) } else { self.matches(m, DIFFERENT) };
        // A loaded state may begin in the middle of a stage.
        let jumped = !std::mem::replace(&mut self.steady, true);
        let margins = self.size.step(wide, dark, jumped).then(|| round.asked.centred(WIDTH, HEIGHT));
        (self.sprites.left, self.sprites.right) = margins.map_or((0, 0), |m| (m.left, m.right));
        if jumped {
            self.sprites.forget();
        }
        // The far layer's lines behind the bar, from the table that is about to be sent to the chip.
        let under = m.ram.u32(LINES_AT) as i32 & 0xffff;
        for (line, behind) in (0..).zip(&mut self.behind) {
            let at = under - (BAR_LINES - line) * 4;
            *behind = if at < LINES || at > 0x1000 { 0 } else { signed(m.ram.u16(under + 2) - m.ram.u16(at + 2), 512) };
        }
        margins
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        if !self.matches(m, COVERED) {
            return false;
        }
        for i in 0..2 {
            let map = &self.maps[i];
            let loose = i == 1 && self.loose;
            let across = -scroll(m, i, BAR_LINES);
            let down = i32::from(m.vdp.vsram[i]);
            self.place[i] = if loose {
                (across & 511, down & 255)
            } else {
                (map.x + signed(across - map.x, 512), map.y - BAR_LINES + signed(down - map.y + BAR_LINES, 256))
            };
            round.layers[i] = Layer { x: self.place[i].0, y: self.place[i].1, scroll_x: -across & 0x3ff, scroll_y: down & 0x3ff };
        }
        let colours = m.rom.u16(self.colours + 2);
        self.repaint = m.ram.u8(STAGE) == BRIDGE_STAGE && self.place[0].0 >= BRIDGE_END * 8 && i32::from(m.vdp.cram[0x21]) != colours;
        if self.repaint {
            self.paint(m, round);
        } else {
            self.painted.clear();
        }
        let corners = Corners { split: BAR_SPLIT, ..Corners::default() };
        let panel = Panel { lines: BAR_LINES, bottom: false, to: To::Corners(corners) };
        round.panel = round.asked.displays_at_edges.then_some(panel);
        self.true_sprites(m, round);
        self.place_line(m, round, 0);
        true
    }

    fn before_line(&mut self, m: &Machine, round: &mut Round, y: i32) {
        if y <= BAR_LINES {
            self.place_line(m, round, y);
        }
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        for (x, cell) in (x..).zip(row) {
            let entry = self.tile(m, layer, x, y);
            // Keep the previous frame's bridge colours out of the plane comparison after a load.
            *cell = if self.repaint && layer == 0 && x < BRIDGE_END && entry & 0x6000 == 0x4000 {
                0x10000 | entry | 0x6000
            } else {
                entry
            };
        }
    }

    /// Black where either layer has ended: the far one can end a little sooner.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let [front, back] = &self.maps;
        let [(ax, ay), (bx, by)] = self.place;
        for (x, cell) in (x..).zip(row) {
            let beyond = |across: i32, size: i32| across < 0 || across + 8 > size * 8;
            if x < 0
                || y < 0
                || x >= front.width
                || y >= front.height
                || (!self.loose && !back.round() && (beyond(bx - ax + x * 8, back.width) || beyond(by - ay + y * 8, back.height)))
            {
                *cell = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        let rom = mem.rom();
        let Some(places) = sprites::places(rom) else { return };
        self.sprites.watch(places, watches);
        self.colours = places.colours;
        let apart = |a: i32, b: i32| [1, 5, 9].iter().map(|bit| (((a >> bit) & 7) - ((b >> bit) & 7)).pow(2)).sum::<i32>();
        self.nearest = std::array::from_fn(|i| {
            let colour = rom.u16(places.colours + i as i32 * 2);
            let pillar = |j: &usize| apart(colour, rom.u16(places.pillars + *j as i32 * 2));
            (1..16).min_by_key(pillar).filter(|_| i != 0).unwrap_or(0) as u8
        });
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.sprites.reached(cpu, board);
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.steady = false;
        }
    }
}
