// SPDX-License-Identifier: GPL-3.0-only
//! The map page: the level as far as it has been seen, what is on it, and a key beside it.

use super::draw::{level_name, PLAYERS};
use super::read::{Mark, Player, Seen};
use super::{land, Ask, Pages, P};
use mdpages::map::{At, Follow, Map, Open};
use mdpages::signs::tick_in;
use mdpages::ui::{when, Colour, Pen};
use mdpages::{Act, Room};

/// The words of each mark, in the key's order, and its colour.
const MARKS: [(Mark, &str, Colour); 11] = [
    (Mark::Lift, "Lift", rgb(0xffffff)),
    (Mark::Piece, "Ship piece", rgb(0xffd76a)),
    (Mark::Hole, "To Level 0", rgb(0x000000)),
    (Mark::Present, "Present", rgb(0xff5ad0)),
    (Mark::Buck, "Buck", rgb(0xb6ff5a)),
    (Mark::Food, "Good food", rgb(0x8be9a0)),
    (Mark::BadFood, "Bad food", rgb(0xb08a5a)),
    (Mark::Foe, "Earthling", rgb(0xff3b30)),
    (Mark::Friend, "Helper", rgb(0x40e0ff)),
    (Mark::Cactus, "Cactus: hurts", rgb(0xd0ff20)),
    (Mark::Tree, "Tree", rgb(0x0e4a1c)),
];
/// The order they are drawn in, the last in front.
const DRAWN: [Mark; 11] = [
    Mark::Tree, Mark::Cactus, Mark::BadFood, Mark::Food, Mark::Buck, Mark::Present, Mark::Lift, Mark::Hole, Mark::Friend, Mark::Foe,
    Mark::Piece,
];
const HIDDEN: Colour = rgb(0xffd76a);
const BLACK: Colour = rgb(0);
const WHITE: Colour = rgb(0xffffff);
/// Fill and edge of each player's disc.
const DISCS: [(Colour, Colour); 2] = [(rgb(0xff4d4d), WHITE), (rgb(0xffc83d), rgb(0x1b1407))];

const fn rgb(colour: u32) -> Colour {
    let [_, r, g, b] = colour.to_be_bytes();
    [r, g, b, 255]
}

fn disc(pen: &mut Pen, [x, y]: [f32; 2], r: f32, fill: Colour, edge: Colour) {
    pen.circle(x, y, r, r, fill);
    pen.circle(x, y, r, (r * 0.25).max(2.0), edge);
}

fn mark(pen: &mut Pen, kind: Mark, at: [f32; 2], side: f32) {
    let colour = MARKS.iter().find(|m| m.0 == kind).map_or(WHITE, |m| m.2);
    let ([x, y], half) = (at, side / 2.0);
    match kind {
        Mark::Foe | Mark::Friend => return disc(pen, at, half * 0.8, colour, BLACK),
        Mark::Tree | Mark::Cactus => {
            pen.fill(x - half * 0.5, y - half * 0.9, half, side * 0.75, colour);
            return pen.fill(x - half * 0.15, y + half * 0.55, half * 0.3, half * 0.5, rgb(0x4a2a10));
        }
        _ => {}
    }
    let h = match kind {
        Mark::Buck | Mark::Food | Mark::BadFood => half * 0.6,
        Mark::Piece | Mark::Lift => half * 1.3,
        _ => half,
    };
    let e = (side * 0.12).round().max(2.0);
    pen.fill(x - h - e, y - h - e, (h + e) * 2.0, (h + e) * 2.0, if kind == Mark::Hole { HIDDEN } else { BLACK });
    pen.fill(x - h, y - h, h * 2.0, h * 2.0, colour);
    if kind == Mark::Present {
        // A ribbon, so that a present is told from the rest without its colour.
        pen.fill(x - e / 2.0, y - h, e, h * 2.0, WHITE);
        pen.fill(x - h, y - e / 2.0, h * 2.0, e, WHITE);
    } else if kind == Mark::Lift {
        pen.fill(x - e / 2.0, y - h * 0.7, e, h * 1.4, rgb(0x1c4ad0));
        pen.fill(x - h * 0.45, y - h * 0.45, h * 0.9, e, rgb(0x1c4ad0));
    }
}

/// A dot of the drawn map from a place in the game's pixels: the first square begins at 128, 64.
fn plan(x: i32, y: i32) -> [f32; 2] {
    [(x - 128) as f32 / 8.0, (y - 64) as f32 / 8.0]
}

fn marks(pen: &mut Pen, at: &At, s: &Seen, body: f32) {
    let step = at.scale[0] * land::FINE.0 as f32 / 2.0;
    let side = (step * 0.55).clamp(body * 0.4, body * 0.9);
    for &i in &s.look.hidden {
        let [x, y] = at.to([((i % 19) * land::FINE.0) as f32, ((i / 19) * land::FINE.1) as f32]);
        let e = (step * 0.1).round().max(2.0);
        pen.edge(x + e, y + e, step * 2.0 - e * 2.0, step - e * 2.0, e, HIDDEN);
    }
    for kind in DRAWN {
        for &(_, x, y) in s.look.marks.iter().filter(|m| m.0 == kind) {
            mark(pen, kind, at.to(plan(x, y)), side);
        }
    }
    let two = s.players.iter().all(Option::is_some);
    for (n, player) in s.players.iter().enumerate().rev() {
        let Some(Player { x, y, level }) = *player else { continue };
        if level != s.look.level {
            continue;
        }
        let here = at.to(plan(x, y));
        let r = side * if two { 0.85 } else { 0.6 };
        disc(pen, here, r, DISCS[n].0, DISCS[n].1);
        if two {
            let number = ["1", "2"][n];
            let width = pen.width_of(number, r * 1.5);
            pen.text(number, here[0] - width / 2.0, here[1] + r * 0.52, r * 1.5, BLACK);
        }
    }
}

