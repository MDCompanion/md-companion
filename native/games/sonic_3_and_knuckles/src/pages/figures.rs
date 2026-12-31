// SPDX-License-Identifier: GPL-3.0-only
//! The pages Status, Heroes and Emeralds.

use super::{Sight, P};
use crate::act::{Guardian, Hero, Kind};
use crate::status::{ActView, Views, HEIGHT, WIDTH};
use mdpages::ui::{when, Colour, Own, Pen};

/// The hits a guardian has left, or those of two.
pub fn hits(all: &[Guardian]) -> String {
    all.iter().map(|g| g.hits.to_string()).collect::<Vec<_>>().join(" and ")
}

pub fn status(p: &mut P, v: &Views) {
    let foes = v.place.as_ref().map_or(&[][..], |place| &place.guardians);
    let act = v.act.as_ref();
    p.el("div", &["s3 status"], |p| {
        let Some(act) = act else { return p.text("Start an act to see its map and counters.") };
        // The game's letters have no middle dot.
        p.say("h2", &[], &act.place.replace(" · ", " "));
        p.el("div", &["numbers"], |p| {
            let (rings, lives) = (act.rings.to_string(), act.lives.to_string());
            for (label, value) in [("Rings", &rings), ("Time", &act.time), ("Lives", &lives)] {
                p.el("div", &[when(value == "0", "empty")], |p| {
                    p.say("span", &[], label);
                    p.say("b", &[], value);
                });
            }
        });
        if !foes.is_empty() {
            p.el("div", &["guard"], |p| {
                p.say("span", &[], "Guardian: hits left");
                p.say("b", &[], &hits(foes));
            });
        }
        let ground = Ground::of(act);
        p.drawing(&["round"], move |pen| ground.draw(pen));
        p.say("div", &["legend"], "White: You  Gold: Rings  Blue: Land");
    });
}

/// The ground round the hero, in cells.
struct Ground {
    /// Runs of cells with ground in them: left, row, length.
    runs: Vec<[i32; 3]>,
    rings: Vec<[f32; 2]>,
    hero: [f32; 2],
}

impl Ground {
    fn of(act: &ActView) -> Ground {
        let mut runs: Vec<[i32; 3]> = Vec::new();
        for (y, row) in act.rows.iter().enumerate() {
            for (x, _) in row.bytes().enumerate().filter(|&(_, cell)| cell == b'1') {
                match runs.last_mut() {
                    Some([left, of, long]) if *of == y as i32 && *left + *long == x as i32 => *long += 1,
                    _ => runs.push([x as i32, y as i32, 1]),
                }
            }
        }
        let place = |x: f64, y: f64| [x as f32, y as f32];
        Ground { runs, rings: act.dots.iter().map(|d| place(d.x, d.y)).collect(), hero: place(act.hero.x, act.hero.y) }
    }

    fn draw(&self, pen: &mut Pen) {
        let (width, height) = (WIDTH as f32, HEIGHT as f32);
        // A whole number of pixels to a cell.
        let unit = (pen.width / width).min(pen.height / height).floor().max(1.0);
        let (left, top) = (((pen.width - width * unit) / 2.0).floor(), ((pen.height - height * unit) / 2.0).floor());
        pen.within([left, top, width * unit, height * unit], |pen| {
            let [left, top] = [left, top].map(|n| n.max(0.0));
            pen.fill(left, top, width * unit, height * unit, [0x06, 0x15, 0x2d, 255]);
            for [x, y, long] in self.runs.iter().map(|run| run.map(|n| n as f32 * unit)) {
                pen.fill(left + x, top + y, long, unit, [0x35, 0x6a, 0x99, 255]);
            }
            let mut dot = |[x, y]: [f32; 2], colour: Colour, radius: f32| {
                let ([x, y], radius) = ([left + x * unit, top + y * unit], (unit * radius).max(2.0));
                let line = (unit * 0.2).max(1.0);
                pen.circle(x, y, radius + line / 2.0, 0.0, [0x05, 0x12, 0x28, 255]);
                pen.circle(x, y, radius - line / 2.0, 0.0, colour);
            };
            for &ring in &self.rings {
                dot(ring, [0xff, 0xda, 0x58, 255], 0.85);
            }
            dot(self.hero, [255; 4], 1.65);
        });
    }
}

