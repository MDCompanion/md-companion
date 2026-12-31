// SPDX-License-Identifier: GPL-3.0-only
//! The map page of Phantasy Star II and III: the map in the game's own tiles or a simple one, with a menu of its options.

use super::marks::Marks;
use super::{Area, Art};
use mdpages::artmap::Picture;
use mdpages::map::{Follow, Map, MapView, Open, UNSEEN};
use mdpages::ui::{when, Colour, Gesture, Land, Page, Unseen};
use mdpages::{Act, Kept, Room};
use std::sync::Arc;

pub const STYLE: &str = "
.ps4-page { position: relative; height: 100%; display: flex; flex-direction: column; font-size: calc(var(--mm) * 5); line-height: 1.25; }
.ps4-head { flex: none; display: flex; align-items: center; gap: var(--mm); min-height: calc(var(--mm) * 12); }
.ps4-where { flex: 1; min-width: 0; min-height: calc(var(--mm) * 6); overflow: hidden; line-clamp: 2; }
.ps4-where.whole { line-clamp: 0; }
.ps4-head button, .ps4-menu button { flex: none; min-height: calc(var(--mm) * 12); min-width: calc(var(--mm) * 12); text-align: center; border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; padding: 0 calc(var(--mm) * 2); }
.ps4-menu { position: absolute; top: calc(var(--mm) * 13); right: 0; max-width: 100%; box-sizing: border-box; background: #10131a; padding: var(--mm); display: flex; flex-direction: column; gap: var(--mm); }
.ps4-map { flex: 1; min-height: 0; }
.ps4-art-note { flex: 1; padding: calc(var(--mm) * 2) 0; }
";

pub const LOOK: &str = "
.look .ps4-where, .look .ps4-head button, .look .ps4-menu button, .look .ps4-art-note { font-size: var(--gs-large); }
.look .ps4-head button, .look .ps4-menu button { background: var(--gs-back); color: var(--gs-text); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); }
.look .ps4-menu { background: var(--gs-back); }
";

/// The colours of the simple map, by the digits of `Area::cells`.
const CELLS: [Colour; 5] =
    [UNSEEN, [0x3d, 0x5c, 0x45, 255], [0x6d, 0x5a, 0x46, 255], [0xd9, 0xb4, 0x4a, 255], [0x3a, 0x40, 0x52, 255]];

/// Names in `Kept`.
pub const MAP_STYLE: &str = "map-style";
pub const HIDDEN: &str = "unexplored-hidden";
const TRACK: &str = "snap-to-party";

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// The line above the map.
    Where,
    /// The menu, and what is in it.
    Options,
    Style,
    Unexplored,
    Track,
    Centre,
}

/// The state of the map page, and the player's choices.
pub struct MapPage {
    view: MapView,
    overview_hold: Option<f64>,
    /// The map and the cells that `simple` and `unseen` were made from.
    made: (i32, String),
    simple: Option<Arc<Land>>,
    unseen: Option<Arc<Unseen>>,
    menu: bool,
    whole: bool,
    pub is_simple: bool,
    pub hidden: bool,
    pub track: bool,
}

/// What the page shows now. `own` are buttons of the game's own beside the menu's.
pub struct Shown<'a, A> {
    pub room: Room<'a>,
    pub area: &'a Area,
    /// None before the first map.
    pub art: Option<&'a Art>,
    pub picture: Option<&'a Picture>,
    pub loading: bool,
    pub goal: Option<&'a str>,
    pub own: Vec<(&'static str, A)>,
    pub means: fn(Ask) -> A,
}

impl MapPage {
    pub fn new(kept: &Kept, ratio: f32) -> MapPage {
        let mut page = MapPage {
            view: MapView::new(ratio),
            overview_hold: None,
            made: (-1, String::new()),
            simple: None,
            unseen: None,
            menu: false,
            whole: false,
            is_simple: false,
            hidden: false,
            track: true,
        };
        page.settings(kept);
        page
    }

    /// Open game art at half scale and keep the chosen zoom as tracking resumes after a gesture.
    pub fn with_overview(mut self, hold_seconds: f64) -> Self {
        self.overview_hold = Some(hold_seconds);
        self
    }

    pub fn settings(&mut self, kept: &Kept) {
        self.is_simple = kept.get(MAP_STYLE) == Some("simple");
        self.hidden = kept.is_on(HIDDEN, false);
        self.track = kept.is_on(TRACK, true);
    }

    /// Makes what the chosen style needs of the simple map and the unseen cells, anew when what is explored has changed.
    pub fn lay_out(&mut self, area: &Area) {
        let (width, height) = (area.width as usize, area.height as usize);
        if !area.on || width * height == 0 || area.cells.len() != width * height {
            return;
        }
        if self.made.0 != area.map || self.made.1 != area.cells {
            self.made = (area.map, area.cells.clone());
            (self.simple, self.unseen) = (None, None);
        }
        let digits = area.cells.as_bytes();
        if self.is_simple && self.simple.is_none() {
            let colour = |x: usize, y: usize| CELLS[usize::from(digits[y * width + x] - b'0').min(4)];
            self.simple = Land::from_picture(width, height, colour).map(Arc::new);
        }
        if !self.is_simple && self.hidden && self.unseen.is_none() {
            self.unseen = Unseen::new(width, digits.iter().map(|&d| d != b'0')).map(Arc::new);
        }
    }

