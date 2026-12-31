// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: the whole level in the game's own art with everyone and everything in it, the clock and the people
//! beside it, what ends the level under it, and a large button for each thing the chosen human can do. A tap on a human of
//! the level takes that one over.

pub mod art;
mod draw;
mod look;

use crate::buttons;
use crate::level::{self, action, LEVEL_H, LEVEL_W};
use crate::orders::{JUMPS, THROWS};
use crate::view::{Action, Level, Reader};
use art::Art;
use draw::Hit;
use mdpages::sheet::letters;
use mdpages::ui::{Look, Own, Page, Tap};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Shelf, Style, Wanted, Wish};
use shared::watched::Watched;
use std::cell::Cell;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// The level: a tap on it.
    Map,
    Do(i32),
    Go(i32),
    Aim(i32),
    Stop,
}

type P<'a> = Page<'a, Act<Ask>>;

/// A column too narrow for the larger of the game's letters: there the page keeps the smaller ones and their shares.
fn narrow(room: Room) -> bool {
    room.width < room.unit * 100.0
}

/// Under this much time left the clock changes colour.
const HURRY: i32 = 30;

pub struct Pages {
    pub watched: Watched<Reader>,
    art: Option<Art>,
    look: Option<Look>,
    wish: Option<Wish>,
    /// The width of the level on the page, and how far a thumb reaches on it, both in screen pixels.
    mapped: Cell<[f32; 2]>,
}

/// What each action is called on its button; the same place on the bar is a torch for the witch doctor.
fn name(one: &Action) -> &'static str {
    if one.on {
        return "Stop";
    }
    match one.action {
        action::LADDER => "Ladder",
        action::PICK => "Pick up",
        action::THROW => "Throw",
        action::JUMP => "Jump",
        action::WAVE => "Wave",
        action::DROP => "Drop",
        action::LOWER => "Lower",
        action::RAISE => "Raise",
        action::BURN if one.left >= 0 => "Torch",
        action::BURN => "Burn",
        action::WHEEL => "Wheel",
        action::SPEAR => "Spear",
        _ => "Rope",
    }
}

/// The names under which the pictures are kept.
fn ground_name(art: &Art) -> String {
    format!("hu-ground-{}-{}", art.world, shared::hash_bytes(art.map.iter().copied()))
}

fn sprite_name(world: i32, kind: &str, n: i32, bright: bool) -> String {
    format!("hu{world}-{kind}{n}{}", if bright { "-bright" } else { "" })
}

impl Pages {
    pub fn new() -> Pages {
        Pages { watched: Watched::new(Reader), art: None, look: None, wish: None, mapped: Cell::new([0.0; 2]) }
    }

    pub fn with_rom(mut self, rom: &[u8]) -> Self {
        self.look = look::read(rom);
        self
    }

