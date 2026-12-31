// SPDX-License-Identifier: GPL-3.0-only
//! The stage in the game's own tiles, the player's place, the key from the status bar and the monks.

use crate::level::{playing, Stage, FIELD};
use crate::view::{Place, Reader, Tally};
use mdpages::artmap::{Builder, Facts, Pace};
use mdpages::console::{colour, is_dark, tile};
use mdpages::map::{At, Folding, Follow, Map, MapView, Open};
use mdpages::ui::{Gesture, Land, Look, Page, Pen};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style, Wanted};
use shared::watched::Watched;
use shared::Bytes;
use std::sync::Arc;

const STYLE: &str = "
.rw { display: flex; flex-direction: column; height: 100%; font-size: calc(var(--mm) * 5.4); line-height: 1.15; color: #fff; }
.rw-map { width: 100%; height: 100%; }
.rw-wait { padding: 1em; }
";
/// Pixels of the stage across the page when it is not shown in rows.
const ACROSS: f32 = 1024.0;
/// The dot of the player, in layout units.
const DOT: f32 = 2.1;

fn key(stage: i32) -> String {
    format!("stage {stage}")
}

pub struct Art;

impl Facts for Art {
    fn key(&mut self, c: &Console) -> String {
        key(c.ram.u16(0x14c4) as i32)
    }

    /// The part above the status bar: the rows below it are never shown.
    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        Stage::read(c.ram).map(|stage| [stage.end() as usize * 8, FIELD as usize])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        playing(c.ram).is_some()
    }

    /// The ground alone: the background moves at speeds of its own.
    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        Stage::read(c.ram).map_or(0, |stage| stage.foreground(c.ram, x, y) as u16)
    }
}

/// The ring on the status bar, drawn at one place in all the long stages ($B53B0). Keep the game's own
/// gold and silver halves, including when a life is lost or the key is spent. The ring says nothing about a gate's state.
fn ring(c: &Console, previous: Option<&Arc<Land>>) -> Option<Arc<Land>> {
    let vdp = c.vdp;
    if vdp.reg[12] != 0x81 || vdp.reg[18] != 0x96 || is_dark(vdp) {
        return None;
    }
    // The 320-pixel window has 64 cells per row. The key starts six pixels into column 21,
    // so its 32-pixel square spans five columns and four rows.
    let base = i32::from(vdp.reg[3] & 0x3c) << 10;
    let cells: [_; 20] = std::array::from_fn(|i| {
        let row = FIELD / 8 + i as i32 / 5;
        let column = 21 + i as i32 % 5;
        let entry = vdp.vram[..].u16(base + 128 * row + 2 * column) as u16;
        tile(&vdp.vram, entry).map(|dot| {
            let index = if dot == 0 { vdp.reg[7] & 0x3f } else { (entry >> 9 & 0x30) as u8 | dot };
            colour(vdp.cram[usize::from(index)])
        })
    });
    let pixel = |x: usize, y: usize| cells[y / 8 * 5 + (x + 6) / 8][y % 8 * 8 + (x + 6) % 8];
    if let Some(old) = previous {
        if (0..32).all(|y| (0..32).all(|x| old.pixel(x, y) == pixel(x, y))) {
            return Some(old.clone());
        }
    }
    Land::from_picture(32, 32, pixel).map(Arc::new)
}

/// The same in one line, for a map that fills the width: in the empty strip above it or below it, the larger of the two.
/// `end` is the far corner of the land. A narrow page leaves out the monks before the ring.
fn key_line(pen: &mut Pen, on: &At, end: [f32; 2], unit: f32, ring: &Arc<Land>, held: &str, tally: Tally) {
    let [_, top] = on.to([0.0, 0.0]);
    let [_, bottom] = on.to(end);
    let below = pen.height - bottom;
    let (from, high) = if below > top { (bottom, below) } else { (0.0, top) };
    let size = (high - 2.0 * unit).min(5.4 * unit);
    if size < 4.0 * unit {
        return;
    }
    let side = (high - unit).min(1.2 * size);
    let monks = format!("Monks {} of {}", tally.freed, tally.monks);
    let [label, word, count] = ["Key: ", held, monks.as_str()].map(|words| pen.width_of(words, size));
    let room = pen.width - 2.0 * unit;
    let key = label + word;
    let ringed = side + 1.5 * unit + key;
    let counted = ringed + 3.0 * unit + count;
    let (wide, with_ring, with_monks) = if counted <= room {
        (counted, true, true)
    } else if ringed <= room {
        (ringed, true, false)
    } else if key <= room {
        (key, false, false)
    } else {
        return;
    };
    let middle = from + high / 2.0;
    let base = middle + 0.35 * size;
    let mut x = (pen.width - wide) / 2.0;
    if with_ring {
        pen.land(ring, None, [x, middle - side / 2.0, side, side], [0, 0, 0, 255]);
        x += side + 1.5 * unit;
    }
    x = pen.text("Key: ", x, base, size, [255; 4]);
    x = pen.text(held, x, base, size, [0xff, 0xce, 0x60, 0xff]);
    if with_monks {
        pen.text(&monks, x + 3.0 * unit, base, size, [255; 4]);
    }
}

