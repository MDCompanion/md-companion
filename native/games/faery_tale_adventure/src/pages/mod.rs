// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: a map of the world as far as it has been seen, with the menu's commands under it; the brother's figures
//! and what each does; and his bag, with a tap to use a thing.

mod draw;
mod look;
mod pins;

use crate::memory::{BROTHER, BROTHERS};
use crate::menu::{COMMAND, USE};
use crate::view::{Found, Reader, Seen, Spot};
use crate::world::{Making, World, INSIDE_Y};
use mdpages::explored::Rect;
use mdpages::fog::Fog;
use mdpages::map::{Follow, Map, MapView, Open};
use mdpages::sheet::Sheet;
use mdpages::ui::{Gesture, Land, Look, Own, Page, Unseen};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wish};
use shared::watched::Watched;
use shared::Bytes;
use std::rc::Rc;
use std::sync::Arc;

const STYLE: &str = "
.ft { display: flex; flex-direction: column; height: 100%; color: #fff; }
.ft-row { flex: none; }
.ft-fill { width: 100%; height: 100%; }
.ft-room { flex: 1; min-height: 0; }
.ft-bearing { flex: none; display: flex; align-items: center; gap: 0.4em; padding: 0.2em; background: #f4d8b4; color: #2e1200; font-size: calc(var(--mm) * 5.2); line-height: 1.15; }
.ft-bearing span { flex: 1; min-width: 0; }
.ft-pins { height: 100%; box-sizing: border-box; overflow-y: auto; display: flex; flex-direction: column; gap: 0.2em; padding: 0.2em; background: #d9ab78; }
.ft-pins button, .ft-bearing button { flex: none; padding: 0.35em 0.6em; min-height: calc(var(--mm) * 10); border: 2px solid #e0a050; background: #4a2008; color: #fff; font-size: calc(var(--mm) * 5.2); line-height: 1.15; }
.ft-wait { padding: 1em; font-size: calc(var(--mm) * 5.2); line-height: 1.4; }
";
/// In the game's style the letters and colours are the game's. Its letters are wide, so lines may wrap.
const LOOK: &str = "
.look .ft, .look .ft-wait { color: var(--gs-text); font-size: var(--gs-body); line-height: 1.4; }
.look .ft-bearing, .look .ft-pins { background: var(--gs-back); color: var(--gs-text); font-size: var(--gs-body); }
.look .ft-pins button, .look .ft-bearing button { border-radius: 0; border-color: var(--gs-gold); background: var(--gs-back); color: var(--gs-text); font-size: var(--gs-body); white-space: normal; }
";
/// Pixels of the world across the map to begin with: ten of the game's pictures outside, five under a roof.
const ACROSS: [f32; 2] = [3200.0, 1600.0];
/// A map moved by hand stays there this long, in seconds, or until "Back to me".
const HOLD: f64 = 60.0;
/// The cells the explored map is kept in, in pixels of the world, and how many there are across and down.
const CELL: i32 = 64;
const CELLS: [usize; 2] = [512, 640];
/// How much of a cell must have been on the picture, in pixels each way.
const ENOUGH: i32 = 16;
/// The rows of cells outside; those under a roof follow.
const OUTSIDE_CELLS: usize = 512;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Command(i32),
    Use(i32),
    /// The map: dragged and pinched.
    Map,
    /// The button over the map.
    Top,
    /// Open or close the list of discovered outdoor pins.
    Pins(bool),
    /// A place by its stable map id, or no destination.
    Pin(Option<i32>),
    /// The next part of the bag.
    More,
}

type P<'a> = Page<'a, Act<Ask>>;

pub struct Pages {
    pub watched: Watched<Reader>,
    fog: Fog,
    /// Where he last stood outside, for the map of the land while he is under a roof.
    outside: Option<Spot>,
    /// The maps of the land and of what is under a roof, the one on its way, and whether the land's has the hidden city.
    lands: [Option<Arc<Land>>; 2],
    making: Option<Making>,
    city: bool,
    unseen: [Option<Arc<Unseen>>; 2],
    /// What is explored changed since `unseen` was made.
    stale: bool,
    next: u64,
    views: [MapView; 2],
    /// While he is under a roof: the player asked for the land.
    land_asked: bool,
    /// Only for this view. Neither the choice nor the list travels with a save.
    choosing: bool,
    destination: Option<i32>,
    turned: usize,
    busy: bool,
    wish: Option<Wish>,
    look: Option<Look>,
    /// The cartridge has the tables the pages read.
    known: bool,
}

impl Pages {
    pub fn new(ratio: f32) -> Pages {
        Pages {
            watched: Watched::new(Reader::default()),
            views: [MapView::new(ratio), MapView::new(ratio)],
            fog: Fog::default(),
            outside: None,
            lands: [None, None],
            making: None,
            city: false,
            unseen: [None, None],
            stale: true,
            next: 0,
            land_asked: false,
            choosing: false,
            destination: None,
            turned: 0,
            busy: false,
            wish: None,
            look: None,
            known: false,
        }
    }

    /// Takes the game's letters and colours from the cartridge, so that the pages have them from the first moment.
    pub fn wear(&mut self, rom: &[u8]) {
        self.look = look::from_rom(rom);
        self.known = crate::known(rom);
    }

    fn world(&self) -> Option<&Rc<World>> {
        self.watched.view.world.as_ref()
    }

    /// Notes what the game's picture shows and what has been reached.
    fn explore(&mut self) {
        let Some(world) = self.world().cloned() else { return };
        let Some(v) = self.watched.seen() else { return };
        // Between a door and the other side the two do not belong together yet.
        let together = (v.view.x..v.view.x + 320).contains(&v.hero.x) && (v.view.y..v.view.y + 176).contains(&v.hero.y);
        if !v.on || !together || v.figures.is_none() || v.dead {
            return;
        }
        let (hero, view) = (v.hero, v.view);
        let span = |from: i32, size: i32| [(from + CELL - ENOUGH) / CELL, (from + size - ENOUGH) / CELL];
        let ([x0, x1], [y0, y1]) = (span(view.x, crate::memory::VIEW_W), span(view.y, crate::memory::VIEW_H));
        let cells = self.fog.explored().map(0);
        let new = (y0..=y1).any(|y| (x0..=x1).any(|x| !cells.is_some_and(|c| c.has(x, y))));
        if new {
            self.fog.seen(0, CELLS[0], CELLS[1], Rect { x0, y0, x1, y1 });
            self.stale = true;
        }
        if hero.y < INSIDE_Y {
            self.outside = Some(hero);
        }
        // A place is kept as the point where it was reached.
        if let Some(place) = world.place(hero.x, hero.y) {
            if !self.reached(&world).any(|(id, _)| id == place.id) {
                self.fog.learn((hero.y as u32) << 16 | hero.x as u32);
            }
        }
    }

    /// The places reached: their numbers, and where each was reached.
    fn reached<'a>(&'a self, world: &'a World) -> impl Iterator<Item = (i32, Spot)> + 'a {
        self.fog.explored().facts().filter_map(move |point| {
            let at = Spot { x: (point & 0xffff) as i32, y: (point >> 16) as i32 };
            world.place(at.x, at.y).map(|place| (place.id, at))
        })
    }

    /// Carries on with the maps and their unexplored parts.
    fn draw_up(&mut self) {
        let Some(world) = self.world().cloned() else { return };
        let Some(city) = self.watched.seen().filter(|v| v.on).map(|v| v.city) else { return };
        if self.making.is_none() {
            self.making = if self.lands[0].is_none() || self.city != city {
                Some(Making::new(false, city))
            } else {
                self.lands[1].is_none().then(|| Making::new(true, city))
            };
        }
        if let Some(making) = &mut self.making {
            if let Some(land) = making.step(&world) {
                let under = making.under;
                if !under {
                    self.city = making.city;
                }
                self.lands[usize::from(under)] = Some(land);
                self.making = None;
            }
        }
        if self.stale {
            self.stale = false;
            let cells = self.fog.explored().map(0);
            let rows = |rows: std::ops::Range<usize>| {
                let seen = rows.flat_map(|y| (0..CELLS[0]).map(move |x| cells.is_some_and(|c| c.has(x as i32, y as i32))));
                Unseen::new(CELLS[0], seen).map(Arc::new)
            };
            self.unseen = [rows(0..OUTSIDE_CELLS), rows(OUTSIDE_CELLS..CELLS[1])];
        }
    }

    fn under(&self, v: &Seen) -> bool {
        v.hero.y >= INSIDE_Y && !self.land_asked
    }

    fn map<'a>(&'a self, p: &mut P<'a>, v: &'a Seen, world: &'a World, room: Room<'a>) {
        let under = self.under(v);
        let which = usize::from(under);
        let Some(land) = &self.lands[which] else { return wait(p, "Unrolling the map…") };
        let (unit, look) = (room.unit, room.look);
        let view = &self.views[which];
        let mut pins = self.pins(world, v).peekable();
        let available = pins.peek().is_some();
        let choosing = available && self.choosing;
        let destination = self.destination.and_then(|id| self.pins(world, v).find(|pin| pin.id == id));
        let selected = destination.as_ref().map(|pin| pin.id);
        let top = if !view.following() {
            Some(("Back to me", Ask::Top))
        } else if v.hero.y >= INSIDE_Y {
            Some((if self.land_asked { "Indoors" } else { "The land" }, Ask::Top))
        } else {
            (available && !choosing).then_some(("Pins", Ask::Pins(true)))
        };
        let row = |height: i32| Own { height: Some(height as f32), ..Own::default() };
        p.el("div", &["ft"], |p| {
            p.sized("div", &["ft-row"], row(draw::top_high(draw::scale(unit))), |p| {
                p.board(&["ft-fill"], top.map(|(_, ask)| Act::Do(ask)), move |pen| {
                    draw::top(&mut Sheet::dressed(pen, draw::paper(look), look), world, look, unit, v, top, selected.is_some() || choosing);
                });
            });
            if choosing {
                pins::bar(p, "Choose a pin. Distances are in a straight line.", "Cancel", Ask::Pins(false));
            } else if let Some(pin) = destination {
                pins::bar(p, &pin.bearing(v.hero), "Clear", Ask::Pin(None));
            }
            p.el("div", &["ft-room"], |p| {
                if choosing {
                    p.el("div", &["ft-pins"], |p| {
                        for pin in pins {
                            p.button(&[], Act::Do(Ask::Pin(Some(pin.id))), |p| p.text(&pin.bearing(v.hero)));
                        }
                    });
                    return;
                }
                p.grip(&["ft-fill"], Act::Do(Ask::Map), move |pen| {
                    let hero = if under || v.hero.y < INSIDE_Y { Some(v.hero) } else { v.outside };
                    let target = hero.map(|at| [at.x as f32, (at.y - if under { INSIDE_Y } else { 0 }) as f32]);
                    let open = Open::At(pen.width / ACROSS[which]);
                    let map = Map {
                        follow: Follow::After(HOLD),
                        unseen: self.unseen[which].as_ref(),
                        ..Map::new(if under { "under" } else { "land" }, land, target, open)
                    };
                    view.draw(pen, room.now, &map, |pen, at| draw::marks(pen, look, at, unit, world, v, under, selected));
                });
            });
            p.sized("div", &["ft-row"], row(draw::commands_high(room.width as i32, unit)), |p| {
                let busy = self.busy;
                p.board(&["ft-fill"], draw::command_actions().map(Act::Do), move |pen| {
                    draw::command_buttons(&mut Sheet::dressed(pen, draw::paper(look), look), world, look, unit, busy);
                });
            });
        });
    }
}

fn wait<'a>(p: &mut P<'a>, words: &str) {
    p.el("div", &["ft"], |p| p.say("div", &["ft-wait"], words));
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.0], look: &[LOOK] };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        // At the title the next game has seen nothing yet.
        let title = c.ram.u16(BROTHER) == 0;
        if title {
            (self.fog, self.outside, self.stale) = (Fog::default(), None, true);
        }
        let jumped = std::mem::replace(&mut self.next, c.frame + 1) != c.frame;
        self.stale |= jumped;
        if jumped || title {
            (self.choosing, self.destination) = (false, None);
        }
        self.fog.frame(c.frame, None);
        if self.watched.after_frame(c) {
            self.explore();
            if !self.watched.seen().is_some_and(pins::outdoors) {
                self.choosing = false;
            }
            let Some(world) = self.world().cloned() else { return };
            let found: Vec<Found> = self.reached(&world).map(|(id, at)| Found { id, x: at.x, y: at.y }).collect();
            let outside = self.outside;
            if let Some(v) = self.watched.seen_mut().filter(|v| v.on) {
                v.found = found;
                v.outside = v.outside.or(outside);
            }
        }
        if self.watched.seen().is_some_and(|v| v.hero.y < INSIDE_Y) {
            self.land_asked = false;
        }
        self.draw_up();
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            // Without the tables every page only says to start a game.
            _ if !self.known => Now::Absent,
            "pins" => Now::Chosen(if self.destination.is_some() { "Set" } else { "None" }.into()),
            "land" => Now::Chosen(if self.land_asked { "On" } else { "Off" }.into()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        let brother = self.watched.seen().and_then(|v| v.figures.as_ref()).map(|f| f.brother.to_string());
        let brother = brother.filter(|name| BROTHERS.contains(&name.as_str()) && !name.is_empty());
        vec![Entry::new("map", "Map"), Entry::new("hero", "Hero").label(brother), Entry::new("bag", "Bag")]
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let started = self.watched.seen().filter(|v| v.on).zip(self.world().map(Rc::as_ref));
        let Some((v, world)) = started else { return wait(p, "Start a game.") };
        let (unit, look) = (room.unit, room.look);
        match id {
            "map" => self.map(p, v, world, room),
            "hero" => {
                if let Some(figures) = &v.figures {
                    p.drawing(&["ft-fill"], move |pen| draw::hero(&mut Sheet::dressed(pen, draw::paper(look), look), world, look, unit, figures));
                }
            }
            _ => {
                let bag = draw::bag_layout(v, room.height as i32, unit, self.turned, room.look.is_some());
                let actions: Vec<_> = bag.actions().map(Act::Do).collect();
                let busy = self.busy;
                p.board(&["ft-fill"], actions, move |pen| draw::bag(&mut Sheet::dressed(pen, draw::paper(look), look), world, look, unit, v, &bag, busy));
            }
        }
    }

    fn ask(&mut self, ask: Ask, _kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Command(choice) => self.wish = Some(Wish::Press { what: COMMAND, numbers: [choice, 0] }),
            Ask::Use(item) => self.wish = Some(Wish::Press { what: USE, numbers: [item, 0] }),
            Ask::Pins(open) => self.choosing = open,
            Ask::Pin(id) => {
                self.destination = id;
                self.choosing = false;
            }
            Ask::Top => {
                let under = self.watched.seen().is_some_and(|v| self.under(v));
                match &self.views[usize::from(under)] {
                    view if !view.following() => view.centre(),
                    _ => self.land_asked ^= true,
                }
            }
            Ask::More => self.turned += 1,
            Ask::Map => {}
        }
        None
    }

    fn wish(&mut self) -> Option<Wish> {
        self.wish.take()
    }

    fn came(&mut self, _said: &[String], busy: bool) {
        self.busy = busy;
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        let under = self.watched.seen().is_some_and(|v| self.under(v));
        self.views[usize::from(under)].moved(gesture, now);
    }

    /// Where he last stood outside, and what has been explored.
    fn state(&mut self) -> String {
        let at = self.outside.unwrap_or_default();
        format!("{} {} {}", at.x, at.y, self.fog.save())
    }

    fn set_state(&mut self, state: &str, frame: u64) {
        (self.choosing, self.destination) = (false, None);
        let mut parts = state.splitn(3, ' ');
        let [x, y] = [0; 2].map(|_| parts.next().and_then(|n| n.parse().ok()).unwrap_or(0));
        self.outside = (x != 0 || y != 0).then_some(Spot { x, y });
        self.fog.load(parts.next(), frame);
        (self.stale, self.next) = (true, frame);
    }

    fn moving(&self, now: f64) -> bool {
        self.making.is_some() || self.views.iter().any(|view| view.moving(now))
    }
}
