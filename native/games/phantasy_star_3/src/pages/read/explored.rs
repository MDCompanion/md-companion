// SPDX-License-Identifier: GPL-3.0-only
//! What the console has shown of each map, in cells of 8 pixels, and where it can be walked; kept from one play to the next.
//!
//! The game keeps two rings of collision bytes for the cells round the camera, plane A's from $FF0000 and plane B's from
//! $FF1000, 64 x 64 cells each. Its walking routine ($6882 to $6A92) joins the two bytes of a cell; $80, $20 and $10 are
//! ground that stops the party, as the forest is; $02 is another walker, and $40, the grass, stops nobody. A cell that
//! neither ring tells is open when its pair of blocks is one the leader stood on.

use crate::ram::*;
use crate::wideview::LAYOUT;
use mdpages::explored::{cells_shown, Explored, Rect};
use shared::serde_json::{json, Value};
use shared::starpages::{Area, Here};
use shared::Bytes;
use std::collections::{BTreeMap, BTreeSet};

const RINGS: [i32; 2] = [0x0000, 0x1000];
const STOPS: i32 = 0xb0;
/// The place of an object is its pixel on the map plus this.
pub const CORNER: i32 = 128;

/// The number, and the size in cells.
type Map = (i32, usize, usize);

#[derive(Default)]
pub struct Ground {
    seen: Explored,
    open: Explored,
    walls: Explored,
    /// By map, the pairs of blocks the leader stood on, plane A's in the high byte.
    stood: BTreeMap<i32, BTreeSet<i32>>,
    /// The map at the last look.
    last: Option<Map>,
    area: Option<Area>,
    /// What the area was made from.
    made: Option<(Map, Option<Here>)>,
    /// The record has something new, to be kept.
    pub changed: bool,
}

fn stops(ram: &[u8], x: i32, y: i32) -> bool {
    let at = (y & 63) << 6 | x & 63;
    RINGS.iter().fold(0, |all, ring| all | ram.u8(ring + at)) & STOPS != 0
}

/// The leader's place in pixels of the map.
pub fn leader(ram: &[u8]) -> [i32; 2] {
    [X, Y].map(|at| ram.u16(LEADER + at) - CORNER)
}

impl Ground {
    /// Forget the old party's location, keeping the record of explored ground.
    pub fn reset(&mut self) {
        self.last = None;
        self.area = None;
        self.made = None;
    }

    pub fn area(&self) -> Area {
        self.area.clone().unwrap_or_else(|| Area::off(-1, 8))
    }

    /// Only what was so at the look before too is marked: a map may be half way through a change. Through a battle, a menu
    /// or a scene the last map stays.
    pub fn look(&mut self, ram: &[u8]) {
        if !(LAYOUT.on_map)(ram) || !no_window(ram) {
            self.last = None;
            return;
        }
        let map = (LAYOUT.map)(ram);
        let [columns, rows] = (LAYOUT.size)(ram);
        if columns <= 0 || rows <= 0 || (columns * rows) as usize > LAYOUT.layout_bytes {
            (self.last, self.area, self.made) = (None, None, None);
            return;
        }
        let of: Map = (map, columns as usize * 4, rows as usize * 4);
        let steady = self.last.replace(of) == Some(of);
        let camera = (LAYOUT.cameras)(ram)[0];
        let [x, y] = leader(ram);
        let on_map = (0..columns * 32).contains(&x) && (0..rows * 32).contains(&y);
        let in_picture = (camera[0]..camera[0] + 320).contains(&x) && (camera[1]..camera[1] + 224).contains(&y);
        let mut new = false;
        if steady && on_map && in_picture && free(ram) {
            let shown = cells_shown(camera, [320, 224]);
            let shown = Rect { x0: shown.x0.max(0), y0: shown.y0.max(0), x1: shown.x1.min(columns * 4 - 1), y1: shown.y1.min(rows * 4 - 1) };
            new |= self.seen.mark(map, of.1, of.2, shown);
            new |= self.walls_of(ram, of, shown);
            new |= self.stood.entry(map).or_default().insert(pair(ram, (y >> 5) * columns + (x >> 5)));
        }
        self.changed |= new;
        let facing = match ram.u8(LEADER + FACING) {
            1 => 8,
            2 => 0,
            3 => 12,
            _ => 4,
        };
        let party = on_map.then_some(Here { x: x >> 3, y: y >> 3, facing });
        if new || self.made != Some((of, party)) {
            let same = !new && self.made.is_some_and(|(made, _)| made == of);
            match self.area.as_mut().filter(|_| same) {
                Some(area) => area.party = party,
                None => self.area = Some(self.build(ram, of, party)),
            }
            self.made = Some((of, party));
        }
    }

