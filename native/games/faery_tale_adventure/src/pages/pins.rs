// SPDX-License-Identifier: GPL-3.0-only
//! A bearing to the same pin the outdoor map draws, even when it is off the screen.

use super::{Ask, Pages, P};
use crate::memory::{VIEW_H, VIEW_W};
use crate::view::{Seen, Spot};
use crate::world::{World, INSIDE_Y, SQUARE};
use mdpages::Act;

pub(super) struct Pin {
    pub id: i32,
    name: String,
    at: [i32; 2],
}

/// At doors the hero and the picture can briefly belong to different maps.
pub(super) fn outdoors(v: &Seen) -> bool {
    v.on && !v.dead && v.figures.is_some()
        && (0..INSIDE_Y).contains(&v.hero.x) && (0..INSIDE_Y).contains(&v.hero.y)
        && (v.view.x..v.view.x + VIEW_W).contains(&v.hero.x)
        && (v.view.y..v.view.y + VIEW_H).contains(&v.hero.y)
}

impl Pages {
    pub(super) fn pins<'a>(&'a self, world: &'a World, v: &'a Seen) -> impl Iterator<Item = Pin> + 'a {
        // The view can lag a rewind. Use only discoveries still in the current map.
        let found = if outdoors(v) { v.found.as_slice() } else { &[] };
        found.iter().filter_map(move |f| {
            let fact = (f.y as u32) << 16 | f.x as u32;
            if !self.fog.explored().knows(fact) {
                return None;
            }
            let place = world.place(f.x, f.y)?;
            // Large regions have a label where first entered but no pin.
            Some(Pin { id: place.id, name: place.name, at: place.middle? })
        })
    }
}

/// Clockwise from north. World rows increase to the south.
pub(super) fn octant(east: i32, north: i32) -> Option<usize> {
    if east == 0 && north == 0 {
        return None;
    }
    let eighths = (f64::from(east).atan2(f64::from(north)) / std::f64::consts::FRAC_PI_4).round() as i32;
    Some(eighths.rem_euclid(8) as usize)
}

impl Pin {
    pub(super) fn bearing(&self, hero: Spot) -> String {
        let (east, north) = (self.at[0] - hero.x, hero.y - self.at[1]);
        let Some(i) = octant(east, north) else { return format!("At the {} pin", self.name) };
        let direction = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][i];
        let squares = f64::from(east).hypot(f64::from(north)) / f64::from(SQUARE);
        let distance = if squares < 0.1 { "<0.1".to_string() } else { format!("{squares:.1}") };
        let unit = if distance == "1.0" { "square" } else { "squares" };
        format!("To {} pin · {direction} · {distance} map {unit}", self.name)
    }
}

pub(super) fn bar(p: &mut P, text: &str, button: &str, action: Ask) {
    p.el("div", &["ft-bearing"], |p| {
        p.say("span", &[], text);
        p.button(&[], Act::Do(action), |p| p.text(button));
    });
}
