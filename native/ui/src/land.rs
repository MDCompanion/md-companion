// SPDX-License-Identifier: GPL-3.0-only
//! Tile maps larger than the screen, in tiles of 8 by 8 pixels. The fragment shader looks the tiles up, so a map of any
//! size is one shape and scrolls without being rebuilt.

use crate::shape::Colour;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Arc;

/// Pixels along a tile.
pub const TILE: usize = 8;
/// Tiles per row in the texture that holds them all.
#[cfg_attr(not(any(target_os = "android", target_os = "linux", target_os = "windows")), allow(dead_code))]
pub(crate) const ACROSS: usize = 128;

/// A unique number for each map, unseen mask and atlas, so that a change of any is noticed.
pub(crate) fn number() -> u32 {
    static NEXT: AtomicU32 = AtomicU32::new(1);
    NEXT.fetch_add(1, Ordering::Relaxed)
}

#[derive(Debug)]
pub struct Land {
    pub(crate) number: u32,
    pub(crate) columns: usize,
    pub(crate) rows: usize,
    /// The tile index of each cell, row by row.
    pub(crate) grid: Vec<u16>,
    /// 64 pixels for each tile.
    pub(crate) tiles: Vec<Colour>,
}

impl Land {
    /// A map `columns` tiles wide: `grid` has the tile index of each cell, row by row, and `tiles` 64 pixels for each
    /// tile. None when the sizes do not match or a tile index is out of range.
    pub fn new(columns: usize, grid: Vec<u16>, tiles: Vec<Colour>) -> Option<Land> {
        let rows = grid.len().checked_div(columns)?;
        let whole = rows > 0 && rows * columns == grid.len() && tiles.len() % 64 == 0;
        let known = grid.iter().all(|&n| usize::from(n) < tiles.len() / 64);
        (whole && known).then(|| Land { number: number(), columns, rows, grid, tiles })
    }

    /// Builds a map from any picture. Sides that are not whole tiles are padded with transparent pixels.
    pub fn from_picture(width: usize, height: usize, pixel: impl Fn(usize, usize) -> Colour) -> Option<Land> {
        let (columns, rows) = (width.div_ceil(TILE), height.div_ceil(TILE));
        let mut known: HashMap<[Colour; 64], u16> = HashMap::new();
        let mut tiles = Vec::new();
        let mut grid = Vec::with_capacity(columns * rows);
        for cell in 0..columns * rows {
            let (left, top) = (cell % columns * TILE, cell / columns * TILE);
            let tile: [Colour; 64] = std::array::from_fn(|i| {
                let (x, y) = (left + i % TILE, top + i / TILE);
                if x < width && y < height { pixel(x, y) } else { [0; 4] }
            });
            let next = u16::try_from(known.len()).ok()?;
            grid.push(*known.entry(tile).or_insert_with(|| {
                tiles.extend_from_slice(&tile);
                next
            }));
        }
        Land::new(columns, grid, tiles)
    }

    /// A copy with single pixels painted over it, each with its position and colour; later ones win. None when that needs more
    /// tiles than a map can have.
    pub fn painted(&self, dots: impl Iterator<Item = (i32, i32, Colour)>) -> Option<Land> {
        let (mut grid, mut tiles) = (self.grid.clone(), self.tiles.clone());
        let own = tiles.len() / 64;
        for (x, y, colour) in dots {
            let (Ok(x), Ok(y)) = (usize::try_from(x), usize::try_from(y)) else { continue };
            if x >= self.width() || y >= self.height() {
                continue;
            }
            let cell = &mut grid[y / TILE * self.columns + x / TILE];
            if usize::from(*cell) < own {
                // Other cells may use this tile too, so this one gets a copy.
                let from = usize::from(*cell) * 64;
                *cell = u16::try_from(tiles.len() / 64).ok()?;
                tiles.extend_from_within(from..from + 64);
            }
            tiles[usize::from(*cell) * 64 + y % TILE * TILE + x % TILE] = colour;
        }
        Land::new(self.columns, grid, tiles)
    }

