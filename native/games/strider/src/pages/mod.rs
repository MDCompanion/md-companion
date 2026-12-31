// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Strider: the counters, the part of the stage with what lies in it, what each pick-up gives now,
//! and the guardians.

mod art;
mod style;

use crate::parts::{about, power_ups, thing_name, LONG_REACH, REACH};
use crate::status::{Reader, Seen, Shown, Status};
use art::{Figures, Land, LookWatch};
use mdpages::artmap::{Builder, Pace, Picture};
use mdpages::map::{At, Fold, Folding, Follow, Map, MapView, Open, Point, UNSEEN};
use mdpages::ui::{when, Colour, Gesture, Look, Page, Pen};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Shelf, Style};
use shared::watched::Watched;
use shared::View;
use widescreen::Machine;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// The whole part, or what is round Hiryu.
    Whole,
    /// The finds and the ways on.
    Marks,
    /// How a guardian is beaten.
    How,
}

/// Names in `Kept`: what the player chose to see.
const MARKS: &str = "marks";
const HOW: &str = "how";

/// Pixels of the stage across the page when the part opens round Hiryu: a little under three screens.
const ACROSS: f32 = 900.0;
/// The marks' letters, and the room kept for the row of buttons, in layout units.
const LETTER: f32 = 5.2;
const TAPS: f32 = 14.0;
/// Seconds until the map goes back to Hiryu.
const HOLD: f64 = 4.0;

const BLACK: Colour = [0, 0, 0, 255];
const WHITE: Colour = [255; 4];
const HERE: Colour = [0xff, 0xe2, 0x5b, 255];

type P<'a> = Page<'a, Act<Ask>>;

pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(&[marks, how]) = record("strider-shown.bin").as_deref() {
        for (name, shown) in [(MARKS, marks), (HOW, how)] {
            kept.fill(name, if shown != 0 { "on" } else { "off" });
        }
    }
}

pub struct Pages {
    pub watched: Watched<Reader>,
    look: LookWatch,
    land: Builder<Land>,
    figures: Figures,
    view: MapView,
    whole: bool,
}

/// A place the map marks once asked, with its letter, the class of its colour and its words.
struct Told {
    letter: String,
    class: &'static str,
    words: String,
    at: Point,
}

fn colour_of(class: &str) -> Colour {
    match class {
        "way" => [0x5d, 0xff, 0x8a, 255],
        "thing" => HERE,
        _ => [0x8a, 0xdc, 0xff, 255],
    }
}

fn told(v: &Status) -> Vec<Told> {
    let ways = v.ways.iter().map(|w| Told {
        letter: w.to.to_string(),
        class: "way",
        words: format!("Way on to {}-{}", v.stage, w.to),
        at: [w.x as f32, w.y as f32],
    });
    let things = v.things.iter().zip(('A'..='H').cycle()).map(|(t, letter)| Told {
        letter: letter.to_string(),
        class: if t.hidden { "hidden" } else { "thing" },
        words: format!("{}{}", thing_name(t.kind), if t.hidden { ", unseen" } else { "" }),
        at: [t.x as f32, t.y as f32],
    });
    ways.chain(things).collect()
}

fn blows(n: i32) -> String {
    format!("{n} blow{}", if n == 1 { "" } else { "s" })
}

/// The guardians on the screen: name, blows left, a bar, and after a tap how it is beaten.
fn foes(p: &mut P, v: &Status, how: bool, narrow: bool) {
    let Some(first) = v.guardians.first() else { return };
    p.el("div", &["foe"], |p| {
        if v.guardians.len() > 1 {
            // A team of fighters: two to a line, so that all of them and the words fit.
            p.el("div", &["team"], |p| {
                for (n, g) in (1..).zip(&v.guardians) {
                    p.say("span", &[], &format!("{} {n}: {} of {}", about(g.id).0, g.left, g.all));
                }
            });
        } else {
            p.el("div", &["line"], |p| {
                p.say("span", &[], about(first.id).0);
                p.say("b", &[], &format!("{} of {}", blows(first.left), first.all));
            });
            p.el("div", &["bars"], |p| (0..first.all).for_each(|n| p.el("i", &[when(n < first.left, "foe")], |_| {})));
        }
        if narrow {
            return;
        }
        if how {
            p.say("div", &[], about(first.id).1);
        }
        let words = if how { "Hide how" } else { "How to beat it" };
        p.button(&["tap", when(how, "on")], Act::Do(Ask::How), |p| p.text(words));
    });
}

