// SPDX-License-Identifier: GPL-3.0-only
//! Foes, Rings and Goals, written letter by letter as large as they fit.

use crate::art::{Portrait, Portraits};
use crate::foes::{AtZeroPower, Foes, Line, Rings};
use crate::story::Story;
use crate::view::Guide;
use mdpages::compare::{GAIN, LOSS};
use mdpages::ui::Colour;
use shared::writer::{Para, Writer, GOLD, SKY};

pub const START: &str = "Start a game.";
/// For a ring Adol does not have, told after a tap: what it does in a word, and where it comes from.
const RINGS_AHEAD: [[&str; 2]; 5] = [
    ["blows count twice", "Mine: a chest at the foot of the shaft, left."],
    ["hits cost half", "Town: from the old woman, for the pendant."],
    ["foes at quarter speed", "Town: from the mayor, after the ruin."],
    ["HP back for power", "Town: when you are back from the mountains."],
    ["hits cost nothing", "Castle: a chest at the top of clock tower 1."],
];

/// A number with commas between its thousands.
fn number(n: i32) -> String {
    let digits = n.abs().to_string();
    let grouped = digits.chars().rev().enumerate().fold(String::new(), |mut all, (i, c)| {
        if i % 3 == 0 && i != 0 {
            all.push(',');
        }
        all.push(c);
        all
    });
    let sign = if n < 0 { "-" } else { "" };
    format!("{sign}{}", grouped.chars().rev().collect::<String>())
}

/// A foe as the game draws it, as large as whole dots allow in a box.
fn portrait(w: &mut Writer, face: Option<&Portrait>, [x, y, wide, high]: [f32; 4]) {
    let Some(face) = face else { return };
    let [width, height] = [face.width, face.height].map(|n| n as f32);
    let k = (wide / width).min(high / height).floor().max(1.0);
    let left = x + ((wide - k * width) / 2.0).floor();
    let top = y + ((high - k * height) / 2.0).floor();
    for (i, &dot) in face.dots.iter().enumerate().filter(|d| *d.1 != 0) {
        let i = i as i32;
        let at = [left + k * (i % face.width) as f32, top + k * (i / face.width) as f32];
        w.fill(at[0], at[1], k, k, face.colours[usize::from(dot)]);
    }
}

fn line(w: &mut Writer, words: &str, x: f32, colour: Option<Colour>) -> bool {
    w.para(words, Para { x, colour, ..Para::default() })
}

/// The guardian's strength and the fight with it, then every kind of foe here on a line of its own.
pub fn foes(w: &mut Writer, v: &Foes, power: i32, faces: &Portraits) -> bool {
    let level = match v.to_next {
        None => format!("Level {}, the highest", v.level),
        Some(to_next) => format!("Level {}, {} experience to level {}", v.level, number(to_next), v.level + 1),
    };
    let mut fits = w.heading(&level);
    w.gap(0.4);
    let falls = |harm: Option<i32>| match harm {
        None => "Its touch ends you at once".to_string(),
        Some(0) => "Its hit costs you no HP".into(),
        Some(harm) => format!("Its hit costs {harm} HP: you fall at hit {}", (v.hp + harm - 1) / harm),
    };
    let grave = |harm: Option<i32>| harm.is_none_or(|harm| harm * 4 >= v.hp);
    if let Some(g) = &v.guardian {
        let side = w.line() * 4.0;
        portrait(w, faces.0.get(&g.kind), [0.0, w.y, side, side]);
        let x = side + w.body() * 0.6;
        let top = w.y;
        let end = w.text("Guardian, strength ", x, top, Some(GOLD));
        w.text(&format!("{} / {}", g.hp, g.max), end, top, None);
        w.y += w.line();
        let bar = w.width() - x;
        let high = w.body() * 0.6;
        w.fill(x, w.y, bar, high, [0x5a, 0x20, 0x20, 255]);
        w.fill(x, w.y, bar * g.hp as f32 / g.max as f32, high, [0xff, 0x7a, 0x5c, 255]);
        w.y += w.line();
        let takes = |by: i32| format!("takes {by}: {} to go", (g.hp + by - 1) / by.max(1));
        fits &= line(w, &format!("A blow {}", takes(g.blow)), x, None);
        if g.thrust > g.blow {
            fits &= line(w, &format!("From above it {}", takes(g.thrust)), x, None);
        }
        fits &= line(w, &falls(g.harm), x, grave(g.harm).then_some(LOSS));
        w.y = w.y.max(top + side) + w.body() * 0.4;
        if let (Some(ring), Some(change)) = (&v.ring, g.at_zero) {
            let note = match change {
                AtZeroPower::BlowsHalved => format!("{ring}, {power} power left. At zero, your blows deal half damage."),
                AtZeroPower::Hit(hp) => format!("{ring}, {power} power left. At zero, a hit costs {hp} HP."),
            };
            fits &= w.say_in(&note, GOLD);
        }
    }
    if v.foes.is_empty() {
        return if v.guardian.is_none() { w.say("No foes here.") && fits } else { fits };
    }
    let cells = |f: &Line| {
        let of_blows = |n: i32| if f.blows.is_none() { String::new() } else { number(n) };
        [
            f.blows.map_or("none".into(), number),
            f.harm.map_or("all".into(), number),
            of_blows(f.experience),
            of_blows(f.gold),
            f.need.map_or_else(String::new, number),
        ]
    };
    let heads = ["Blows", "Harm", "Exp", "Gold", "To level"];
    let rows: Vec<_> = v.foes.iter().map(cells).collect();
    let picture = w.line() * 1.9;
    let wide: Vec<f32> = (0..heads.len())
        .map(|i| rows.iter().fold(w.measure(heads[i]), |most, row| most.max(w.measure(&row[i]))))
        .collect();
    let from = picture + w.measure("x9 ") + w.body() * 0.4;
    let spare = (w.width() - from - wide.iter().sum::<f32>()) / heads.len() as f32;
    if spare < w.body() * 0.3 {
        return false;
    }
    let ends: Vec<f32> = wide
        .iter()
        .scan(from, |end, wide| {
            *end += wide + spare;
            Some(*end)
        })
        .collect();
    for (head, &end) in heads.iter().zip(&ends) {
        w.right(head, end, w.y, Some(GOLD));
    }
    w.y += w.line();
    for (f, row) in v.foes.iter().zip(&rows) {
        portrait(w, faces.0.get(&f.kind), [0.0, w.y, picture, picture]);
        let y = w.y + (picture - w.body()) / 2.0;
        if f.count > 1 {
            w.text(&format!("x{}", f.count), picture + w.body() * 0.2, y, None);
        }
        for (c, words) in row.iter().enumerate() {
            w.right(words, ends[c], y, (c == 1 && grave(f.harm)).then_some(LOSS));
        }
        w.y += picture + w.body() * 0.15;
    }
    w.gap(0.2);
    let ring = v.ring.as_ref().map_or_else(String::new, |ring| format!(", with the {ring}"));
    fits &= w.say(&format!(
        "Blows to beat one and HP its hit costs, with what you wear now{ring}. To level: how many bring level {}.",
        v.level + 1
    ));
    fits && w.y <= w.height()
}