    /// The cells of this map in another arrangement: `cell` gives the column and row in this map to show at each column and
    /// row of the new one. None when it returns one that does not exist.
    pub fn arranged(&self, columns: usize, rows: usize, cell: impl Fn(usize, usize) -> [usize; 2]) -> Option<Land> {
        let tile = |n: usize| {
            let [x, y] = cell(n % columns, n / columns);
            (x < self.columns).then(|| self.grid.get(y * self.columns + x).copied()).flatten()
        };
        Land::new(columns, (0..columns * rows).map(tile).collect::<Option<_>>()?, self.tiles.clone())
    }

    /// In pixels.
    pub fn width(&self) -> usize {
        self.columns * TILE
    }

    pub fn height(&self) -> usize {
        self.rows * TILE
    }

    pub fn pixel(&self, x: usize, y: usize) -> Colour {
        let tile = usize::from(self.grid[y / TILE * self.columns + x / TILE]);
        self.tiles[tile * 64 + y % TILE * TILE + x % TILE]
    }
}

/// The unexplored part of a map: a grid of cells of any size laid evenly over it.
#[derive(Debug)]
pub struct Unseen {
    pub(crate) number: u32,
    pub(crate) columns: usize,
    pub(crate) rows: usize,
    /// 255 for a cell not seen, else 0.
    pub(crate) cells: Vec<u8>,
}

impl Unseen {
    pub fn new(columns: usize, seen: impl Iterator<Item = bool>) -> Option<Unseen> {
        let cells: Vec<u8> = seen.map(|s| if s { 0 } else { 255 }).collect();
        let rows = cells.len().checked_div(columns)?;
        (rows > 0 && rows * columns == cells.len()).then(|| Unseen { number: number(), columns, rows, cells })
    }
}

/// How many maps stay on the GPU: the one shown and those shown before.
pub(crate) const SLOTS: usize = 3;

/// A map in the atlas, with its unexplored part.
#[derive(Default, Clone)]
pub(crate) struct Laid {
    pub land: Option<Arc<Land>>,
    pub unseen: Option<Arc<Unseen>>,
    /// Increases with every use, to find the least recently used.
    used: u32,
}

/// Finds or makes a slot for a map, and returns the `from` field of its shape.
pub(crate) fn lay(slots: &mut [Laid; SLOTS], land: &Arc<Land>, unseen: Option<&Arc<Unseen>>) -> [u16; 4] {
    let last = slots.iter().map(|s| s.used).max().unwrap_or(0);
    let same = slots.iter().position(|s| s.land.as_ref().is_some_and(|l| l.number == land.number));
    let at = same.unwrap_or_else(|| (0..SLOTS).min_by_key(|&i| slots[i].used).unwrap_or(0));
    let slot = &mut slots[at];
    slot.used = last + 1;
    if same.is_none() {
        slot.land = Some(land.clone());
    }
    if slot.unseen.as_ref().map(|u| u.number) != unseen.map(|u| u.number) {
        slot.unseen = unseen.cloned();
    }
    let number = unseen.map_or(0, |u| u.number);
    [at as u16, land.number as u16, number as u16, (number >> 16) as u16]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_painted_land_changes_only_where_it_is_painted() {
        let (plain, dot): (Colour, Colour) = ([1, 2, 3, 255], [9, 9, 9, 255]);
        let land = Land::from_picture(24, 16, |_, _| plain).unwrap();
        let painted = land.painted([(9, 3, dot), (10, 3, dot), (-1, 3, dot), (24, 3, dot)].into_iter()).unwrap();
        let changed: Vec<_> = (0..16).flat_map(|y| (0..24).map(move |x| (x, y))).filter(|&(x, y)| painted.pixel(x, y) != plain).collect();
        assert_eq!(changed, [(9, 3), (10, 3)]);
        assert_eq!(painted.tiles.len(), 2 * 64);
    }
}
