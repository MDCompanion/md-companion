// SPDX-License-Identifier: GPL-3.0-only
//! The Map page: the whole battlefield, with every unit and a thin white box for what the console shows. It is dragged
//! and pinched, and goes back to the console's view by itself. A tap takes the game's view there; when the game cannot,
//! a line says why. As in the game it waits for the radar, unless the player chose otherwise.
//!
//! Until the game's own pictures are read, and when the simple look is chosen, the ground is drawn in plain colours, with a
//! key and two options behind one button.

use super::look::{Sight, P};
use crate::pages::land::SIMPLE;
use crate::pages::{Ask, Pages};
use crate::panels::{DuneMapView, SQUARE_PIXELS};
use mdpages::map::{At, Follow, Map, Open};
use mdpages::ui::{Colour, Land, Pen};
use mdpages::Act;
use std::sync::Arc;

pub const STYLE: &str = "
.dune { position: relative; display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; font-size: calc(var(--u) * 5); line-height: 1.2; }
.dune .map { width: 100%; height: 100%; }
.dune .controls, .dune .whole { position: absolute; bottom: 0; right: 0; max-width: 100%; }
.dune .controls { display: flex; flex-direction: column; align-items: end; max-height: 100%; }
.dune .options { display: flex; flex-direction: column; gap: calc(var(--u) * 0.6); padding: var(--u); background: #0b0d12; }
.dune button { min-height: calc(var(--u) * 12); box-sizing: border-box; border: 2px solid #333a4a; background: #1b202b; color: #dfe4ec; padding: 0 var(--u); }
.dune .key { display: flex; flex-direction: column; gap: calc(var(--u) * 0.6); line-height: 1.35; color: #c5cad6; }
.dune .key div { display: flex; align-items: center; gap: calc(var(--u) * 1.5); }
.dune .key .signs { flex: none; width: calc(var(--u) * 7); height: calc(var(--u) * 3.2); }
.dune .note { width: 100%; line-height: 1.35; color: #c5cad6; }
.dune .note.refused { position: absolute; top: 0; left: 0; width: auto; max-width: 100%; background: #0b0d12; color: #ffb38a; }
.dune .warn { position: absolute; top: 0; left: 0; max-width: 100%; color: #ffb38a; border-color: #ffb38a; }
";

pub const LOOK: &str = "
.look .dune { color: var(--gs-text); }
.look .dune button { background: var(--gs-back); color: var(--gs-text); border-color: var(--gs-sand); }
.look .dune .options { background: var(--gs-back); }
.look .dune .note, .look .dune .key { color: var(--gs-sand); }
.look .dune .note.refused { color: #ffb38a; }
.look .dune button.warn { color: #ffb38a; border-color: #ffb38a; }
";

const WHITE: Colour = [255, 255, 255, 255];
/// Your unit, another's unit, your building, another's building.
const MARKS: [Colour; 4] = [[0x4f, 0xc3, 0xff, 255], [0xff, 0x40, 0x40, 255], [0x2a, 0x7f, 0xff, 255], [0xc0, 0x20, 0x20, 255]];
/// What the simple map shows round the console's view when it is near, in squares.
const NEAR: [f32; 2] = [16.0, 12.0];
/// Seconds from the last touch until the map goes back to the console's view.
const HOLD: f64 = 5.0;

/// The key holds the size of the map's box, so that a resized map starts afresh.
fn key_of(s: &Sight, look: &str, pen: &Pen) -> String {
    format!("{look}{}{}x{}", s.views.place, pen.width, pen.height)
}

/// The battlefield in the game's own pictures.
fn art(pen: &mut Pen, s: &Sight, land: &Arc<Land>) {
    let screen = s.views.screen;
    let target = screen.map(|r| [(r.x + r.width / 2.0) as f32, (r.y + r.height / 2.0) as f32]);
    let key = key_of(s, "", pen);
    let map = Map { follow: Follow::After(HOLD), ..Map::new(&key, land, target, Open::Fit) };
    s.pages.view.draw(pen, s.room.now, &map, |pen, at| {
        let Some(r) = screen else { return };
        let part = [r.x, r.y, r.width, r.height].map(|v| v as f32);
        at.frame(pen, part, (0.25 * s.room.unit).round().max(1.0), WHITE);
    });
}

/// Units as dots and buildings as whole squares, on the simple ground.
fn marks(pen: &mut Pen, at: &At, map: &DuneMapView, square: f32) {
    let cell = square * at.scale[0];
    let edge = (cell / 6.0).round().max(1.0);
    for (i, mark) in (0..).zip(map.marks.bytes()).filter(|(_, mark)| *mark != b'0') {
        let corner = |x: i32, y: i32| at.to([x as f32 * square, y as f32 * square]).map(f32::round);
        let (x, y) = (i % map.width, i / map.width);
        let ([x0, y0], [x1, y1]) = (corner(x, y), corner(x + 1, y + 1));
        let inset = if mark < b'3' { edge } else { 0.0 };
        pen.fill(x0 + inset, y0 + inset, x1 - x0 - 2.0 * inset, y1 - y0 - 2.0 * inset, MARKS[usize::from(mark - b'1') % MARKS.len()]);
    }
    if let Some(v) = map.view {
        at.frame(pen, [v.x, v.y, v.width, v.height].map(|v| v as f32 * square), edge, WHITE);
    }
}

fn simple(pen: &mut Pen, s: &Sight, land: &Arc<Land>) {
    let square = (SQUARE_PIXELS / SIMPLE) as f32;
    let view = &s.views.map;
    let target = view.view.map(|v| [(v.x + v.width / 2.0) as f32 * square, (v.y + v.height / 2.0) as f32 * square]);
    let near = (pen.width / NEAR[0]).min(pen.height / NEAR[1]) / square;
    let open = if s.pages.near { Open::At(near) } else { Open::Fit };
    let key = key_of(s, "simple ", pen);
    let map = Map { follow: Follow::After(HOLD), ..Map::new(&key, land, target, open) };
    s.pages.view.draw(pen, s.room.now, &map, |pen, at| marks(pen, at, view, square));
}

/// The signs of the simple map: a dot is a unit, a square a building, the white box what the console shows.
fn key(p: &mut P) {
    let mut row = |words: &str, colours: Option<[Colour; 2]>| {
        p.el("div", &[], |p| {
            p.ornament(&["signs"], move |pen| {
                let side = pen.height;
                match colours {
                    Some([unit, building]) => {
                        pen.circle(side / 2.0, side / 2.0, side / 2.0, 0.0, unit);
                        pen.fill((side * 1.2).round(), 0.0, side.round(), side, building);
                    }
                    None => pen.edge(0.0, 0.0, side.round(), side, (side / 8.0).round().max(1.0), WHITE),
                }
            });
            p.say("span", &[], words);
        });
    };
    row("Yours", Some([MARKS[0], MARKS[2]]));
    row("Others'", Some([MARKS[1], MARKS[3]]));
    row("Original view", None);
}

fn controls(p: &mut P, pages: &Pages) {
    p.el("div", &["controls"], |p| {
        if pages.options {
            p.el("div", &["options"], |p| {
                p.button(&[], Act::Do(Ask::Zoom), |p| p.text(if pages.near { "Zoom: near the view" } else { "Zoom: whole map" }));
                p.button(&[], Act::Do(Ask::Ground), |p| p.text(if pages.all_ground { "Ground: shown" } else { "Ground: as the game" }));
                p.el("div", &["key"], key);
            });
        }
        p.button(&[], Act::Do(Ask::Options), |p| p.text("Options"));
    });
}

pub fn map<'a>(p: &mut P<'a>, s: Sight<'a>) {
    let (views, pages) = (s.views, s.pages);
    let mission = views.map.on;
    let no_radar = mission && pages.waits_for_radar(views);
    p.el("div", &["dune"], |p| {
        let note = if no_radar {
            "No radar: build an Outpost and keep it powered."
        } else if !mission {
            "No mission: the map shows during one."
        } else {
            &pages.map_note
        };
        let ready = mission && !no_radar;
        if ready {
            if let Some(land) = pages.art() {
                p.grip(&["map"], Act::Do(Ask::Map), move |pen| art(pen, &s, land));
                if pages.view.is_near(&views.place) {
                    p.button(&["whole"], Act::Do(Ask::WholeMap), |p| p.text("Whole map"));
                }
            } else if let Some(simple_map) = &pages.simple {
                p.grip(&["map"], Act::Do(Ask::Map), move |pen| simple(pen, &s, &simple_map.land));
                controls(p, pages);
            }
        }
        if !note.is_empty() {
            p.say("div", &["note", if ready { "refused" } else { "" }], note);
        }
        // The most urgent warning; a tap takes the view there.
        if let Some(w) = views.warnings.first().filter(|_| mission && pages.map_note.is_empty()) {
            p.button(&["warn"], Act::Do(Ask::Show { x: w.x, y: w.y }), |p| p.text(&w.text));
        }
    });
}
