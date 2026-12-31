// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of ToeJam & Earl: the level's map as far as it has been seen, the presents, the players, who is
//! about and what the food does. What the game keeps secret is told only on a press.

mod draw;
mod land;
mod look;
mod map;
mod read;
mod records;
mod style;
mod tables;

use mdpages::map::MapView;
use mdpages::ui::{Gesture, Land, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Shelf, Style, Wanted};
use read::{Guide, Reader, Seen};
use shared::lookwatch::LookWatch;
use shared::pages::button_names;
use shared::serde_json::{json, Value};
use std::sync::Arc;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Inside,
    Secrets,
    Above,
    Zero,
    Fit,
    Track,
    /// Look one level down or up.
    Down,
    Up,
    /// The map, for dragging and pinching.
    Map,
}

/// Names in `Kept`.
const GUIDE: &str = "guide";
const TRACK: &str = "snap-to-party";
/// Frames between two looks at the memory, and between two writes of the levels' records.
const EVERY: u64 = 4;
const SAVE_EVERY: u64 = 180;

type P<'a> = Page<'a, Act<Ask>>;

pub struct Pages {
    reader: Reader,
    seen: Option<Seen>,
    changed: bool,
    /// The cartridge's look. In a version that keeps it elsewhere `watch` reads it from the running game.
    look: Option<Look>,
    watch: LookWatch,
    food: Vec<(i32, Vec<&'static str>)>,
    wraps: Vec<land::Picture>,
    shapes: Vec<u8>,
    map: MapView,
    /// The level map as drawn, and the words it was drawn from.
    land: Option<(Vec<Option<u16>>, Arc<Land>)>,
    track: bool,
    /// What the player has the game's A and C on.
    buttons: [String; 4],
}

pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    let mut fill = |from: String, to: &str| {
        if let Some(text) = record(&from).and_then(|bytes| String::from_utf8(bytes).ok()) {
            kept.fill(to, &text);
        }
    };
    for level in 0..=26 {
        fill(format!("{}.json", records::name(level)), &records::name(level));
    }
    fill("guide.json".into(), GUIDE);
}

fn guide_of(kept: &Kept) -> Guide {
    let told: Value = kept.get(GUIDE).and_then(|text| shared::serde_json::from_str(text).ok()).unwrap_or_default();
    let on = |name: &str| told[name] == true;
    Guide { inside: on("inside"), secrets: on("secrets"), above: on("above"), zero: on("zero") }
}

impl Pages {
    /// `ratio` is that of the screen.
    pub fn new(rom: &[u8], kept: &Kept, ratio: f32) -> Pages {
        let mut reader = Reader::default();
        reader.records = records::Records::new(kept);
        reader.guide = guide_of(kept);
        Pages {
            reader,
            seen: None,
            changed: false,
            look: look::from_rom(rom),
            watch: look::watch(kept),
            food: read::food_rows(rom),
            wraps: land::wrappings(rom),
            shapes: land::shapes(rom),
            map: MapView::new(ratio),
            land: None,
            track: kept.get(TRACK) != Some("off"),
            buttons: button_names(kept),
        }
    }

    fn update(&mut self, rom: &[u8], ram: &[u8], frame: u64) {
        let seen = self.reader.read(rom, ram, frame);
        self.changed |= seen != self.seen;
        self.seen = seen;
        let words = self.seen.as_ref().map(|s| &s.look.words);
        if words.is_some_and(|w| self.land.as_ref().is_none_or(|(drawn, _)| drawn != w)) {
            self.land = words.and_then(|w| Some((w.clone(), Arc::new(land::draw(&self.shapes, w)?))));
        }
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[style::STYLE], letters: [5.2, 6.4], look: &[style::LOOK] };

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        if self.look.is_none() {
            self.watch.after_frame(c);
        }
        let rewound = self.reader.records.begin_frame(c.frame);
        if rewound || c.frame % EVERY == EVERY - 1 {
            self.update(c.rom, c.ram, c.frame);
            let buttons = button_names(kept);
            self.changed |= buttons != self.buttons;
            self.buttons = buttons;
        }
        if rewound || c.frame % SAVE_EVERY < EVERY {
            self.reader.records.save(kept);
        }
    }

    fn set_state(&mut self, _: &str, _: u64) {
        self.reader.records.load();
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref().or(self.watch.look())
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }

    fn added_now(&self, key: &str) -> Now {
        let chosen = |on: bool| Now::Chosen(if on { "On" } else { "Off" }.into());
        let guide = self.reader.guide;
        match key {
            "secrets" => chosen(guide.secrets),
            "inside" => chosen(guide.inside),
            "above" => chosen(guide.above),
            "zero" => chosen(guide.zero),
            "track" => chosen(self.track),
            "levels" => Now::Chosen(self.reader.look.map_or_else(|| "Your level".into(), draw::level_name)),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        let titles = [("map", "Map"), ("presents", "Presents"), ("status", "Status"), ("earthlings", "Earthlings"), ("food", "Food")];
        titles.map(|(id, title)| Entry::new(id, title)).into()
    }

    /// The presents come forward while the game's own list of them is open, and the map when it is closed.
    fn wanted(&self) -> Option<Wanted> {
        self.reader.calls.map(|page| Wanted { page, scene: "" })
    }

    fn pictures(&self, shelf: &mut Shelf<Ask>) {
        for (n, wrap) in self.wraps.iter().enumerate() {
            shelf.add(&land::wrap_name(n as i32), land::WRAP_SIDE, land::WRAP_SIDE, |x, y| wrap[y * land::WRAP_SIDE + x]);
        }
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        match id {
            "map" => map::page(self, room, p),
            _ => draw::page(self, id, room, p),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        let guide = &mut self.reader.guide;
        match ask {
            Ask::Inside => guide.inside = !guide.inside,
            Ask::Secrets => guide.secrets = !guide.secrets,
            Ask::Above => guide.above = !guide.above,
            Ask::Zero => guide.zero = !guide.zero,
            Ask::Fit => self.map.zoom_to(false),
            Ask::Track => {
                self.track = !self.track;
                kept.set(TRACK, if self.track { "on" } else { "off" });
                self.map.centre();
            }
            Ask::Down | Ask::Up => {
                let s = self.seen.as_ref()?;
                let at = s.look.levels.iter().position(|&l| l == s.look.level)?;
                let at = if ask == Ask::Up { at + 1 } else { at.checked_sub(1)? };
                self.reader.look = s.look.levels.get(at).copied().filter(|&l| l != s.level);
            }
            Ask::Map => return None,
        }
        let g = self.reader.guide;
        kept.set(GUIDE, &json!({ "inside": g.inside, "secrets": g.secrets, "above": g.above, "zero": g.zero }).to_string());
        self.changed = true;
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.map.moved(gesture, now);
    }

    fn moving(&self, now: f64) -> bool {
        self.map.moving(now)
    }
}
