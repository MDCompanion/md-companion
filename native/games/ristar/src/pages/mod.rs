// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Ristar: the round's map stitched from the game's own ground, with what its chests and walls hold
//! after a tap; Ristar's stars, lives and score; the treasures of the bonus stages; a guardian's strength; and the moves.

mod marks;
mod style;

use crate::map::{block_cell, FRONT};
use crate::round::{self, bonus_name, Mark, Reader, RoundMap, Seen, CHUNK, PLAN};
use marks::Signs;
use mdpages::artmap::{Builder, Facts, Pace};
use mdpages::map::{Folding, Follow, Map, MapView, Open};
use mdpages::ui::{Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wanted};
use shared::pages::button_names;
use shared::watched::Watched;
use shared::Bytes;

/// What can be pressed: the map itself (dragged), the whole round, what gives something away, how a guardian is beaten.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    Whole,
    Secrets,
    How,
}

/// Pixels of the round across the map as it opens: under four pictures of the game.
const ACROSS: f32 = 1200.0;

/// Dark blue behind the ground: the far layer moves at a speed of its own and cannot be in a map.
const BEHIND: u16 = 0x420;

/// The round's ground, from its plan of chunks. The rooms of 6-2 follow each other within one round, each with a plan of
/// its own.
#[derive(Default)]
struct Ground {
    /// The plan's first row with chunks, and its columns and rows.
    extent: [i32; 3],
}

impl Facts for Ground {
    fn key(&mut self, c: &Console) -> String {
        round::place(c.ram).map_or(String::new(), |at| at.key)
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        round::place(c.ram)?;
        self.extent = round::extent(c.ram);
        let [first, columns, rows] = self.extent;
        (rows > first).then(|| [(columns * CHUNK) as usize, ((rows - first) * CHUNK) as usize])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        round::place(c.ram).is_some()
    }

    fn layout(&mut self, c: &Console) -> Option<u32> {
        let plan = c.ram.get(PLAN as usize..PLAN as usize + 512)?;
        Some(plan.iter().fold(0u32, |sum, &id| sum.wrapping_mul(31).wrapping_add(id.into())))
    }

    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        let y = y + self.extent[0] * CHUNK / 8;
        let id = c.ram.u8(PLAN + (y >> 5) * round::ACROSS + (x >> 5)) - 1;
        let at = id * 512 + ((y >> 1) & 15) * 32 + ((x >> 1) & 15) * 2;
        // Past the chunks lie the plan and the far layer's own.
        if id < 0 || at >= PLAN {
            return 0;
        }
        block_cell(c.ram, FRONT, c.ram.u16(at), x, y) as u16
    }

    fn behind_all(&self) -> Option<u16> {
        Some(BEHIND)
    }

    /// The display's own line holds still where water, lava and lights cycle.
    fn colours(&self, c: &Console) -> u32 {
        c.vdp.cram[34..40].iter().map(|&word| u32::from(word)).sum()
    }
}

pub struct Pages {
    pub watched: Watched<Reader>,
    map: Builder<Ground>,
    view: MapView,
    signs: Signs,
    look: std::sync::OnceLock<Option<Look>>,
    /// The game's buttons as they are named where the player's hands are.
    names: [String; 4],
    secrets: bool,
    how: bool,
    whole: bool,
}

type P<'a> = Page<'a, Act<Ask>>;

/// What the program before this one kept: a record of the same names.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    let Some(text) = record("ristar-shown.json").and_then(|bytes| String::from_utf8(bytes).ok()) else { return };
    for name in ["secrets", "how"] {
        if text.contains(&format!("\"{name}\":true")) {
            kept.fill(name, "on");
        }
    }
}

fn button(p: &mut P, words: &str, on: bool, ask: Ask) {
    let names: &[&str] = if on { &["tap", "on"] } else { &["tap"] };
    p.button(names, Act::Do(ask), |p| p.text(words));
}

