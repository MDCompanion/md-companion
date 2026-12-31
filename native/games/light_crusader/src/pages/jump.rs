// SPDX-License-Identifier: GPL-3.0-only
//! The Jump page shows floor heights and an estimated landing.

use super::{Ask, Sight, P};
use crate::jump::{reach, JumpView, CELLS, WALL};
use mdpages::map::Point;
use mdpages::ui::{Colour, Pen};

/// A height in the blocks the rooms are built of, 16 pixels each, to the half block.
fn blocks(pixels: i32) -> String {
    match (pixels.abs() + 4) / 8 {
        1 => "half a block".into(),
        2 => "1 block".into(),
        halves if halves % 2 == 0 => format!("{} blocks", halves / 2),
        halves => format!("{}.5 blocks", halves / 2),
    }
}

/// The two figures, each with a colour's name.
fn figures(v: &JumpView) -> [(String, &'static str); 2] {
    if v.swimming {
        return [("In the water".into(), ""), ("-".into(), "")];
    }
    if !v.airborne {
        return [("On the ground".into(), ""), (format!("About {} blocks", reach(v.high_jump) / 16), "")];
    }
    let when = format!("In {} frame{}", v.landing_frames, if v.landing_frames == 1 { "" } else { "s" });
    let (floor, colour) = match v.landing_delta {
        _ if v.landing_pit => ("A pit".into(), "pit"),
        4.. => (format!("{} up", blocks(v.landing_delta)), "up"),
        ..=-4 => (format!("{} down", blocks(v.landing_delta)), "drop"),
        _ => ("Same height".into(), ""),
    };
    [(when, if v.landing_pit { "pit" } else { "air" }), (floor, colour)]
}

pub fn jump<'a>(p: &mut P<'a>, s: Sight<'a>, v: &'a JumpView) {
    let whole = s.pages.whole_room;
    let room = s.views.map.as_deref().filter(|_| whole);
    let near = 0.0..f64::from(v.grid_size);
    let in_view = room.is_some() || (near.contains(&v.land_rel_x) && near.contains(&v.land_rel_y));
    p.el("div", &["lc"], |p| {
        p.el("div", &["pair"], |p| {
            // The landing is worked out ahead and can be off. The heading takes the line of the two names, so that the
            // plan keeps its size through a jump.
            if v.airborne {
                p.say("div", &["wide"], if in_view { "Estimated landing" } else { "Estimate off map" });
            }
            for (name, (words, colour)) in ["David", "Jump height"].into_iter().zip(figures(v)) {
                p.el("div", &["stat"], |p| {
                    if !v.airborne {
                        p.say("span", &[], name);
                    }
                    p.say("span", &["gold", colour], &words);
                });
            }
        });
        p.el("div", &["bar"], |p| super::guide_button(p, Ask::WholeRoom, whole, "Show whole room", "Show nearby tiles"));
        p.drawing(&["plan"], move |pen| plan(pen, v, room, in_view));
        let cue = if v.airborne && in_view { "Ring: estimate" } else { "Check the gap" };
        super::key(p, ["Gold: David", "Green: height only", cue, "Grey: level", "Brown: drop", "Red: pit", "Dark: high/wall"]);
    });
}

const DARK: Colour = [0x0b, 0x0d, 0x12, 255];
const DAVID: Colour = [0xf2, 0xd4, 0x88, 255];
const LANDING: Colour = [0x5c, 0xe1, 0xe6, 255];
const PIT: Colour = [0xff, 0x6b, 0x5e, 255];

/// Green compares height alone. A gap or obstacle may still be in the way.
fn tile(floor: i32, v: &JumpView) -> Colour {
    let [r, g, b] = match floor {
        0 => [0x7a, 0x1e, 0x2b],
        WALL.. => [0x14, 0x18, 0x22],
        _ if floor == v.floor_under => [0x33, 0x3d, 0x52],
        _ if floor < v.floor_under => [0x6e, 0x51, 0x28],
        _ if floor - v.floor_under <= reach(v.high_jump) => [0x28, 0x73, 0x53],
        _ => [0x1d, 0x22, 0x30],
    };
    [r, g, b, 255]
}

