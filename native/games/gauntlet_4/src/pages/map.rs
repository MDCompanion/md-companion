// SPDX-License-Identifier: GPL-3.0-only
//! The Map page. The planes hold the whole maze, so the map in the game's art is the table of cells itself, with the
//! keys, the things to pick up, the console's picture and the players drawn over it: keys and things are sprites. The
//! simple map has walls, exits, doors, keys and things in plain colours.

use super::{Ask, Pages, P};
use crate::maze::{self, MazeView, DOOR, EXIT, FIXED, KEY, MODE, PIXELS, SQUARE, THING, WALL};
use crate::wideview::in_maze;
use mdpages::artmap::Facts;
use mdpages::console::is_dark;
use mdpages::explored::base36;
use mdpages::map::{At, Follow, Map, Open, Point};
use mdpages::signs::tick_in;
use mdpages::ui::{when, Colour, Land, Pen};
use mdpages::{Act, Console, Room};
use shared::Bytes;
use widescreen::plane_cell;

const FLOOR_COLOUR: Colour = [0x15, 0x17, 0x1d, 255];
const WALL_COLOUR: Colour = [0x4a, 0x54, 0x70, 255];
const WALL_EDGE: Colour = [0xaa, 0xb4, 0xcc, 255];
const EXIT_COLOUR: Colour = [0x3f, 0xbf, 0x5f, 255];
const KEY_COLOUR: Colour = [0xf0, 0xd0, 0x40, 255];
const DOOR_COLOUR: Colour = [0xb0, 0x78, 0x40, 255];
const THING_COLOUR: Colour = [0xc0, 0x8a, 0xe8, 255];
const FIXED_COLOUR: Colour = [0x3a, 0x8f, 0x9a, 255];
const PLAYERS: [Colour; 4] = [[0xff, 0x50, 0x50, 255], [0x50, 0xa0, 0xff, 255], [0xff, 0xe0, 0x60, 255], [0x60, 0xe0, 0x80, 255]];
const WHITE: Colour = [255; 4];
const BLACK: Colour = [0, 0, 0, 255];
const PLAYER_CLASSES: [&str; 4] = ["p1", "p2", "p3", "p4"];
const TILE: usize = 8;

/// The swatch key under the simple map: colour, shape and words.
const SWATCHES: [(Colour, Shape, &str); 6] = [
    (WALL_COLOUR, Shape::Square, "Wall"),
    (EXIT_COLOUR, Shape::Square, "Exit"),
    (DOOR_COLOUR, Shape::Square, "Door"),
    (KEY_COLOUR, Shape::Dot, "Key"),
    (THING_COLOUR, Shape::Dot, "Pick-up"),
    (WHITE, Shape::Box, "Screen"),
];

#[derive(Clone, Copy)]
enum Shape {
    Square,
    Dot,
    Box,
}