fn row(p: &mut P, label: &str, figure: &str, mood: &str) {
    p.say("span", &[], label);
    p.say("span", &["fig", mood], figure);
}

/// The time to beat, and how far the best time is from it: "60 s -3.21". Compares only the hundredths shown on the page. A
/// tie is not under the target.
fn prize_time(p: &mut P, best: Option<f64>, target: Option<f64>, digits: usize) {
    let Some(target) = target.filter(|&time| time > 0.0) else { return p.say("span", &[], "") };
    let hundredths = |time: f64| (time * 100.0).round() as i32;
    let (mood, text) = match best.map(|time| hundredths(time) - hundredths(target)) {
        None => ("", format!("under {target:.digits$} s")),
        Some(0) => ("low", format!("Tied {target:.digits$} s")),
        Some(delta) => {
            let gap = delta.unsigned_abs();
            let (mood, sign) = if delta < 0 { ("good", '-') } else { ("low", '+') };
            (mood, format!("{target:.digits$} s {sign}{}.{:02}", gap / 100, gap % 100))
        }
    };
    p.say("span", &["fig", mood], &text);
}

impl Pages {
    pub(crate) fn with_rom(self, rom: &[u8]) -> Self {
        self.look.get_or_init(|| style::read(rom));
        self
    }

    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        Pages {
            watched: Watched::new(Reader::default()),
            map: Builder::new(Ground::default(), Pace::default(), run),
            view: MapView::new(ratio),
            signs: Signs::default(),
            look: std::sync::OnceLock::new(),
            names: button_names(kept),
            secrets: kept.is_on("secrets", false),
            how: kept.is_on("how", false),
            whole: false,
        }
    }

    fn status<'a>(&self, p: &mut P<'a>, v: &Seen) {
        p.say("h3", &[], v.place.as_ref().map_or("Waiting for a round", |at| &at.title));
        let (Some(me), Some(at)) = (&v.me, &v.place) else { return };
        p.el("div", &["stars"], |p| {
            for n in 1..=4 {
                let colour = if n <= me.health { marks::HANDLE } else { [0x4a, 0x4a, 0x6e, 255] };
                p.drawing(&["star"], move |pen| marks::whole_star(pen, colour));
            }
        });
        p.el("div", &["rows"], |p| {
            row(p, "Lives", &me.lives.to_string(), if me.lives == 0 { "low" } else { "" });
            row(p, "Score", &me.score.to_string(), "");
            if let Some(points) = me.to_life {
                row(p, "Next life in", &format!("{points} points"), "");
            }
            row(p, "Continues", &me.continues.to_string(), "");
            if let Some(t) = &v.treasures {
                row(p, "Treasures", &format!("{} of 12", t.had.iter().filter(|&&had| had).count()), "");
                if let Some(&had) = round::bonus_for(at.round).and_then(|n| t.had.get(n as usize)) {
                    row(p, "Round treasure", if had { "Taken" } else { "Not yet" }, if had { "good" } else { "" });
                }
                if let Some(finds) = t.finds {
                    row(p, "Finds this round", &format!("{finds} of 6"), if finds == 6 { "good" } else { "" });
                }
            }
            if let (Some(_), Some(time)) = (at.bonus, v.time) {
                row(p, "Time left", &format!("{time} s"), if time <= 20 { "low" } else { "" });
            }
        });
    }

    fn treasures<'a>(&self, p: &mut P<'a>, v: &Seen) {
        let Some(t) = &v.treasures else { return p.say("h3", &[], "Waiting for a round") };
        p.say("h3", &[], &format!("Treasures {} of 12", t.had.iter().filter(|&&had| had).count()));
        p.el("div", &["table"], |p| {
            let heads = if v.prizes.is_empty() { ["", ""] } else { ["Continue", "100000 points"] };
            for words in ["Bonus stage", "Best time", heads[0], heads[1]] {
                p.say("span", &[], words);
            }
            let here = v.place.as_ref().and_then(|at| round::bonus_for(at.round));
            for (n, (&had, best)) in (0..).zip(t.had.iter().zip(&t.best)) {
                let now = if here == Some(n) { "good" } else { "" };
                p.say("span", &["fig", now], &bonus_name(n));
                let best = best.filter(|&time| had && time > 0.0);
                let time = match (had, best) {
                    (false, _) if here == Some(n) => "Not yet".to_string(),
                    (false, _) => "-".to_string(),
                    (true, Some(best)) => format!("{best:.2} s"),
                    (true, None) => "Taken".to_string(),
                };
                p.say("span", &["fig", if had { "good" } else { "" }], &time);
                let prize = v.prizes.get(n as usize);
                prize_time(p, best, prize.map(|prize| f64::from(prize.life)), 0);
                prize_time(p, best, prize.map(|prize| prize.points), 2);
            }
        });
    }

    fn guardian<'a>(&self, p: &mut P<'a>, v: &Seen) {
        let Some(g) = &v.guardian else { return p.say("p", &[], "The strength of a guardian shows here during a fight.") };
        p.say("h3", &[], g.name);
        p.say("div", &["huge"], &g.left.to_string());
        p.say("p", &[], &format!("of {} blows left", g.all));
        p.el("div", &["bar"], |p| {
            p.sized("div", &[], mdpages::ui::Own::percent(100.0 * g.left as f32 / g.all as f32), |_| {});
        });
        if g.how.is_empty() {
            return;
        }
        if self.how {
            p.say("p", &[], g.how);
        }
        button(p, if self.how { "Hide how" } else { "Show how" }, self.how, Ask::How);
    }

    /// The names of these buttons, each once.
    fn pressed(&self, buttons: &[usize]) -> String {
        let mut names: Vec<&str> = buttons.iter().map(|&n| self.names[n].as_str()).collect();
        names.dedup();
        names.join(" or ")
    }

    fn moves<'a>(&self, p: &mut P<'a>, v: &Seen) {
        let (jump, grab): (&[usize], &[usize]) = if v.swapped { (&[1], &[0, 2]) } else { (&[0, 2], &[1]) };
        let (jump, grab) = (self.pressed(jump), self.pressed(grab));
        p.say("h3", &[], "What Ristar can do");
        p.el("div", &["moves"], |p| {
            for (name, words) in [
                ("Jump", jump.as_str()),
                ("Grab", &format!("{grab}, with a direction: his arms reach all eight ways")),
                ("Strike", "Grab a foe: he pulls himself in and strikes it"),
                ("Chest", "Grab it to open it, then grab what comes out"),
                ("Walls", "Grab a wall, floor or ceiling too: some hide things"),
            ] {
                p.say("b", &[], name);
                p.say("span", &[], words);
            }
        });
    }

    fn map_page<'a>(&'a self, p: &mut P<'a>, v: &'a Seen, room: Room<'a>) {
        let wait = |p: &mut P<'a>| {
            p.el("div", &["rs", "rs-page"], |p| p.say("h3", &[], v.place.as_ref().map_or("Waiting for a round", |at| &at.title)));
        };
        let (Some(at), Some(m)) = (&v.place, &v.map) else { return wait(p) };
        let Some(made) = self.map.picture().filter(|made| made.key.split('#').next() == Some(&at.key)) else { return wait(p) };
        let tour: &[i32] = at.bonus.and_then(|n| v.prizes.get(n as usize)).map_or(&[], |prize| &prize.tour);
        let chests = m.marks.iter().filter(|mark| mark.kind == "chest").count();
        let finds = v.treasures.as_ref().and_then(|t| t.finds);
        let count = match (at.bonus, finds) {
            (Some(_), _) => v.time.map_or(String::new(), |time| format!("{time} s left")),
            (None, Some(finds)) if self.secrets => format!("Round finds {finds}/6"),
            _ if chests > 0 => format!("{chests} {} left", if chests == 1 { "chest" } else { "chests" }),
            _ => String::new(),
        };
        let low = at.bonus.is_some() && v.time.is_some_and(|time| time <= 20);
        let way = tour.len() >= 6;
        let bonus = at.bonus.is_some();
        let goal = if bonus { "treasure" } else { "bonus" };
        let mut goals = m.marks.iter().filter(|mark| mark.kind == goal);
        let destination = goals.next();
        let hides = way || destination.is_some() || (!bonus && finds.is_some()) || chests > 0 || m.marks.iter().any(Mark::secret);
        let (secrets, whole) = (self.secrets, self.whole);
        let rooms = at.round == round::ROUND_6_2 && !bonus;
        let overview = if rooms { "Whole room" } else { "Whole map" };
        p.el("div", &["rs"], |p| {
            p.el("div", &["top"], |p| {
                p.say("h3", &[], &at.title);
                p.say("span", &["fig", if low { "low" } else { "" }], &count);
            });
            p.grip(&["room"], Act::Do(Ask::Map), move |pen| {
                let key = format!("{}{}", made.key, if whole { " whole" } else { "" });
                let target = [m.x.clamp(0, m.width) as f32, (m.y - m.top).clamp(0, m.height) as f32];
                let open = if whole { Open::Fit } else { Open::At(pen.width / ACROSS) };
                let fold = if whole { Folding::Far } else { Folding::No };
                let map = Map { follow: Follow::After(4.0), fold, seam: [0, 34, 68, 255], ..Map::new(&key, &made.land, Some(target), open) };
                self.view.draw(pen, room.now, &map, |pen, at| marks::marks(pen, at, m, secrets, tour, &self.signs, room.unit));
            });
            p.el("div", &["taps"], |p| {
                button(p, if whole { "Near me" } else { overview }, false, Ask::Whole);
                if hides {
                    button(p, if secrets { "Hide secrets" } else { "Show secrets" }, secrets, Ask::Secrets);
                }
            });
            p.el("div", &["key"], |p| {
                if let Some(mark) = destination.filter(|mark| secrets || !mark.secret()) {
                    p.el("span", &[], |p| {
                        if bonus {
                            p.say("b", &["box", "handle"], "");
                            p.say("span", &[], "Treasure");
                        } else {
                            p.say("b", &["bonus"], "B");
                            p.say("span", &[], "Bonus handle");
                        }
                        if secrets && goals.next().is_none() {
                            bearing(p, m, mark);
                        }
                    });
                }
                if secrets && rooms {
                    let here = m.marks.iter().filter(|mark| mark.kind == "find").count();
                    p.el("span", &[], |p| {
                        p.say("b", &["box", "hidden"], "");
                        p.say("span", &[], &format!("{here} marked in this room"));
                    });
                }
                for (sign, names, words) in key_of(&m.marks, secrets, way, rooms) {
                    p.el("span", &[], |p| {
                        if sign == "star" {
                            p.drawing(&["star"], |pen| marks::whole_star(pen, marks::HANDLE));
                        } else {
                            p.say("b", names, sign);
                        }
                        p.say("span", &[], words);
                    });
                }
            });
        });
    }
}

