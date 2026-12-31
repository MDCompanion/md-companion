// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Gunstar Heroes: the players, the ground of a stage or the board of the dice palace, the bosses of
//! the stages, the weapons and what each pair does, and the guardian being fought.

mod arms;
mod art;
mod foes;

use crate::map::Ground;
use crate::status::{Reader, Seen};
use crate::weapons::{known_shots, FIRE_WITH};
use crate::wideview::{ACTIVE, SCENE, STAGE_PLAY};
use art::{Land, LookWatch};
use mdpages::artmap::{Builder, Pace};
use mdpages::map::{Folding, Follow, Map, MapView, Open};
use mdpages::ui::{self, Colour, Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wanted, Wish};
use shared::watched::Watched;
use shared::Bytes;
use std::sync::Arc;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// Which weapons are to fire: 1 the first, 2 the second, 3 both.
    Fire(i32),
    /// More of a shot, by its number.
    Shot(usize),
    /// How the guardian is beaten.
    How,
    /// What waits on each square of the palace.
    Squares,
    /// More of a square, by its number.
    Square(usize),
}

/// Names in `Kept`: what the player chose to see.
const HOW: &str = "how";
const SQUARES: &str = "squares";

const STYLE: &str = "
.board { width: 100%; height: 100%; }
.gunstar { display: grid; gap: calc(1.5 * var(--mm)); font-size: calc(5 * var(--mm)); align-content: start; }
.gunstar strong { color: #ffc74d; font-weight: bold; }
.gunstar b { font-size: 1.7em; }
.ground { height: 100%; display: flex; flex-direction: column; overflow: hidden; }
.ground .map { flex: 1; min-height: 0; }
.ground .key { flex: none; height: calc(8 * var(--mm)); box-sizing: border-box; padding-top: calc(1.2 * var(--mm)); font-size: calc(5 * var(--mm)); line-height: 1.1; white-space: nowrap; }
";

const LOOK: &str = "
.look { frame: none; }
.themed .pp-list button.on { color: var(--gs-back); background: var(--gs-text); }
.look .gunstar strong, .look .gunstar b { color: var(--gs-text); font-size: var(--gs-large); }
.look .gunstar strong.now { color: var(--gs-back); background: var(--gs-text); }
.look .ground .key { font-size: var(--gs-body); }
";

pub struct Pages {
    pub watched: Watched<Reader>,
    look: LookWatch,
    ground: Builder<Land>,
    view: MapView,
    how: bool,
    squares: bool,
    shot: Option<usize>,
    square: Option<usize>,
    wish: Option<Wish>,
    /// The cartridge has the code the weapons and the guardians are read by.
    known: bool,
    wanted: Option<Wanted>,
}

type P<'a> = Page<'a, Act<Ask>>;

pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(&[shown, ..]) = record("gunstar-shown").as_deref() {
        for (name, bit) in [(HOW, 1), (SQUARES, 2)] {
            kept.fill(name, if shown & bit != 0 { "on" } else { "off" });
        }
    }
}

