// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Fantastic Dizzy: the area in the game's own art with what was left behind, and the pack with what
//! its things are for. What helps comes only as far as the player asks: a tap on a thing asks a question, a further one
//! gives a clue, the third the answer.

mod map;
mod pack;
mod style;

use crate::art::Art;
use crate::icons::{Icon, SIDE};
use crate::items::ITEMS;
use crate::look;
use crate::view::{area_name, Pin, PinKind, Reader, Reveal, Views};
use map::{Drawer, MapPage};
use mdpages::ui::{when, Gesture, Look, Page, Tap};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Shelf, Style};
use pack::Card;
use shared::pages::{button_names, PictureShown};
use std::cell::Cell;
use widescreen::Machine;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// A thing in the pack, by its number.
    Thing(i32),
    /// The stronger clue, then the answer.
    More,
    /// Back to the pack.
    Back,
    Help,
    Finds,
    Quests,
    Reveal(Reveal),
    Locate(PinKind, i32),
    Map,
    Overview,
    Centre,
    Fog,
    Drawer(Drawer),
    /// The map of an area seen before.
    Area(i32),
}

/// Names in `Kept`.
const REVEAL: &str = "reveal";
const UNEXPLORED: &str = "unexplored";
const VISITED: &str = "visited";
const HIDDEN: &str = "hidden";
const SHOWN: &str = "shown";
/// Frames between two looks at the memory.
const EVERY: u64 = 4;

pub struct Pages {
    reader: Reader,
    views: Option<Views>,
    look: Option<Look>,
    art: Art,
    map: MapPage,
    card: Card,
    /// Another page was shown: the pack page begins anew when it comes back.
    away: Cell<bool>,
    buttons: [String; 4],
}

type P<'a> = Page<'a, Act<Ask>>;

pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    let mut text = |name: &str| record(name).and_then(|bytes| String::from_utf8(bytes).ok());
    if let Some(visited) = text("visited.json") {
        kept.fill(VISITED, &visited);
    }
    let settings = text("settings.json").and_then(|text| shared::serde_json::from_str::<shared::serde_json::Value>(&text).ok());
    for name in [REVEAL, UNEXPLORED] {
        if let Some(value) = settings.as_ref().and_then(|s| s[name].as_str()) {
            kept.fill(name, value);
        }
    }
}

impl Pages {
    /// `ratio` is that of the screen.
    pub fn new(kept: &Kept, ratio: f32) -> Pages {
        let mut reader = Reader::default();
        reader.reveal = Reveal::named(kept.get(REVEAL).unwrap_or(""));
        reader.hidden = kept.get(UNEXPLORED) == Some(HIDDEN);
        reader.earlier = kept.get(VISITED).unwrap_or("").into();
        Pages {
            reader,
            views: None,
            look: None,
            art: Art::default(),
            map: MapPage::new(ratio),
            card: Card::default(),
            away: Cell::new(false),
            buttons: button_names(kept),
        }
    }

    /// The game's look from its cartridge, so that already the first words wear it.
    pub fn with_rom(mut self, rom: &[u8]) -> Pages {
        self.look = look::look(rom);
        self
    }

    pub fn views(&self) -> Option<&Views> {
        self.views.as_ref()
    }

    /// Reads the game again, and settles what follows from it.
    fn update(&mut self, rom: &[u8], ram: &[u8]) {
        let views = self.reader.look(rom, ram);
        self.map.update(&views);
        self.card.update(&views);
        self.views = Some(views);
    }
}

fn button(p: &mut P, names: &[&str], ask: Ask, words: &str) {
    p.button(names, Act::Do(ask), |p| p.text(words));
}

/// What a thing is called where there is little room.
fn short_name(index: i32) -> &'static str {
    match index {
        2 => "Forest lift key",
        13 => "Denzil's lift key",
        16 => "Grand Dizzy's lift key",
        17 => "Dylan's lift key",
        58 => "Golden egg",
        _ => ITEMS[index as usize].name,
    }
}

fn pin_name(pin: &Pin) -> String {
    let name = if pin.kind == PinKind::Drop { short_name(pin.index) } else { "Star" };
    format!("{name} in {}", area_name(pin.area))
}

/// A button for each find; the stars are numbered.
fn finds(p: &mut P, pins: &[Pin]) {
    let mut stars = 0;
    for pin in pins {
        let mut name = pin_name(pin);
        if pin.kind == PinKind::Star {
            stars += 1;
            name = format!("{stars}. {name}");
        }
        button(p, &["find"], Ask::Locate(pin.kind, pin.index), &name);
    }
    if pins.is_empty() {
        p.say("div", &["note"], "No drops or missed stars seen yet.");
    }
}

