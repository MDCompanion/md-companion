// SPDX-License-Identifier: GPL-3.0-only
//! Draws an invented scene with everything the games use so far, and compares checksums of the picture's colours. The
//! checksums record what this code drew when they were taken: look at a picture of a game before replacing them.

use mdengine::game::Game;
use mdengine::genesis::{Genesis, Settings};
use widescreen::{Asked, Corners, Ends, Layer, Line, Machine, Panel, Picture, Place, Round, Scene, Sprite, To, Wide, BLACK};

fn random(state: &mut u32) -> u32 {
    *state ^= *state << 13;
    *state ^= *state >> 17;
    *state ^= *state << 5;
    *state
}

#[derive(Default)]
struct Invented<const CORNERS: bool>;

impl<const CORNERS: bool> Scene for Invented<CORNERS> {
    fn before_frame(&mut self, _m: &Machine, round: &mut Round) -> Option<widescreen::Margins> {
        round.layers = [Layer::at(400, 80), Layer::at(-8, 16)];
        let sprite = |x, y, size, attr, bank| Sprite { x, y, size, attr, bank };
        round.sprites[1] = Place::Round(sprite(-40, 60, 5, 0x2010, false));
        round.sprites[2] = Place::Moved(sprite(-70, -20, 4, 0x8020, false));
        round.extras = vec![sprite(330, 100, 15, 0x4900, true), sprite(-50, 230, 10, 0x1123, false)];
        if round.bank.place(7, || None).is_none() {
            let mut state = 77;
            round.bank.place(7, || Some((0..0x2000).map(|_| random(&mut state) as u8).collect()));
        }
        if CORNERS {
            let corners = Corners { split: 120, below: 8, ..Corners::default() };
            round.panel = Some(Panel { lines: 24, bottom: false, to: To::Corners(corners) });
        }
        Some(round.asked.centred(320, 224))
    }

    fn ready(&mut self, _m: &Machine, _round: &mut Round) -> bool {
        true
    }

    /// Entries with every palette, priority and flip; some of their tiles lie in the bank.
    fn cells(&mut self, _m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        for (x, cell) in (x..).zip(row) {
            let mut state = (x * 977 + y * 131 + layer as i32 * 7919) as u32 | 1;
            random(&mut state);
            let n = random(&mut state) as i32;
            *cell = if n & 7 == 0 { 0x10000 | n >> 8 & 0xf8ff } else { n >> 8 & 0xffff };
        }
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, _y: i32, row: &mut [u8]) {
        for (_, cover) in (x..).zip(row).filter(|(x, _)| *x > 97) {
            *cover = BLACK;
        }
    }

    fn lines(&self, _m: &Machine) -> Option<u64> {
        Some(1)
    }

    fn line(&mut self, _m: &Machine, _round: &Round, y: i32, line: &mut Line) {
        let at = 30 + y as usize;
        line.dots[at] = widescreen::front(line.sprites[at], line.plane_a[at], line.plane_b[at]).unwrap_or(line.backdrop);
        line.dots[at + 1] = line.backdrop;
    }
}

/// Checksums of two pictures, the second scrolled a little further. `scroll` is the VDP's register 11.
fn drawn<const CORNERS: bool>(scroll: u8) -> [u64; 2] {
    let mut rom = vec![0; 0x1000];
    rom[..8].copy_from_slice(&[0x00, 0xff, 0xe0, 0x00, 0, 0, 0x02, 0]);
    // bra to itself
    rom[0x200..0x202].copy_from_slice(&[0x60, 0xfe]);
    let mut m = Genesis::new(rom, Settings::default(), Wide::<Invented<CORNERS>>::default());
    m.game.ask(Asked { width: 480, height: 270, seen_width: 460, seen_height: 260, ..Asked::default() });
    let vdp = &mut m.board.vdp;
    // Planes at $C000 and $E000, 64 by 32 cells; sprites at $F000, horizontal scroll at $FC00.
    for (n, value) in [(0, 4), (1, 0x44), (2, 0x30), (4, 7), (5, 0x78), (7, 0x12), (11, scroll), (12, 0x81), (13, 0x3f), (16, 1)] {
        vdp.reg[n] = value;
    }
    let mut state = 5;
    vdp.vram.iter_mut().for_each(|byte| *byte = random(&mut state) as u8);
    vdp.cram.iter_mut().for_each(|colour| *colour = random(&mut state) as u16 & 0x0eee);
    for n in 0..20u32 {
        let words = [128 + n * 11, (n * 5 & 15) << 8 | (n + 1) % 20, random(&mut state) & 0xffff, 100 + n * 20];
        for (i, word) in words.into_iter().enumerate() {
            vdp.put(0xf000 + n * 8 + i as u32 * 2, word as u16);
        }
    }
    let table = vdp.vram[0xf000..0xf400].to_vec();
    vdp.sat.copy_from_slice(&table);
    [0, 3].map(|further| {
        let vdp = &mut m.board.vdp;
        for line in 0..224 {
            let sway = if scroll & 3 == 0 { 0 } else { line >> 5 };
            vdp.put(0xfc00 + line * 4, (sway + further) as u16);
            vdp.put(0xfc02 + line * 4, (sway * 2) as u16);
        }
        m.run_frame();
        let image = m.game.image();
        assert_eq!((image.width, image.height), (480, 270));
        image.colours().iter().fold(0xcbf2_9ce4_8422_2325, |sum, &colour| (sum ^ colour as u64).wrapping_mul(0x100_0000_01b3))
    })
}