impl Pages {
    fn clear_partner(&mut self) {
        if let Some(arms) = self.watched.seen_mut().and_then(|v| v.arms.as_mut()) {
            arms.partner = None;
        }
    }

    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        Pages {
            watched: Watched::new(Reader::default()),
            look: LookWatch::default(),
            ground: Builder::new(Land, Pace { calm: 90, ..Pace::default() }, run),
            view: MapView::new(ratio),
            how: kept.is_on(HOW, false),
            squares: kept.is_on(SQUARES, false),
            shot: None,
            square: None,
            wish: None,
            known: false,
            wanted: None,
        }
    }

    /// The game's look from its cartridge, so that already the first words wear it.
    pub fn with_rom(mut self, rom: &[u8]) -> Pages {
        self.look.start_with(rom);
        self.known = known_shots(rom);
        self
    }

    fn map<'a>(&'a self, p: &mut P<'a>, v: &'a Seen, room: Room<'a>) {
        if let Some(palace) = &v.palace {
            let picked = self.square.filter(|_| self.squares);
            let asks = std::iter::once(Ask::Squares).chain((0..palace.squares.len()).map(Ask::Square));
            return p.board(&["board"], asks.map(Act::Do), move |pen| foes::palace(pen, palace, self.squares, picked, room.unit, room.look));
        }
        let Some(ground) = &v.ground else {
            let why = match v.player.as_ref().map(|p| p.stage) {
                None => "Choose a stage",
                Some(2) => "No map here. The mine track loops.",
                Some(3) => "No map here. The ship moves in separate columns.",
                Some(6) => "No map here. The ship flies freely.",
                Some(7) => "No map here.",
                _ => "Loading map",
            };
            return note(p, why);
        };
        let of = |key: &str| key.split('#').next() == Some(&ground.key);
        match self.ground.picture().filter(|made| of(&made.key)) {
            Some(made) => self.stage(p, ground, &made.key, &made.land, room),
            None => note(p, "Loading map"),
        }
    }

    /// The part of the stage the player is in, whole. A pinch changes the size until the next part.
    fn stage<'a>(&'a self, p: &mut P<'a>, g: &'a Ground, key: &'a str, land: &'a Arc<ui::Land>, room: Room<'a>) {
        const WHITE: Colour = [255; 4];
        const SEAM: Colour = [0x5f, 0x86, 0xd8, 255];
        const RING: Colour = [0xff, 0x4a, 0x3d, 255];
        p.el("div", &["ground"], |p| {
            p.grip(&["map"], Act::Do(Ask::Map), move |pen| {
                let here = [g.x as f32, g.y as f32];
                let map = Map { follow: Follow::After(4.0), fold: Folding::Always, seam: SEAM, ..Map::new(key, land, Some(here), Open::Fit) };
                self.view.draw(pen, room.now, &map, |pen, at| {
                    // The console's picture.
                    let (left, top) = (g.view_x.max(0), g.view_y.max(0));
                    let (right, low) = ((g.view_x + 320).min(g.width), (g.view_y + 224).min(g.height));
                    at.frame(pen, [left, top, right - left, low - top].map(|v| v as f32), 2.0 * room.ratio, WHITE);
                    // The player: a ring, so that nothing under it is lost.
                    let Some([x, y]) = at.target.map(|t| at.to(t)) else { return };
                    for (colour, thick) in [([0, 0, 0, 255], 7.0 * room.ratio), (RING, 4.0 * room.ratio)] {
                        pen.circle(x, y, 3.0 * room.unit + thick / 2.0, thick, colour);
                    }
                });
            });
            let part = if g.parts > 1 { format!("Part {} of {}\u{a0}\u{a0} ", g.part, g.parts) } else { String::new() };
            p.say("div", &["key"], &format!("{part}{}", g.name));
        });
    }
}

/// The page this look calls for.
fn page_for(v: &Seen) -> Option<&'static str> {
    if v.guardian.is_some() {
        Some("guardian")
    } else if v.palace.is_some() {
        Some("map")
    } else {
        // While there is something to choose: before the first stage, and with a weapon on the ground.
        v.arms.as_ref().filter(|a| a.room.is_some() || a.lies != 0).map(|_| "weapons")
    }
}

/// What to ask for after `last`. A weapon on the ground is no scene of its own: the weapons stay when it is gone.
fn next_wanted(last: Option<Wanted>, page: Option<&'static str>) -> Option<Wanted> {
    match page {
        Some(page) => Some(Wanted { page, scene: "" }),
        None => last.filter(|w| *w == Wanted::STAY || w.page == "weapons").map(|_| Wanted::STAY),
    }
}

fn note(p: &mut P, words: &str) {
    p.say("div", &["gunstar"], words);
}

fn status(p: &mut P, v: &Seen) {
    let Some(player) = &v.player else { return note(p, "Choose a stage") };
    p.el("div", &["gunstar"], |p| {
        p.say("strong", &[], &format!("Stage {}", player.stage));
        let first = (player.first_out != Some(true)).then_some(player.vitality);
        for (n, vitality) in [(1, first), (2, player.second)] {
            if let Some(vitality) = vitality {
                p.say("div", &[], &format!("Player {n} vitality"));
                p.say("b", &[], &vitality.to_string());
            }
        }
        let Some(gear) = &v.gear else { return };
        if let Some(boss) = gear.boss {
            p.say("strong", &[], &format!("Boss {boss}"));
        }
        p.say("div", &[], &format!("Score {}", gear.score));
        let held: Vec<&str> = [gear.first, gear.second].into_iter().filter(|name| !name.is_empty()).collect();
        if !held.is_empty() {
            p.say("div", &[], &format!("Held {}", held.join(" / ")));
        }
        if !gear.active.is_empty() {
            p.say("div", &[], &format!("Using {}", gear.active));
        }
    });
}

/// Stage finishes from Deeto's Genesis walkthrough (gamefaqs.gamespot.com/genesis/563327-gunstar-heroes/faqs/8782) and
/// the Gunstar Heroes Wiki (gunstarpedia.fandom.com). These are reference entries, so no completion marks are inferred
/// from the stage selector.
static FINISHES: &[&str] = &["Pinky Roader", "Seven Force", "Orange", "Black Beat Stepper", "Smash Daisaku", "Core Guard", "Golden Silver"];