    /// Notes for each cell of a part whether it stops the party, in runs along each row.
    fn walls_of(&mut self, ram: &[u8], (map, width, height): Map, part: Rect) -> bool {
        let mut new = false;
        for y in part.y0..=part.y1 {
            let mut x0 = part.x0;
            for x in part.x0..=part.x1 {
                let wall = stops(ram, x, y);
                if x < part.x1 && stops(ram, x + 1, y) == wall {
                    continue;
                }
                let run = Rect { x0, y0: y, x1: x, y1: y };
                new |= if wall { &mut self.walls } else { &mut self.open }.mark(map, width, height, run);
                x0 = x + 1;
            }
        }
        new
    }

    fn build(&self, ram: &[u8], (map, width, height): Map, party: Option<Here>) -> Area {
        let of = |all: &'_ Explored| all.map(map).filter(|c| c.width == width).map(|c| c.seen.clone()).unwrap_or_default();
        let [seen, open, walls] = [&self.seen, &self.open, &self.walls].map(of);
        let is = |all: &[bool], i: usize| all.get(i) == Some(&true);
        let columns = width / 4;
        let stood = self.stood.get(&map);
        let ground: Vec<bool> =
            (0..columns * height / 4).map(|block| stood.is_some_and(|s| s.contains(&pair(ram, block as i32)))).collect();
        let digit = |i: usize| {
            if !is(&seen, i) {
                '0'
            } else if is(&walls, i) {
                '2'
            } else if is(&open, i) || ground[i / width / 4 * columns + i % width / 4] {
                '1'
            } else {
                '4'
            }
        };
        let cells = (0..width * height).map(digit).collect();
        Area { on: true, width: width as i32, height: height as i32, cells, party, field: in_world(map), ..Area::off(map, 8) }
    }

    pub fn write(&self) -> String {
        let stood: shared::serde_json::Map<String, Value> = self.stood.iter().map(|(map, pairs)| (map.to_string(), json!(pairs))).collect();
        json!({ "explored": self.seen.write(), "ground": stood, "open": self.open.write(), "walls": self.walls.write() }).to_string()
    }

    /// Takes back what `write` gave, or an earlier version; what cannot be read is left out.
    pub fn read(&mut self, text: &str) {
        let all: Value = shared::serde_json::from_str(text).unwrap_or_default();
        let explored = |name: &str| Explored::read(all[name].as_str().unwrap_or(""));
        (self.seen, self.open, self.walls) = (explored("explored"), explored("open"), explored("walls"));
        let pairs = |pairs: &Value| pairs.as_array().into_iter().flatten().filter_map(|n| i32::try_from(n.as_i64()?).ok()).collect();
        let stood = all["ground"].as_object().into_iter().flatten();
        self.stood = stood.filter_map(|(map, all)| Some((map.parse().ok()?, pairs(all)))).collect();
    }
}

/// The two layouts' bytes of a block.
fn pair(ram: &[u8], block: i32) -> i32 {
    let [a, b] = LAYOUT.layouts.map(|at| ram.u8(at as i32 + block));
    a << 8 | b
}