#[test]
fn an_invented_scene_keeps_its_picture() {
    assert_eq!([drawn::<false>(0), drawn::<false>(3), drawn::<true>(0)], [
        [17131126338654016919, 9780982357867983453],
        [14351797536194485759, 8724880834722586999],
        [11152608268095203013, 1055155867891530713],
    ]);
}

/// A street from cell `from` to cell `to`, black past them, with the console's picture on cells 0 to 39.
#[derive(Default)]
struct Street {
    narrow: bool,
    ready: bool,
    from: i32,
    to: i32,
}

impl Scene for Street {
    fn before_frame(&mut self, _m: &Machine, round: &mut Round) -> Option<widescreen::Margins> {
        round.layers = [Layer::at(0, 0); 2];
        (!self.narrow).then(|| round.asked.centred(320, 224))
    }

    fn ready(&mut self, _m: &Machine, _round: &mut Round) -> bool {
        self.ready
    }

    fn cells(&mut self, _m: &Machine, _round: &Round, _layer: usize, _x: i32, _y: i32, _row: &mut [i32]) {}

    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, _y: i32, row: &mut [u8]) {
        for (_, cover) in (x..).zip(row).filter(|(x, _)| !(self.from..self.to).contains(x)) {
            *cover = BLACK;
        }
    }
}

#[test]
fn the_sides_are_told_as_far_as_they_hold_a_picture() {
    let mut rom = vec![0; 0x1000];
    rom[..8].copy_from_slice(&[0x00, 0xff, 0xe0, 0x00, 0, 0, 0x02, 0]);
    // bra to itself
    rom[0x200..0x202].copy_from_slice(&[0x60, 0xfe]);
    let mut m = Genesis::new(rom, Settings::default(), Wide::<Street>::default());
    let vdp = &mut m.board.vdp;
    for (n, value) in [(0, 4), (1, 0x44), (2, 0x30), (4, 7), (5, 0x78), (12, 0x81), (13, 0x3f), (16, 1)] {
        vdp.reg[n] = value;
    }
    let mut sides = |street: Street, seen_width: i32, colour: u16| {
        m.board.vdp.cram[0] = colour;
        m.game.scene = street;
        m.game.ask(Asked { width: 480, height: 224, seen_width, ..Asked::default() });
        m.run_frame();
        m.game.sides()
    };
    let street = |from, to| Street { narrow: false, ready: true, from, to };
    let all = i32::MAX;
    assert_eq!(sides(street(-20, 60), all, 0x222), [80, 80]);
    assert_eq!(sides(street(-5, 60), all, 0x222), [40, 80], "the street begins half way across a side");
    assert_eq!(sides(street(0, 60), all, 0x222), [0, 80]);
    // The screen shows 460 of the 480 columns.
    assert_eq!(sides(street(-20, 60), 460, 0x222), [70, 70]);
    assert_eq!(sides(street(-5, 60), 460, 0x222), [40, 70]);
    // Black for a moment, a dark screen, and the console's picture alone.
    assert_eq!(sides(Street { ready: false, ..street(-20, 60) }, all, 0x222), [0, 0]);
    assert_eq!(sides(street(-20, 60), all, 0), [0, 0]);
    assert_eq!(sides(street(-20, 60), all, 0x222), [80, 80]);
    assert_eq!(sides(Street { narrow: true, ..street(-20, 60) }, all, 0x222), [0, 0]);
}

