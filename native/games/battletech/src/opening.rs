// SPDX-License-Identifier: GPL-3.0-only
//! The opening's scenes with the tanks are 160 lines high: the console's first and last 32 lines are empty there. The
//! picture says so (`Picture::part`), and with View on Fill the app shows the scene alone, much larger.
//!
//! What tells such a scene are the colour numbers the chip put out, not the colours: a fade changes the colours only.
//! Any tile, letter or sprite in the empty lines brings another number there, and that same frame is shown whole.

use crate::wideview::Field;
use mdengine::game::{Game, Watches};
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::renderer::Image;
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use widescreen::{Asked, Picture, Seen, Spot, Wide};

const WIDTH: usize = 320;
const HEIGHT: usize = 224;
/// The scene's first line, and the one after its last.
const FIRST: usize = 32;
const END: usize = 192;

fn row<'a>(image: &'a Image, y: usize) -> &'a [u8] {
    &image.dots[y * WIDTH..][..WIDTH]
}

/// The whole row is one colour number.
fn plain(image: &Image, y: usize) -> bool {
    let row = row(image, y);
    row.iter().all(|&dot| dot == row[0])
}

fn black(image: &Image, y: usize) -> bool {
    let palette = &image.palettes[image.rows[y] as usize];
    row(image, y).iter().all(|&dot| palette[dot as usize] & 0xff_ffff == 0)
}

/// Most of scene line `y` is something else than the empty line `empty`.
fn filled(image: &Image, y: usize, empty: usize) -> bool {
    let nothing = row(image, empty)[0];
    row(image, y).iter().filter(|&&dot| dot != nothing).count() > WIDTH / 2
}

/// Whether the scene is shown without its empty lines.
#[derive(Default)]
struct Bars {
    left_out: bool,
    /// Something came into the empty lines. All lines stay until the picture has been black, so that the size does not
    /// go back and forth within a scene.
    used: bool,
}

impl Bars {
    /// Called with every picture drawn.
    fn look(&mut self, image: &Image) {
        let own = (image.width, image.height) == (WIDTH, HEIGHT) && image.second.is_empty();
        if !own || (0..HEIGHT).all(|y| black(image, y)) {
            *self = Bars::default();
            return;
        }
        let mut outside = (0..FIRST).chain(END..HEIGHT);
        if !outside.clone().all(|y| plain(image, y)) {
            self.used |= self.left_out;
            self.left_out = false;
        } else if self.left_out {
            // Until the scenery is gone. A flash may light the empty lines, and dark ground may lie at the edge.
            self.left_out = !(plain(image, FIRST) && plain(image, END - 1));
        } else {
            let scene = filled(image, FIRST, 0) && filled(image, END - 1, HEIGHT - 1);
            self.left_out = !self.used && scene && outside.all(|y| black(image, y));
        }
    }
}

/// The game's picture: `wideview` in a mission, the console's own elsewhere.
#[derive(Default)]
pub struct Shown {
    wide: Wide<Field>,
    bars: Bars,
}

impl Game for Shown {
    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        self.wide.power_on(mem, watches);
        self.bars = Bars::default();
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.wide.reached(cpu, board);
    }

    fn before_frame(&mut self, vdp: &mut Vdp, mem: &Mem) {
        self.wide.before_frame(vdp, mem);
    }

    fn render_line(&mut self, vdp: &mut Vdp, mem: &Mem, y: i32) {
        self.wide.render_line(vdp, mem, y);
        if y == vdp.picture_lines - 1 {
            self.bars.look(&self.wide.image());
        }
    }

    fn image(&self) -> Image<'_> {
        self.wide.image()
    }

    fn keep(&mut self, s: &mut Stream) {
        self.wide.keep(s);
        if s.reading() {
            self.bars = Bars::default();
        }
    }
}

impl Picture for Shown {
    fn ask(&mut self, asked: Asked) {
        self.wide.ask(asked);
    }

    fn spot(&self, x: i32, y: i32) -> Spot {
        self.wide.spot(x, y)
    }

    fn hide_unseen(&mut self, seen: Option<Seen>) {
        self.wide.hide_unseen(seen);
    }

    fn part(&self) -> Option<[usize; 4]> {
        self.bars.left_out.then_some([0, FIRST, WIDTH, END - FIRST])
    }

    fn rest_is_empty(&self) -> bool {
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mdengine::renderer::Palette;

    const BLACK: u32 = 0xff00_0000;

    /// Whether the empty lines are left out after this picture, whose colour 1 is `ground`; the others are black.
    fn after(bars: &mut Bars, dots: &[u8], ground: u32) -> bool {
        let mut palette: Palette = [BLACK; 256];
        palette[1] = ground;
        let (rows, palettes) = ([0u8; HEIGHT], [palette]);
        bars.look(&Image { width: WIDTH, height: HEIGHT, dots, second: &[], rows: &rows, palettes: &palettes, changed: true });
        bars.left_out
    }

    /// Scenery between the empty lines, with some black in it.
    fn scene() -> Vec<u8> {
        (0..WIDTH * HEIGHT).map(|i| u8::from((FIRST..END).contains(&(i / WIDTH)) && i % 5 != 0)).collect()
    }

    const LIT: u32 = BLACK | 0x0022_4466;
    const DIM: u32 = BLACK | 0x0000_0022;

    #[test]
    fn a_scene_has_one_size_from_fade_to_fade() {
        let (mut bars, scene) = (Bars::default(), scene());
        assert!(!after(&mut bars, &scene, BLACK), "all black");
        assert!(after(&mut bars, &scene, DIM), "from the first light on");
        assert!(after(&mut bars, &scene, LIT));
        // A caption in the empty lines, still black itself: whole at once, and until the next black picture.
        let mut caption = scene.clone();
        caption[200 * WIDTH + 100] = 2;
        assert!(!after(&mut bars, &caption, LIT));
        assert!(!after(&mut bars, &scene, LIT), "not back and forth");
        assert!(!after(&mut bars, &scene, BLACK));
        assert!(after(&mut bars, &scene, DIM));
        // Straight to a page with a logo: no scene any more.
        assert!(!after(&mut bars, &logo(), LIT));
        assert!(after(&mut bars, &scene, LIT));
    }

    /// A few letters or a logo in the middle of an empty page.
    fn logo() -> Vec<u8> {
        (0..WIDTH * HEIGHT).map(|i| u8::from((96..128).contains(&(i / WIDTH)) && (100..200).contains(&(i % WIDTH)))).collect()
    }

    #[test]
    fn logos_pages_and_full_pictures_keep_every_line() {
        let mut bars = Bars::default();
        assert!(!after(&mut bars, &logo(), LIT));
        // The publishers' page: a coloured ground up to every edge.
        let full: Vec<u8> = (0..WIDTH * HEIGHT).map(|i| u8::from(i % 7 != 0)).collect();
        assert!(!after(&mut bars, &full, LIT));
        // Lit lines above and below are not empty.
        let mut bright: Vec<u8> = scene().iter().map(|&dot| 1 - dot).collect();
        bright[FIRST * WIDTH..END * WIDTH].fill(2);
        assert!(!after(&mut bars, &bright, LIT));
    }
}