struct Way {
    name: &'static str,
    press: &'static str,
    more: &'static str,
}

const HEROES: [Way; 3] = [
    Way { name: "Sonic", press: "A flash that hits all round him", more: "Only he has the shield moves" },
    Way { name: "Tails", press: "Flies up for 8 seconds", more: "Every press lifts him. He swims" },
    Way { name: "Knuckles", press: "Glides while you hold", more: "Climbs. Breaks walls. Jumps lower" },
];

/// What each is called in memory, its name, what it guards from, and what Sonic does with it.
const SHIELDS: [[&str; 4]; 3] = [
    ["fire", "Fire", "Fire and lava", "Dash ahead"],
    ["lightning", "Lightning", "Sparks. Draws rings", "Jump again"],
    ["bubble", "Bubble", "Air under water", "Bounce down"],
];

pub fn moves(p: &mut P, who: Option<&Hero>, jump: &str) {
    p.el("div", &["s3 moves"], |p| {
        p.say("h2", &[], "Press Jump again in the air");
        p.say("p", &[], &format!("Jump: {jump}"));
        p.el("div", &["heroes"], |p| {
            for (n, hero) in HEROES.iter().enumerate() {
                p.el("div", &[when(who.is_some_and(|who| who.hero == n as i32), "now")], |p| {
                    p.say("b", &[], hero.name);
                    p.say("span", &[], hero.press);
                    p.say("span", &[], hero.more);
                });
            }
        });
        p.el("div", &["shields"], |p| {
            for head in ["Shield", "Guards from", "Sonic does"] {
                p.say("b", &[], head);
            }
            for [id, words @ ..] in SHIELDS {
                let on = when(who.is_some_and(|who| who.shield == id), "now");
                for words in words {
                    p.say("span", &[on], words);
                }
            }
        });
        p.say("p", &[], "All three turn small shots away. Water puts out Fire and Lightning.");
    });
}

/// The seven stages' own colours, light and dark ($9D1E).
const GEMS: [[Colour; 2]; 7] = [
    [[0x44, 0xee, 0xaa, 255], [0x00, 0xaa, 0x00, 255]],
    [[0xee, 0xaa, 0x00, 255], [0xee, 0x44, 0x44, 255]],
    [[0xee, 0x88, 0xee, 255], [0x88, 0x00, 0x88, 255]],
    [[0x44, 0xaa, 0xee, 255], [0x00, 0x22, 0xaa, 255]],
    [[0xcc, 0xcc, 0xcc, 255], [0x66, 0x66, 0x66, 255]],
    [[0xee, 0x66, 0x88, 255], [0xaa, 0x22, 0x22, 255]],
    [[0x88, 0xcc, 0xee, 255], [0x44, 0x66, 0xee, 255]],
];
const GREY: [Colour; 2] = [[0xb8, 0xbc, 0xc4, 255], [0x70, 0x75, 0x7f, 255]];
const NO_GEM: Colour = [0x8f, 0xa6, 0xdd, 255];
/// The corners of a cut stone and of its light middle.
const STONE: [[f32; 2]; 5] = [[-0.5, -0.8], [0.5, -0.8], [1.0, -0.15], [0.0, 0.95], [-1.0, -0.15]];
const MIDDLE: [[f32; 2]; 5] = [[-0.5, -0.8], [0.5, -0.8], [0.45, -0.15], [0.0, 0.95], [-0.45, -0.15]];

const RINGS_FOR_FORM: i32 = 50;