/// An empty land. `out`: the second sprite is not to be in the picture.
#[derive(Default)]
struct Empty {
    out: bool,
}

impl Scene for Empty {
    fn before_frame(&mut self, _m: &Machine, round: &mut Round) -> Option<widescreen::Margins> {
        round.layers = [Layer::at(0, 0); 2];
        round.sprites[1] = if self.out { Place::OwnSize } else { Place::Game };
        Some(round.asked.centred(320, 224))
    }

    fn ready(&mut self, _m: &Machine, _round: &mut Round) -> bool {
        true
    }

    fn cells(&mut self, _m: &Machine, _round: &Round, _layer: usize, _x: i32, _y: i32, _row: &mut [i32]) {}
}

#[test]
fn a_sprite_with_a_size_of_its_own_is_left_out() {
    let mut rom = vec![0; 0x1000];
    rom[..8].copy_from_slice(&[0x00, 0xff, 0xe0, 0x00, 0, 0, 0x02, 0]);
    // bra to itself
    rom[0x200..0x202].copy_from_slice(&[0x60, 0xfe]);
    let mut m = Genesis::new(rom, Settings::default(), Wide::<Empty>::default());
    let vdp = &mut m.board.vdp;
    for (n, value) in [(0, 4), (1, 0x44), (2, 0x30), (4, 7), (5, 0x78), (12, 0x81), (13, 0x3f), (16, 1)] {
        vdp.reg[n] = value;
    }
    // Two sprites of one cell each, full of colour 1: the first of the second palette, the second of the first.
    vdp.vram[32..64].fill(0x11);
    for (n, words) in [[228, 1, 0x2001, 178], [228, 0, 1, 328]].into_iter().enumerate() {
        for (i, word) in words.into_iter().enumerate() {
            vdp.put(0xf000 + n as u32 * 8 + i as u32 * 2, word);
        }
    }
    let table = vdp.vram[0xf000..0xf400].to_vec();
    vdp.sat.copy_from_slice(&table);
    // The screen cuts off a part, which moves displays at the edges inwards.
    m.game.ask(Asked { width: 480, height: 270, seen_width: 460, seen_height: 260, ..Asked::default() });
    for out in [false, true, false] {
        m.game.scene.out = out;
        m.run_frame();
        let count = |colour: u8| m.game.image().dots.iter().filter(|&&dot| dot == colour).count();
        assert_eq!([count(0x11), count(1)], [64, if out { 0 } else { 64 }]);
    }
}

/// A display split between the corners, with words on plain ground in its right part, over a map full of tile 3.
#[derive(Default)]
struct Words;

impl Scene for Words {
    fn before_frame(&mut self, _m: &Machine, round: &mut Round) -> Option<widescreen::Margins> {
        round.layers = [Layer::at(0, 0); 2];
        let corners = Corners { split: 160, ends: Ends::Clear { right: true }, ..Corners::default() };
        round.panel = Some(Panel { lines: 24, bottom: false, to: To::Corners(corners) });
        Some(round.asked.centred(320, 224))
    }

    fn ready(&mut self, _m: &Machine, _round: &mut Round) -> bool {
        true
    }

    fn cells(&mut self, _m: &Machine, _round: &Round, _layer: usize, _x: i32, _y: i32, row: &mut [i32]) {
        row.fill(3);
    }
}

#[test]
fn words_that_go_leave_the_map_and_no_trace() {
    let mut rom = vec![0; 0x1000];
    rom[..8].copy_from_slice(&[0x00, 0xff, 0xe0, 0x00, 0, 0, 0x02, 0]);
    // bra to itself
    rom[0x200..0x202].copy_from_slice(&[0x60, 0xfe]);
    let mut m = Genesis::new(rom, Settings::default(), Wide::<Words>::default());
    let vdp = &mut m.board.vdp;
    for (n, value) in [(0, 4), (1, 0x44), (2, 0x30), (4, 7), (5, 0x78), (12, 0x81), (13, 0x3f), (16, 1)] {
        vdp.reg[n] = value;
    }
    vdp.cram[1..4].copy_from_slice(&[0xe00, 0xeee, 0x0e0]);
    // Tiles 1 to 3 are full of their own colour. Tile 1 is the display's ground, 2 a word in the cell at 30, 1.
    for tile in 1..4 {
        (0..16).for_each(|n| vdp.put(tile * 32 + n * 2, tile as u16 * 0x1111));
    }
    for y in 0..3 {
        (0..40).for_each(|x| vdp.put(0xc000 + y * 128 + x * 2, 1));
    }
    m.game.ask(Asked { width: 480, height: 270, ..Asked::default() });
    for word in [2, 1, 2] {
        m.board.vdp.put(0xc000 + 128 + 60, word);
        m.run_frame();
        let dots = m.game.image().dots;
        let count = |colour: u8| dots.iter().filter(|&&dot| dot == colour).count();
        // The left part keeps its ground. The word stands 80 dots from the right edge.
        assert_eq!([count(1), count(2)], [160 * 24, if word == 2 { 64 } else { 0 }]);
        assert_eq!(dots[8 * 480 + 400], if word == 2 { 2 } else { 3 });
    }
}

