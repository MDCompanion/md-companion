// SPDX-License-Identifier: GPL-3.0-only
//! What work RAM holds of a maze. The layout is one byte for each 16-pixel square of 32 by 32, and it goes round at
//! its edges as the planes do.

use shared::{fnv, Bytes};

/// The mode byte: 0 from power-on through the title, the menus and the attract maze (the game's store is at $FF524).
pub const MODE: i32 = 0xf004;
pub const LAYOUT: i32 = 0xe246;
pub const SIDE: i32 = 32;
/// Pixels along a square's side, and along the maze's.
pub const SQUARE: i32 = 16;
pub const PIXELS: i32 = SIDE * SQUARE;
/// Actual camera coordinates. The target at $E73C can be ahead while scrolling.
pub const CAMERA_Y: i32 = 0xe742;
pub const CAMERA_ACTUAL_X: i32 = 0xe740;
/// The maze's number.
const LEVEL: i32 = 0xe758;

/// The camera routines at $3E6A and $3E8C limit each axis independently.
pub(crate) fn wraps(ram: &[u8]) -> [bool; 2] {
    [ram.u8(0xe7b6) != 0, ram.u8(0xe7b7) != 0]
}
/// Four longs that point to the records of the players in play.
const PLAYERS: i32 = 0x0b50;
/// Columns of the console's picture that the status panel covers, at the right.
pub const PANEL_WIDTH: i32 = 104;

/// The kinds of square, as the digits of `MazeView::squares`.
pub const FLOOR: u8 = 0;
pub const WALL: u8 = 1;
pub const EXIT: u8 = 2;
pub const KEY: u8 = 3;
pub const DOOR: u8 = 4;
pub const THING: u8 = 5;
pub const FIXED: u8 = 6;

/// The byte of the square at this column and row, going round.
fn byte(ram: &[u8], col: i32, row: i32) -> u8 {
    ram.u8(LAYOUT + (row & (SIDE - 1)) * SIDE + (col & (SIDE - 1))) as u8
}

pub fn kind(byte: u8) -> u8 {
    match byte {
        9..=0x12 => WALL,
        // Standing on one of these calls the exit routine at $6C74 (the table at $67F0).
        4..=6 | 0x19 | 0x1a => EXIT,
        0x1b => KEY,
        // Pieces that join each other: drawn as doors, which is a guess from the arcade games.
        7 | 8 => DOOR,
        0x1c..=0x2b => THING,
        0x13..=0x18 => FIXED,
        _ => FLOOR,
    }
}

/// The squares of one kind, as columns and rows.
pub fn all(ram: &[u8], wanted: u8) -> impl Iterator<Item = [i32; 2]> + '_ {
    (0..SIDE * SIDE).map(|i| [i % SIDE, i / SIDE]).filter(move |&[col, row]| kind(byte(ram, col, row)) == wanted)
}

/// A sum of what is painted into the planes for good: opening a door changes it, taking a key or a thing does not.
pub fn stamp(ram: &[u8]) -> u32 {
    fnv((0..SIDE * SIDE).map(|i| byte(ram, i % SIDE, i / SIDE)).map(|b| if matches!(kind(b), FLOOR | KEY | THING) { 0 } else { b }))
}

/// Where the record of a player's place in the list lies in work RAM, if there is one.
pub fn record(ram: &[u8], number: i32) -> Option<i32> {
    let pointer = ram.u32(PLAYERS + number * 4) & 0xff_ffff;
    (0xff_0000..=0xff_fd00).contains(&pointer).then_some((pointer & 0xffff) as i32)
}

#[derive(Clone, PartialEq)]
pub struct Square {
    pub col: i32,
    pub row: i32,
}
say::fields!(Square { col, row });

/// The console's picture of the maze, in squares from the maze's top left; it may run past an edge.
#[derive(Clone, PartialEq)]
pub struct Screen {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}
say::fields!(Screen { x, y, width, height });

#[derive(Clone, Default, PartialEq)]
pub struct MazeView {
    pub on: bool,
    pub side: i32,
    /// One digit for each square, row by row.
    pub squares: String,
    /// The players' squares, player 1 first.
    pub players: Vec<Square>,
    pub view: Option<Screen>,
}
say::fields!(MazeView { on, side, squares, players, view });

/// The maze as it stands; off until one is in play and while its layout is empty.
pub fn read(ram: &[u8]) -> MazeView {
    if ram.u8(MODE) == 0 || all(ram, WALL).next().is_none() {
        return MazeView::default();
    }
    // The square the game reads under a player ($67C2).
    let under = |at: i32| ((at & 0x1f0) >> 4).rem_euclid(SIDE);
    let players = (0..4).filter_map(|n| record(ram, n));
    let squares = |at| f64::from(ram.s16(at).rem_euclid(PIXELS)) / f64::from(SQUARE);
    MazeView {
        on: true,
        side: SIDE,
        squares: (0..SIDE * SIDE).map(|i| char::from(b'0' + kind(byte(ram, i % SIDE, i / SIDE)))).collect(),
        players: players.map(|at| Square { col: under(ram.u16(at + 2) + 7), row: under(ram.u16(at + 4) + 8) }).collect(),
        view: Some(Screen {
            x: squares(CAMERA_ACTUAL_X),
            y: squares(CAMERA_Y),
            width: f64::from(320 - PANEL_WIDTH) / f64::from(SQUARE),
            height: 224.0 / f64::from(SQUARE),
        }),
    }
}

/// What the game's status column shows for a player.
#[derive(Clone, PartialEq)]
pub struct Player {
    /// Warrior, Valkyrie, Wizard or Elf, as in the column.
    pub hero: i32,
    pub health: u32,
    pub score: u32,
    pub keys: i32,
    pub potions: i32,
}
say::fields!(Player { hero, health, score, keys, potions });

#[derive(Clone, PartialEq)]
pub struct Status {
    pub level: i32,
    pub players: Vec<Player>,
}
say::fields!(Status { level, players });

/// The players in play; none outside a maze.
pub fn status(ram: &[u8]) -> Option<Status> {
    if ram.u8(MODE) == 0 {
        return None;
    }
    let player = |at: i32| Player {
        hero: ram.u16(at + 0xb4) & 3,
        health: ram.u32(at + 0xb6),
        score: ram.u32(at + 0xc6),
        keys: ram.u16(at + 0xcc),
        potions: ram.u16(at + 0xce),
    };
    let players: Vec<Player> = (0..4).filter_map(|n| record(ram, n)).map(player).collect();
    (!players.is_empty()).then(|| Status { level: ram.u16(LEVEL), players })
}
