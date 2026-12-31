// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen against the running game, by scripted presses. Needs the Japan/US revision 01:
//!
//!   MDC_ROM=<file> [MDC_OUT=<folder>] cargo test --release -p lemmings --test sides -- --ignored --nocapture
//!
//! With MDC_OUT two wide pictures go there: lemmings-moving.ppm, while the view moves and the lemmings are still shifted, and
//! lemmings-sides.ppm, at rest.

use lemmings::level::{hand_at, in_level, lemmings, view_x};
use lemmings::poses::unequal;
use lemmings::wideview::{Sides, STEP};
use mdengine::cartridge::Region;
use mdengine::game::{Game, Watches};
use mdengine::genesis::{Board, Genesis, Mem, Settings};
use mdengine::m68k::M68k;
use mdengine::renderer::{Image, Renderer};
use mdengine::vdp::Vdp;
use std::collections::BTreeSet;
use std::path::Path;
use widescreen::{Asked, Picture, Wide};

const UP: u32 = 1;
const DOWN: u32 = 2;
const LEFT: u32 = 4;
const RIGHT: u32 = 8;
const C: u32 = 32;
const A: u32 = 64;
const START: u32 = 128;
/// Where the hand is on the bomb of the game's bar.
const BOMB: (i32, i32) = (184, 184);

/// The console's picture; after each step the game's own picture of the lemmings is compared.
#[derive(Default)]
struct Proof {
    console: Renderer,
    steps: usize,
    wrong: usize,
    /// The step, column and row of the first wrong dot.
    first: Option<(usize, i32, i32)>,
    /// What lemmings did meanwhile, and whether one had a countdown.
    seen: BTreeSet<i32>,
    counted_down: bool,
}

impl Game for Proof {
    fn power_on(&mut self, _mem: &Mem, watches: &mut Watches) {
        watches.code(STEP);
    }

    fn reached(&mut self, _cpu: &M68k, board: &Board) {
        let ram = &board.mem.ram[..];
        let (wrong, first) = unequal(board.mem.rom(), ram);
        self.steps += 1;
        self.wrong += wrong;
        self.first = self.first.or(first.map(|(x, y)| (self.steps, x, y)));
        for lemming in lemmings(ram) {
            self.seen.insert(lemming.doing);
            self.counted_down |= lemming.fuse;
        }
    }

    fn render_line(&mut self, vdp: &mut Vdp, mem: &Mem, y: i32) {
        self.console.render_line(vdp, mem, y);
    }

    fn image(&self) -> Image<'_> {
        self.console.image()
    }
}

fn hold<G: Game>(m: &mut Genesis<G>, buttons: u32, frames: usize) {
    m.set_buttons(0, buttons);
    (0..frames).for_each(|_| m.run_frame());
}

/// From power-on into the first level, its lemmings walking.
fn first_level<G: Game>(rom: &[u8], game: G) -> Genesis<G> {
    let settings = Settings { region: Region::of_header(rom), six_button: true, ..Settings::default() };
    let mut m = Genesis::new(rom.to_vec(), settings, game);
    hold(&mut m, 0, 600);
    for _ in 0..4 {
        hold(&mut m, START, 5);
        hold(&mut m, 0, 200);
    }
    hold(&mut m, 0, 750);
    assert!(in_level(&m.board.mem.ram[..]), "the first level did not begin");
    m
}

/// Moves the view with A and Right, and lets it rest. `each` is called after each frame.
fn look<G: Game>(m: &mut Genesis<G>, mut each: impl FnMut(&Genesis<G>)) {
    let before = view_x(&m.board.mem.ram[..]);
    for n in 0..100 {
        hold(m, if n < 40 { A | RIGHT } else { 0 }, 1);
        each(m);
    }
    println!("view {before}, then {}", view_x(&m.board.mem.ram[..]));
}

/// The picture as a PPM file.
fn ppm(image: &Image) -> Vec<u8> {
    let mut file = format!("P6\n{} {}\n255\n", image.width, image.height).into_bytes();
    file.extend(image.colours().iter().flat_map(|c| [*c as u8, (c >> 8) as u8, (c >> 16) as u8]));
    file
}

/// Presses the bomb twice, and lets every lemming blow up.
fn bomb<G: Game>(m: &mut Genesis<G>) {
    for _ in 0..300 {
        let hand = hand_at(&m.board.mem.ram[..]);
        let way = |off: i32, less: u32, more: u32| if off < -5 { more } else if off > 5 { less } else { 0 };
        let buttons = way(hand.x - BOMB.0, LEFT, RIGHT) | way(hand.y - BOMB.1, UP, DOWN);
        if buttons == 0 {
            break;
        }
        hold(m, buttons, 1);
    }
    hold(m, 0, 10);
    for _ in 0..2 {
        hold(m, C, 8);
        hold(m, 0, 8);
    }
    hold(m, 0, 600);
}

#[test]
#[ignore = "needs a cartridge in MDC_ROM"]
fn the_lemmings_are_the_games_own() {
    let rom = std::env::var_os("MDC_ROM").expect("MDC_ROM names the cartridge");
    let rom = std::fs::read(rom).unwrap();

    let mut wide = Wide::<Sides>::default();
    wide.ask(Asked { width: 480, height: 270, ..Asked::default() });
    let mut m = first_level(&rom, wide);
    let mut moving = None;
    look(&mut m, |m| {
        let scene = &m.game.scene;
        if moving.is_none() && scene.shift != 0 {
            println!("moving: the picture's view {}, the game's {}, lemmings shifted by {}", scene.view, view_x(&m.board.mem.ram[..]), scene.shift);
            moving = Some(ppm(&m.game.image()));
        }
    });
    let image = m.game.image();
    let size = (image.width, image.height);
    println!("picture {} x {}, its view {}, the game's {}", size.0, size.1, m.game.scene.view, view_x(&m.board.mem.ram[..]));
    if let Some(out) = std::env::var_os("MDC_OUT") {
        let out = Path::new(&out);
        std::fs::write(out.join("lemmings-sides.ppm"), ppm(&image)).unwrap();
        if let Some(moving) = &moving {
            std::fs::write(out.join("lemmings-moving.ppm"), moving).unwrap();
        }
    }

    let mut m = first_level(&rom, Proof::default());
    look(&mut m, |_| {});
    bomb(&mut m);
    let Proof { steps, wrong, first, seen, counted_down, .. } = &m.game;
    println!("{steps} steps, {wrong} dots wrong, the first (step, column, row) {first:?}");
    println!("lemmings did {seen:x?}, a countdown: {counted_down}");
    assert!(*steps > 100 && !seen.is_empty(), "nothing was compared");
    assert_eq!(*wrong, 0);
    assert_eq!(size, (480, 270), "the picture stayed the console's");
    assert!(moving.is_some(), "no picture was drawn while the view moved");
}
