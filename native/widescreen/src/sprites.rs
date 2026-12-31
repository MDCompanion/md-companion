// SPDX-License-Identifier: GPL-3.0-only
//! The sprites of a picture bigger than the console's: the VDP's own list, as changed by the scene, and the scene's
//! extra ones.
//!
//! The console draws at most 20 sprites on a line and keeps nine bits of their X. A bigger picture shows all of them,
//! and uses the whole signed word the game wrote, so that a sprite far to the right stays there.

use crate::cells::mix;
use crate::round::{Place, Round, Sprite};
use crate::Machine;
use mdengine::renderer::{sprite_row, sprite_table, word, PAD};
use mdengine::vdp::Vdp;

/// Parts of a line: the console's own columns, and the columns around them.
pub const MIDDLE: u8 = 1;
pub const ROUND: u8 = 2;

/// Marks the pixels of a moved status display in the sprite line buffer. The VDP's own order does not use this bit.
pub const DISPLAY: u8 = 0x40;

/// A sprite whose X and Y are both below this, in the VDP's counting, lies far outside the picture: the game has put
/// it away.
const PUT_AWAY_BELOW: i32 = 64;

/// The width of the console's picture in the current mode.
fn width(vdp: &Vdp) -> i32 {
    if vdp.h40() { 320 } else { 256 }
}

struct Entry {
    s: Sprite,
    /// `MIDDLE` or `ROUND`, or both.
    parts: u8,
    kind: Kind,
}

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    /// From the VDP's list. `masks`: it is at horizontal position 0, where it hides the rest of the list on a line
    /// on which another sprite came before it.
    Vdp { masks: bool },
    /// The game covers the columns of `Round::hidden_left` with it.
    HidesColumns,
    /// Not drawn (`Round::left_out`), but one at position 0 after it still hides the rest.
    LeftOut,
    /// Placed by the scene.
    Placed,
    Moved,
    Extra,
}

#[derive(Default)]
pub struct Sprites {
    entries: Vec<Entry>,
    /// For each band of eight rows the entries that reach into it, in their order. The first `above` bands lie above
    /// the console's picture.
    bands: Vec<Vec<u16>>,
    above: i32,
    /// `Vdp::version` when the list was last checked, and the tables and registers the entries were made from.
    seen: Option<u32>,
    table: Vec<u8>,
    sat: Vec<u8>,
    place: (i32, bool),
    /// Some entries are moved status displays.
    pub moved: bool,
    /// A hash of the entries.
    pub sum: u64,
}

impl Sprites {
    /// Makes the next `look` rebuild the entries: the scene may have changed its own sprites.
    pub fn forget(&mut self) {
        self.seen = None;
        self.table.clear();
    }

    /// Rebuilds the entries, unless the VDP's list is the one they were made from. `map`: what the scene says about
    /// it applies.
    pub fn look(&mut self, m: &Machine, round: &Round, map: bool) {
        let vdp = m.vdp;
        let place = (sprite_table(vdp, vdp.h40()), vdp.h40());
        if self.seen == Some(vdp.version) && place == self.place {
            return;
        }
        self.seen = Some(vdp.version);
        let table = &vdp.vram[place.0 as usize..][..640.min(0x10000 - place.0 as usize)];
        if place == self.place && self.table == table && self.sat == vdp.sat {
            return;
        }
        self.place = place;
        self.table.clear();
        self.table.extend_from_slice(table);
        self.sat.clear();
        self.sat.extend_from_slice(&vdp.sat);
        self.entries.clear();
        if map {
            self.entries.extend(round.overlay.iter().map(|&s| Entry { s, parts: MIDDLE | ROUND, kind: Kind::Moved }));
        }
        self.walk(vdp, round, map);
        if map {
            let (left, right) = (-round.margins.left, width(vdp) + round.margins.right);
            let seen = round.extras.iter().filter(|s| s.x < right && s.x + s.width() > left);
            self.entries.extend(seen.map(|&s| Entry { s, parts: ROUND, kind: Kind::Extra }));
        }
        self.sort(round, vdp.picture_lines);
    }

