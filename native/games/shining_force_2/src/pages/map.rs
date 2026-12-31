// SPDX-License-Identifier: GPL-3.0-only
//! The Map page: the place the force is in, drawn where the screen has shown it, with the leader's own sprite and the closed
//! chests on ground already seen, and the list of the places visited before.

use super::style::{button, Sight, P};
use super::Ask;
use crate::art::Art;
use crate::model::Map;
use crate::ram::BLOCK_PIXELS;
use crate::scene::rules_fit;
use crate::unread;
use mdpages::map::{Follow, Map as Shown, Open};
use mdpages::ui::{when, Colour, Pen};
use mdpages::Act;

/// The side of a square of the map in layout units: a place opens this large when all of it at once would leave the squares
/// smaller than the second.
const NEAR: f32 = 3.5;
const SMALL: f32 = 2.5;
const YELLOW: Colour = [0xff, 0xd8, 0x4a, 255];
const BLACK: Colour = [0, 0, 0, 255];

/// A closed chest, `size` pixels wide, round this point.
fn chest(pen: &mut Pen, x: f32, y: f32, size: f32) {
    let thick = (size / 9.0).round().max(1.0);
    let (left, top) = ((x - size / 2.0).round(), (y - size / 2.0).round());
    pen.fill(left - thick, top - thick, size + thick * 2.0, size + thick * 2.0, YELLOW);
    pen.fill(left, top, size, size, BLACK);
    let inner = size - thick * 2.0;
    pen.fill(left + thick, top + thick, inner, inner, [0xd9, 0x8a, 0x2a, 255]);
    pen.fill(left + thick, top + thick, inner, inner * 0.4, [0xb9, 0x66, 0x1c, 255]);
    pen.fill(left + thick, top + thick + (inner * 0.4).round(), inner, thick, [0x3a, 0x1c, 0x06, 255]);
}

fn list(p: &mut P, s: &Sight, shown: i32) {
    let here = s.live().map;
    let mut maps: Vec<(i32, &Map)> = s.model().maps.iter().map(|(n, m)| (*n, m)).filter(|(_, m)| m.last_at > 0).collect();
    maps.sort_by_key(|(n, m)| (*n != here, std::cmp::Reverse(m.last_at), *n));
    p.el("div", &["scroll"], |p| {
        p.el("div", &["places"], |p| {
            for (n, _) in maps {
                p.button(&["card", when(n == shown, "on")], Act::Do(Ask::Place(n)), |p| {
                    p.say("span", &["grow"], &s.map_label(n));
                    if n == here {
                        p.say("span", &["gold"], "Here");
                    }
                });
            }
        });
    });
}

pub fn map<'a>(p: &mut P<'a>, s: Sight<'a>) {
    let pages = s.pages;
    let Some((n, m)) = pages.place.shown.and_then(|n| Some((n, s.model().maps.get(&n)?))) else {
        return p.say("p", &[], unread::map(rules_fit(s.rom())));
    };
    if pages.place.listing {
        return list(p, &s, n);
    }
    let live = s.live();
    let me = live.position.filter(|_| live.map == n).or(m.last_position.map(|p| (p.x, p.y)));
    let side = BLOCK_PIXELS as f32;
    let middle = move |(x, y): (f64, f64)| [(x as f32 + 0.5) * side, (y as f32 + 0.5) * side];
    let closed: Vec<_> = s.c.shown.chests.get(&n).into_iter().flatten().filter(|c| !c.taken).map(|c| (c.x as f64, c.y as f64)).collect();
    let laid = &pages.laid;
    let key = n.to_string();
    let sprite = s.model().roster.get(&0).map(|m| crate::art::member_sprite(s.rom(), 0, m.class));
    let sprite = sprite.and_then(|n| s.room.picture(&Art::Sprite(n).name()));
    let (view, room) = (&pages.map, s.room);
    let large = |room: f32, squares: f32| room / squares >= SMALL * s.room.unit;
    let fits = large(room.width, laid.size[0]) && large(room.height, laid.size[1]);
    p.el("div", &["map"], |p| {
        let chests: Vec<_> = closed.iter().map(|&c| middle(c)).collect();
        p.grip(&[], Act::Do(Ask::Map), move |pen| {
            let Some(land) = &laid.land else { return };
            // Whole pixels of the screen to one of the game.
            let near = (NEAR * room.unit / side).round().max(1.0);
            let open = if fits || me.is_none() { Open::Fit } else { Open::At(near) };
            let map = Shown {
                unseen: laid.unseen.as_ref(),
                trim: true,
                follow: Follow::Never,
                ..Shown::new(&key, land, me.map(middle), open)
            };
            view.draw(pen, room.now, &map, |pen, at| {
                let size = (at.scale[0] * side).max(room.unit * 4.0);
                for &c in &chests {
                    let [x, y] = at.to(c);
                    chest(pen, x, y, (size * 0.62).round());
                }
                if let Some([x, y]) = at.target.map(|t| at.to(t)) {
                    if let Some(sprite) = sprite {
                        pen.picture(sprite, (x - size / 2.0).round(), (y - size / 2.0).round(), size.round(), size.round());
                    }
                    let (radius, thick) = (size * 0.62, (room.unit * 0.6).round().max(2.0));
                    pen.circle(x, y, radius + 1.0, thick + 2.0, BLACK);
                    pen.circle(x, y, radius, thick, YELLOW);
                }
            });
        });
        match closed.len() {
            0 => {}
            1 => p.say("div", &["told"], "1 chest left"),
            n => p.say("div", &["told"], &format!("{n} chests left")),
        }
        p.el("div", &["ctl"], |p| {
            button(p, &[], Ask::Places(true), "Places");
            // Nothing to choose between where all of the place is as large already.
            if pages.place.moved || me.is_some() && !fits {
                button(p, &[], Ask::Whole, if pages.place.whole || pages.place.moved { "Follow" } else { "Whole" });
            }
        });
    });
}