/// The text with the player's own name for button B.
fn with_button(text: &str, b: &str) -> String {
    let word = |word: &str| match word {
        "B" => b.to_string(),
        "B." => format!("{b}."),
        _ => word.into(),
    };
    text.split(' ').map(word).collect::<Vec<_>>().join(" ")
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[style::STYLE], letters: [5.2, 6.4], look: &[style::LOOK] };
    const STRIP: &'static str = "dashboard";

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.reader.picture = PictureShown::of(kept);
        self.reader.frame(&Machine { rom: c.rom, ram: c.ram, vdp: c.vdp }, c.frame);
        if self.away.take() {
            self.card = Card::default();
        }
        if c.frame % EVERY == EVERY - 1 {
            self.update(c.rom, c.ram);
            self.buttons = button_names(kept);
        }
        let here = self.views.as_ref().and_then(|v| v.map.as_ref()).filter(|here| here.screen_x.is_some()).map(|here| here.area);
        if let Some(area) = self.map.looking.or(here) {
            self.art.after_frame(c.rom, c.ram, area, here);
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            "help" => Now::Chosen(self.reader.reveal.label().into()),
            "fog" => Now::Chosen(if self.reader.hidden { "On" } else { "Off" }.into()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        let area = self.views.as_ref().and_then(|v| v.map.as_ref()).map(|here| area_name(here.area));
        vec![Entry::new("map", "Map").label(area), Entry::new("status", "Dizzy")]
    }

    fn pictures(&self, shelf: &mut Shelf<Ask>) {
        let carried = self.views.iter().flat_map(|v| &v.carried);
        for Icon { name, dots } in carried.filter_map(|c| self.reader.icons.get(c.index)) {
            shelf.add(name, SIDE, SIDE, |x, y| dots[y * SIDE + x]);
        }
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(v) = &self.views else { return };
        if id != "status" {
            self.away.set(true);
        }
        match id {
            "status" => self.pack(p, v, room),
            "dashboard" => self.beside(p, v),
            _ => self.map(p, v, room),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        let v = self.views.as_mut()?;
        match ask {
            Ask::Thing(_) | Ask::More | Ask::Back | Ask::Help | Ask::Finds | Ask::Quests => self.card.ask(ask, v),
            Ask::Reveal(reveal) => {
                self.reader.reveal = reveal;
                v.reveal = reveal;
                kept.set(REVEAL, reveal.name());
                self.card.ask(Ask::Back, v);
            }
            Ask::Locate(kind, index) => {
                self.reader.inspect = Some((kind, index));
                v.focus = v.pins.iter().find(|p| (p.kind, p.index) == (kind, index)).copied();
                self.map.show_focus(v);
                return Some("map");
            }
            Ask::Fog => {
                self.reader.hidden = !self.reader.hidden;
                v.hidden = self.reader.hidden;
                kept.set(UNEXPLORED, if v.hidden { HIDDEN } else { SHOWN });
            }
            Ask::Centre | Ask::Area(_) => {
                self.reader.inspect = None;
                v.focus = None;
                self.map.go(if let Ask::Area(area) = ask { Some(area) } else { None }, v);
            }
            Ask::Drawer(drawer) => self.map.turn(drawer),
            Ask::Map | Ask::Overview => {}
        }
        None
    }

    fn tapped(&mut self, ask: Ask, tap: Tap, kept: &mut Kept) -> Option<&'static str> {
        if ask != Ask::Overview {
            return self.ask(ask, kept);
        }
        self.map.overview(self.views.as_ref()?, tap.at[0]);
        None
    }

    fn moved(&mut self, ask: Ask, gesture: Gesture, now: f64) {
        let Some(v) = &self.views else { return };
        match ask {
            Ask::Overview => self.map.overview(v, gesture.at[0] + gesture.by[0]),
            _ => self.map.moved(v, gesture, now),
        }
    }

    fn state(&mut self) -> String {
        self.reader.record().write()
    }

    fn set_state(&mut self, state: &str, frame: u64) {
        self.reader.jumped(frame.saturating_sub(1), Some(state));
    }

    fn moving(&self, now: f64) -> bool {
        self.map.view.moving(now)
    }
}

fn classes<'a>(narrow: bool, short: bool) -> [&'a str; 2] {
    [when(narrow, "narrow"), when(short, "short")]
}