    fn walk(&mut self, vdp: &Vdp, round: &Round, map: bool) {
        let (table, h40) = self.place;
        let most = if h40 { 80 } else { 64 };
        let mut index = 0;
        for _ in 0..most {
            let head = vdp.sprite_head(index);
            let at = table + index * 8;
            let (y, word_x) = ((head >> 16 & 0x1ff) as i32, word(vdp, at + 6));
            let own = Sprite {
                x: word_x as i16 as i32 - 128,
                y: y - 128,
                size: (head >> 8 & 0xff) as i32,
                attr: word(vdp, at + 4),
                bank: false,
            };
            let mut place = if map { round.sprites[index as usize] } else { Place::Game };
            if round.left_out.contains(&[word_x & 0x1ff, y, own.size, own.attr]) {
                if place == Place::Game {
                    self.entries.push(Entry { s: own, parts: MIDDLE | ROUND, kind: Kind::LeftOut });
                }
                place = Place::OwnSize;
            }
            // A sprite the game put away must not appear in the bigger picture.
            if !matches!(place, Place::Moved(_) | Place::OwnSize) && (word_x >= PUT_AWAY_BELOW || y >= PUT_AWAY_BELOW) {
                let hides = map && own.x >= 0 && own.x + own.width() <= round.hidden_left;
                let kind = Kind::Vdp { masks: word_x & 0x1ff == 0 };
                let parked = map && round.parked == Some(y);
                if place != Place::Game || parked || hides {
                    self.entries.push(Entry { s: own, parts: MIDDLE, kind });
                    if place == Place::Game && !parked {
                        self.entries.push(Entry { s: own, parts: ROUND, kind: Kind::HidesColumns });
                    }
                } else {
                    self.entries.push(Entry { s: own, parts: MIDDLE | ROUND, kind });
                }
            }
            match place {
                Place::Game | Place::OwnSize => {}
                Place::Round(s) => self.entries.push(Entry { s, parts: ROUND, kind: Kind::Placed }),
                Place::Moved(s) => {
                    let (dx, dy) = round.shift[index as usize];
                    let s = Sprite { x: s.x + dx, y: s.y + dy, ..s };
                    self.entries.push(Entry { s, parts: MIDDLE | ROUND, kind: Kind::Moved });
                }
            }
            index = (head & 0x7f) as i32;
            if index == 0 || index >= most {
                break;
            }
        }
    }

    fn sort(&mut self, round: &Round, lines: i32) {
        self.above = (round.margins.top + 7) >> 3;
        let bands = self.above + ((lines + round.margins.bottom + 7) >> 3);
        self.bands.resize_with(bands as usize, Vec::new);
        self.bands.iter_mut().for_each(Vec::clear);
        self.sum = 0;
        self.moved = self.entries.iter().any(|e| e.kind == Kind::Moved);
        for (n, Entry { s, parts, kind }) in self.entries.iter().enumerate() {
            let (first, last) = ((s.y >> 3) + self.above, ((s.y + s.height() - 1) >> 3) + self.above);
            for band in first.max(0)..=last.min(bands - 1) {
                self.bands[band as usize].push(n as u16);
            }
            let front = matches!(kind, Kind::Moved);
            self.sum = mix(self.sum, (s.x as u32 as u64) << 32 | s.y as u32 as u64);
            self.sum = mix(self.sum, (s.size as u64) << 32 | (s.attr as u64) << 8 | (*parts as u64) << 2 | (front as u64) << 1 | s.bank as u64);
        }
    }

    /// Draws the sprites of row `y` into the line buffer `line`. `spans` are the parts of the line: first column, end
    /// column, and `MIDDLE` or `ROUND`. `inside`: the row is one of the console's own.
    pub fn draw(&self, line: &mut [u8], vdp: &Vdp, round: &Round, y: i32, inside: bool, spans: &[(i32, i32, u8)]) {
        let band = (y >> 3) + self.above;
        let here = self.bands.get(band as usize).map_or(&[][..], |b| &b[..]);
        for &(from, to, part) in spans.iter().filter(|(from, to, _)| from < to) {
            line[from as usize + PAD..to as usize + PAD].fill(0);
            // On this line a sprite came that is not at position 0, and after it one that is.
            let (mut seen, mut masked) = (false, false);
            for &n in here {
                let Entry { s, parts, kind } = &self.entries[n as usize];
                let row = y - s.y;
                if parts & part == 0 || row < 0 || row >= s.height() || masked && *kind != Kind::Extra {
                    continue;
                }
                match kind {
                    Kind::Vdp { masks: true } if seen && inside => {
                        masked = true;
                        continue;
                    }
                    Kind::HidesColumns if inside => continue,
                    Kind::LeftOut => {
                        seen = true;
                        continue;
                    }
                    Kind::Vdp { masks: true } | Kind::Extra => {}
                    // A moved display is no longer in the console's own list.
                    Kind::Moved if part == MIDDLE => {}
                    _ => seen = true,
                }
                let x = s.x + round.margins.left;
                if x >= to || x + s.width() <= from {
                    continue;
                }
                let tiles = if s.bank { round.bank.tiles() } else { &vdp.vram };
                let mark = if *kind == Kind::Moved { DISPLAY } else { 0 };
                sprite_row(line, tiles, x, from, to, row, s.size, s.attr, (s.size >> 2 & 3) + 1, mark);
            }
        }
    }
}