fn key<'a>(p: &mut P<'a>, s: &'a Seen) {
    let on = |kind: Mark| s.look.marks.iter().any(|m| m.0 == kind);
    p.el("div", &["key"], |p| {
        for (n, player) in s.players.iter().enumerate() {
            if player.is_some_and(|p| p.level == s.look.level) {
                p.el("div", &["row"], |p| {
                    p.ornament(&["sign"], move |pen| {
                        let r = pen.width.min(pen.height) / 2.0;
                        disc(pen, [r, r], r * 0.8, DISCS[n].0, DISCS[n].1);
                    });
                    p.say("span", &["text"], PLAYERS[n]);
                });
            }
        }
        for (kind, words, _) in MARKS.into_iter().filter(|m| on(m.0)) {
            p.el("div", &["row"], |p| {
                p.ornament(&["sign"], move |pen| {
                    let side = pen.width.min(pen.height) * if matches!(kind, Mark::Lift | Mark::Piece) { 0.6 } else { 0.8 };
                    mark(pen, kind, [pen.width / 2.0, pen.height / 2.0], side);
                });
                p.say("span", &["text"], words);
            });
        }
        if !s.look.hidden.is_empty() {
            p.el("div", &["row"], |p| {
                p.ornament(&["sign"], |pen| pen.edge(0.0, pen.height * 0.2, pen.width, pen.height * 0.6, 3.0, HIDDEN));
                p.say("span", &["text"], "Hidden path");
            });
        }
    });
}

fn title(s: &Seen) -> String {
    let look = s.look.level;
    if look != s.level {
        return format!("{}, you are on {}", level_name(look), s.level);
    }
    let apart = s.players[1].filter(|p| s.players[0].is_some() && p.level != s.level);
    level_name(look) + &apart.map_or(String::new(), |p| format!(", Earl on {}", p.level))
}

pub fn page<'a>(pages: &'a Pages, room: Room<'a>, p: &mut P<'a>) {
    let (Some(s), Some((_, drawn))) = (&pages.seen, &pages.land) else {
        return p.el("div", &["tje"], |p| p.say("div", &["wait"], "Start a game."));
    };
    let body = 5.2 * room.unit;
    let levels = &s.look.levels;
    let at = levels.iter().position(|&l| l == s.look.level);
    p.el("div", &["tje", "map"], |p| {
        p.say("div", &["title"], &title(s));
        p.el("div", &["land"], |p| {
            p.grip(&["picture"], Act::Do(Ask::Map), move |pen| {
                // Half a level at the closest, else all that has been seen.
                let seen = s.look.words.iter().enumerate().filter(|w| w.1.is_some());
                let (mut low, mut high) = ([18, 25], [0, 0]);
                for (i, _) in seen {
                    let cell = [i % 19, i / 19];
                    (0..2).for_each(|a| (low[a], high[a]) = (low[a].min(cell[a]), high[a].max(cell[a])));
                }
                let span = |a: usize, dots: usize, half: f32| (((high[a].max(low[a]) - low[a] + 3) * dots) as f32).max(half);
                let [wide, tall] = [span(0, land::FINE.0, land::PLAN.0 as f32 / 2.0), span(1, land::FINE.1, land::PLAN.1 as f32 / 2.0)];
                let open = Open::At((pen.width / wide).min(pen.height / tall));
                // The player on the level looked at, else its middle.
                let player = s.players.iter().flatten().find(|p| p.level == s.look.level);
                let target = player.map_or([land::PLAN.0 as f32 / 2.0, land::PLAN.1 as f32 / 2.0], |p| plan(p.x, p.y));
                let key = s.look.level.to_string();
                let follow = if pages.track { Follow::Walking } else { Follow::Never };
                let map = Map { follow, ..Map::new(&key, drawn, Some(target), open) };
                pages.map.draw(pen, room.now, &map, |pen, at| marks(pen, at, s, body));
            });
            if room.width > room.height * 1.15 && room.width > body * 22.0 {
                key(p, s);
            }
        });
        p.el("div", &["controls"], |p| {
            p.button(&[], Act::Do(Ask::Fit), |p| p.text("Fit"));
            p.button(&["track"], Act::Do(Ask::Track), |p| {
                p.el("span", &["tick"], |p| {
                    if pages.track {
                        p.ornament(&["sign"], tick_in);
                    }
                });
                p.text("Track");
            });
            if levels.len() > 1 {
                if at.is_some_and(|at| at > 0) {
                    p.button(&[], Act::Do(Ask::Down), |p| p.text("Down"));
                }
                if at.is_some_and(|at| at + 1 < levels.len()) {
                    p.button(&[], Act::Do(Ask::Up), |p| p.text("Up"));
                }
            }
            p.button(&[when(pages.reader.guide.secrets, "on")], Act::Do(Ask::Secrets), |p| p.text("Secrets"));
        });
    });
}
