// SPDX-License-Identifier: GPL-3.0-only
//! The level's map with the hero, the ladders of the City and, when asked for, what the level waits for and where.

use super::{picture_name, Ask, Pages, P};
use crate::puzzles::{far, marks, At as Place, Mark, Spot};
use crate::status::{Guide, Seen};
use crate::wideview::{WIDTH, WINDOW};
use mdpages::artmap::Picture;
use mdpages::map::{At, Follow, Map, Open};
use mdpages::ui::{when, Colour, Pen, PictureId, Tap};
use mdpages::{Act, Room};

/// Level pixels across the map as it opens: a little under four screens of the game.
const ACROSS: f32 = 1200.0;
/// The marks' letters and how far a tap may miss, in layout units.
const LETTER: f32 = 4.6;
const REACH: f32 = 6.0;
const LETTERS: [&str; 8] = ["A", "B", "C", "D", "E", "F", "G", "H"];

const BLACK: Colour = [0, 0, 0, 255];
const WHITE: Colour = [255; 4];
const PUZZLE: Colour = [0xff, 0xe2, 0x5b, 255];
const SECRET: Colour = [0x8a, 0xdc, 0xff, 255];
const READY: Colour = [0x5d, 0xff, 0x8a, 255];
const NEED: Colour = [0xff, 0xa3, 0x5c, 255];
const LADDER: Colour = [0x70, 0xed, 0xff, 255];
const HERO: Colour = [0xff, 0xe0, 0x82, 255];

fn shown(v: &Seen) -> Vec<Mark> {
    marks(v.spots.iter().enumerate())
}

/// The mark and the spot the words are about: the one tapped, or else the one nearest the hero.
fn chosen(all: &[Mark], picked: Option<(Place, usize)>, hero: Place) -> Option<(usize, usize)> {
    let near = |to| (0..all.len()).min_by(|&a, &b| far(all[a].at, to).total_cmp(&far(all[b].at, to)));
    let tapped = picked.and_then(|(at, _)| near(at).filter(|&m| far(all[m].at, at) < 40.0));
    match (tapped, picked) {
        (Some(mark), Some((_, n))) => Some((mark, n % all[mark].spots.len())),
        _ => near(hero).map(|mark| (mark, 0)),
    }
}

fn ready(spot: &Spot) -> bool {
    spot.needs.iter().all(|n| n.ok)
}

/// What the drawing needs beyond the map.
struct Over<'a> {
    seen: &'a Seen,
    marks: Vec<Mark>,
    picked: Option<(Place, usize)>,
    pictures: Vec<(Place, PictureId, [f32; 2])>,
    /// The size of the letters and of the screen's own dot.
    letter: f32,
    ratio: f32,
}

fn place(at: &At, p: Place) -> [f32; 2] {
    at.to([p[0] as f32, p[1] as f32])
}

/// A line with a dark rim.
fn route(pen: &mut Pen, at: &At, a: Place, b: Place, colour: Colour, ratio: f32) {
    let (from, to) = (place(at, a), place(at, b));
    pen.line(from, to, 7.0 * ratio, BLACK);
    pen.line(from, to, 3.5 * ratio, colour);
}

fn disc(pen: &mut Pen, [x, y]: [f32; 2], r: f32, fill: Colour, words: &str, over: &Over) {
    pen.circle(x, y, r + over.ratio, 0.0, BLACK);
    pen.circle(x, y, r - over.ratio, 0.0, fill);
    if !words.is_empty() {
        let size = over.letter.round();
        let long = pen.width_of(words, size);
        pen.text(words, x - long / 2.0, y + size * 0.36, size, BLACK);
    }
}

