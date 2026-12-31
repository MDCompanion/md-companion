// SPDX-License-Identifier: GPL-3.0-only
//! The air and health meters of the two Mega-CD games at the edge of a wider picture.
//!
//! The pictures there are drawn by the ordinary renderer. It cannot move a sprite, and `widescreen::Wide` moves one only
//! over a map it draws itself, so the lines of the meters are composed once more here.

use mdengine::renderer::{sprite_row, sprite_table, word, Renderer, PAD};
use mdengine::vdp::{LineSprite, Vdp};
use widescreen::Asked;

/// A sprite of the VDP's list: X as the table has it (128 is the picture's left edge), the picture's line of its top,
/// size and attribute.
type Listed = [i32; 4];

/// Marks a meter's pixels in the sprite line buffer, as `widescreen` does for a moved display.
const MOVED: u8 = 0x40;

/// A disc's own figures for its meters.
pub struct Meters {
    /// The attribute of a piece without its palette: priority, flips and tile.
    pub mark: i32,
    /// The two columns, in pixels of the console's picture.
    pub columns: [i32; 2],
    /// Whether they move to the right edge; otherwise to the left.
    pub right: bool,
}

/// The meters' pieces of the picture being drawn, and how far they are moved.
#[derive(Default)]
pub struct Hud {
    pieces: Vec<Listed>,
    by: [i32; 2],
}

/// The VDP's list of a picture 320 wide, the first in front.
fn list(vdp: &Vdp) -> impl Iterator<Item = Listed> + '_ {
    let table = sprite_table(vdp, true);
    let mut next = Some(0);
    std::iter::from_fn(move || {
        let index = next?;
        let head = vdp.sprite_head(index);
        let link = (head & 0x7f) as i32;
        next = (link != 0 && link < 80).then_some(link);
        let at = table + index * 8;
        let y = (head >> 16 & 0x1ff) as i32 - 128;
        Some([word(vdp, at + 6) & 511, y, (head >> 8 & 0xff) as i32, word(vdp, at + 4)])
    })
    .take(80)
}

impl Meters {
    /// 16 by 8, in front of the planes, in one of the eight places of the meters.
    fn in_place(&self, [x, y, size, attr]: Listed) -> bool {
        size == 4 && attr & 0x8000 != 0 && self.columns.contains(&(x - 128)) && matches!(y, 20 | 28 | 36 | 44)
    }

    /// The meters' pieces, which the games put first in their list: one in each of the eight places. With any other number none
    /// is moved.
    fn pieces(&self, list: impl Iterator<Item = Listed>) -> Vec<Listed> {
        let mut list = list.peekable();
        let mut found = Vec::new();
        // In any palette.
        while let Some(piece) = list.next_if(|&s| self.in_place(s) && s[3] & 0x9fff == self.mark) {
            found.push(piece);
        }
        let twice = |(i, a): (usize, &Listed)| found[..i].iter().any(|b| a[..2] == b[..2]);
        if found.len() != 8 || found.iter().enumerate().any(twice) || list.any(|s| self.in_place(s)) {
            found.clear();
        }
        found
    }

    /// How far the meters move, as one block, to their corner of what is shown of the wider picture.
    fn to_edge(&self, asked: Asked, left: i32, right: i32, height: i32) -> [i32; 2] {
        let margin = if self.right { right } else { left };
        if !asked.displays_at_edges || margin <= 0 {
            return [0, 0];
        }
        let cut = |all: i32, seen: i32| if seen < all { (all - seen + 1) >> 1 } else { 0 };
        let out = margin - cut(320 + left + right, asked.seen_width);
        [if self.right { out } else { -out }, cut(height, asked.seen_height)]
    }
}

impl Hud {
    /// At a picture's first line, with the margins of its frame. True if the meters now go elsewhere: rows the game has
    /// not changed still show them where they were.
    pub fn place(&mut self, meters: &Meters, vdp: &Vdp, asked: Asked, left: i32, right: i32) -> bool {
        let by = meters.to_edge(asked, left, right, vdp.picture_lines);
        let elsewhere = by != self.by;
        self.by = by;
        self.pieces = if by == [0, 0] { Vec::new() } else { meters.pieces(list(vdp)) };
        elsewhere
    }

