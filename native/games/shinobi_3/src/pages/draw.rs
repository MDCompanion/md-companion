// SPDX-License-Identifier: GPL-3.0-only

use super::{Ask, Pages, P};
use crate::status::{Arms, Ground, Point, Seen, Stats};
use mdpages::map::{At, Follow, Folding, Map, Open};
use mdpages::ui::{when, Colour, Own, Pen};
use mdpages::{Act, Room};

/// A kind of crate: what the map writes on it and what the key says.
struct Holds {
    mark: &'static str,
    text: &'static str,
    fill: Colour,
    class: &'static str,
}

const fn holds(mark: &'static str, text: &'static str, fill: [u8; 3], class: &'static str) -> Holds {
    Holds { mark, text, fill: [fill[0], fill[1], fill[2], 255], class }
}

/// By what a crate holds.
const HOLDS: [Holds; 8] = [
    holds("5", "Shuriken", [0xe8, 0xe8, 0xe8], "f0"),
    holds("20", "Shuriken", [0xff, 0xe2, 0x5b], "f1"),
    holds("P", "Power pack", [0xff, 0xa0, 0x4d], "f2"),
    holds("UP", "Extra life", [0x5d, 0xff, 0x8a], "f3"),
    holds("N", "Ninjitsu", [0x6f, 0xe0, 0xff], "f4"),
    holds("+4", "Life", [0xff, 0x9a, 0xde], "f5"),
    holds("+", "Full life", [0xff, 0x9a, 0xde], "f6"),
    holds("!", "Bomb", [0xff, 0x6a, 0x5a], "f7"),
];
const DOOR: Colour = [255; 4];
const WAY: Colour = [0x5d, 0xff, 0x8a, 255];
const PATH: Colour = [0x7e, 0xd3, 0xc6, 255];
const HURT: Colour = [0xff, 0x86, 0x78, 255];
const RING: Colour = [0xff, 0x4a, 0x3d, 255];
const BLACK: Colour = [0, 0, 0, 255];
const WHITE: Colour = [255; 4];
/// Between two rows of a folded scene, and the frame of the console's picture on the trail.
const SEAM: Colour = [0x91, 0xa3, 0xb6, 255];
/// The marks' letters, in layout units: Size 4 on the handheld's second screen.
const LETTER: f32 = 5.2;
/// Seconds until the map goes back to the player after it was dragged or pinched.
const HOLD: f64 = 4.0;
/// The status display covers this much of the picture, and the player's place in work RAM is at their feet.
const FEET: i32 = 24;

pub fn status(p: &mut P, stats: Option<Stats>) {
    p.el("div", &["shi"], |p| {
        let Some(s) = stats else { return p.text("Waiting for a round") };
        p.say("strong", &[], &format!("Round {}", s.round));
        let row = |p: &mut P, name: &str, value: String| {
            p.el("div", &["row"], |p| {
                p.say("span", &[], name);
                p.say("b", &[], &value);
            });
        };
        row(p, "Health", format!("{} / {}", s.health, s.max));
        p.el("div", &["meter"], |p| {
            let low = when(4 * s.health <= s.max, "low");
            p.sized("i", &[low], Own::percent(100.0 * s.health as f32 / s.max as f32), |_| {});
        });
        row(p, "Lives left", s.lives.to_string());
        row(p, "Shuriken", s.stars.to_string());
        row(p, "Ninjitsu", s.magic.to_string());
    });
}

/// Points a hit takes, as you are and with the power pack.
const HARMS: [[&str; 3]; 5] = [
    ["Shuriken", "1", "3"],
    ["Sword", "1", "3"],
    ["Eight shuriken", "8 x 1", "8 x 3"],
    ["Running slash", "3", "3"],
    ["Dive kick", "1", "1"],
];
const JITSU: [[&str; 2]; 4] = [
    ["Ikazuchi", "Lightning takes 4 hits for you"],
    ["Kariu", "Fire: 8 to all in the picture"],
    ["Fushin", "You jump half as high again"],
    ["Mijin", "8 to all, and full life. Costs 1 of your lives, no ninjitsu"],
];