pub const SHEET: &str = "
.g4 { display: flex; flex-direction: row; gap: calc(var(--mm) * 3); width: 100%; height: 100%; }
.g4 .plan { flex: 1; min-width: 0; height: 100%; }
.g4 .side { flex: none; width: calc(var(--mm) * 40); display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); overflow: auto; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #c5cad6; }
.g4 button { min-height: calc(var(--mm) * 10); box-sizing: border-box; border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 4.4); padding: 0 var(--mm); }
.g4 .track { display: flex; flex-direction: row; align-items: center; justify-content: center; gap: calc(var(--mm) * 1.4); }
.g4 .check { flex: none; display: flex; align-items: center; justify-content: center; width: calc(var(--mm) * 5); height: calc(var(--mm) * 5); box-sizing: border-box; border: 2px solid #80abc7; }
.g4 .check .sign { width: calc(var(--mm) * 3.6); height: calc(var(--mm) * 3.6); }
.g4 .key { display: grid; grid-template-columns: 1fr 1fr; column-gap: calc(var(--mm) * 2); row-gap: calc(var(--mm) * 0.6); }
.g4 .who { display: flex; flex-direction: column; gap: calc(var(--mm) * 0.6); }
.g4 .line { display: flex; flex-direction: row; align-items: center; gap: calc(var(--mm) * 1.5); }
.g4 .swatch { flex: none; width: calc(var(--mm) * 3.5); height: calc(var(--mm) * 3.5); }
.g4 .note { color: #9aa3b5; }
.g4.tall { flex-direction: column; }
.g4.tall .side { width: 100%; height: calc(var(--mm) * 34); }
";

/// The name of the art picture of the maze as its walls and doors stand.
pub fn name(ram: &[u8]) -> String {
    format!("g4:{}", base36(maze::stamp(ram).into()))
}

pub struct Art;

impl Facts for Art {
    fn key(&mut self, c: &Console) -> String {
        name(c.ram)
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        (Bytes::u8(c.ram, MODE) != 0).then_some([PIXELS as usize; 2])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        in_maze(c.vdp, c.ram) && !is_dark(c.vdp)
    }

    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        plane_cell(c.vdp, layer, x, y) as u16
    }

    fn layout(&mut self, c: &Console) -> Option<u32> {
        Some(maze::stamp(c.ram))
    }
}

/// The simple map's picture: floor, exits, doors, fixed pieces, and walls with a light edge where one meets no wall.
pub fn flat(v: &MazeView, [across, down]: [bool; 2]) -> Option<Land> {
    let side = v.side;
    let kinds: Vec<u8> = v.squares.bytes().map(|b| b - b'0').collect();
    let wall = |col: i32, row: i32| {
        (across || (0..side).contains(&col)) && (down || (0..side).contains(&row))
            && kinds[(row.rem_euclid(side) * side + col.rem_euclid(side)) as usize] == WALL
    };
    // Four tiles per square keep the same origin, zoom and drag when the art becomes ready.
    let columns = side * 2;
    let grid = (0..columns * columns)
        .map(|i| {
            let (x, y) = (i % columns, i / columns);
            let (col, row) = (x / 2, y / 2);
            match kinds[(row * side + col) as usize] {
                EXIT => 1,
                DOOR => 2,
                FIXED => 3,
                WALL => {
                    let dy = y % 2;
                    let dx = x % 2;
                    let horizontal = u16::from(!wall(col, row + 2 * dy - 1)) << dy;
                    let vertical = u16::from(!wall(col + 2 * dx - 1, row)) << (2 + dx);
                    4 + horizontal + vertical
                }
                _ => 0,
            }
        })
        .collect();
    let mut tiles = Vec::new();
    for colour in [FLOOR_COLOUR, EXIT_COLOUR, DOOR_COLOUR, FIXED_COLOUR] {
        tiles.extend([colour; TILE * TILE]);
    }
    for edges in 0..16 {
        tiles.extend((0..TILE * TILE).map(|i| {
            let [x, y] = [i % TILE, i / TILE];
            let edge = [y == 0, y == TILE - 1, x == 0, x == TILE - 1];
            if edge.iter().enumerate().any(|(n, &here)| here && edges >> n & 1 != 0) { WALL_EDGE } else { WALL_COLOUR }
        }));
    }
    Land::new(columns as usize, grid, tiles)
}

pub fn page<'a>(p: &mut P<'a>, pages: &'a Pages, v: &'a MazeView, room: Room<'a>) {
    let art = pages.art.picture().filter(|art| !pages.simple && art.key.split('#').next() == Some(&pages.stamp));
    let tall = room.height > room.width * 1.2;
    p.el("div", &["g4", when(tall, "tall")], |p| {
        if v.on {
            let now = room.now;
            let land = match (art, &pages.flat) {
                (Some(art), _) => &art.land,
                (None, Some(flat)) => &flat.1,
                (None, None) => return,
            };
            let simple = art.is_none();
            p.grip(&["plan"], Act::Do(Ask::Map), move |pen| {
                // Opening a door changes the art stamp, not the player's chosen view.
                let level = pages.views().and_then(|v| v.status.as_ref()).map_or(0, |s| s.level);
                let key = format!("maze-{level}/");
                let square = SQUARE as f32;
                let target = v.players.first().map(|me| [me.col, me.row].map(|s| (s as f32 + 0.5) * square));
                // Walking restores the whole maze after a drag. Centre resumes following at the chosen zoom.
                let centred = pages.map.following() && pages.map.is_near(&key);
                let follow = if pages.track && !centred { Follow::Walking } else { Follow::Never };
                let map = Map { follow, ..Map::new(&key, land, target, Open::Fit) };
                pages.map.draw(pen, now, &map, |pen, at| marks(pen, at, v, pages.wraps, simple, room));
            });
        }
        p.el("div", &["side"], |p| {
            if v.on {
                p.button(&[], Act::Do(Ask::Look), |p| p.text(if pages.simple { "Simple" } else { "Game art" }));
            }
            p.button(&["track"], Act::Do(Ask::Track), |p| {
                p.el("span", &["check"], |p| {
                    if pages.track {
                        p.ornament(&["sign"], tick_in);
                    }
                });
                p.text("Track");
            });
            if !v.on {
                return p.say("div", &["note"], "No maze: the map shows while one is in play.");
            }
            if !v.players.is_empty() {
                p.button(&[], Act::Do(Ask::Centre), |p| p.text("Centre"));
            }
            if art.is_none() {
                p.el("div", &["key"], |p| {
                    for (colour, shape, words) in SWATCHES {
                        p.el("div", &["line"], |p| {
                            p.ornament(&["swatch"], move |pen| swatch(pen, colour, shape));
                            p.say("span", &[], words);
                        });
                    }
                });
            }
            p.el("div", &["who"], |p| {
                for (n, (at, _)) in v.players.iter().zip(PLAYER_CLASSES).enumerate() {
                    p.el("div", &["line"], |p| {
                        p.ornament(&["swatch"], move |pen| {
                            let edge = (pen.width / 7.0).round().max(2.0);
                            pen.fill(0.0, 0.0, pen.width, pen.height, PLAYERS[n]);
                            pen.edge(0.0, 0.0, pen.width, pen.height, edge, WHITE);
                        });
                        p.say("span", &[], &format!("Player {}: {}, {}", n + 1, at.col, at.row));
                    });
                }
            });
            if !v.players.is_empty() {
                p.say("div", &["note"], "Centre follows Player 1 at this zoom.");
            }
            if art.is_some() {
                p.say("div", &["note"], "Pinch or use the wheel to zoom. Drag to look around.");
            } else if !pages.simple {
                p.say("div", &["note"], "Maze art loads shortly after you enter.");
            }
            if pages.track && !v.players.is_empty() {
                p.say("div", &["note"], "With Track on, walking after a drag shows the whole maze.");
            }
        });
    });
}