pub fn rings(w: &mut Writer, v: &Rings, guide: Guide) -> bool {
    let mut fits = w.heading(&format!("Ring power {} of 255", v.power));
    w.gap(0.4);
    let told: Vec<_> = v.rings.iter().zip(RINGS_AHEAD).filter(|(r, _)| r.owned || guide.rings).collect();
    if told.is_empty() {
        return w.say("You have no ring yet.") && fits;
    }
    for (r, [does, place]) in told {
        fits &= w.y + w.line() <= w.height();
        let name = if r.on { format!("{}, on", r.name) } else { r.name.clone() };
        let colour = if r.on { GAIN } else if r.owned { GOLD } else { SKY };
        w.text(&name, 0.0, w.y, Some(colour));
        if !r.owned {
            w.right(does, w.width(), w.y, None);
        } else if !r.now.is_empty() {
            w.right(&format!("lasts {}, full {}", r.now, r.full), w.width(), w.y, None);
        }
        w.y += w.line();
        let x = w.body() * 0.7;
        fits &= line(w, if r.owned { &r.does } else { place }, x, None);
        w.gap(0.15);
    }
    w.gap(0.1);
    w.say("Foes give 1 power each, guardians none.") && fits
}

pub fn goals(w: &mut Writer, v: &Story, guide: Guide) -> bool {
    let x = w.body() * 0.7;
    let open = v.done < v.total;
    let count = if open { format!("Next, {} of {} done", v.done, v.total) } else { "All done".into() };
    let mut fits = w.say_in(&count, GOLD);
    fits &= w.heading(&v.aim);
    w.gap(0.3);
    if open {
        if !guide.how {
            fits &= line(w, "Tap Show how for the way there and what to do.", x, None);
        } else {
            if let Some(way) = &v.way {
                fits &= line(w, way, x, Some(SKY));
            }
            for words in &v.how {
                fits &= line(w, words, x, None);
            }
        }
    }
    if guide.missed {
        w.gap(0.4);
        fits &= w.say_in("Easily missed", GOLD);
        if v.missed.is_empty() {
            fits &= line(w, "Nothing you can reach now.", x, None);
        }
        // The newest first, as many as fit in letters of this size; the rest come up as these are found.
        let mut left = v.missed.len();
        for m in v.missed.iter().rev() {
            let floor = w.height() - if left > 1 { w.line() } else { 0.0 };
            if !w.para(&format!("{}: {}.", m.name, m.r#where), Para { x, floor: Some(floor), ..Para::default() }) {
                break;
            }
            left -= 1;
        }
        if left != 0 {
            fits &= line(w, &format!("And {left} more."), x, None);
        }
    }
    fits
}
