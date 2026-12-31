// SPDX-License-Identifier: GPL-3.0-only
//! What stands beside the console's picture. The game keeps its actors wherever they are, draws those whose middle is
//! less than 80 pixels past the picture, and writes each piece's place with nine bits, so that one far to the right comes
//! out on the left. Here every piece gets its whole place, and the actors left out are laid out as the game's own builder
//! ($2894) would. The game itself is not touched.

use mdengine::game::Watches;
use mdengine::genesis::Board;
use mdengine::m68k::M68k;
use shared::Bytes;
use widescreen::Sprite;

/// The game's list in work RAM, the chip's own format.
const LIST: i32 = 0x17c0;
pub const PIECES: usize = 80;

/// Where one country's cartridge has the code watched here and two rows of colours. Work RAM and the shapes are the same
/// in all.
pub struct Places {
    /// The list is begun; sent to the chip, between frames.
    pub(crate) begin: u32,
    sent: u32,
    /// In the two builders, with a piece's place across in d1, before it is cut to nine bits, and its entry in a1.
    piece: [u32; 2],
    /// The actor in a6 is about to be placed; the second kind keeps its place on the screen from then on.
    actor: [u32; 2],
    /// The first stage's bridge and the pillars behind it.
    pub colours: i32,
    pub pillars: i32,
}

static PLACES: [Places; 3] = [
    // US
    Places { begin: 0x45c8, sent: 0x5d22, piece: [0x286a, 0x28d0], actor: [0x1c82, 0x1cd8], colours: 0x069070, pillars: 0x069050 },
    // Europe
    Places { begin: 0x45ce, sent: 0x5d28, piece: [0x286a, 0x28d0], actor: [0x1c82, 0x1cd8], colours: 0x06900c, pillars: 0x068fec },
    // Japan
    Places { begin: 0x45ae, sent: 0x5d08, piece: [0x284a, 0x28b0], actor: [0x1c62, 0x1cb8], colours: 0x0688b2, pillars: 0x068892 },
];
const CAMERA_X: i32 = 0x01a8;
const CAMERA_Y: i32 = 0x01aa;
/// Shapes: a table of offsets, then for each a count and six bytes a piece: x, y, size, link, tile entry.
const SHAPES: i32 = 0x08f6e0;
const SHAPE_DATA: i32 = 0x093538;
/// The game draws an actor from more than -80 to less than 400.
const DRAWN_FROM: i32 = -80;
const DRAWN_TO: i32 = 400;
const MAX: usize = 120;

fn signed(word: i32) -> i32 {
    i32::from(word as i16)
}

/// The cartridge's places, told by the code there; none for one nobody has read.
pub fn places(rom: &[u8]) -> Option<&'static Places> {
    let at = |at: u32| rom.u32(at as i32);
    PLACES.iter().find(|p| {
        at(p.begin) == 0x323c0060
            && p.piece.iter().all(|&a| at(a) == 0x024101ff)
            && p.actor.iter().all(|&a| at(a) == 0x322e0020)
            && at(p.sent) == 0x203c00ff
    })
}

/// A list as it is made, and as the chip has it.
#[derive(Clone)]
pub struct List {
    /// The place across of each piece, from the picture's left edge.
    pub x: [Option<i32>; PIECES],
    /// Pieces the game leaves out.
    pub extra: Vec<Sprite>,
}

impl Default for List {
    fn default() -> List {
        List { x: [None; PIECES], extra: Vec::new() }
    }
}

#[derive(Default)]
pub struct Sprites {
    places: Option<&'static Places>,
    next: List,
    pub sent: List,
    /// Columns shown left and right of the console's picture.
    pub left: i32,
    pub right: i32,
}

impl Sprites {
    pub fn watch(&mut self, places: &'static Places, watches: &mut Watches) {
        self.places = Some(places);
        let code = [places.begin, places.sent].into_iter().chain(places.piece).chain(places.actor);
        code.for_each(|at| watches.code(at));
    }

    /// After a jump (a load, a rewind) the lists belong to another moment.
    pub fn forget(&mut self) {
        (self.next, self.sent) = Default::default();
    }

    pub fn reached(&mut self, cpu: &M68k, board: &Board) {
        let Some(places) = self.places else { return };
        let (ram, rom) = (&board.mem.ram[..], board.mem.rom());
        if cpu.pc == places.begin {
            self.next = List::default();
        } else if cpu.pc == places.sent {
            self.sent = self.next.clone();
        } else if places.piece.contains(&cpu.pc) {
            let n = ((cpu.r[9] & 0xffff) as i32 - LIST) >> 3;
            if let Some(x) = usize::try_from(n).ok().and_then(|n| self.next.x.get_mut(n)) {
                *x = Some(i32::from(cpu.r[1] as i16) - 128);
            }
        } else if places.actor.contains(&cpu.pc) {
            self.actor(rom, ram, (cpu.r[14] & 0xffff) as i32);
        }
    }

    fn actor(&mut self, rom: &[u8], ram: &[u8], actor: i32) {
        if self.left + self.right == 0 {
            return;
        }
        let x = signed(ram.u16(actor + 0x20) - ram.u16(CAMERA_X));
        let y = signed(ram.u16(actor + 0x22) - ram.u16(CAMERA_Y)) + 32;
        if (x > DRAWN_FROM && x < DRAWN_TO) || x < -self.left - 128 || x > 320 + self.right + 128 || !(-80..=304).contains(&y) {
            return;
        }
        let (base, kept) = (ram.u16(actor + 0x52), ram.u16(actor + 0x34));
        let shape = SHAPE_DATA + signed(rom.u16(SHAPES + ram.u16(actor + 0x16) * 2));
        for i in 0..rom.u16(shape) & 31 {
            let at = shape + 2 + i * 6;
            let px = x + i32::from(rom.u8(at) as i8);
            let py = y + i32::from(rom.u8(at + 1) as i8);
            if self.next.extra.len() >= MAX || px <= -self.left - 32 || px >= 320 + self.right || py <= -32 || py >= 224 {
                continue;
            }
            let attr = ((rom.u16(at + 4) & kept) + base) & 0xffff;
            self.next.extra.push(Sprite { x: px, y: py, size: rom.u8(at + 2) & 15, attr, bank: false });
        }
    }
}