pub fn weapons(p: &mut P, arms: Option<Arms>) {
    let Some(a) = arms else {
        return p.el("div", &["shi"], |p| p.text("Waiting for a round"));
    };
    p.el("div", &["shi", "shi-text"], |p| {
        p.el("div", &["harm"], |p| {
            p.say("h3", &[], "Harm per hit");
            p.say("h3", &["n", when(!a.power, "is")], "Plain");
            p.say("h3", &["n", when(a.power, "is")], "Power");
            for [name, plain, power] in HARMS {
                p.say("span", &[], name);
                p.say("span", &["n", when(!a.power, "is")], plain);
                p.say("span", &["n", when(a.power, "is")], power);
            }
        });
        let note = if a.power {
            "Power pack on: the next hit costs it, not your life."
        } else {
            "The power pack also takes the next hit for you."
        };
        p.say("p", &["say"], note);
        p.say("h3", &[], &format!("Ninjitsu: {} left", a.magic));
        for (n, [name, does]) in JITSU.into_iter().enumerate() {
            // What the chosen one says of this moment, when there is more to say.
            let more = match n {
                0 if a.shield > 0 => Some(format!("{} hit{} left", a.shield, if a.shield == 1 { "" } else { "s" })),
                3 if a.lives == 0 => Some("Your last life: it ends the game".to_string()),
                _ => None,
            };
            p.el("div", &["jitsu", when(n == a.chosen, "is")], |p| {
                p.say("span", &["name"], &format!("{name}: "));
                p.el("span", &["say"], |p| {
                    p.text(does);
                    if let Some(more) = &more {
                        p.text(". ");
                        p.say("em", &[], more);
                    }
                });
            });
        }
    });
}

pub fn moves(p: &mut P, arms: Option<Arms>) {
    let Some(Arms { buttons: [_, attack, jump], .. }) = arms else {
        return p.el("div", &["shi"], |p| p.text("Waiting for a round"));
    };
    let a = format!("Attack ({attack})");
    let j = format!("Jump ({jump})");
    let all = [
        ("Run", "Tap left or right twice and hold it".to_string()),
        ("Running slash", format!("{a} while you run. Nothing hurts you as it starts")),
        ("Dive kick", format!("In the air, hold Down and press {a}")),
        ("Double jump", format!("Jump to a side, {j} again at the top")),
        ("Eight shuriken", format!("{a} in a double jump. Uses 8")),
        ("Wall jump", format!("Jump at a wall, keep holding towards it, {j} again as you touch it")),
        ("Block", format!("Hold {a} and face it. Stops some weapons, not all")),
        ("Ropes", format!("Hold Up as you jump to grab one. Down and {j} to drop")),
    ];
    p.el("div", &["shi", "shi-text"], |p| {
        for (name, how) in &all {
            p.el("div", &["move"], |p| {
                p.say("span", &["name"], &format!("{name}: "));
                p.say("span", &["say"], how);
            });
        }
    });
}