/// How the picture stands around the display of `Shows`.
#[derive(Clone, Copy, Default, PartialEq)]
enum Stands {
    #[default]
    Alone,
    NotReady,
    InMap,
    AtTheEdge,
}

/// The second sprite is part 1 of a status display.
#[derive(Default)]
struct Shows(Stands);

impl Scene for Shows {
    fn before_frame(&mut self, _m: &Machine, round: &mut Round) -> Option<widescreen::Margins> {
        round.layers = [Layer::at(0, 0); 2];
        let moved = Place::Moved(Sprite { x: 380, y: 100, size: 0, attr: 1, bank: false });
        round.sprites[1] = if self.0 == Stands::AtTheEdge { moved } else { Place::Game };
        (self.0 != Stands::Alone).then(|| round.asked.centred(320, 224))
    }

    fn ready(&mut self, _m: &Machine, _round: &mut Round) -> bool {
        self.0 != Stands::NotReady
    }

    fn status_pieces(_vdp: &mdengine::vdp::Vdp, below: u8) -> Vec<[i32; 4]> {
        if below & 1 != 0 { vec![[328, 228, 0, 1]] } else { Vec::new() }
    }

    fn cells(&mut self, _m: &Machine, _round: &Round, _layer: usize, _x: i32, _y: i32, _row: &mut [i32]) {}
}

#[test]
fn a_display_on_a_second_screen_goes_and_comes_back() {
    let mut rom = vec![0; 0x1000];
    rom[..8].copy_from_slice(&[0x00, 0xff, 0xe0, 0x00, 0, 0, 0x02, 0]);
    // bra to itself
    rom[0x200..0x202].copy_from_slice(&[0x60, 0xfe]);
    let mut m = Genesis::new(rom, Settings::default(), Wide::<Shows>::default());
    let vdp = &mut m.board.vdp;
    for (n, value) in [(0, 4), (1, 0x44), (2, 0x30), (4, 7), (5, 0x78), (12, 0x81), (13, 0x3f), (16, 1)] {
        vdp.reg[n] = value;
    }
    // One cell each, full of colour 1: a figure in the second palette, the display in the first. After them one at
    // position 0 hides the last, in the third, on the same lines.
    vdp.vram[32..64].fill(0x11);
    for (n, words) in [[228, 1, 0x2001, 178], [228, 2, 1, 328], [228, 3, 0, 0], [228, 0, 0x4001, 228]].into_iter().enumerate() {
        for (i, word) in words.into_iter().enumerate() {
            vdp.put(0xf000 + n as u32 * 8 + i as u32 * 2, word);
        }
    }
    let table = vdp.vram[0xf000..0xf400].to_vec();
    vdp.sat.copy_from_slice(&table);
    for stands in [Stands::Alone, Stands::NotReady, Stands::InMap, Stands::AtTheEdge] {
        m.game.scene.0 = stands;
        let mut before = Vec::new();
        for below in [0, 1, 2, 1, 0] {
            m.game.ask(Asked { width: 480, height: 270, status_below: below, ..Asked::default() });
            m.run_frame();
            let mut dots = m.game.image().dots.to_vec();
            let count = |colour: u8| dots.iter().filter(|&&dot| dot == colour).count();
            assert_eq!([count(0x11), count(1), count(0x21)], [64, if below == 1 { 0 } else { 64 }, 0]);
            // Nothing else in the picture changes.
            dots.iter_mut().filter(|dot| **dot == 1).for_each(|dot| *dot = 0);
            assert!(before.is_empty() || before == dots);
            before = dots;
        }
    }
}