/// The sentences under the emeralds: what form is next and what it asks.
fn form_words(v: &Views) -> Vec<String> {
    let (gems, who) = (&v.gems, v.hero.as_ref());
    let hero = who.map_or(0, |who| who.hero);
    let name = HEROES[hero as usize].name;
    if let Some(who) = who.filter(|who| who.form) {
        return vec![format!("{} rings left", who.rings), "One goes each second".into()];
    }
    if gems.next.is_empty() {
        return if hero == 1 {
            vec![format!("Super Tails: {} Super to go", 7 - gems.supers), "He wants all 7 Super Emeralds".into()]
        } else if gems.given {
            vec![format!("Hyper {name}: {} Super to go", 7 - gems.supers), "Until then there is no Super form".into()]
        } else {
            vec![format!("Super {name}: {} to go", 7 - gems.had)]
        };
    }
    let mut lines = vec![format!("{} {name}: {RINGS_FOR_FORM} rings", gems.next)];
    if let Some(who) = who {
        let short = RINGS_FOR_FORM - who.rings;
        lines.push(if short <= 0 {
            format!("You have {}. Jump and press again", who.rings)
        } else {
            format!("You have {}: {short} more", who.rings)
        });
        // Sonic's second press goes to a shield's own move first.
        if hero == 0 {
            let held = ["fire", "lightning", "bubble"].contains(&who.shield);
            lines.push(if held { "Not with this shield: its move comes first" } else { "Not with Fire. Lightning or Bubble on" }.into());
        }
    }
    lines
}

fn seven(pen: &mut Pen, each: [i32; 7], ratio: f32) {
    let step = pen.width / 4.0;
    for (n, state) in each.into_iter().enumerate() {
        // Four over three, so that they are large.
        let [x, y] = if n < 4 { [step * (n as f32 + 0.5), step * 0.43] } else { [step * (n as f32 - 3.0), step * 1.29] };
        let r = step * if state == 3 { 0.46 } else { 0.34 };
        let at = |corners: [[f32; 2]; 5]| corners.map(|[a, b]| [x + a * r, y + b * r]);
        if state != 0 {
            let [light, dark] = if state == 2 { GREY } else { GEMS[n] };
            pen.polygon(&at(STONE), dark);
            pen.polygon(&at(MIDDLE), light);
        }
        let corners = at(STONE);
        for (n, &corner) in corners.iter().enumerate() {
            pen.line(corner, corners[(n + 1) % 5], 3.0 * ratio, if state != 0 { [255; 4] } else { NO_GEM });
        }
    }
}

pub fn emeralds(p: &mut P, s: Sight) {
    let v = s.views;
    let spots = v.place.as_ref().filter(|_| s.pages.secrets()).map_or(&[][..], |place| &place.spots);
    let big: Vec<_> = spots.iter().filter(|spot| spot.kind == Kind::Big).collect();
    p.el("div", &["s3 gems"], |p| {
        let width = s.room.width.min(104.0 * s.room.unit).floor();
        let own = Own { width: Some(width), height: Some((width / 4.0 * 1.72).round()), ..Own::default() };
        let (each, ratio) = (v.gems.each, s.room.ratio);
        p.sized("div", &["seven"], own, |p| p.drawing(&["fill"], move |pen| seven(pen, each, ratio)));
        p.el("div", &["counts"], |p| {
            for (label, n) in [("Emeralds", v.gems.had), ("Super", v.gems.supers)] {
                p.el("div", &[], |p| {
                    p.say("span", &[], label);
                    p.say("b", &[], &format!("{n} of 7"));
                });
            }
        });
        for (n, line) in form_words(v).iter().enumerate() {
            p.say("p", &[when(n == 0, "lead")], line);
        }
        if !big.is_empty() {
            let left = big.iter().filter(|spot| spot.used != Some(true)).count();
            p.say("p", &[], &format!("Big rings here: {left} of {} left", big.len()));
        }
    });
}
