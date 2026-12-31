// SPDX-License-Identifier: GPL-3.0-only
//! The level on the page: its ground with everyone and everything on it, the signs for what ends the level, and, while a
//! jump is aimed, the ground before the human's feet from close by with where each jump would come down.

use crate::level::*;
use crate::view::Level;
use mdpages::sheet::Sheet;
use mdpages::ui::{Colour, Look, Pen, PictureId, SMALL_HIGH};

pub const STYLE: &str = "
.hu { display: flex; flex-direction: column; height: 100%; font-size: calc(var(--mm) * 5.2); line-height: 1.15; color: #fff; background: #0b0d12; }
.hu-note { display: flex; align-items: center; justify-content: center; height: 100%; text-align: center; padding: 0 1em; }
.hu-top { flex: none; display: flex; }
.hu-map { flex: none; overflow: hidden; }
.hu-mapping { width: 100%; height: 100%; }
.hu-figures { flex: 1; min-width: 0; display: flex; flex-direction: column; text-align: center; }
.hu-figure { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; border-top: 2px solid #4a556e; }
.hu-value { font-size: calc(var(--mm) * 9); font-weight: bold; }
.hu-warn { color: #ffa040; }
.hu-line { flex: none; text-align: center; padding: calc(var(--mm) * 1.5) 0.4em; color: #6fe08a; font-weight: bold; }
.hu-line.aim { color: #ffe04a; }
.hu-row { flex: 1; min-height: 0; max-height: calc(var(--mm) * 34); display: flex; gap: calc(var(--mm) * 0.75); padding: 0 calc(var(--mm) * 0.75) calc(var(--mm) * 0.75); }
.hu-button { flex: 1; min-width: 0; display: flex; align-items: center; justify-content: center; gap: 0.3em; padding: 0; font-weight: bold; color: #b4c0d8; background: #0b0d12; border: 2px solid #4a556e; }
.hu-button.can { color: #fff; background: #1b202b; border-color: #b4c0d8; }
.hu-button.on { color: #ffe04a; background: #4a3f00; border-color: #ffe04a; }
.hu-strength { flex: 1; min-width: 0; padding: 0; background: #1b202b; border: 0; }
.hu-bar { width: 100%; height: 100%; }
";

pub const THEMED: &str = "
.look .hu { background: var(--gs-back); color: var(--gs-text); font-size: var(--gs-body); line-height: 1.6; }
.look .hu-note, .look .hu-value { font-size: var(--gs-head); }
.look .hu-figure { border-color: var(--gs-wood); }
.look .hu-warn { color: var(--gs-fire); background: var(--gs-dark); padding: 0 0.25em; }
.look .hu-line { color: var(--gs-text); padding-top: calc(var(--mm) * 0.5); padding-bottom: calc(var(--mm) * 0.5); }
.look .hu-line.aim { color: var(--gs-sun); }
.look .hu-button { background: var(--gs-dark); color: var(--gs-wood); border-color: var(--gs-wood); }
.look .hu-button.can { background: var(--gs-back); color: var(--gs-text); border-color: var(--gs-text); }
.look .hu-button.on { background: var(--gs-dark); color: var(--gs-sun); border-color: var(--gs-sun); }
.look .hu-strength { background: var(--gs-dark); }
.look .hu-stacked { flex-direction: column; gap: 0; text-align: center; }
.look .hu-jumping { gap: calc(var(--mm) * 0.25); padding: 0 0 calc(var(--mm) * 0.75); }
.look .hu-jumping .hu-button { flex: none; padding: 0 0.1em; }
.look .hu-narrow { font-size: var(--gs-small); }
.look .hu-narrow .hu-line { padding-top: calc(var(--mm) * 1.5); padding-bottom: calc(var(--mm) * 1.5); }
";

const TEXT: Colour = [0xff, 0xff, 0xff, 0xff];
const BLACK: Colour = [0, 0, 0, 0xff];
pub const CHOSEN: Colour = [0xff, 0xe0, 0x4a, 0xff];
const GOOD: u32 = 0x6fe08a;
pub const WARN: Colour = [0xff, 0xa0, 0x40, 0xff];
/// How far each of the sixteen jumps carries on level ground, in level pixels: measured, one after another.
const CARRIES: [i32; 16] = [18, 20, 22, 24, 26, 28, 30, 32, 34, 38, 40, 44, 46, 50, 52, 56];
const FEET: i32 = 24;
/// How much larger the level is drawn while a jump is aimed.
const CLOSER: f32 = 3.0;

/// The jumps go in fours of two colours, on the level as on the buttons.
pub fn jump_colour(i: usize) -> Colour {
    [CHOSEN, WARN][i >> 2 & 1]
}

/// The chosen human's place.
fn me(level: &Level) -> Option<[i32; 2]> {
    level.humans.chunks_exact(3).find(|h| h[0] == level.chosen).map(|h| [h[1], h[2]])
}

/// The part of the level on the map, left, top and width in level pixels: all of it, or close to the jumping human.
pub fn part(level: &Level) -> [f32; 3] {
    let Some([x, y]) = me(level).filter(|_| level.aim == Some("jump")) else { return [0.0, 0.0, LEVEL_W as f32] };
    let (w, h) = (LEVEL_W as f32 / CLOSER, LEVEL_H as f32 / CLOSER);
    let hold = |n: f32, most: f32| n.clamp(0.0, most).round();
    [hold((x + 8 + level.way * 36) as f32 - w / 2.0, LEVEL_W as f32 - w), hold(y as f32 - h / 2.0, LEVEL_H as f32 - h), w]
}

/// Where each jump would come down on level ground, in level pixels across.
fn landings(level: &Level, x: i32) -> impl Iterator<Item = i32> + '_ {
    CARRIES.iter().map(move |d| x + 8 + level.way * d)
}

/// What a tap at a place of the level asks for: a landing while a jump is aimed, else a human.
pub enum Hit {
    Human(i32),
    Jump(i32),
}

/// `at` is in level pixels, `near` how far a thumb reaches in them.
pub fn hit(level: &Level, [x, y]: [f32; 2], near: f32) -> Option<Hit> {
    if level.aim == Some("jump") {
        // Only on the strip or just above and below it: a finger elsewhere asks for nothing.
        let [left, top] = me(level)?;
        let off = landings(level, left).map(|to| (to as f32 - x).abs()).enumerate();
        let (i, least) = off.min_by(|a, b| a.1.total_cmp(&b.1))?;
        return (least <= 4.0 && (y - (top + FEET + 4) as f32).abs() <= 14.0).then_some(Hit::Jump(i as i32));
    }
    let far = |h: &[i32]| (x - (h[1] + 8) as f32).hypot(y - (h[2] + 12) as f32);
    let nearest = level.humans.chunks_exact(3).min_by(|a, b| far(a).total_cmp(&far(b)))?;
    (far(nearest) < near).then_some(Hit::Human(nearest[0]))
}

/// The level: ground, everything in it, a mark over the chosen human, the goal, and the part the game shows in a white
/// frame. `k` is screen pixels a letter pixel.
pub fn map(pen: &mut Pen, level: &Level, ground: PictureId, figures: &[(PictureId, [i32; 4])], k: i32, look: Option<&Look>, large: bool) {
    let [left, top, wide] = part(level);
    let scale = pen.width / wide;
    let x = |at: i32| (at as f32 - left) * scale;
    let y = |at: i32| (at as f32 - top) * scale;
    pen.picture(ground, x(0), y(0), LEVEL_W as f32 * scale, LEVEL_H as f32 * scale);
    let thick = (k as f32 / 2.0).max(2.0);
    let whole = level.aim != Some("jump");
    if whole {
        let part = &level.view;
        pen.edge(x(part.x), y(part.y), part.w as f32 * scale, part.h.min(LEVEL_H - part.y) as f32 * scale, thick, TEXT);
        // Keep the mark behind the people and their tools when they stand shoulder to shoulder.
        if let Some([at_x, at_y]) = me(level) {
            selection(pen, x(at_x + 8), y(at_y), scale, thick);
        }
    }
    for &(picture, [at_x, at_y, w, h]) in figures {
        pen.picture(picture, x(at_x), y(at_y), w as f32 * scale, h as f32 * scale);
    }
    if !whole {
        jumps(pen, level, [left, top], scale);
        return;
    }
    if level.goal.marks.is_empty() && (level.plates.needs <= 1 || level.plates.places.is_empty()) {
        return;
    }
    let letter = look.filter(|_| large).map_or(k, |look| sign_scale(capital(look), k));
    let mut sheet = Sheet::dressed_over(pen, look);
    if level.plates.needs > 1 {
        for p in &level.plates.places {
            sign(&mut sheet, &format!("Needs {}", level.plates.needs), 0xffa040, [x(p.x), y(p.y - 26), y(p.y + 14)], [k, letter]);
        }
    }
    for p in &level.goal.marks {
        sign(&mut sheet, "Goal", GOOD, [x(p.x), y(p.y - 26), y(p.y + 14)], [k, letter]);
    }
}

/// Point at the middle of the chosen human, from below if there is no room above.
fn selection(pen: &mut Pen, centre: f32, head: f32, scale: f32, thick: f32) {
    let top = head - 3.0 * scale;
    let height = (FEET + 6) as f32 * scale;
    let half = 9.0 * scale;
    pen.edge(centre - half, top, half * 2.0, height, thick, BLACK);
    pen.edge(centre - half - thick, top - thick, (half + thick) * 2.0, height + thick * 2.0, thick, CHOSEN);

    let dot = scale.max(1.0);
    let (tip, step) = if top - thick >= 8.0 * dot { (top - thick, -dot) } else { (top + height + thick, dot) };
    for (size, inset, colour) in [(8.0, 0.0, BLACK), (5.0, 2.0, CHOSEN)] {
        let span = size * dot;
        let base = tip + (inset + size) * step;
        pen.polygon(&[[centre - span, base], [centre + span, base], [centre, tip + inset * step]], colour);
    }
}

/// A small sign over a place, or under it at the level's top, with a point to it.
fn sign(sheet: &mut Sheet, words: &str, fill: u32, [x, over, under]: [f32; 3], [k, letter]: [i32; 2]) {
    let letter = sheet.fitting(words, sheet.w - 4 * k, letter);
    let (w, h) = (sheet.width(words, letter) + 4 * k, SMALL_HIGH * letter + 4 * k);
    let point = 3 * k;
    let above = over >= (h + point) as f32;
    let left = (x - w as f32 / 2.0).round() as i32;
    let left = left.clamp(0, (sheet.w - w).max(0));
    let top = if above {
        over.round() as i32 - h - point
    } else {
        (under.round() as i32 + point).clamp(0, (sheet.h - h).max(0))
    };
    sheet.fill([left, top, w, h], fill);
    for i in 0..3 {
        let half = if above { 3 - i } else { i + 1 } * k;
        let row = if above { top + h } else { top - point };
        sheet.fill([x.round() as i32 - half, row + i * k, half * 2, k], fill);
    }
    sheet.text(words, left + 2 * k, top + 2 * k, letter, 0);
}

/// The landings as a strip of coloured marks at the feet.
fn jumps(pen: &mut Pen, level: &Level, [left, top]: [f32; 2], scale: f32) {
    let Some([at_x, at_y]) = me(level) else { return };
    let to: Vec<f32> = landings(level, at_x).map(|x| (x as f32 - left) * scale).collect();
    let row = ((at_y + FEET + 1) as f32 - top) * scale;
    let first = to[0].min(to[to.len() - 1]) - scale * 2.0;
    let last = to[0].max(to[to.len() - 1]) + scale * 2.0;
    pen.fill(first, row, last - first, 8.0 * scale, BLACK);
    for (i, middle) in to.iter().enumerate() {
        pen.fill(middle - scale * 0.75, row + scale * 0.5, scale * 1.5, 7.0 * scale, jump_colour(i));
    }
}

/// The rows the game's capitals take.
fn capital(look: &Look) -> i32 {
    let rows = look.letters.iter().find(|l| l.0 == 'H').map_or([0; 16], |l| l.1);
    let lit = |row: &u8| *row != 0;
    match (rows.iter().position(lit), rows.iter().rposition(lit)) {
        (Some(top), Some(end)) => (end - top + 1) as i32,
        _ => SMALL_HIGH,
    }
}

/// The sheet fits a game's capitals to the small font's. The scale to ask for so that each of the game's pixels is still
/// at least `k` screen pixels.
fn sign_scale(capital: i32, k: i32) -> i32 {
    (k * capital + SMALL_HIGH - 1) / SMALL_HIGH
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_signs_letters_keep_their_size() {
        for capital in SMALL_HIGH..=16 {
            let scale = sign_scale(capital, 4);
            assert!((scale as f32 * SMALL_HIGH as f32 / capital as f32).round() >= 4.0);
        }
    }
}