fn swatch(pen: &mut Pen, colour: Colour, shape: Shape) {
    let (w, h) = (pen.width, pen.height);
    match shape {
        Shape::Square => pen.fill(0.0, 0.0, w, h, colour),
        Shape::Dot => pen.circle(w / 2.0, h / 2.0, w.min(h) / 2.0, 0.0, colour),
        Shape::Box => pen.edge(0.0, 0.0, w, h, (w / 7.0).round().max(2.0), colour),
    }
}

/// Keys, things, the console's picture and the players over either map.
fn marks(pen: &mut Pen, at: &At, v: &MazeView, wraps: [bool; 2], simple: bool, room: Room) {
    let square = SQUARE as f32;
    let dpr = room.ratio;
    let cell = square * at.scale[0];
    let long = v.side as f32 * square;
    let middle = |col: i32, row: i32| -> Point { [(col as f32 + 0.5) * square, (row as f32 + 0.5) * square] };
    for (i, kind) in (0..).zip(v.squares.bytes().map(|b| b - b'0')) {
        let colour = match kind {
            KEY => KEY_COLOUR,
            THING => THING_COLOUR,
            _ => continue,
        };
        let [x, y] = at.to(middle(i % v.side, i / v.side));
        if simple {
            pen.circle(x, y, (cell / 4.0).max(1.0), 0.0, colour);
        } else {
            let r = (cell * 0.3).max(2.0);
            pen.circle(x, y, r + dpr.max(1.0) / 2.0, 0.0, BLACK);
            pen.circle(x, y, r - dpr.max(1.0) / 2.0, 0.0, colour);
        }
    }
    let [left, top] = at.to([0.0, 0.0]);
    let [right, bottom] = at.to([long, long]);
    // The outer floor may run right up to a closed edge. Mark the limit without copying a wall over it.
    let edge = dpr.max(1.0).min(cell / 4.0);
    if !wraps[0] {
        for x in [left, right - edge] {
            pen.fill(x, top, edge, bottom - top, WALL_EDGE);
        }
    }
    if !wraps[1] {
        for y in [top, bottom - edge] {
            pen.fill(left, y, right - left, edge, WALL_EDGE);
        }
    }
    if let Some(view) = &v.view {
        let thick = if simple { (cell / 8.0).round().max(1.0) } else { (0.4 * room.unit).max(1.0) * dpr };
        // The chip repeats the plane even at a stop. Only a scrolling seam continues on the opposite side.
        let span = |start: f64, length: f64, wraps: bool| {
            let start = start as f32 * square;
            let length = length as f32 * square;
            let crosses = wraps && start + length > long;
            let shown = if wraps { length } else { length.min(long - start) };
            ([start, start - long], 1 + usize::from(crosses), shown)
        };
        let (xs, nx, width) = span(view.x, view.width, wraps[0]);
        let (ys, ny, height) = span(view.y, view.height, wraps[1]);
        pen.within([left, top, right - left, bottom - top], |pen| {
            for &x in &xs[..nx] {
                for &y in &ys[..ny] {
                    at.frame(pen, [x, y, width, height], thick, WHITE);
                }
            }
        });
    }
    // Player 1 is drawn last, so that it lies over the others.
    for (player, colour) in v.players.iter().zip(PLAYERS).rev() {
        let [x, y] = at.to(middle(player.col, player.row));
        let (half, ring) = if simple {
            (cell / 2.0, (cell / 6.0).round().max(1.0))
        } else {
            ((cell * 0.45).max(3.0), 2.0 * dpr)
        };
        pen.fill(x - half - ring, y - half - ring, 2.0 * (half + ring), 2.0 * (half + ring), WHITE);
        pen.fill(x - half, y - half, 2.0 * half, 2.0 * half, colour);
    }
}