/// The page "Trail": the scene's map, or, where the ground goes round and round, the movement alone.
pub fn trail<'a>(pages: &'a Pages, seen: &'a Seen, room: Room<'a>, p: &mut P<'a>) {
    if let (Some(_), Some(ground)) = (seen.camera, &seen.ground) {
        return map(pages, seen, ground, room, p);
    }
    p.el("div", &["shi"], |p| {
        let Some(camera) = seen.camera else {
            return p.text("Start a round to see the map and your path.");
        };
        p.say("strong", &[], "Movement trail");
        p.drawing(&["room"], move |pen| {
            // 640 x 448 pixels of the game, the console's picture in the middle.
            let scale = (pen.width / 640.0).min(pen.height / 448.0);
            let origin = [(pen.width - 640.0 * scale) / 2.0, (pen.height - 448.0 * scale) / 2.0];
            let at = |x: i32, y: i32| [origin[0] + (x - camera.x + 160) as f32 * scale, origin[1] + (y - camera.y + 112) as f32 * scale];
            pen.fill(origin[0], origin[1], 640.0 * scale, 448.0 * scale, [0x0c, 0x14, 0x22, 255]);
            pen.edge(origin[0] + 160.0 * scale, origin[1] + 112.0 * scale, 320.0 * scale, 224.0 * scale, 3.0 * scale, SEAM);
            for two in seen.trail.windows(2) {
                pen.line(at(two[0].x, two[0].y), at(two[1].x, two[1].y), 4.0 * scale, PATH);
            }
            for hit in seen.trail.iter().filter(|t| t.hit) {
                let [x, y] = at(hit.x, hit.y);
                pen.fill(x - 6.0 * scale, y - 6.0 * scale, 12.0 * scale, 12.0 * scale, HURT);
            }
            if let Some(here) = seen.trail.last() {
                let [x, y] = at(here.x, here.y);
                pen.circle(x, y, 9.0 * scale, 4.0 * scale, WHITE);
            }
        });
        p.el("div", &["legend"], |p| {
            p.say("span", &["you"], "○ You");
            p.say("span", &["hurt"], "■ Health lost");
            p.say("span", &["view"], "□ Console view");
        });
    });
}

fn door_mark(to: i32) -> String {
    if to > 0 { to.to_string() } else { "E".into() }
}

fn map<'a>(pages: &'a Pages, seen: &'a Seen, ground: &'a Ground, room: Room<'a>, p: &mut P<'a>) {
    let key = format!("scene {}#", ground.scene);
    let picture = pages.builder.picture().filter(|picture| picture.key.starts_with(&key));
    let show = pages.show;
    let way = ground.doors.iter().find(|d| d.way).map(|d| door_mark(d.to));
    // The key under the map: a line for each kind of mark on it.
    let mut signs: Vec<(String, &str, &str)> = Vec::new();
    for (n, h) in HOLDS.iter().enumerate() {
        if ground.crates.iter().any(|c| c.holds as usize == n) && !signs.iter().any(|s| s.1 == h.text) {
            signs.push((h.mark.into(), h.text, h.class));
        }
    }
    if ground.doors.iter().any(|d| !d.way) {
        signs.push(("1".into(), "Door to room", "door"));
    }
    if let Some(way) = way {
        signs.push((way, "Way out", "way"));
    }
    p.el("div", &["shi", "shi-ground"], |p| {
        match picture {
            None => p.say("div", &["room"], "Drawing the map…"),
            Some(picture) => p.grip(&["room"], Act::Do(Ask::Map), move |pen| {
                let target = seen.trail.last().map(|t| {
                    [(t.x - ground.area.left) as f32, (t.y - ground.area.top - FEET).max(0) as f32]
                });
                let map = Map {
                    follow: Follow::After(HOLD),
                    fold: Folding::Always,
                    seam: SEAM,
                    ..Map::new(&picture.key, &picture.land, target, Open::Fit)
                };
                pages.view.draw(pen, room.now, &map, |pen, to| marks(pen, to, &room, seen, ground, show));
            }),
        }
        p.el("div", &["words"], |p| {
            p.el("div", &["bar"], |p| {
                let kind = if ground.doors.is_empty() { "part" } else { "room" };
                p.say("span", &[], &format!("Round {}, {kind} {}", ground.round, ground.part));
                if !signs.is_empty() {
                    let what = match (ground.doors.is_empty(), ground.crates.is_empty()) {
                        (true, _) => "crates",
                        (false, false) => "crates and doors",
                        (false, true) => "doors",
                    };
                    p.button(&[when(show, "on")], Act::Do(Ask::Show), |p| {
                        p.text(&format!("{} {what}", if show { "Hide" } else { "Show" }));
                    });
                }
            });
            if show && !signs.is_empty() {
                p.el("div", &["signs", "say"], |p| {
                    for (mark, text, class) in &signs {
                        p.el("span", &[], |p| {
                            p.say("i", &[class], mark);
                            p.text(text);
                        });
                    }
                });
            }
        });
    });
}

