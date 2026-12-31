// SPDX-License-Identifier: GPL-3.0-only
//! The Weapons page, measured and drawn in the letters the player chose.

use crate::facts::Table;
use crate::stage::{name_of, Arms, DAGGER, SWORD};
use mdpages::sheet::Sheet;
use mdpages::ui::{Look, Pen, SMALL_HIGH};
use shared::Bytes;

/// Pictures of the things to pick up, 32 x 32 in 16 tiles, down and then across, and the colours the stages give them.
pub const ART: i32 = 0x7b2b8;
pub const COLOURS: i32 = 0x6b3f8;
pub const MARK: i32 = 32;
/// What each does, as measured in the game. Every one costs a creature one point a hit.
pub static DOES: Table<i32, &'static str> = Table(&[
    (1, "Fly fast and straight ahead"),
    (2, "Lobbed far, bursts into four"),
    (3, "Straight, and the quickest to fire again"),
    (5, "Rise and fall in a high arc"),
    (6, "Five pellets that spread as they fly"),
]);
pub static ORDER: &[i32] = &[1, 5, 2, 3, 6];
pub const BACK: i32 = 0x120d12;
pub const WHITE: i32 = 0xffffff;
pub const GOLD: i32 = 0xffd27a;
pub const GREEN: i32 = 0x6dff9a;
pub const RED: i32 = 0xff9a7a;

/// The pictures the page needs: the 16 colours, and for the blades and missiles a colour a pixel (0: see-through).
pub struct Pictures {
    colours: [u32; 16],
    kinds: Vec<(i32, Vec<u8>)>,
}

pub fn pictures(rom: &[u8]) -> Pictures {
    let colours = std::array::from_fn(|c| {
        let word = rom.u16(COLOURS + c as i32 * 2);
        let level = |at: i32| (((word >> at) & 7) * 36) as u32;
        (level(1) << 16) | (level(5) << 8) | level(9)
    });
    let kinds = [DAGGER, SWORD]
        .iter()
        .chain(ORDER)
        .map(|&kind| {
            let dots = (0..MARK * MARK).map(|n| {
                let (x, y) = (n % MARK, n / MARK);
                let pair = rom.u8(ART + kind * 512 + ((x >> 3) * 4 + (y >> 3)) * 32 + (y & 7) * 4 + ((x & 7) >> 1));
                (if x & 1 != 0 { pair & 15 } else { pair >> 4 }) as u8
            });
            (kind, dots.collect())
        })
        .collect();
    Pictures { colours, kinds }
}

/// The biggest letters, up to `k`, at which the words fit into `wide`; `side` is how much of them lies left of `x`.
fn words(s: &mut Sheet, text: &str, x: i32, y: i32, k: i32, rgb: u32, wide: i32, side: i32) {
    let fit = s.fitting(text, wide, k);
    s.text(text, x - s.width(text, fit) * side, y, fit, rgb);
}

/// A thing's picture about a middle, as large as fits in whole pixels, without the empty rows and columns round it.
fn mark(s: &mut Sheet, art: &Pictures, kind: i32, x: f32, y: f32, size: f32) {
    let Some((_, dots)) = art.kinds.iter().find(|(of, _)| *of == kind) else { return };
    let drawn = || {
        (0..).zip(dots).filter(|(_, &dot)| dot != 0).map(|(n, &dot)| (n % MARK, n / MARK, art.colours[usize::from(dot)]))
    };
    let Some((x0, y0, x1, y1)) =
        drawn().map(|(x, y, _)| (x, y, x, y)).reduce(|a, b| (a.0.min(b.0), a.1.min(b.1), a.2.max(b.2), a.3.max(b.3)))
    else {
        return;
    };
    let (w, h) = (x1 + 1 - x0, y1 + 1 - y0);
    let k = ((size / w.max(h) as f32).floor() as i32).max(1);
    let left = (x - (k * w) as f32 / 2.0).round() as i32;
    let top = (y - (k * h) as f32 / 2.0).round() as i32;
    for (x, y, rgb) in drawn() {
        s.fill([left + (x - x0) * k, top + (y - y0) * k, k, k], rgb);
    }
}

