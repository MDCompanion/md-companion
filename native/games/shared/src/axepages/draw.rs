// SPDX-License-Identifier: GPL-3.0-only
//! The pages Fight, Magic and Journey, in plain pixels.

use super::{AxeFoe, AxeHero, AxeView};
use mdpages::sheet::{part, Sheet};
use mdpages::ui::SMALL_HIGH;

const BACK: u32 = 0x0b1018;
const PLATE: u32 = 0x18222f;
const GROUND: u32 = 0x22301f;
const LINE: u32 = 0x4d6480;
const TEXT: u32 = 0xffffff;
const GOLD: u32 = 0xffd21e;
const HARM: u32 = 0xff9d3c;
const BLOOD: u32 = 0xff5a4a;
const EMPTY: u32 = 0x05080c;
const PLAYER: [u32; 2] = [0x4aa8ff, 0x6df09a];
/// The page's ground, plate, line and words, and the colours it means something by: what a game's look replaces.
pub const OWN: [u32; 4] = [BACK, PLATE, LINE, TEXT];
pub const MEANT: [u32; 5] = [GOLD, HARM, BLOOD, PLAYER[0], PLAYER[1]];
/// A foe this strong or stronger is drawn large.
const LARGE: i32 = 48;

fn player_colour(p: &AxeHero) -> u32 {
    PLAYER[usize::from(p.number == 2)]
}

/// The scale of text about 4 layout units high, less where the page is small.
fn letters(s: &Sheet, unit: f32) -> i32 {
    mdpages::sheet::letters(unit).min(s.w / 280).min(s.h / 180).max(1)
}

/// The nearest foe first. Depth counts double, since a blow only lands in line.
pub fn nearest(v: &AxeView) -> Vec<&AxeFoe> {
    let mut foes: Vec<_> = v.foes.iter().collect();
    if let Some(p) = v.players.first() {
        foes.sort_by_key(|f| (f.x - p.x).abs() + 2 * (f.z - p.z).abs());
    }
    foes
}

/// `marks`: the foes are numbered. `themed`: the field and the empty part of a bar take the look's colours.
pub fn fight(s: &mut Sheet, v: &AxeView, unit: f32, marks: bool, themed: bool) {
    let k = letters(s, unit);
    let pad = k * 3;
    // The ground seen from above: the screen's width across, the line of attack down.
    let high = (s.h as f32 * 0.3) as i32;
    s.fill([0, 0, s.w, high], if themed { PLATE } else { GROUND });
    let mut foes = nearest(v);
    foes.truncate(6);
    let is_large = |f: &AxeFoe| f.full.unwrap_or(0) >= LARGE;
    let middle = v.players.first().map(|p| p.z).or(foes.first().map(|f| f.z)).unwrap_or(0);
    let side = SMALL_HIGH * k + pad;
    let mut mark = |x: i32, z: i32, words: &str, rgb: u32| {
        let x = ((x as f32 / 320.0).clamp(0.0, 1.0) * (s.w - side) as f32).round() as i32;
        let y = (((z - middle) as f32 / 128.0 + 0.5).clamp(0.0, 1.0) * (high - side) as f32).round() as i32;
        s.fill([x, y, side, side], rgb);
        s.centred(words, [x, y, side, side], y + ((side - SMALL_HIGH * k) >> 1), k, BACK);
    };
    for (i, f) in foes.iter().enumerate() {
        let number = if marks { (i + 1).to_string() } else { String::new() };
        mark(f.x, f.z, &number, if is_large(f) { GOLD } else { BLOOD });
    }
    for p in &v.players {
        mark(p.x, p.z, &format!("P{}", p.number), player_colour(p));
    }
    if foes.is_empty() {
        s.centred("No foes in sight.", [0, 0, s.w, s.h], high + pad * 3, k, TEXT);
        return;
    }
    let parts = foes.iter().map(|f| if is_large(f) { 2 } else { 1 }).sum::<i32>().max(4);
    let one = (s.h - high) / parts;
    let mut y = high;
    for (i, f) in foes.iter().enumerate() {
        let (h, rgb) = if is_large(f) { (one * 2, GOLD) } else { (one, BLOOD) };
        s.fill([0, y + k, s.w, h - k], PLATE);
        if is_large(f) {
            s.frame([0, y + k, s.w, h - k], k, GOLD);
        }
        let most = if is_large(f) { k * 2 } else { part(k, 1.5) };
        let big = most.min((h - pad) / SMALL_HIGH).max(1);
        let at = y + k + ((h - k - SMALL_HIGH * big) >> 1);
        if marks {
            s.text(&(i + 1).to_string(), pad, at, big, rgb);
        }
        let full = f.full.filter(|&full| full != 0);
        let count = full.map_or(format!("{} left", f.left), |full| format!("{} of {full}", f.left));
        let count_at = s.w - pad - s.width(&count, big);
        s.text(&count, count_at, at, big, TEXT);
        // Without the number the bar takes its room.
        let from = if marks { pad * 2 + s.width("8", big) + pad } else { pad };
        let wide = count_at - from - pad * 2;
        if let Some(full) = full.filter(|_| wide > 0) {
            s.fill([from, at, wide, SMALL_HIGH * big], if themed { BACK } else { EMPTY });
            if themed {
                s.frame([from, at, wide, SMALL_HIGH * big], k, LINE);
            }
            let left = (wide * f.left) as f32 / full as f32;
            s.fill([from, at, left.round() as i32, SMALL_HIGH * big], rgb);
        }
        y += h;
    }
}