/// The things' own pictures, the marks, and for the chosen one where its conditions are and where it happens.
fn guide(pen: &mut Pen, at: &At, over: &Over) {
    let (seen, px) = (over.seen, over.letter);
    let large = at.scale[0] > 0.5 * over.ratio;
    for &(spot, picture, [w, h]) in &over.pictures {
        let dot = (at.scale[0] * 1.6).round().max(1.0);
        let [x, y] = place(at, spot);
        let own = at.scale[0];
        pen.picture(picture, x - (dot - own) * w / 2.0, y - (dot - own) * h, dot * w, dot * h);
    }
    let size = if large { 0.62 } else { 0.4 } * px;
    for mark in &over.marks {
        let spots = || mark.spots.iter().map(|&n| &seen.spots[n]);
        let colour = if spots().any(ready) {
            READY
        } else if spots().any(|s| !s.secret) {
            PUZZLE
        } else {
            SECRET
        };
        let words = match mark.spots.len() {
            _ if !large => String::new(),
            1 => "?".to_string(),
            n => n.to_string(),
        };
        disc(pen, place(at, mark.at), size, colour, &words, over);
    }
    let Some((mark, n)) = chosen(&over.marks, over.picked, seen.hero()) else { return };
    let from = over.marks[mark].at;
    let spot = &seen.spots[over.marks[mark].spots[n]];
    if let (Some(leads), Some(to)) = (spot.leads, spot.to) {
        route(pen, at, to, leads, READY, over.ratio);
    }
    if let Some(to) = spot.to {
        route(pen, at, from, to, READY, over.ratio);
    }
    for need in spot.needs.iter().filter_map(|n| n.at) {
        route(pen, at, from, need, NEED, over.ratio);
    }
    // Badges beside the ring and beside each other, never one on top of another.
    let ring = place(at, from);
    let mut taken = vec![(ring, 1.15 * px)];
    let needs = spot.needs.iter().filter_map(|n| n.at).zip(LETTERS).map(|(at, letter)| (at, NEED, letter));
    let results = spot.to.map(|to| (to, READY, "!")).into_iter().chain(spot.leads.map(|to| (to, READY, ">")));
    for (to, colour, words) in needs.chain(results) {
        let r = 0.8 * px;
        let [x, y] = place(at, to);
        // At the edge, on the way there, when the place itself is out of sight.
        let held = [x.min(pen.width - px).max(px), y.min(pen.height - px).max(px)];
        let free = |q: [f32; 2], taken: &[([f32; 2], f32)]| taken.iter().all(|(t, size)| (t[0] - q[0]).hypot(t[1] - q[1]) >= size + r);
        let first = (held[1] - ring[1]).atan2(held[0] - ring[0]);
        let around = (0..6).flat_map(|away| (0..12).map(move |turn| (away, turn))).map(|(away, turn)| {
            let side = if turn % 2 != 0 { -1.0 } else { 1.0 };
            let angle = first + side * ((turn + 1) / 2) as f32 * std::f32::consts::PI / 6.0;
            let out = (2.0 + away as f32 * 0.8) * px;
            [ring[0] + angle.cos() * out, ring[1] + angle.sin() * out]
        });
        let inside = |q: &[f32; 2]| q[0] >= r && q[1] >= r && q[0] <= pen.width - r && q[1] <= pen.height - r;
        let best = if free(held, &taken) { held } else { around.filter(inside).find(|&q| free(q, &taken)).unwrap_or(held) };
        taken.push((best, r));
        disc(pen, best, r, colour, words, over);
    }
    for (width, colour) in [(9.0, BLACK), (5.0, WHITE)] {
        let thick = width * over.ratio;
        pen.circle(ring[0], ring[1], 1.05 * px + thick / 2.0, thick, colour);
    }
}

fn overlay(pen: &mut Pen, at: &At, over: &Over) {
    let (seen, dot) = (over.seen, over.ratio);
    for ladder in &seen.ladders {
        let (top, low) = (at.to([ladder.x as f32, ladder.top as f32]), at.to([ladder.x as f32, ladder.bottom as f32]));
        for side in [-3.0, 3.0] {
            pen.line([top[0] + side * dot, top[1]], [low[0] + side * dot, low[1]], 2.0 * dot, LADDER);
        }
        let mut rung = top[1] + 2.0 * dot;
        while rung < low[1] {
            pen.line([top[0] - 3.0 * dot, rung], [top[0] + 3.0 * dot, rung], 2.0 * dot, LADDER);
            rung += 5.0 * dot;
        }
    }
    if seen.guide.puzzles || seen.guide.secrets {
        guide(pen, at, over);
    }
    let [x, y] = place(at, seen.hero());
    pen.circle(x, y, 9.5 * dot, 0.0, BLACK);
    pen.circle(x, y, 8.0 * dot, 0.0, HERO);
}