/// `narrow`: a bar beside the picture, where nothing can be pressed.
fn status(p: &mut P, v: Option<&Status>, how: bool, narrow: bool) {
    p.el("div", &["page info"], |p| {
        let Some(v) = v else { return p.say("h3", &[], "Start a game.") };
        let gear = &v.gear;
        p.say("h3", &[], &format!("Stage {}-{}", v.stage, v.phase));
        p.el("div", &["bars life"], |p| {
            for n in 0..gear.max {
                let full = if gear.health == 1 { "last" } else { "full" };
                p.el("i", &[when(n < gear.health, full)], |_| {});
            }
        });
        p.el("div", &["values", when(narrow, "narrow")], |p| {
            let health = format!("{} / {}", gear.health, gear.max);
            for (label, value) in [("Health", &health), ("Spare lives", &v.spare), ("Time", &v.time), ("Score", &v.score)] {
                let both = |p: &mut P| {
                    p.say("span", &[], label);
                    p.say("b", &[], value);
                };
                if narrow { p.el("div", &["line"], both) } else { both(p) }
            }
        });
        foes(p, v, how, narrow);
    });
}

/// The lines at the top of the Power-ups page: the sword, the robots and what runs out.
fn now_lines(v: &Status) -> [String; 4] {
    let g = &v.gear;
    let robots = match (g.panther, g.robots) {
        (0, 0) => "No robot".into(),
        (0, 1) => "1 robot".into(),
        (0, n) => format!("{n} robots"),
        (seconds, _) => format!("Panther {seconds} s"),
    };
    let next = format!("Next life at {}", g.next_life);
    if g.blows != 0 {
        return [format!("Sword reach {LONG_REACH}, then {REACH}"), format!("{} left", blows(g.blows)), robots, next];
    }
    let safe = if g.safe != 0 { format!("Safe {} s", g.safe) } else { format!("Health {} of {}", g.health, g.max) };
    [format!("Sword reach {REACH}"), robots, safe, next]
}