/// What the next cast does, and what one more would do. Without the forecast, only that there is nothing to cast.
fn spell_words(p: &AxeHero, forecast: bool) -> Vec<String> {
    let (Some(harm), Some(most)) = (p.harm, p.most) else { return Vec::new() };
    let of = |held: usize, all: &[i32]| all.get(held).copied().unwrap_or(0);
    let held = p.magic as usize;
    let now = of(held, harm);
    let mut lines = vec![if now != 0 { format!("Cast now: each foe loses {now}") } else { "No magic to cast.".into() }];
    if !forecast {
        lines.retain(|_| now == 0);
        return lines;
    }
    let spent = p.spends.map_or(0, |all| of(held, all));
    if spent != 0 {
        lines.push(format!("That cast uses {spent}."));
    }
    if p.magic >= most {
        lines.push("Full: no stronger cast.".into());
    } else if let Some(next) = (held + 1..harm.len()).find(|&n| harm[n] > now) {
        let one = next == held + 1;
        lines.push(if one { format!("With one more: loses {}", harm[next]) } else { format!("Stronger at {next}: loses {}", harm[next]) });
    }
    lines
}

/// `word`: what the game's magic is counted in, such as "Magic books". `forecast`: what a cast would do is said.
/// `themed`: in the game's own letters, a line too long for its column takes two rather than smaller letters.
pub fn magic(s: &mut Sheet, v: &AxeView, unit: f32, word: &str, forecast: bool, themed: bool) {
    let k = letters(s, unit);
    let pad = k * 3;
    let wide = s.w / (v.players.len() as i32).max(1);
    for (i, p) in v.players.iter().enumerate() {
        let (x, w) = (i as i32 * wide, wide - pad * 2);
        s.fill([x + k, k, wide - k * 2, s.h - k * 2], PLATE);
        let name = if v.players.len() > 1 { format!("P{} {}", p.number, p.name) } else { p.name.clone() };
        s.say(&name, x + pad, pad, w, k * 2, player_colour(p));
        let mut y = pad * 3 + SMALL_HIGH * k * 2;
        let slots = p.most.unwrap_or(p.magic.max(1));
        let side = (w / slots).min((s.h as f32 * 0.16).round() as i32).max(1);
        let high = part(side, 1.2);
        for n in 0..slots {
            let slot = [x + pad + n * side, y, side - k * 2, high];
            if n < p.magic {
                s.fill(slot, HARM);
            }
            s.frame(slot, k, if n < p.magic { GOLD } else { LINE });
        }
        y += high + pad * 2;
        let held = p.most.map_or(format!("{word}: {}", p.magic), |most| format!("{word}: {} of {most}", p.magic));
        let wrap = |s: &Sheet, words: &str| themed && s.width(words, k) > w;
        if wrap(s, &held) {
            y = s.write(&held, x + pad, y, w, k, GOLD) + pad * 3;
        } else {
            s.say(&held, x + pad, y, w, k * 2, GOLD);
            y += SMALL_HIGH * k * 2 + pad * 3;
        }
        for words in spell_words(p, forecast) {
            if wrap(s, &words) {
                y = s.write(&words, x + pad, y, w, k, TEXT) + pad * 2;
            } else {
                s.say(&words, x + pad, y, w, part(k, 1.5), TEXT);
                y += SMALL_HIGH * k + pad * 3;
            }
        }
    }
}

pub fn journey(s: &mut Sheet, v: &AxeView, unit: f32) {
    let k = letters(s, unit);
    let pad = k * 3;
    let stage = v.stage_name.map_or(v.stage.to_string(), String::from);
    s.say(&format!("Stage {stage} of {}", v.stages), pad, pad, s.w - pad * 2, k * 2, GOLD);
    let top = pad * 3 + SMALL_HIGH * k * 2;
    let step = (s.w - pad * 2) / v.stages;
    let size = step - k * 2;
    s.fill([pad + (step >> 1), top + (size >> 1) - k, step * (v.stages - 1), k * 2], LINE);
    for n in 1..=v.stages {
        let place = [pad + (n - 1) * step + k, top, size, size];
        let now = n == v.stage;
        s.fill(place, if now { GOLD } else if n < v.stage { LINE } else { PLATE });
        s.frame(place, k, if now { TEXT } else { LINE });
        let big = (k * 2).min((size - pad) / SMALL_HIGH).max(1);
        s.centred(&n.to_string(), place, top + ((size - SMALL_HIGH * big) >> 1), big, if now { BACK } else { TEXT });
    }
    let mut y = top + size + pad * 4;
    let mut row = |words: String, rgb: u32| {
        s.say(&words, pad, y, s.w - pad * 2, part(k, 1.5), rgb);
        y += part(SMALL_HIGH * k, 1.5) + pad * 2;
    };
    for p in &v.players {
        let health = v.health_word.unwrap_or("health");
        row(format!("Player {}: lives {}, {health} {}", p.number, p.lives, p.health), player_colour(p));
    }
    if let Some(continues) = v.continues {
        row(format!("Continues: {continues}"), TEXT);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn without_the_forecast_only_an_empty_hand_is_told() {
        let hero = |magic| AxeHero { magic, most: Some(2), harm: Some(&[0, 4, 8]), spends: Some(&[0, 1, 2]), ..AxeHero::default() };
        assert_eq!(spell_words(&hero(1), true), ["Cast now: each foe loses 4", "That cast uses 1.", "With one more: loses 8"]);
        assert_eq!(spell_words(&hero(1), false), Vec::<String>::new());
        assert_eq!(spell_words(&hero(2), false), Vec::<String>::new());
        assert_eq!(spell_words(&hero(0), false), ["No magic to cast."]);
    }
}
