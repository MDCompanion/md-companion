// SPDX-License-Identifier: GPL-3.0-only
//! The two pages: a card for each Viking, and the map with what is placed on it.

use super::read::{Marker, Viking};
use super::{Ask, Pages};
use mdpages::map::{At, Follow, Map, Open};
use mdpages::ui::{when, Colour, Own, Page, Pen};
use mdpages::{Act, Room};

pub type P<'a> = Page<'a, Act<Ask>>;

pub const STYLE: &str = "
.lv { height: 100%; width: 100%; box-sizing: border-box; display: flex; gap: calc(var(--mm) * 1.2); padding: var(--mm); font-size: calc(var(--mm) * 5.4); line-height: 1.4; color: #eef3fb; }
.lv.wait { padding: calc(var(--mm) * 4); }
.lv .card { flex: 1 1 0; min-width: calc(var(--mm) * 12); min-height: calc(var(--mm) * 12); box-sizing: border-box; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: calc(var(--mm) * 1.5); background: #1c2330; color: #eef3fb; border: 2px solid #39455a; border-radius: calc(var(--mm) * 2); }
.lv .card.on { background: #203843; border-color: #73ead8; }
.lv .name { font-size: calc(var(--mm) * 6.4); font-weight: bold; }
.lv .state { font-weight: bold; color: #73ead8; }
.lv .life, .lv .row { display: flex; gap: var(--mm); }
.lv .bag { display: flex; flex-direction: column; gap: var(--mm); }
.lv .heart { width: 100%; height: 100%; }
.lv .slot { display: flex; align-items: center; justify-content: center; background: #0d111a; border: 1px solid #526075; border-radius: var(--mm); }
.lv .keys { display: flex; flex-wrap: wrap; justify-content: center; column-gap: calc(var(--mm) * 2); font-weight: bold; line-height: 1.15; }
.lv .red { color: #ff8585; }
.lv .blue { color: #80bbff; }
.lv .yellow { color: #ffe078; }
.lv .exit { color: #8cf793; }
.lv .switch { color: #bbadff; }
.lv.map { flex-direction: column; font-size: calc(var(--mm) * 5); }
.lv .field { flex: 1 1 0; min-height: 0; background: #080b11; }
.lv .legend { flex: none; display: flex; flex-wrap: wrap; justify-content: center; column-gap: calc(var(--mm) * 3); font-weight: bold; }
.lv .foot { flex: none; display: flex; align-items: center; gap: calc(var(--mm) * 2); }
.lv .foot .legend { flex: 1 1 0; min-width: 0; }
.lv .tap { flex: none; min-height: calc(var(--mm) * 11); box-sizing: border-box; padding: 0 calc(var(--mm) * 2); white-space: nowrap; font-weight: bold; background: #1c2330; color: #eef3fb; border: 2px solid #39455a; border-radius: calc(var(--mm) * 2); }
.lv .tap.on { color: #73ead8; border-color: #73ead8; }
";

/// The box of the game's speeches round each card and button, a square line round each item slot, and its red behind the
/// Viking being played and a button that is on.
pub const LOOK: &str = "
.look .lv { color: var(--gs-text); padding: 0; }
.look .lv .card { background: var(--gs-back); color: var(--gs-text); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); }
.look .lv .tap { background: var(--gs-back); color: var(--gs-text); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); }
.look .lv .card.on .name, .look .lv .state { background: var(--gs-box); color: var(--gs-text); padding: 0 0.4em; }
.look .lv .tap.on { background: var(--gs-box); }
.look .lv .slot { background: var(--gs-back); border-color: var(--gs-text); border-radius: 0; }
.look .lv .field { background: var(--gs-back); }
";

const fn rgb(colour: u32) -> Colour {
    let [_, r, g, b] = colour.to_be_bytes();
    [r, g, b, 255]
}

const KEYS: [(&str, &str); 3] = [("Red key", "red"), ("Blue key", "blue"), ("Yellow key", "yellow")];
const KEY_COLOURS: [Colour; 3] = [rgb(0xff8585), rgb(0x80bbff), rgb(0xffe078)];
/// An item's number is a key from here on, red, blue and yellow.
const FIRST_KEY: i32 = 6;

fn wait(p: &mut P, words: &str) {
    p.say("div", &["lv", "wait"], words);
}

/// One of three hearts, two health to each.
fn heart(pen: &mut Pen, fill: i32) {
    const HALF: [[f32; 2]; 6] = [[50.0, 20.0], [34.0, 4.0], [12.0, 4.0], [0.0, 20.0], [0.0, 47.0], [50.0, 96.0]];
    let side = pen.width.min(pen.height) / 100.0;
    let colour = |health: i32| if fill >= health { rgb(0xff697b) } else { rgb(0x475269) };
    let left = HALF.map(|[x, y]| [x * side, y * side]);
    // The whole heart, then its left half over it: two halves side by side would leave a seam.
    let mut whole = left.to_vec();
    whole.extend(HALF.iter().rev().skip(1).take(4).map(|&[x, y]| [(100.0 - x) * side, y * side]));
    pen.polygon(&whole, colour(2));
    pen.polygon(&left, colour(1));
}

fn card<'a>(pages: &'a Pages, p: &mut P<'a>, room: Room<'a>, n: usize, viking: &'a Viking) {
    // The bag takes most of a card's width, and no more than 37 mm.
    let wide = (room.width / 3.0 * 0.8).min(37.0 * room.unit);
    let side = (wide / 2.0 - room.unit).floor();
    let square = Own { width: Some(side), height: Some(side), ..Own::default() };
    let heart_side = (wide / 3.6).floor();
    let size = Own { width: Some(heart_side), height: Some(heart_side), ..Own::default() };
    p.button(&["card", when(viking.active, "on")], Act::Do(Ask::Switch(n as u8)), |p| {
        p.say("span", &["name"], viking.name);
        p.el("span", &["life"], |p| {
            for i in 0..3 {
                let fill = (viking.health - 2 * i).clamp(0, 2);
                p.sized("span", &[], size, |p| p.drawing(&["heart"], move |pen| heart(pen, fill)));
            }
        });
        p.el("span", &["bag"], |p| {
            for row in 0..2 {
                p.el("span", &["row"], |p| {
                    for j in row * 2..row * 2 + 2 {
                        p.sized("span", &["slot"], square, |p| {
                            if viking.items[j] == 0 {
                                return;
                            }
                            let picture = pages.icons[n * 4 + j].as_ref().and_then(|(name, _)| room.picture(name));
                            match picture {
                                Some(picture) => p.picture(&[], picture, side * 0.9, side * 0.9),
                                None => p.text("●"),
                            }
                        });
                    }
                });
            }
        });
        let mut carried: Vec<usize> = Vec::new();
        for key in viking.items.iter().filter_map(|&item| usize::try_from(item - FIRST_KEY).ok().filter(|&k| k < 3)) {
            if !carried.contains(&key) {
                carried.push(key);
            }
        }
        if !carried.is_empty() {
            p.el("span", &["keys"], |p| carried.iter().for_each(|&k| p.say("span", &[KEYS[k].1], KEYS[k].0)));
        }
        let state = if viking.health == 0 { "Out" } else if viking.active { "Active" } else { "Select" };
        p.say("span", &[when(viking.active, "state")], state);
    });
}

pub fn vikings<'a>(pages: &'a Pages, room: Room<'a>, p: &mut P<'a>) {
    let Some(seen) = &pages.seen else { return wait(p, "Waiting for the Vikings…") };
    p.el("div", &["lv"], |p| {
        for (n, viking) in seen.party.iter().enumerate() {
            card(pages, p, room, n, viking);
        }
    });
}

/// A square with a letter, or a disc for a Viking.
fn sign(pen: &mut Pen, [x, y]: [f32; 2], radius: f32, words: &str, colour: Colour, round: bool) {
    let edge = rgb(0x111623);
    if round {
        pen.circle(x, y, radius, radius, colour);
        pen.circle(x, y, radius, 2.0, edge);
    } else {
        let side = radius * 1.5;
        pen.fill(x - side / 2.0 - 2.0, y - side / 2.0 - 2.0, side + 4.0, side + 4.0, edge);
        pen.fill(x - side / 2.0, y - side / 2.0, side, side, colour);
    }
    let size = radius * 1.15;
    let width = pen.width_of(words, size);
    pen.text(words, x - width / 2.0, y + size * 0.35, size, rgb(0x101421));
}

fn letter(kind: &str) -> &str {
    if kind == "Exit" { "→" } else { &kind[..1] }
}

fn marks(pen: &mut Pen, at: &At, markers: &[Marker], party: &[Viking], unit: f32) {
    let radius = (3.2 * unit).min(pen.width / 26.0).max(14.0);
    let place = |x: i32, y: i32| at.to([x as f32, y as f32]);
    for m in markers {
        let colour = match m.colour {
            Some(key) => KEY_COLOURS[key as usize],
            None if m.kind == "Exit" => rgb(0x8cf793),
            None => rgb(0xbbadff),
        };
        sign(pen, place(m.x, m.y), radius, letter(m.kind), colour, false);
    }
    // The one being played on top.
    for active in [false, true] {
        for v in party.iter().filter(|v| v.active == active) {
            let colour = if active { rgb(0x73ead8) } else { rgb(0xf1f5ff) };
            sign(pen, place(v.x, v.y), radius, &v.name[..1], colour, true);
        }
    }
}

pub fn map<'a>(pages: &'a Pages, room: Room<'a>, p: &mut P<'a>) {
    let Some(seen) = &pages.seen else { return wait(p, "Start a level to see this.") };
    let level = format!("{}#", pages.number);
    let Some(picture) = pages.map.picture().filter(|p| p.key.starts_with(&level)) else { return wait(p, "Drawing the map…") };
    // The Vikings are always there; all else on the map only when asked for.
    let markers: &[Marker] = if pages.marks { &seen.markers } else { &[] };
    p.el("div", &["lv", "map"], |p| {
        p.grip(&["field"], Act::Do(Ask::Map), move |pen| {
            let target = seen.party.iter().find(|v| v.active).map(|v| [v.x as f32, v.y as f32]);
            let map = Map { follow: Follow::After(4.0), ..Map::new(&picture.key, &picture.land, target, Open::Fit) };
            pages.view.draw(pen, room.now, &map, |pen, at| marks(pen, at, markers, &seen.party, room.unit));
        });
        p.el("div", &["foot"], |p| {
            p.el("div", &["legend"], |p| {
                // Each kind of thing the level has, once.
                for (n, m) in markers.iter().enumerate() {
                    if markers[..n].iter().all(|other| other.kind != m.kind) {
                        let colour = match m.kind {
                            "Exit" => "exit",
                            "Switch" => "switch",
                            _ => "",
                        };
                        p.say("span", &[colour], &format!("{} {}", letter(m.kind), m.kind));
                    }
                }
            });
            let words = if pages.marks { "Hide marks" } else { "Show marks" };
            p.button(&["tap", when(pages.marks, "on")], Act::Do(Ask::Marks), |p| p.text(words));
        });
    });
}