    pub fn ask(&mut self, ask: Ask, kept: &mut Kept) {
        if matches!(ask, Ask::Map | Ask::Where) {
            self.menu = false;
        }
        match ask {
            Ask::Map => {}
            Ask::Where => self.whole = !self.whole,
            Ask::Options => (self.menu, self.whole) = (!self.menu, false),
            Ask::Style => kept.set(MAP_STYLE, if self.is_simple { "art" } else { "simple" }),
            Ask::Unexplored => kept.turn(HIDDEN, !self.hidden),
            Ask::Track => kept.turn(TRACK, !self.track),
            Ask::Centre => self.view.centre(),
        }
        self.settings(kept);
    }

    pub fn close_menu(&mut self) {
        self.menu = false;
    }

    pub fn moved(&mut self, gesture: Gesture, now: f64) {
        self.menu = false;
        self.view.moved(gesture, now);
    }

    pub fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }

    pub fn page<'a, A: 'a>(&'a self, p: &mut Page<'a, Act<A>>, s: Shown<'a, A>) {
        let act = |ask| Act::Do((s.means)(ask));
        let map = act(Ask::Map);
        p.el("div", &["ps4-page"], |p| {
            p.el("div", &["ps4-head"], |p| {
                p.press("div", &["ps4-where", when(self.whole, "whole")], act(Ask::Where), |p| p.text(s.goal.unwrap_or("")));
                for (name, ask) in s.own {
                    p.button(&[], Act::Do(ask), |p| p.text(name));
                }
                p.button(&[], act(Ask::Options), |p| p.text("..."));
            });
            self.middle(p, s.room, (s.area, s.art), s.picture, s.loading, map);
            if self.menu {
                p.el("div", &["ps4-menu"], |p| {
                    let mut choice = |ask: Ask, words: &str| p.button(&[], act(ask), |p| p.text(words));
                    choice(Ask::Style, if self.is_simple { "Map style: Simple" } else { "Map style: Game art" });
                    if !self.is_simple {
                        choice(Ask::Unexplored, if self.hidden { "Unexplored: Hidden" } else { "Unexplored: Shown" });
                    }
                    choice(Ask::Track, if self.track { "Track: On" } else { "Track: Off" });
                    if self.is_simple {
                        choice(Ask::Centre, "Centre");
                    }
                });
            }
        });
    }

    /// The map, or why there is none.
    fn middle<'a, A: 'a>(&'a self, p: &mut Page<'a, Act<A>>, room: Room<'a>, (area, art): (&'a Area, Option<&'a Art>), picture: Option<&'a Picture>, loading: bool, map: Act<A>) {
        let Some(art) = art.filter(|_| area.on) else { return };
        let follow = if self.track { self.overview_hold.map_or(Follow::Walking, Follow::After) } else { Follow::Never };
        let marks = move || Marks { party: art.party, screen: art.screen, chests: &art.chests, places: &art.places };
        if self.is_simple {
            let Some(land) = &self.simple else { return };
            let dot = area.cell_pixels as f32;
            let target = area.party.map(|h| [h.x as f32 + 0.5, h.y as f32 + 0.5]);
            return p.grip(&["ps4-map"], map, move |pen| {
                let key = format!("simple {} {}", area.map, area.cells.len());
                let shown = Map { follow, ..Map::new(&key, land, target, Open::Fit) };
                self.view.draw(pen, room.now, &shown, |pen, at| marks().draw(pen, at, &room, dot, |_, _| {}));
            });
        }
        let Some(picture) = picture.filter(|_| art.on) else {
            return p.press("div", &["ps4-art-note"], map, |p| p.text(if loading { "Loading" } else { "No map in this scene" }));
        };
        p.grip(&["ps4-map"], map, move |pen| {
            let target = art.party.map(|at| [at.x as f32, at.y as f32]);
            let unseen = self.unseen.as_ref().filter(|_| self.hidden);
            let (key, scale) = if self.overview_hold.is_some() {
                // A new rendering of the same area has a fresh picture serial, but keeps its view.
                (picture.key.split_once('#').map_or(picture.key.as_str(), |(area, _)| area), room.ratio * 0.5)
            } else {
                (picture.key.as_str(), room.ratio)
            };
            let shown = Map { follow, unseen, ..Map::new(key, &picture.land, target, Open::At(scale)) };
            self.view.draw(pen, room.now, &shown, |pen, at| marks().draw(pen, at, &room, 1.0, |_, _| {}));
        });
    }
}