fn goals(p: &mut P, v: &Seen) {
    let stage = v.player.as_ref().map_or(0, |player| player.stage as usize);
    p.el("div", &["gunstar"], |p| {
        p.say("strong", &[], "Stage bosses");
        for (n, boss) in (1..).zip(FINISHES) {
            let (tag, class): (_, &[&str]) = if n == stage { ("strong", &["now"]) } else { ("div", &[]) };
            p.say(tag, class, &format!("{n} {boss}"));
        }
    });
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[LOOK] };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.look.after_frame(c);
        self.ground.after_frame(c);
        let looked = self.watched.after_frame(c);
        if looked {
            self.wanted = next_wanted(self.wanted, self.watched.seen().and_then(page_for));
        }
        if !looked && (c.ram.u8(ACTIVE) & 3 != 3 || c.ram.u16(SCENE) != STAGE_PLAY) {
            self.clear_partner();
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.look()
    }

    fn added_now(&self, key: &str) -> Now {
        let chosen = |on: bool| Now::Chosen(if on { "On" } else { "Off" }.into());
        match key {
            "panel-status" | "panel-map" | "panel-goals" | "map-return" => Now::Unknown,
            _ if !self.known => Now::Absent,
            "how" => chosen(self.how),
            "squares" => chosen(self.squares),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        let all = [("status", "Status"), ("map", "Map"), ("goals", "Goals"), ("weapons", "Weapons"), ("guardian", "Guardian")];
        all.map(|(id, title)| Entry::new(id, title)).into()
    }

    fn wanted(&self) -> Option<Wanted> {
        self.wanted
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(v) = self.watched.seen() else { return };
        let unit = room.unit;
        match id {
            "map" => self.map(p, v, room),
            "goals" => goals(p, v),
            "weapons" => match &v.arms {
                Some(arms) if !v.figures.is_empty() => {
                    let fire = [1, 2, 3].map(Ask::Fire);
                    let asks = fire.into_iter().chain((0..v.figures.len()).map(Ask::Shot));
                    p.board(&["board"], asks.map(Act::Do), move |pen| arms::weapons(pen, arms, &v.figures, self.shot, unit, room.look));
                }
                _ => note(p, "This panel shows Player 1's weapons."),
            },
            "guardian" => match &v.guardian {
                Some(g) => p.board(&["board"], [Act::Do(Ask::How)], move |pen| foes::guardian(pen, g, v, self.how, unit, room.look)),
                None => note(p, "A guardian’s strength shows here while you fight one."),
            },
            _ => status(p, v),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        let turned = |picked: Option<usize>, n: usize| Some(n).filter(|_| picked != Some(n));
        match ask {
            Ask::Map => {}
            Ask::Fire(firing) => self.wish = Some(Wish::Press { what: FIRE_WITH, numbers: [firing, 0] }),
            Ask::Shot(n) => self.shot = turned(self.shot, n),
            Ask::How => self.how = !self.how,
            Ask::Squares => self.squares = !self.squares,
            Ask::Square(n) => self.square = turned(self.square, n),
        }
        kept.turn(HOW, self.how);
        kept.turn(SQUARES, self.squares);
        None
    }

    fn wish(&mut self) -> Option<Wish> {
        self.wish.take()
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.ground.reset();
        self.clear_partner();
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mdpages::nav::Nav;

    #[test]
    fn the_weapons_stay_and_a_guardian_goes_again() {
        let entries = || ["status", "map", "goals", "weapons", "guardian"].map(|id| Entry::new(id, id)).to_vec();
        let mut nav = Nav::default();
        nav.start("goals", "", entries());
        let mut wanted = None;
        let mut look = |page: Option<&'static str>, times: usize| {
            for _ in 0..times {
                wanted = next_wanted(wanted, page);
                nav.update(entries(), wanted, 1.0);
            }
            nav.shown()
        };
        assert_eq!(look(Some("guardian"), 1), "guardian");
        assert_eq!(look(None, 9), "goals");
        assert_eq!(look(Some("weapons"), 1), "weapons");
        assert_eq!(look(None, 9), "weapons");
        assert_eq!(look(Some("map"), 1), "map");
        assert_eq!(look(None, 9), "weapons");
        assert_eq!(look(Some("weapons"), 1), "weapons");
        assert_eq!(look(None, 9), "weapons");
        // The player goes to the map; the next weapon does not take it away at once.
        assert!(nav.open("map", 2.0));
        nav.update(entries(), next_wanted(wanted, Some("weapons")), 3.0);
        assert_eq!(nav.shown(), "map");
    }
}