/// Point from Ristar to the object in the round, independent of how the map is folded or panned.
fn bearing(p: &mut P<'_>, m: &RoundMap, mark: &Mark) {
    let inside = |x, y| (0..m.width).contains(&x) && (m.top..m.top + m.height).contains(&y);
    if !inside(m.x, m.y) || !inside(mark.x, mark.y) || (m.x, m.y) == (mark.x, mark.y) {
        return;
    }
    let angle = ((mark.y - m.y) as f32).atan2((mark.x - m.x) as f32).to_degrees();
    p.drawing(&["star"], move |pen| {
        let centre = [pen.width / 2.0, pen.height / 2.0];
        let length = pen.width.min(pen.height) * 0.8;
        mdpages::signs::arrow(pen, centre, angle, length);
    });
}

/// The key: what each sign means, with its look. A box is the edge round one of the game's pictures.
fn key_of(marks: &[Mark], secrets: bool, way: bool, rooms: bool) -> Vec<(&'static str, &'static [&'static str], &'static str)> {
    let seen = |what: &dyn Fn(&Mark) -> bool| marks.iter().any(|mark| (secrets || !mark.secret()) && what(mark));
    let mut out: Vec<(&str, &[&str], &str)> = Vec::new();
    let mut add = |when: bool, sign: &'static str, names: &'static [&'static str], words: &'static str| {
        if when {
            out.push((sign, names, words));
        }
    };
    add(seen(&|k| k.kind == "handle"), "star", &[], "Star handle");
    if !secrets {
        add(seen(&|k| k.kind == "chest"), "", &["box", "chest"], "Chest");
        return out;
    }
    add(way, "", &["box", "bonus"], "The way, as the game shows it");
    add(seen(&|k| k.kind == "chest"), "", &["box", "chest"], "In a chest");
    add(!rooms && seen(&|k| k.kind == "find"), "", &["box", "hidden"], "Hidden: grab here");
    add(seen(&|k| k.holds == Some("all")), "", &["box", "all"], "All stars back");
    add(seen(&|k| k.holds == Some("maybe")), "?", &["hidden"], "May be a foe");
    add(seen(&|k| k.holds == Some("statue")), "S", &["chest"], "Statue of Ristar");
    out
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[style::STYLE], letters: [5.2, 6.4], look: &[style::LOOK] };
    const FIRST: &'static str = "map";

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        // A page opened without a cartridge first sees it here.
        self.look.get_or_init(|| style::read(c.rom));
        self.map.after_frame(c);
        self.signs.after_frame(c, self.map.picture().map(|made| made.key.as_str()));
        if self.watched.after_frame(c) {
            self.names = button_names(kept);
        }
    }

    fn added_now(&self, key: &str) -> Now {
        let chosen = |on: bool| Now::Chosen(if on { "On" } else { "Off" }.into());
        match key {
            // Without the cartridge's table of targets the page has nothing to set the times against.
            "bonus-gap" if !self.watched.seen().is_some_and(|v| !v.prizes.is_empty()) => Now::Absent,
            "bonus-route" if !self.watched.seen().is_some_and(|v| v.prizes.iter().any(|p| p.tour.len() >= 6)) => Now::Absent,
            "secrets" => chosen(self.secrets),
            "whole-map" => chosen(self.whole),
            "how" => chosen(self.how),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        let all = [("status", "Status"), ("map", "Map"), ("treasures", "Treasures"), ("guardian", "Guardian"), ("moves", "Moves")];
        all.map(|(id, title)| Entry::new(id, title)).into()
    }

    /// The page that belongs to the moment comes by itself.
    fn wanted(&self) -> Option<Wanted> {
        let v = self.watched.seen()?;
        let bonus = v.place.as_ref().is_some_and(|at| at.bonus.is_some());
        let page = if v.guardian.is_some() { "guardian" } else if bonus { "map" } else { return None };
        // With a scene the map of a bonus stage is one that goes again.
        Some(Wanted { page, scene: page })
    }

    fn look(&self) -> Option<&Look> {
        self.look.get()?.as_ref()
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(v) = self.watched.seen() else { return };
        if id == "map" {
            return self.map_page(p, v, room);
        }
        p.el("div", &["rs", "rs-page"], |p| match id {
            "treasures" => self.treasures(p, v),
            "guardian" => self.guardian(p, v),
            "moves" => self.moves(p, v),
            _ => self.status(p, v),
        });
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Map => {}
            Ask::Whole => self.whole = !self.whole,
            Ask::Secrets => {
                self.secrets = !self.secrets;
                kept.turn("secrets", self.secrets);
            }
            Ask::How => {
                self.how = !self.how;
                kept.turn("how", self.how);
            }
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.map.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