/// `room` has the heights of the whole room, which is drawn from wall to wall.
fn plan(pen: &mut Pen, v: &JumpView, room: Option<&[i32]>, in_view: bool) {
    let (w, h) = (pen.width, pen.height);
    pen.fill(0.0, 0.0, w, h, DARK);
    let (grid, wide, [left, top, cols, rows]) = match room {
        None => (&v.grid[..], v.grid_size, [0, 0, v.grid_size, v.grid_size]),
        Some(grid) => {
            let cells = (0..).zip(grid).filter(|(_, v)| **v < WALL).map(|(i, _): (i32, _)| [i % CELLS, i / CELLS]);
            let ends = cells.fold([CELLS, CELLS, 0, 0], |[a, b, c, d], [x, y]| [a.min(x), b.min(y), c.max(x), d.max(y)]);
            let [left, top] = [(ends[0] - 1).max(0), (ends[1] - 1).max(0)];
            (grid, CELLS, [left, top, (ends[2] + 2).min(CELLS) - left, (ends[3] + 2).min(CELLS) - top])
        }
    };
    if cols <= 0 || rows <= 0 {
        return;
    }
    // A grid turned by 45 degrees spans as many diamonds each way as half its two sides together.
    let n = (cols + rows) as f32 / 2.0;
    let half = ((w - 16.0) / n).min((h - 16.0) / n * 1.85) / 2.0;
    let half_high = half * 0.54;
    let at = |x: f64, y: f64| -> Point {
        let (x, y) = ((x - f64::from(left)) as f32 - cols as f32 / 2.0, (y - f64::from(top)) as f32 - rows as f32 / 2.0);
        [w / 2.0 + (x - y) * half, h / 2.0 + (x + y) * half_high]
    };
    let line = if room.is_some() { 0.5 } else { 1.0 };
    for y in top..top + rows {
        for x in left..left + cols {
            let [mx, my] = at(f64::from(x) + 0.5, f64::from(y) + 0.5);
            let (a, b) = (half - line, half_high - line * 0.54);
            pen.polygon(&[[mx, my - b], [mx + a, my], [mx, my + b], [mx - a, my]], tile(grid[(y * wide + x) as usize], v));
        }
    }

    let near = f64::from(v.grid_size / 2);
    let cell = |n: i32| f64::from(n) / 16.0;
    let hero = if room.is_some() { at(cell(v.x), cell(v.y)) } else { at(near + v.hero_sub_x, near + v.hero_sub_y) };
    let dot = (half_high * 0.55).clamp(6.0, 14.0);
    let mut lift = 0.0;
    if v.airborne {
        if in_view {
            let land = if room.is_some() { at(cell(v.landing_x), cell(v.landing_y)) } else { at(v.land_rel_x, v.land_rel_y) };
            let colour = if v.landing_pit { PIT } else { LANDING };
            dashed(pen, hero, land, colour);
            pen.circle(land[0], land[1], dot * 1.4 + 2.0, 4.0, colour);
        }
        // His shadow on the ground.
        pen.circle(hero[0], hero[1], dot * 0.8, 0.0, [0, 0, 0, 180]);
        if room.is_none() {
            lift = (v.height_above as f32 * 0.5).min(40.0);
        }
    }
    pen.circle(hero[0], hero[1] - lift, dot + 2.0, 0.0, DARK);
    pen.circle(hero[0], hero[1] - lift, dot, 0.0, DAVID);
}

fn dashed(pen: &mut Pen, from: Point, to: Point, colour: Colour) {
    const DASH: f32 = 7.0;
    let long = (to[0] - from[0]).hypot(to[1] - from[1]);
    let along = |t: f32| [0, 1].map(|i| from[i] + (to[i] - from[i]) * (t / long).min(1.0));
    for n in 0..(long / DASH / 2.0).ceil() as i32 {
        let t = n as f32 * DASH * 2.0;
        pen.line(along(t), along(t + DASH), 3.0, colour);
    }
}

#[cfg(test)]
mod tests {
    use super::blocks;

    #[test]
    fn heights_are_told_in_blocks() {
        assert_eq!([8, -16, 24, 45].map(blocks), ["half a block", "1 block", "1.5 blocks", "3 blocks"]);
    }
}