    fn map<'a>(&'a self, p: &mut P<'a>, room: Room<'a>, level: &'a Level, art: &'a Art) {
        // The level keeps its shape, with room beside it for the figures and under it for the line and the buttons.
        let unit = room.unit;
        let themed = room.look.is_some();
        let (side, below) = if themed { (31.0, 28.0) } else { (24.0, 25.0) };
        let scale = ((room.width - unit * side) / LEVEL_W as f32).min((room.height - unit * below) / LEVEL_H as f32);
        let mut scale = if scale >= 2.0 { scale.floor() } else { scale.max(0.25) };
        let large = themed && !narrow(room);
        if large {
            // The line under the level may take two rows of the game's letters: a tenth of the level makes way, no more.
            scale = scale.min((room.height - unit * 43.0) / LEVEL_H as f32).max(scale * 0.9);
        }
        let own = Own { width: Some(LEVEL_W as f32 * scale), height: Some(LEVEL_H as f32 * scale), ..Own::default() };
        let Some(ground) = room.picture(&ground_name(art)) else { return };
        let figures: Vec<_> = level
            .figures
            .iter()
            .filter_map(|f| {
                let one = art.sprites.get(&(f.art, f.n))?;
                let picture = room.picture(&sprite_name(art.world, f.art, f.n, false))?;
                Some((picture, [f.x, f.y, one.w as i32, one.h as i32]))
            })
            .collect();
        let k = letters(unit);
        p.sized("div", &["hu-map"], own, |p| {
            p.grip(&["hu-mapping"], Act::Do(Ask::Map), move |pen| {
                // As far as a thumb is wide of a mark.
                self.mapped.set([pen.width, (unit * 8.4).max(24.0)]);
                draw::map(pen, level, ground, &figures, k, room.look, large);
            });
        });
    }

    fn figures<'a>(&'a self, p: &mut P<'a>, level: &'a Level) {
        let hurry = level.minutes == 0 && level.seconds < HURRY;
        let time = format!("{}:{:02}", level.minutes, level.seconds);
        let needed = format!("of {} needed", level.needed);
        let all: [(&str, String, bool, &str); 3] = [
            ("Time", time, hurry, ""),
            ("Humans", level.here.to_string(), level.here < level.needed, &needed),
            ("In reserve", level.waiting.to_string(), level.waiting == 0, ""),
        ];
        p.el("div", &["hu-figures"], |p| {
            for (name, value, warn, under) in &all {
                p.el("div", &["hu-figure"], |p| {
                    p.say("div", &[], name);
                    p.say("div", &["hu-value", if *warn { "hu-warn" } else { "" }], value);
                    if !under.is_empty() {
                        p.say("div", &[], under);
                    }
                });
            }
        });
    }

    fn row<'a>(&'a self, p: &mut P<'a>, room: Room<'a>, level: &'a Level, art: &'a Art) {
        let jumping = if level.aim == Some("jump") && !narrow(room) { "hu-jumping" } else { "" };
        p.el("div", &["hu-row", jumping], |p| {
            if level.aim.is_none() {
                for one in &level.actions {
                    let look = if one.on { "on" } else if one.can { "can" } else { "" };
                    // As large as leaves room for the longest name.
                    let wide = room.width / level.actions.len() as f32;
                    let high = if room.look.is_some() { 14.0 } else { 24.0 };
                    let mut k = ((wide - room.unit * 24.0) / 16.0).min(room.unit * high / 24.0).floor().max(1.0);
                    // Where the game's letters have no room beside the picture, they go under it.
                    let stacked = room.look.is_some() && !narrow(room) && wide - 16.0 * k < room.unit * 29.5;
                    if stacked {
                        k = (room.unit * 9.0 / 24.0).floor().max(1.0);
                    }
                    let under = if stacked { "hu-stacked" } else { "" };
                    p.button(&["hu-button", look, under], Act::Do(Ask::Do(one.action)), |p| {
                        if let Some(icon) = room.picture(&sprite_name(art.world, "icon", one.action, one.can || one.on)) {
                            p.picture(&[], icon, 16.0 * k, 24.0 * k);
                        }
                        p.el("div", &[], |p| {
                            p.say("div", &[], name(one));
                            if one.left >= 0 {
                                p.say("div", &[], &format!("{} left", one.left));
                            }
                        });
                    });
                }
                return;
            }
            p.button(&["hu-button", "can"], Act::Do(Ask::Stop), |p| p.text("Stop"));
            if level.aim == Some("throw") {
                for (tilt, height) in ["Low", "Mid", "High"].into_iter().enumerate() {
                    let look = if tilt as i32 == level.tilt { "on" } else { "can" };
                    p.button(&["hu-button", look], Act::Do(Ask::Aim(tilt as i32)), |p| p.text(height));
                }
            }
            let of = if level.aim == Some("jump") { JUMPS } else { THROWS };
            for go in 0..of {
                let fill = if level.aim == Some("jump") { draw::jump_colour(go as usize) } else { draw::CHOSEN };
                p.button(&["hu-strength"], Act::Do(Ask::Go(go)), |p| {
                    // A rising bar: the further right, the stronger.
                    p.drawing(&["hu-bar"], move |pen| {
                        let high = pen.height * (go as f32 + 1.5) / (of as f32 + 0.5);
                        pen.fill(0.0, pen.height - high, pen.width, high, fill);
                    });
                });
            }
        });
    }
}