    /// After line `y` is drawn: draws it once more if a meter leaves it or comes to it, the console's row and then its
    /// sprites anew. `from` and `to` are the columns of the frame that are drawn.
    pub fn draw(&self, r: &mut Renderer, vdp: &Vdp, sprite_limit: bool, y: i32, from: i32, to: i32) {
        let [dx, dy] = self.by;
        let on = |top: i32| (top..top + 8).contains(&y);
        let interlaced = vdp.reg[12] & 6 == 6;
        if vdp.reg[1] & 0x40 == 0 || interlaced || !self.pieces.iter().any(|m| on(m[1]) || on(m[1] + dy)) {
            return;
        }
        // The sprites of the line as the console picks them, or all of them without its limit.
        let sprites: Vec<LineSprite> = if sprite_limit {
            vdp.line_sprites().to_vec()
        } else {
            let mut seen = false;
            list(vdp)
                .filter(|&[_, top, size, _]| (top..top + (size & 3) * 8 + 8).contains(&y))
                // One at X = 0 hides the rest of the list on this line.
                .take_while(|&[x, ..]| {
                    let masked = x == 0 && seen;
                    seen |= x != 0;
                    !masked
                })
                .map(|[x, top, size, attr]| LineSprite { x, row: y - top, size, attr, cells: (size >> 2 & 3) + 1 })
                .collect()
        };
        let (left, width) = (r.left, r.out_width);
        let base = y * width;
        r.console_row(vdp, y, y, from, to, true, true);
        r.sprites.fill(0);
        // The meters come first in the list, so they stay in front.
        for &[x, top, size, attr] in &self.pieces {
            let row = y - top - dy;
            if (0..8).contains(&row) {
                sprite_row(&mut r.sprites, &vdp.vram, x - 128 + left + dx, from, to, row, size, attr, 2, MOVED);
            }
        }
        for s in sprites {
            let meter = s.size == 4 && self.pieces.iter().any(|&[x, top, _, attr]| [x, top, attr] == [s.x, y - s.row, s.attr]);
            if !meter {
                sprite_row(&mut r.sprites, &vdp.vram, s.x - 128 + left, from, to, s.row, s.size, s.attr, s.cells, 0);
            }
        }
        r.compose(vdp, base, from, to);
        // The left column blank, as before, but not over a meter.
        if vdp.reg[0] & 0x20 != 0 {
            for i in left..left + 8 {
                let s = r.sprites[i as usize + PAD];
                let dot = if s & MOVED != 0 && s & 0x0f != 0 { s & 0x3f } else { vdp.reg[7] & 0x3f };
                r.dots[(base + i) as usize] = dot;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const LEFT: Meters = Meters { mark: 0x8400, columns: [10, 29], right: false };
    const RIGHT: Meters = Meters { mark: 0x843c, columns: [250, 269], right: true };

    #[test]
    fn the_meters_move_together_or_not_at_all() {
        for meters in [LEFT, RIGHT] {
            let [near, far] = meters.columns;
            let attr = meters.mark;
            // Both columns in a mixed order, two palettes, and Ecco after them.
            let piece = |x: i32, y: i32| [x + 128, y, 4, attr];
            let ecco = [128 + 150, 100, 15, 0x0480];
            let mut all = vec![piece(far, 36), piece(near, 36), piece(near, 28), [far + 128, 44, 4, attr | 0x2000], piece(near, 44)];
            all.extend([piece(far, 28), piece(far, 20), piece(near, 20), ecco]);
            let moved = |all: &[Listed]| meters.pieces(all.iter().copied()).len();
            assert_eq!(meters.pieces(all.iter().copied()), all[..8]);
            // One missing, one place taken twice, another sprite ahead of a piece, a piece with another tile: none moves.
            assert_eq!(moved(&all[1..]), 0);
            let mut other = all.clone();
            other[0] = other[1];
            assert_eq!(moved(&other), 0);
            other = all.clone();
            other.swap(2, 8);
            assert_eq!(moved(&other), 0);
            all[2][3] = attr + 8;
            assert_eq!(moved(&all), 0);
        }
    }

    #[test]
    fn the_meters_go_to_their_corner_of_what_is_shown() {
        let asked = Asked::default();
        // A zoom that cuts off 20 columns and 4 rows on each side of the widest picture.
        let zoom = Asked { seen_width: 360, seen_height: 216, ..asked };
        let middle = Asked { displays_at_edges: false, ..asked };
        for (meters, side) in [(LEFT, -1), (RIGHT, 1)] {
            let by = |asked, left, right| meters.to_edge(asked, left, right, 224);
            assert_eq!(by(asked, 0, 0), [0, 0]);
            assert_eq!(by(asked, 24, 24), [24 * side, 0]);
            assert_eq!(by(asked, 40, 40), [40 * side, 0]);
            assert_eq!(by(zoom, 40, 40), [20 * side, 4]);
            assert_eq!(by(middle, 40, 40), [0, 0]);
        }
        // Uneven margins: each goes by its own side's.
        assert_eq!(LEFT.to_edge(asked, 24, 40, 224), [-24, 0]);
        assert_eq!(RIGHT.to_edge(asked, 24, 40, 224), [40, 0]);
    }
}