/// The original 320 x 192 playfield above the counters when it fits the level and its key is on the page.
fn original_view(corner: Option<[i32; 2]>, size: [usize; 2], guide: Guide) -> Option<[f32; 4]> {
    let [x, y] = corner?;
    let fits = !guide.puzzles && !guide.secrets && x >= 0 && y >= 0
        && x + WIDTH <= size[0].min(i32::MAX as usize) as i32
        && y + WINDOW <= size[1].min(i32::MAX as usize) as i32;
    fits.then_some([x as f32, y as f32, WIDTH as f32, WINDOW as f32])
}

impl Pages {
    /// A tap that is no drag: the mark under it, and at another tap on the same one the next of its spots.
    pub(super) fn tap_map(&mut self, tap: Tap) {
        let (Some(at), Some(v)) = (self.view.place(tap.at), self.watched.seen()) else { return };
        let all = shown(v);
        let at = [at[0] as i32, at[1] as i32];
        let under = (0..all.len()).filter(|&m| far(all[m].at, at) < self.reach.get());
        let best = under.min_by(|&a, &b| far(all[a].at, at).total_cmp(&far(all[b].at, at)));
        let was = chosen(&all, self.picked, v.hero());
        self.picked = best.map(|best| (all[best].at, was.filter(|w| w.0 == best).map_or(0, |w| w.1 + 1)));
    }