impl Default for Pages {
    fn default() -> Self {
        Pages::new()
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[draw::STYLE], letters: [5.2, 5.2], look: &[draw::THEMED] };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.watched.after_frame(c);
        let Some(level) = self.watched.seen().and_then(|v| v.level.as_ref()) else { return };
        if !level::in_level(c.ram) {
            return;
        }
        let world = level::world(c.ram);
        if self.art.as_ref().is_none_or(|art| art.world != world) {
            self.art = Some(Art::new(c.rom, world));
        }
        if let Some(art) = &mut self.art {
            art.draw_ground(c.rom, level::map(c.ram));
            for f in &level.figures {
                art.make(c.rom, f.art, f.n);
            }
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("level", "Level")]
    }

    fn wanted(&self) -> Option<Wanted> {
        self.watched.seen()?.level.as_ref()?;
        Some(Wanted { page: "level", scene: "" })
    }

    fn pictures(&self, shelf: &mut Shelf<Ask>) {
        let Some(art) = &self.art else { return };
        if art.ground.len() == (LEVEL_W * LEVEL_H) as usize {
            shelf.add(&ground_name(art), LEVEL_W as usize, LEVEL_H as usize, |x, y| art.ground[y * LEVEL_W as usize + x]);
        }
        for (&(kind, n), one) in &art.sprites {
            // The bar's pictures are carved in dark stone; on a button that can be pressed they get more light.
            for bright in [false, true].into_iter().take(if kind == "icon" { 2 } else { 1 }) {
                shelf.add(&sprite_name(art.world, kind, n, bright), one.w, one.h, |x, y| {
                    let ink = one.px[y * one.w + x];
                    let [r, g, b, _] = art.colours[ink as usize];
                    let light = |c: u8| if bright { (f32::from(c) * 1.7).round().min(255.0) as u8 } else { c };
                    [light(r), light(g), light(b), if ink == 0 { 0 } else { 255 }]
                });
            }
        }
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut P<'a>) {
        let level = self.watched.seen().and_then(|v| v.level.as_ref());
        let (Some(level), Some(art)) = (level, &self.art) else {
            return p.el("div", &["hu"], |p| p.say("div", &["hu-note"], "The level shows here while you play one."));
        };
        let tight = if narrow(room) { "hu-narrow" } else { "" };
        p.el("div", &["hu", tight], |p| {
            p.el("div", &["hu-top"], |p| {
                self.map(p, room, level, art);
                self.figures(p, level);
            });
            let (look, words) = match level.aim {
                Some("jump") => ("aim", "Tap where to land, or how far below."),
                Some(_) => ("aim", "Set how high, then tap how hard to throw."),
                _ => ("", level.goal.words.as_str()),
            };
            p.say("div", &["hu-line", look], words);
            self.row(p, room, level, art);
        });
    }

    fn ask(&mut self, ask: Ask, _kept: &mut Kept) -> Option<&'static str> {
        let (what, n) = match ask {
            Ask::Map => return None,
            Ask::Do(action) => (buttons::DO, action),
            Ask::Go(power) => (buttons::GO, power),
            Ask::Aim(tilt) => (buttons::AIM, tilt),
            Ask::Stop => (buttons::STOP, 0),
        };
        self.wish = Some(Wish::Press { what, numbers: [n, 0] });
        None
    }

    fn tapped(&mut self, ask: Ask, tap: Tap, kept: &mut Kept) -> Option<&'static str> {
        if ask != Ask::Map {
            return self.ask(ask, kept);
        }
        let level = self.watched.seen().and_then(|v| v.level.as_ref())?;
        let [wide, thumb] = self.mapped.get();
        let [left, top, across] = draw::part(level);
        let scale = wide / across;
        let at = [left + tap.at[0] / scale, top + tap.at[1] / scale];
        let (what, n) = match draw::hit(level, at, thumb / scale)? {
            Hit::Human(human) => (buttons::HUMAN, human),
            Hit::Jump(power) => (buttons::GO, power),
        };
        self.wish = Some(Wish::Press { what, numbers: [n, 0] });
        None
    }

    fn wish(&mut self) -> Option<Wish> {
        self.wish.take()
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.art = None;
    }
}