/// Use only empty space: beside the map, or else a line above or below it. Zooming in gives the whole page back to the
/// terrain. On a low page the monks are left out before the key. `end` is the far corner of the land.
fn show_key(pen: &mut Pen, on: &At, end: [f32; 2], unit: f32, ring: &Arc<Land>, tally: Tally) {
    let held = match tally.key {
        0 => "None",
        1 => "Half",
        _ => "Whole",
    };
    let [left, _] = on.to([0.0, 0.0]);
    let side = (left - 2.0 * unit).min(14.0 * unit);
    let title = pen.width_of("Key", 5.4 * unit);
    if side < 9.0 * unit || pen.height < side + 24.0 * unit || title > left - unit {
        return key_line(pen, on, end, unit, ring, held, tally);
    }
    let top = (pen.height - side) / 2.0;
    pen.text("Key", (left - title) / 2.0, top - 2.0 * unit, 5.4 * unit, [255; 4]);
    pen.land(ring, None, [(left - side) / 2.0, top, side, side], [0, 0, 0, 255]);
    let wide = pen.width_of(held, 4.0 * unit);
    if wide <= left - unit {
        pen.text(held, (left - wide) / 2.0, top + side + 5.0 * unit, 4.0 * unit, [0xff, 0xce, 0x60, 0xff]);
    }
    if pen.height < side + 34.0 * unit {
        return;
    }
    let count = format!("{} of {}", tally.freed, tally.monks);
    let monks = ["Monks", count.as_str()].map(|line| (line, pen.width_of(line, 4.0 * unit)));
    if monks.iter().all(|&(_, width)| width <= left - unit) {
        for (i, (line, width)) in monks.into_iter().enumerate() {
            let base = top + side + 11.0 * unit + i as f32 * 5.0 * unit;
            pen.text(line, (left - width) / 2.0, base, 4.0 * unit, [255; 4]);
        }
    }
}

/// The part the console shows as a white frame, and the player as a dot.
fn marks(pen: &mut Pen, on: &At, room: Room, at: &Place) {
    let ratio = room.ratio;
    for [x, y, w, h] in on.parts([at.screen_x, 0, 320, FIELD].map(|v| v as f32)) {
        pen.edge(x, y, w, h, 1.5 * ratio, [0xff, 0xff, 0xff, 0xff]);
    }
    let r = DOT * room.unit;
    let [x, y] = on.mark([at.x as f32, at.y as f32], r);
    pen.circle(x, y, r + 0.5 * ratio, 0.0, [0, 0, 0, 0xff]);
    pen.circle(x, y, r - 0.5 * ratio, 0.0, [0xff, 0x4a, 0x3d, 0xff]);
}

pub struct Pages {
    pub watched: Watched<Reader>,
    art: Builder<Art>,
    view: MapView,
    look: Option<Look>,
    ring: Option<Arc<Land>>,
}

impl Pages {
    pub fn new(ratio: f32, run: u32) -> Pages {
        Pages { watched: Watched::new(Reader), art: Builder::new(Art, Pace::default(), run), view: MapView::new(ratio), look: None, ring: None }
    }
}

/// The map is only dragged and pinched: nothing is pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Ask;

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.4, 6.0], look: &[] };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        if self.look.is_none() {
            self.look = crate::look::title(c);
        }
        self.art.after_frame(c);
        if self.watched.after_frame(c) {
            self.ring = match self.watched.seen().and_then(|seen| seen.at.as_ref()) {
                Some(at) if at.tally.is_some() => ring(c, self.ring.as_ref()),
                _ => None,
            };
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map")]
    }

    fn wanted(&self) -> Option<Wanted> {
        self.watched.seen()?.at.as_ref()?;
        Some(Wanted { page: "map", scene: "" })
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut Page<'a, Act<Ask>>) {
        let wait = |p: &mut Page<'a, Act<Ask>>, words| p.el("div", &["rw"], |p| p.say("div", &["rw-wait"], words));
        let Some(at) = self.watched.seen().and_then(|v| v.at.as_ref()) else {
            return wait(p, "Enter a stage.");
        };
        let stage = format!("{}#", key(at.stage));
        let Some(made) = self.art.picture().filter(|made| made.key.starts_with(&stage)) else {
            return wait(p, "Drawing the stage…");
        };
        p.el("div", &["rw"], |p| {
            p.grip(&["rw-map"], Act::Do(Ask), move |pen| {
                // A long stage shows whole in rows; a guardian's short one opens round the player.
                let map = Map {
                    follow: Follow::After(4.0),
                    fold: Folding::Far,
                    ..Map::new(&made.key, &made.land, Some([at.x as f32, at.y as f32]), Open::At(pen.width / ACROSS))
                };
                self.view.draw(pen, room.now, &map, |pen, on| {
                    if let (Some(ring), Some(tally)) = (&self.ring, at.tally) {
                        let end = [made.land.width() as f32, made.land.height() as f32];
                        show_key(pen, on, end, room.unit, ring, tally);
                    }
                    marks(pen, on, room, at);
                });
            });
        });
    }

    fn ask(&mut self, _ask: Ask, _kept: &mut Kept) -> Option<&'static str> {
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.art.reset();
        self.ring = None;
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