/// The console's picture, the way walked, the crates and doors, and the player.
fn marks(pen: &mut Pen, to: &At, room: &Room, seen: &Seen, ground: &Ground, show: bool) {
    let (ratio, letter) = (room.ratio, LETTER * room.unit);
    let area = ground.area;
    if let Some(camera) = seen.camera {
        to.frame(pen, [(camera.x - area.left) as f32, (camera.y - area.top) as f32, 320.0, 224.0], 2.0 * ratio, WHITE);
    }
    let on = |t: &Point| [(t.x - area.left) as f32, (t.y - area.top - FEET).max(0) as f32];
    for two in seen.trail.windows(2) {
        let (a, b) = (on(&two[0]), on(&two[1]));
        let (from, end) = (to.to(a), to.to(b));
        // A step that leads to another row of a folded scene is not drawn.
        let off = |axis: usize| (end[axis] - from[axis] - (b[axis] - a[axis]) * to.scale[axis]).abs() > 1.0;
        if !off(0) && !off(1) {
            pen.line(from, end, 3.0 * ratio, PATH);
        }
    }
    let half = letter * 0.25;
    for hit in seen.trail.iter().filter(|t| t.hit) {
        let [x, y] = to.to(on(hit));
        pen.fill(x - half, y - half, 2.0 * half, 2.0 * half, HURT);
    }
    if show {
        // The doors first: they keep their places.
        let doors = ground.doors.iter().map(|d| ([d.x, d.y], door_mark(d.to), if d.way { WAY } else { DOOR }));
        let crates = ground.crates.iter().filter_map(|c| {
            let h = HOLDS.get(c.holds as usize)?;
            Some(([c.x, c.y], h.mark.to_string(), h.fill))
        });
        signs(pen, to, ratio, letter, doors.chain(crates));
    }
    let Some(here) = to.target else { return };
    // A ring, so that nothing under it is lost.
    let [x, y] = to.to(here);
    for (colour, width) in [(BLACK, 7.0), (RING, 4.0)] {
        pen.circle(x, y, letter * 0.7 + width * ratio / 2.0, width * ratio, colour);
    }
}

/// Crates stand in piles: a mark that would cover another goes to the nearest free place beside or above it.
fn signs(pen: &mut Pen, to: &At, ratio: f32, letter: f32, all: impl Iterator<Item = ([i32; 2], String, Colour)>) {
    let mut near: Vec<(i32, i32)> = (-3..=3).flat_map(|i| (-3..=1).map(move |j| (i, j))).collect();
    near.sort_by_key(|&(i, j)| i * i + j * j);
    let (width, height) = (pen.width, pen.height);
    let mut placed: Vec<[f32; 3]> = Vec::new();
    for ([x, y], mark, fill) in all {
        let [px, py] = to.to([x as f32, y as f32]);
        let words = pen.width_of(&mark, letter);
        let w = (letter * 1.3).max(words + letter * 0.4);
        let h = letter * 1.25;
        let inside = |v: f32, size: f32, room: f32| v.min(room - size / 2.0).max(size / 2.0);
        let (px, py) = (inside(px, w, width), inside(py, h, height));
        let free = near
            .iter()
            .map(|&(i, j)| [px + i as f32 * (w + 4.0 * ratio), py + j as f32 * (h + 4.0 * ratio)])
            .find(|&[qx, qy]| {
                qx == inside(qx, w, width)
                    && qy == inside(qy, h, height)
                    && !placed.iter().any(|&[ox, oy, ow]| {
                        (ox - qx).abs() < (ow + w) / 2.0 + 3.0 * ratio && (oy - qy).abs() < h + 3.0 * ratio
                    })
            });
        let [px, py] = free.unwrap_or([px, py]);
        placed.push([px, py, w]);
        pen.fill(px - w / 2.0 - 2.0 * ratio, py - h / 2.0 - 2.0 * ratio, w + 4.0 * ratio, h + 4.0 * ratio, BLACK);
        pen.fill(px - w / 2.0, py - h / 2.0, w, h, fill);
        pen.text(&mark, px - words / 2.0, py + letter * 0.35, letter, BLACK);
    }
}
