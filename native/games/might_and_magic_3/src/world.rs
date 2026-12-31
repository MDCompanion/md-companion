// SPDX-License-Identifier: GPL-3.0-only
//! The console's picture, and the part of it that holds the world: the view ahead in its stone frame while the party walks, as
//! the second screen has the buttons and the party. The column of buttons
//! comes back while the game's cursor is on a button or a creature is near, and the row of faces while it is on a face.

use mdengine::game::{Game, Watches};
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::renderer::{Image, Renderer};
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use widescreen::{Asked, Picture, Spot};

/// The view ahead in its stone frame, whose creatures and gems tell the player things: without the column of buttons
/// and the row of faces. The view by itself would be 16, 16, 216, 128.
const VIEW: [usize; 4] = [8, 8, 232, 144];
/// The view and the buttons with the frame around them, down to where the row of faces begins.
const FRAMED: [usize; 4] = [0, 0, 320, 152];
/// Two places that look the same whenever nothing covers the part or reaches beyond it, as x, y, width, height, with
/// the hash of their colours: the game's name above the buttons, and the frame between the view and the faces. A
/// message, a shop, a sheet or the game's own map changes at least one of them.
const CLEAR: [([usize; 4], u64); 2] =
    [([244, 24, 56, 48], 0xd510_e074_a79a_7ca1), ([16, 145, 84, 5], 0x9545_f4b2_cbba_f53b)];

/// The word of work RAM with the group of buttons the game's cursor is in, and the group that is the row of faces.
const CURSOR_GROUP: usize = 0xffd8;
const FACES: u16 = 2;
/// 1 while a creature the party has seen is near, when the game may show a fight's buttons.
const NEAR: usize = 0xb834;

#[derive(Default)]
pub struct World {
    console: Renderer,
    /// The game's cursor is on the row of faces, so that row has to show.
    on_faces: bool,
    /// The cursor is on a button of the game, or a creature is near: the buttons have to show.
    on_buttons: bool,
}

/// FNV-1a over the red, green and blue of a rectangle.
fn hash(image: &Image, [x, y, width, height]: [usize; 4]) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325u64;
    for row in y..y + height {
        let palette = &image.palettes[image.rows[row] as usize];
        for &dot in &image.dots[row * image.width + x..][..width] {
            for byte in &palette[dot as usize].to_le_bytes()[..3] {
                hash = (hash ^ *byte as u64).wrapping_mul(0x0100_0000_01b3);
            }
        }
    }
    hash
}

impl Game for World {
    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        self.console.power_on(mem, watches);
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.console.reached(cpu, board);
    }

    fn before_frame(&mut self, vdp: &mut Vdp, mem: &Mem) {
        self.console.before_frame(vdp, mem);
        let group = u16::from_be_bytes([mem.ram[CURSOR_GROUP], mem.ram[CURSOR_GROUP + 1]]);
        self.on_faces = group == FACES;
        self.on_buttons = group != 0 || mem.ram[NEAR] != 0;
    }

    fn render_line(&mut self, vdp: &mut Vdp, mem: &Mem, y: i32) {
        self.console.render_line(vdp, mem, y);
    }

    fn image(&self) -> Image<'_> {
        self.console.image()
    }

    fn keep(&mut self, s: &mut Stream) {
        self.console.keep(s);
    }
}

impl Picture for World {
    fn ask(&mut self, asked: Asked) {
        self.console.ask(asked);
    }

    fn spot(&self, x: i32, y: i32) -> Spot {
        self.console.spot(x, y)
    }

    fn part(&self) -> Option<[usize; 4]> {
        let image = self.console.image();
        let whole = image.width == 320 && image.height == 224 && image.second.is_empty();
        (whole && !self.on_faces && CLEAR.iter().all(|&(place, colours)| hash(&image, place) == colours)).then_some(if self.on_buttons { FRAMED } else { VIEW })
    }
}