/// The Weapons page: the missile weapon in hand with what is left of it, the blade, and what each of the five missile
/// weapons does. `unit` is the layout unit in screen pixels.
pub fn draw(pen: &mut Pen, game: &Arms, feared: i32, guardian: bool, art: &Pictures, unit: f32, look: Option<&Look>) {
    let themed = look.is_some();
    let rgb = |[r, g, b, _]: [u8; 4]| u32::from_be_bytes([0, r, g, b]);
    let (back, white, gold, red) = match look {
        Some(l) => (rgb(l.back), rgb(l.text), rgb(l.palette[7]), rgb(l.palette[2])),
        None => (BACK as u32, WHITE as u32, GOLD as u32, RED as u32),
    };
    let green = GREEN as u32;
    let held = if themed { back } else { 0x33200a };
    let s = &mut Sheet::dressed(pen, back, look);
    // The prompt's capitals are ten pixels high. Aim for a whole two dots per pixel on the handheld.
    let word = ((unit * if themed { 0.37 } else { 0.5 }).round() as i32).max(1);
    let head = ((unit * 0.8).round() as i32).max(1);
    let px = |units: f32| (units * unit).round() as i32;
    let frame = |s: &mut Sheet, at: [i32; 4], back: u32, rim: u32| {
        s.fill(at, back);
        s.frame(at, px(0.35).max(2), rim);
    };
    let pad = px(1.5);
    let w = s.w - 2 * pad;
    // In hand.
    let high = (s.h as f32 * 0.27).min(30.0 * unit).round() as i32;
    let top = [pad, pad, w, high];
    let low = game.left <= 3;
    let has = game.missile > 0;
    frame(s, top, held, if has && !low { gold } else { red });
    let size = (high as f32 * 0.85).min(24.0 * unit);
    let at = pad as f32 + 2.0 * unit + size / 2.0;
    mark(s, art, if has { game.missile } else { game.sword }, at, pad as f32 + high as f32 / 2.0, size);
    let left = at + size / 2.0 + 2.0 * unit;
    let wide = ((pad + w) as f32 - 2.0 * unit - left) as i32;
    let left = left.round() as i32;
    let gap = (high - 2 * SMALL_HIGH * head - SMALL_HIGH * word) as f32 / 4.0;
    let row = |n: i32, above: i32| (pad as f32 + n as f32 * gap + above as f32).round() as i32;
    let name = if has { name_of(game.missile) } else { "No missiles" };
    words(s, name, left, row(1, 0), head, white, wide, 0);
    let count = if has { format!("{} left", game.left) } else { game.none.to_string() };
    words(s, &count, left, row(2, SMALL_HIGH * head), head, if has && !low { gold } else { red }, wide, 0);
    let sep = if themed { "" } else { ":" };
    let blade = format!("{}{sep} never runs out", name_of(game.sword));
    words(s, &blade, left, row(3, 2 * SMALL_HIGH * head), word, white, wide, 0);
    // What picking one up means.
    let foot = (2 * SMALL_HIGH * word) as f32 + 1.5 * unit;
    let under = s.h - pad;
    let first = (under as f32 - foot).round() as i32;
    let (take, replace) = if themed {
        ("Hold Down on a weapon to pick it up", "Ten shots replace your missiles")
    } else {
        ("Hold Down on a weapon to pick it up. You get ten,", "and it replaces the missiles you carry.")
    };
    words(s, take, pad, first, word, white, w, 0);
    words(s, replace, pad, under - SMALL_HIGH * word, word, white, w, 0);
    // All five.
    let from = pad + high + pad;
    let each = ((under - pad - from) as f32 - foot) / ORDER.len() as f32;
    for (i, &kind) in ORDER.iter().enumerate() {
        let y = (from as f32 + each * i as f32).round() as i32;
        let tall = (each - unit * 0.6).floor() as i32;
        let mine = kind == game.missile;
        let best = kind == feared;
        if mine || best {
            frame(s, [pad, y, w, tall], if best && !themed { 0x0c2a18 } else { held }, if best { green } else { gold });
        }
        let at = pad as f32 + 7.0 * unit;
        mark(s, art, kind, at, y as f32 + tall as f32 / 2.0, (tall as f32).min(11.0 * unit));
        let x = pad + px(14.0);
        let room = w - px(16.0);
        let space = (tall - 2 * SMALL_HIGH * word) as f32 / 3.0;
        let line = (y as f32 + space).round() as i32;
        let colour = if best { green } else if mine { gold } else { white };
        words(s, name_of(kind), x, line, word, colour, room * 2 / 5, 0);
        if best {
            let (bonus, ink) = match (guardian, mine, game.left) {
                (false, _, _) => ("Best on the next guardian", green),
                (true, true, 1..=10) => ("Double damage - ready", green),
                (true, true, 0) => ("Double damage - empty", red),
                (true, false, 0..=10) if ORDER.contains(&game.missile) || (!has && game.left == 0) => {
                    ("Double damage - not held", red)
                }
                _ => ("Best on this guardian", green),
            };
            if themed {
                let space = room - s.width(name_of(kind), word) - px(2.0);
                words(s, &bonus.replace(" - ", "  "), pad + w - px(2.0), line, word, ink, space, 1);
            } else {
                words(s, bonus, pad + w - px(2.0), line, word, ink, room * 31 / 50, 1);
            }
        }
        let line = (y as f32 + 2.0 * space + (SMALL_HIGH * word) as f32).round() as i32;
        let action = match (themed, kind) {
            (true, 2) => "Lobbed far then bursts into four",
            (true, 3) => "Straight and fires again fastest",
            (true, 6) => "Five pellets spread in flight",
            _ => DOES.get(kind).copied().unwrap_or(""),
        };
        words(s, action, x, line, word, white, room, 0);
    }
}
