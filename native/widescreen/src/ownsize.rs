// SPDX-License-Identifier: GPL-3.0-only
//! Parts of a game's picture, made of sprites, that the program draws over it at a size of their own.

use crate::round::Sprite;
use mdengine::renderer::{palette, sprite_row, PAD};
use mdengine::vdp::Vdp;

/// What `Place::OwnSize` left out of the picture last drawn. Positions are left, top, width and height, counted from the
/// top-left corner of the console's own picture.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct OwnSizes {
    pub pieces: Vec<OwnPiece>,
    /// Words of the game's that are still in the picture. No piece may cover them.
    pub words: Option<[i32; 4]>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct OwnPiece {
    /// Where the game has it.
    pub at: [i32; 4],
    /// The colours row by row, as in a `Palette`; 0 where nothing is.
    pub dots: Vec<u32>,
    /// It goes to the middle of the bottom edge, not to the top left corner.
    pub bottom: bool,
}

impl OwnPiece {
    /// These sprites in the colours the VDP has now, the first in front. None without sprites.
    pub fn new(vdp: &Vdp, sprites: &[Sprite], bottom: bool) -> Option<OwnPiece> {
        let at @ [left, top, width, height] = Sprite::around(sprites)?;
        let colours = palette(vdp);
        let mut line = vec![0; width as usize + 2 * PAD];
        let mut dots = Vec::with_capacity((width * height) as usize);
        for y in top..top + height {
            line.fill(0);
            for s in sprites.iter().filter(|s| (s.y..s.y + s.height()).contains(&y)) {
                sprite_row(&mut line, &vdp.vram, s.x - left, 0, width, y - s.y, s.size, s.attr, s.width() / 8, 0);
            }
            let shown = &line[PAD..PAD + width as usize];
            dots.extend(shown.iter().map(|&dot| if dot & 0x0f == 0 { 0 } else { colours[usize::from(dot & 0x3f)] }));
        }
        Some(OwnPiece { at, dots, bottom })
    }
}

impl Sprite {
    /// The smallest box that holds all of these: left, top, width and height.
    pub fn around(all: &[Sprite]) -> Option<[i32; 4]> {
        let left = all.iter().map(|s| s.x).min()?;
        let top = all.iter().map(|s| s.y).min()?;
        let right = all.iter().map(|s| s.x + s.width()).max()?;
        let bottom = all.iter().map(|s| s.y + s.height()).max()?;
        Some([left, top, right - left, bottom - top])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_piece_holds_its_sprites_and_nothing_else() {
        let mut vdp = Box::new(Vdp::new(false));
        // Tile 1 is colour 1 all over, tile 2 colour 2 in its left column only.
        vdp.vram[32..64].fill(0x11);
        (64..96).step_by(4).for_each(|at| vdp.vram[at] = 0x20);
        (vdp.cram[1], vdp.cram[2]) = (0x00e, 0xe00);
        let colours = palette(&vdp);
        let sprite = |x, y, attr| Sprite { x, y, size: 0, attr, bank: false };
        // The first lies over the left half of the second; the third stands apart, mirrored.
        let piece = OwnPiece::new(&vdp, &[sprite(10, 20, 2), sprite(14, 20, 1), sprite(30, 28, 0x802)], true).unwrap();
        assert_eq!((piece.at, piece.dots.len(), piece.bottom), ([10, 20, 28, 16], 28 * 16, true));
        let row = |y: usize| &piece.dots[y * 28..][..28];
        assert_eq!(row(0)[..13], [&[colours[2], 0, 0, 0][..], &[colours[1]; 8], &[0]].concat());
        assert!(row(8)[..27].iter().all(|&dot| dot == 0) && row(8)[27] == colours[2]);
        assert_eq!(OwnPiece::new(&vdp, &[], false), None);
    }
}