    pub(super) fn map<'a>(&'a self, p: &mut P<'a>, v: &'a Seen, made: Option<&'a Picture>, room: Room<'a>) {
        if v.level == 0 {
            return p.say("div", &["gods"], "Start a level to see this.");
        }
        let area = format!("gods-{}", v.level);
        let Some(made) = made.filter(|made| made.key.split('#').next() == Some(&area)) else {
            return p.say("div", &["gods"], "Loading map");
        };
        let all = shown(v);
        let pictures = v.things.iter().filter_map(|t| {
            let art = v.art.get(&t.id)?;
            let picture = room.picture(&picture_name(t.id, self.look.as_ref()?))?;
            Some((t.at, picture, [(art.width * 8) as f32, (art.height * 8) as f32]))
        });
        let letter = LETTER * room.unit;
        let over = Over { seen: v, marks: shown(v), picked: self.picked, pictures: pictures.collect(), letter, ratio: room.ratio };
        let open = if self.whole { Open::Fit } else { Open::At(room.width / ACROSS) };
        let key = format!("{}-{}", made.key, self.whole);
        let original = original_view(self.original, [made.land.width(), made.land.height()], v.guide);
        p.el("div", &["gods", "map"], |p| {
            p.grip(&["room"], Act::Do(Ask::Map), move |pen| {
                let target = Some([v.x as f32, v.y as f32]);
                let map = Map { follow: Follow::Walking, ..Map::new(&key, &made.land, target, open) };
                self.view.draw(pen, room.now, &map, |pen, at| {
                    self.reach.set(REACH * over.letter / LETTER / at.scale[0]);
                    if let Some(frame) = original {
                        at.frame(pen, frame, 2.0 * over.ratio, WHITE);
                    }
                    overlay(pen, at, &over);
                });
            });
            self.words(p, v, &all, original.is_some());
        });
    }

    fn words<'a>(&self, p: &mut P<'a>, v: &Seen, all: &[Mark], original: bool) {
        let guide = v.guide;
        let asked = guide.puzzles || guide.secrets;
        p.el("div", &["pick"], |p| {
            for (on, ask, words) in [
                (guide.puzzles, Ask::Puzzles, if guide.puzzles { "Puzzles on" } else { "Puzzles off" }),
                (guide.secrets, Ask::Secrets, if guide.secrets { "Secrets on" } else { "Secrets off" }),
                (false, Ask::Whole, if self.whole { "Near me" } else { "Whole map" }),
            ] {
                p.button(&["goal", when(on, "on")], Act::Do(ask), |p| p.text(words));
            }
        });
        // Room for a heading and three conditions, so that the map keeps its size from mark to mark.
        p.el("div", &["lines", when(asked, "full")], |p| {
            let Some((mark, n)) = chosen(all, self.picked, v.hero()) else {
                return p.el("div", &["key"], |p| {
                    if asked {
                        p.say("span", &[], "Nothing left to do here");
                    } else {
                        p.say("span", &["hero"], "● Hero");
                        if original {
                            p.say("span", &["original"], "□ Original view");
                        }
                        if !v.ladders.is_empty() {
                            p.say("span", &["rung"], "H Ladder");
                        }
                    }
                });
            };
            let spots = &all[mark].spots;
            let spot = &v.spots[spots[n]];
            p.el("div", &["line", "head"], |p| {
                p.say("span", &[], &spot.title);
                if spots.len() > 1 {
                    p.say("span", &["end"], &format!("{} of {}, tap", n + 1, spots.len()));
                }
            });
            let mut letters = LETTERS.iter();
            for need in &spot.needs {
                let letter = need.at.and_then(|_| letters.next());
                let text = letter.map_or_else(|| need.text.clone(), |l| format!("{l}  {}", need.text));
                p.el("div", &["line", if need.ok { "yes" } else { "no" }], |p| {
                    p.say("span", &[], &text);
                    p.say("span", &["end"], if need.ok { "yes" } else { "not yet" });
                });
            }
            if spot.needs.is_empty() {
                p.say("div", &["line"], "Go past the ring, that is all.");
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mdengine::vdp::Vdp;
    use mdpages::ui::{Land, List, Screen, Ui, ROUND};
    use mdpages::{Console, Game, Kept, Surface};
    use shared::pages::PictureShown;
    use std::collections::HashMap;
    use std::sync::Arc;

    const SCREEN: Screen = Screen { width: 1280.0, height: 960.0, unit: 8.13, ratio: 2.23 };

    fn write_u16(ram: &mut [u8], at: usize, value: u16) {
        ram[at..at + 2].copy_from_slice(&value.to_be_bytes());
    }

    fn write_u32(ram: &mut [u8], at: usize, value: u32) {
        ram[at..at + 4].copy_from_slice(&value.to_be_bytes());
    }

    fn level_ram(cam_x: i32, cam_y: i32) -> Vec<u8> {
        let mut ram = vec![0u8; 0x10000];
        write_u32(&mut ram, 0xea2c, 0x1595c);
        write_u32(&mut ram, 0xea48, 0x1595c);
        write_u16(&mut ram, 0xea24, 128);
        write_u16(&mut ram, 0xea26, 64);
        write_u16(&mut ram, 0xea40, 64);
        write_u16(&mut ram, 0xea42, 32);
        write_u32(&mut ram, 0xea44, 0x478d8);
        write_u16(&mut ram, 0xea38, cam_x as u16);
        write_u16(&mut ram, 0xea3a, cam_y as u16);
        write_u16(&mut ram, 0xef3c, 24);
        write_u16(&mut ram, 0xf18c, (cam_x + 120) as u16);
        write_u16(&mut ram, 0xf18e, (cam_y + 80) as u16);
        ram
    }

    fn level_vdp(cam_x: i32, cam_y: i32) -> Vdp {
        let mut vdp = Vdp::new(false);
        vdp.reg[1] = 0x40;
        vdp.reg[2] = 0x30;
        vdp.reg[4] = 7;
        vdp.reg[11] = 0;
        vdp.reg[12] = 0x81;
        vdp.reg[13] = 0;
        vdp.reg[16] = 1;
        vdp.reg[18] = 0x98;
        vdp.cram[0] = 0x0eee;
        let scroll = (-cam_x).rem_euclid(512) as u16;
        vdp.vram[0..2].copy_from_slice(&scroll.to_be_bytes());
        vdp.vsram[0] = (cam_y & 0xff) as u16;
        vdp
    }

    fn picture(width: usize, height: usize) -> Picture {
        let land = Land::new(width / 8, vec![0; (width / 8) * (height / 8)], vec![[16, 16, 16, 255]; 64]).unwrap();
        Picture { key: "gods-1#0".into(), land: Arc::new(land) }
    }

    fn seen(cam_x: i32, cam_y: i32, guide: Guide) -> Seen {
        Seen {
            art: HashMap::new(),
            camera_x: cam_x,
            camera_y: cam_y,
            level: 1,
            score: 0,
            carried: 0,
            gold: 0,
            price: None,
            energy: 24,
            lives: 2,
            x: cam_x + 136,
            y: cam_y + 104,
            ladders: Vec::new(),
            shop: false,
            shelf: None,
            bag: Vec::new(),
            compare: None,
            wants: None,
            guide,
            spots: Vec::new(),
            things: Vec::new(),
        }
    }

    fn white_frames(list: &List) -> Vec<[f32; 4]> {
        list.shapes
            .iter()
            .filter(|s| s.kind == ROUND && s.round == 0.0 && s.thick > 0.0 && s.colour == WHITE)
            .map(|s| s.to)
            .collect()
    }

    fn render_map(pages: &Pages, v: &Seen, made: &Picture) -> (String, Vec<[f32; 4]>) {
        let mut ui = Ui::<Act<Ask>>::new(
            SCREEN,
            None,
            Pages::STYLE.sheets,
            (Pages::STYLE.letters[0], Pages::STYLE.letters[1], ""),
        )
        .unwrap();
        let room = Room::plain(SCREEN, 1.0);
        ui.show(|p| pages.map(p, v, Some(made), room));
        assert!(ui.faults().is_empty(), "{:?}", ui.faults());
        (ui.said(), white_frames(ui.list()))
    }

    #[test]
    fn original_view_keeps_320x192_playfield_and_rejects_out_of_bounds_edges() {
        let off = Guide::default();
        assert_eq!(original_view(Some([640, 200]), [4096, 1024], off), Some([640.0, 200.0, 320.0, 192.0]));
        assert_eq!(original_view(Some([0, 0]), [4096, 1024], off), Some([0.0, 0.0, 320.0, 192.0]));
        assert_eq!(original_view(Some([4096 - 320, 1024 - 192]), [4096, 1024], off), Some([3776.0, 832.0, 320.0, 192.0]));
        // Never shorten or widen past the level edges.
        assert_eq!(original_view(Some([-1, 0]), [4096, 1024], off), None);
        assert_eq!(original_view(Some([0, -1]), [4096, 1024], off), None);
        assert_eq!(original_view(Some([4096 - 319, 0]), [4096, 1024], off), None);
        assert_eq!(original_view(Some([0, 1024 - 191]), [4096, 1024], off), None);
        assert_eq!(original_view(Some([640, 200]), [4096, 1024], Guide { puzzles: true, secrets: false }), None);
        assert_eq!(original_view(Some([640, 200]), [4096, 1024], Guide { puzzles: false, secrets: true }), None);
        assert_eq!(original_view(None, [4096, 1024], off), None);
    }

    #[test]
    fn map_preserves_original_view_even_with_wide_or_stale_picture_shown() {
        let mut kept = Kept::default();
        let wide = PictureShown { left: 80, top: 46, width: 480, height: 270, aspect: 1.0 };
        kept.set("picture", &wide.write());
        let mut pages = Pages::new(&kept, SCREEN.ratio, 1);
        let made = picture(4096, 1024);

        let ram = level_ram(640, 200);
        let vdp = level_vdp(640, 200);
        let console = Console { rom: &[], ram: &ram, more: &[], vdp: &vdp, battery: &[], frame: 3 };
        pages.after_frame(&console, &mut kept);
        assert_eq!(pages.original, Some([640, 200]));

        // Near me and Whole map keep the 320 x 192 ratio even when Kept holds wide or torn geometry.
        let v = seen(640, 200, Guide::default());
        let (said, near_frames) = render_map(&pages, &v, &made);
        assert_eq!(said.matches("□ Original view").count(), 1, "{said}");
        assert_eq!(near_frames.len(), 1);
        assert!((near_frames[0][2] / near_frames[0][3] - 320.0 / 192.0).abs() < 0.05, "{near_frames:?}");

        let stale = PictureShown { left: 80, top: 0, width: 320, height: 224, aspect: 1.0 };
        kept.set("picture", &stale.write());
        pages.ask(Ask::Whole, &mut kept);
        let (_, whole_before) = render_map(&pages, &v, &made);
        assert_eq!(whole_before.len(), 1);
        assert!((whole_before[0][2] / whole_before[0][3] - 320.0 / 192.0).abs() < 0.05, "{whole_before:?}");

        // Camera movement moves the outline across the whole map.
        let ram_moved = level_ram(960, 200);
        let vdp_moved = level_vdp(960, 200);
        let moved = Console { rom: &[], ram: &ram_moved, more: &[], vdp: &vdp_moved, battery: &[], frame: 7 };
        pages.after_frame(&moved, &mut kept);
        assert_eq!(pages.original, Some([960, 200]));
        let v_moved = seen(960, 200, Guide::default());
        let (_, whole_after) = render_map(&pages, &v_moved, &made);
        assert_eq!(whole_after.len(), 1);
        assert!(whole_after[0][0] > whole_before[0][0]);
    }

    #[test]
    fn guide_modes_shop_dark_and_state_reset_clear_or_hide_original_view() {
        let mut kept = Kept::default();
        let mut pages = Pages::new(&kept, SCREEN.ratio, 1);
        let made = picture(4096, 1024);
        let ram = level_ram(640, 200);
        let vdp = level_vdp(640, 200);
        let play = Console { rom: &[], ram: &ram, more: &[], vdp: &vdp, battery: &[], frame: 3 };
        pages.after_frame(&play, &mut kept);
        assert_eq!(pages.original, Some([640, 200]));

        // Puzzles and Secrets replace the key and hide the outline.
        for guide in [Guide { puzzles: true, secrets: false }, Guide { puzzles: false, secrets: true }] {
            let v = seen(640, 200, guide);
            let (said, frames) = render_map(&pages, &v, &made);
            assert!(!said.contains("Original view"), "{said}");
            assert!(frames.is_empty(), "{frames:?}");
        }

        // Entering a shop clears the sampled playfield corner.
        let mut shop_vdp = level_vdp(640, 200);
        shop_vdp.vram[0xdc00..0xdc02].copy_from_slice(&0xe781u16.to_be_bytes());
        shop_vdp.vram[0xdc4e..0xdc50].copy_from_slice(&0xe78au16.to_be_bytes());
        let in_shop = Console { rom: &[], ram: &ram, more: &[], vdp: &shop_vdp, battery: &[], frame: 4 };
        pages.after_frame(&in_shop, &mut kept);
        assert_eq!(pages.original, None);

        // Resampling restores it; a masked/dark screen clears it again.
        let again = Console { rom: &[], ram: &ram, more: &[], vdp: &vdp, battery: &[], frame: 7 };
        pages.after_frame(&again, &mut kept);
        assert_eq!(pages.original, Some([640, 200]));
        let mut dark = level_vdp(640, 200);
        dark.reg[1] = 0;
        let off = Console { rom: &[], ram: &ram, more: &[], vdp: &dark, battery: &[], frame: 8 };
        pages.after_frame(&off, &mut kept);
        assert_eq!(pages.original, None);

        // State changes clear it until the next sampled frame.
        let resampled = Console { rom: &[], ram: &ram, more: &[], vdp: &vdp, battery: &[], frame: 11 };
        pages.after_frame(&resampled, &mut kept);
        assert_eq!(pages.original, Some([640, 200]));
        pages.set_state("", 12);
        assert_eq!(pages.original, None);

        assert!(Surface::new(pages, SCREEN, kept).is_ok());
    }
}