/// Whether the whole part is shown in rows, or whole as it opens: there is then no other view of it.
fn shows_whole(map: Point, room: Point, near: f32, ratio: f32) -> bool {
    let fit = |[w, h]: Point| (room[0] / w).min(room[1] / h);
    let whole = fit(map);
    let fold = Fold::best(map, room, 6, 1.0, 8.0 * ratio / whole);
    let rows = map[1] * whole <= room[1] / 2.0 && !fold.columns && fold.pieces > 1 && fit(fold.whole()) >= whole * 1.2;
    rows || near < whole
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        let shown = Shown { marks: kept.is_on(MARKS, false), how: kept.is_on(HOW, false) };
        Pages {
            watched: Watched::new(Reader { shown, ..Reader::default() }),
            look: LookWatch::default(),
            land: Builder::new(Land::default(), Pace::default(), run),
            figures: Figures::default(),
            view: MapView::new(ratio),
            whole: false,
        }
    }

    /// The game's look from its cartridge, so that already the first words wear it.
    pub fn with_rom(mut self, rom: &[u8]) -> Pages {
        self.look.start_with(rom);
        self
    }

    /// The picture of the part being played.
    fn picture(&self, v: &Status) -> Option<&Picture> {
        // Its key ends with the banks it was made from; any of a part's pictures is that part's.
        self.land.picture().filter(|made| made.key.split('/').next() == Some(&v.key))
    }

    fn powers(&self, p: &mut P, v: Option<&Status>, room: &Room) {
        p.el("div", &["page powers"], |p| {
            let Some(v) = v else { return p.say("div", &[], "Start a game to see pick-up effects.") };
            p.el("div", &["now"], |p| {
                for (words, class) in now_lines(v).iter().zip(["", "right"].into_iter().cycle()) {
                    p.say("span", &[class], words);
                }
            });
            p.el("div", &["shelf"], |p| {
                for up in power_ups(&v.gear, v.spare.parse().unwrap_or(0)) {
                    p.el("div", &["thing"], |p| {
                        p.el("span", &["art"], |p| {
                            let Some((figure, name)) = self.figures.get(up.kind) else { return };
                            let Some(picture) = room.picture(&name) else { return };
                            let (w, h) = (figure.width as f32, figure.height as f32);
                            let k = (11.0 / w).min(14.0 / h) * room.unit;
                            p.picture(&[], picture, w * k, h * k);
                        });
                        p.el("div", &[], |p| {
                            let class = if up.good { "gain" } else { "plain" };
                            p.say("div", &[], up.name);
                            p.say("div", &[class], &up.gives);
                            p.say("div", &[class], &up.more);
                        });
                    });
                }
            });
        });
    }

    fn map<'a>(&'a self, p: &mut P<'a>, seen: &'a Seen, room: Room<'a>) {
        let Some(v) = &seen.status else { return note(p, "Start a game.") };
        let Some(made) = self.picture(v) else { return note(p, "Drawing the stage\u{2026}") };
        let size = [made.land.width() as f32, made.land.height() as f32];
        let near = room.width / ACROSS;
        let whole = shows_whole(size, [room.width, (room.height - TAPS * room.unit).max(1.0)], near, room.ratio);
        let marks = seen.shown.marks;
        p.el("div", &["page"], |p| {
            p.grip(&["map"], Act::Do(Ask::Map), move |pen| {
                let open = if whole { Open::Fit } else { Open::At(near) };
                let [x, y] = [v.x as f32, v.y as f32];
                let here = ((0.0..size[0]).contains(&x) && (0.0..size[1]).contains(&y)).then_some([x, y]);
                // More art can arrive for the same part without changing the player's zoom.
                let map = Map { follow: Follow::After(HOLD), fold: Folding::Far, ..Map::new(&v.key, &made.land, here, open) };
                self.view.draw(pen, room.now, &map, |pen, at| {
                    shade_crossing(pen, at, &map, size);
                    draw_marks(pen, at, v, here, marks, &room);
                });
            });
            p.el("div", &["words"], |p| {
                p.el("div", &["taps"], |p| {
                    let words = if marks { "Hide finds and ways" } else { "Show finds and ways" };
                    p.button(&["tap", when(marks, "on")], Act::Do(Ask::Marks), |p| p.text(words));
                    if !whole {
                        p.button(&["tap"], Act::Do(Ask::Whole), |p| p.text(if self.whole { "Near me" } else { "Whole map" }));
                    }
                });
                if marks {
                    key(p, v);
                }
                foes(p, v, seen.shown.how, false);
            });
        });
    }
}

fn note(p: &mut P, words: &str) {
    p.el("div", &["page"], |p| p.say("div", &[], words));
}

/// The map's key.
fn key(p: &mut P, v: &Status) {
    p.el("div", &["key"], |p| {
        for t in told(v) {
            p.el("span", &["line"], |p| {
                p.say("b", &[t.class], &t.letter);
                p.text(&t.words);
            });
        }
        if v.things.is_empty() {
            p.say("span", &[], "No pick-up left here");
        }
    });
    if v.things.iter().any(|t| t.hidden) {
        p.say("div", &[], "Unseen: cut the air there and it appears.");
    }
}

/// The overview lights the camera's row. At a fold Hiryu can already be on the next
/// row while the camera glides. Swap the shading before drawing the frame and marks.
fn shade_crossing(pen: &mut Pen, at: &At, map: &Map, [w, h]: Point) {
    let (Some([x, _]), Some([camera, _])) = (map.target, at.target) else { return };
    // Strider uses untrimmed horizontal rows. In a continuous view both tops coincide.
    let [screen_x, top] = at.to([x, 0.0]);
    let old = at.to([camera, 0.0])[1];
    if old == top {
        return;
    }
    let rows = at.parts([0.0, 0.0, w, h]);
    let row = |y| rows.iter().copied().find(|r| r[1] == y);
    let (Some(current), Some([a, b, width, height])) = (row(top), row(old)) else { return };
    let [sx, sy] = at.scale;
    // Rows start on whole game pixels. Match the original land origin even at fractional zoom.
    let start = (x - (screen_x - current[0]) / sx).round();
    pen.within(current, |pen| {
        pen.fill(current[0], current[1], current[2], current[3], UNSEEN);
        pen.land(map.land, map.unseen, [current[0] - start * sx, top, w * sx, h * sy], UNSEEN);
    });
    pen.fill(a, b, width, height, [UNSEEN[0], UNSEEN[1], UNSEEN[2], 64]);
}

fn draw_marks(pen: &mut Pen, at: &At, v: &Status, here: Option<Point>, marks: bool, room: &Room) {
    let ratio = room.ratio;
    // The console's picture.
    at.frame(pen, [v.screen_x as f32, v.screen_y as f32, 320.0, 224.0], 1.5 * ratio, WHITE);
    if marks {
        let letter = (LETTER * room.unit).round();
        for t in told(v) {
            let [x, y] = at.mark(t.at, 0.75 * letter);
            pen.circle(x, y, 0.72 * letter + 2.0 * ratio, 0.0, BLACK);
            pen.circle(x, y, 0.72 * letter, 0.0, colour_of(t.class));
            let wide = pen.width_of(&t.letter, letter);
            pen.text(&t.letter, x - wide / 2.0, y + letter * 0.36, letter, BLACK);
        }
    }
    // The camera can still be gliding along the previous row when Hiryu crosses a fold.
    if let Some(here) = here {
        let [x, y] = at.mark(here, 18.0 * ratio);
        for (colour, thick) in [(BLACK, 8.0 * ratio), (HERE, 4.0 * ratio)] {
            pen.circle(x, y, 14.0 * ratio + thick / 2.0, thick, colour);
        }
    }
}

impl shared::pages::Follows for Pages {}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[style::STYLE], letters: [5.2, 6.4], look: &[style::LOOK] };
    const STRIP: &'static str = "status";
    const FIRST: &'static str = "map";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.look.after_frame(c);
        self.land.after_frame(c);
        self.figures.after_frame(c);
        View::after_frame(&mut self.watched.view, &Machine { rom: c.rom, ram: c.ram, vdp: c.vdp });
        let part = |pages: &Pages| Some(pages.watched.seen()?.status.as_ref()?.key.clone());
        let before = if self.whole { part(self) } else { None };
        if self.watched.after_frame(c) && self.whole && part(self) != before {
            self.whole = false;
            self.view.zoom_to(false);
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.look()
    }

    fn added_now(&self, key: &str) -> Now {
        let shown = self.watched.view.shown;
        let chosen = |on: bool| Now::Chosen(if on { "On" } else { "Off" }.into());
        match key {
            "marks" => chosen(shown.marks),
            "how" => chosen(shown.how),
            "whole-map" => chosen(self.whole),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        [("status", "Status"), ("map", "Map"), ("powers", "Power-ups")].map(|(id, title)| Entry::new(id, title)).into()
    }

    fn pictures(&self, shelf: &mut Shelf<Ask>) {
        self.figures.pictures(shelf);
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(seen) = self.watched.seen() else { return };
        match id {
            "status" => status(p, seen.status.as_ref(), seen.shown.how, room.units() < 55.0),
            "powers" => self.powers(p, seen.status.as_ref(), &room),
            _ => self.map(p, seen, room),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        let shown = &mut self.watched.view.shown;
        match ask {
            Ask::Map => {}
            Ask::Whole => {
                self.whole = !self.whole;
                self.view.zoom_to(self.whole);
            }
            Ask::Marks => shown.marks = !shown.marks,
            Ask::How => shown.how = !shown.how,
        }
        let shown = *shown;
        kept.turn(MARKS, shown.marks);
        kept.turn(HOW, shown.how);
        if let Some(seen) = self.watched.seen_mut() {
            seen.shown = shown;
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.land.reset();
        self.figures.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_long_low_part_is_shown_whole() {
        let room = [1254.0, 760.0];
        // The first part of stage 1 lies in rows; the second opens round Hiryu.
        assert!(shows_whole([2304.0, 288.0], room, 1.39, 2.25));
        assert!(!shows_whole([2048.0, 960.0], room, 1.39, 2.25));
    }
}
