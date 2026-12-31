// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Wonder Boy in Monster World: Shion's health and next step, the room's map, the gear, the pack and
//! the shops.

mod art;
mod cards;
mod first;
mod map;
mod style;

use crate::builds::{self, Build};
use crate::view::{MapView as Seen, Reader, Views, CHUNK};
use art::Art;
use mdpages::gamestyle::StyleWatch;
use mdpages::map::MapView;
use mdpages::ui::{Gesture, Look, Page, Unseen};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Shelf, Style, Wanted};
use shared::pages::PictureShown;
use shared::watched::Watched;
use shared::fnv;
use std::sync::Arc;

/// What can be pressed.
#[derive(Clone, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// Dark over the parts not seen.
    Fog,
    /// The rooms visited, or the map again.
    Rooms,
    Gear(usize),
    Choose(usize, usize),
    Pack(usize),
    Turn(List, usize),
    /// A house and a thing it sells.
    Pick(i32, String),
    AllPrices,
}

/// The long lists shown a page at a time.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum List {
    Pack,
    Stock,
    Rooms,
}

pub type P<'a> = Page<'a, Act<Ask>>;

/// Names in `Kept`.
const RECORDS: &str = "shion";
const SEEN: &str = "seen";

/// Adds what earlier versions kept.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    for (name, was) in [(RECORDS, "wbmw.json"), (SEEN, "wbmap.json")] {
        if let Some(words) = record(was).and_then(|bytes| String::from_utf8(bytes).ok()) {
            kept.fill(name, &words);
        }
    }
}

/// The pictures of the things, each 16 dots square as palette numbers.
type Icons = Vec<(String, [u8; 256])>;

pub struct Pages {
    pub watched: Watched<Reader>,
    last: Option<Views>,
    differs: bool,
    /// The number of the next frame, unless another moment is loaded.
    next: Option<u64>,
    art: Art,
    view: MapView,
    /// The room's parts not seen yet, and what they were made from.
    unseen: Option<Arc<Unseen>>,
    from: Option<(i32, i32, i32, Vec<i32>)>,
    icons: Option<Icons>,
    build: Option<&'static Build>,
    look: StyleWatch,
    /// The look the page was laid out in last.
    worn: Option<Look>,
    gear_tab: usize,
    gear_choice: [Option<usize>; 4],
    pack_tab: usize,
    turned: [usize; 3],
    picked: Option<(i32, String)>,
    /// The rooms visited are shown instead of the map.
    rooms: bool,
}

/// What a page is written from.
#[derive(Clone, Copy)]
pub struct Sight<'a> {
    pages: &'a Pages,
    room: Room<'a>,
}

/// The things' pictures out of the cartridge: four tiles in columns, two dots a byte.
fn icons(reader: &Reader, build: &Build, rom: &[u8]) -> Option<Icons> {
    let icon = |(thing, name): (usize, &String)| {
        let bytes = crate::guide::icon(build, rom, thing)?;
        let dots = std::array::from_fn(|i| {
            // Across the 16 by 16 picture, dot (x, y) is dot y of the column of tiles x belongs to.
            let (x, y) = (i % 16, i / 16);
            let at = x / 8 * 128 + y * 8 + x % 8;
            bytes[at / 2] >> (4 * (1 - at % 2)) & 15
        });
        Some((name.clone(), dots))
    };
    Some(reader.names()?.iter().enumerate().filter_map(icon).collect())
}

/// A picture's name: the same thing in other colours is another picture.
fn picture_name(thing: &str, look: &Look) -> String {
    format!("{thing} {:x}", fnv(look.palette.iter().flatten().copied()))
}

impl Pages {
    /// `run` is any number, another one each time the program runs; `ratio` that of the screen.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        let mut reader = Reader::default();
        reader.records = crate::status::Records::read(kept.get(RECORDS).unwrap_or(""));
        reader.read_seen(kept.get(SEEN).unwrap_or(""));
        Pages {
            watched: Watched::new(reader),
            last: None,
            differs: true,
            next: None,
            art: Art::new(run),
            view: MapView::new(ratio),
            unseen: None,
            from: None,
            icons: None,
            build: None,
            look: StyleWatch::default(),
            worn: None,
            gear_tab: 0,
            gear_choice: [None; 4],
            pack_tab: 0,
            turned: [0; 3],
            picked: None,
            rooms: false,
        }
    }

    pub(crate) fn with_rom(mut self, rom: &[u8]) -> Self {
        self.build = builds::of(rom);
        if let Some(look) = self.build.and_then(|build| first::read(rom, build)) {
            self.look.start_with(look);
        }
        self
    }

    fn page_of(&self, list: List) -> usize {
        self.turned[list as usize]
    }

    fn icon_of(&self, thing: &str, room: &Room) -> Option<mdpages::ui::PictureId> {
        room.picture(&picture_name(thing, room.look?))
    }

    /// Follows the cursor of the game's menu, and makes the dark of the map anew.
    fn looked(&mut self) {
        let Some(v) = &self.last else { return };
        if let Some(menu) = v.guide.as_ref().and_then(|g| g.menu) {
            if menu.tab < 4 {
                self.gear_tab = menu.tab as usize;
                if let Some(choice) = menu.choice {
                    self.gear_choice[self.gear_tab] = Some(choice as usize);
                }
            } else {
                self.pack_tab = usize::from(menu.tab == 4);
            }
        }
        let now = v.map.as_ref().map(|m| (m.width, m.height, m.across, m.seen.clone()));
        if self.from != now {
            self.unseen = v.map.as_ref().and_then(dark).map(Arc::new);
            self.from = now;
        }
    }
}

/// The room's blocks on parts not seen.
fn dark(map: &Seen) -> Option<Unseen> {
    let (columns, rows) = (map.width as usize / 16, map.height as usize / 16);
    let [wide, high] = CHUNK.map(|side| side as usize / 16);
    let seen = (0..columns * rows).map(|at| {
        let part = at / columns / high * map.across as usize + at % columns / wide;
        map.seen.contains(&(part as i32))
    });
    Unseen::new(columns, seen)
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = style::STYLE;

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        if self.next.replace(c.frame + 1).is_some_and(|next| next != c.frame) {
            self.art.reset();
        }
        self.build = self.build.or_else(|| builds::of(c.rom));
        let facts = if self.build.is_some_and(|b| b.kana) { &style::KANA_FACTS } else { &style::FACTS };
        self.look.after_frame(facts, c);
        self.art.after_frame(c);
        self.watched.view.picture = PictureShown::told(kept);
        if !self.watched.after_frame(c) {
            return;
        }
        let reader = &mut self.watched.view;
        if std::mem::take(&mut reader.records.changed) {
            kept.set(RECORDS, &reader.records.write());
        }
        if std::mem::take(&mut reader.grown) {
            kept.set(SEEN, &reader.seen_record());
        }
        if self.icons.is_none() {
            self.icons = self.build.and_then(|build| icons(&self.watched.view, build, c.rom));
        }
        if self.last.as_ref() != self.watched.seen() {
            self.last = self.watched.seen().cloned();
            self.differs = true;
            self.looked();
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.look()
    }

    fn added_now(&self, key: &str) -> Now {
        // The pages only say which cartridge they need where its tables do not read.
        if self.build.is_none() || self.last.as_ref().is_some_and(|v| v.other_version) {
            return Now::Absent;
        }
        match key {
            "fog" => Now::Chosen(if self.watched.view.hidden { "On" } else { "Off" }.into()),
            "rooms" => Now::Chosen(if self.rooms { "Rooms" } else { "Map" }.into()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        let all = [("status", "Status"), ("map", "Map"), ("gear", "Gear"), ("pack", "Pack"), ("shop", "Shop")];
        all.map(|(id, title)| Entry::new(id, title)).into()
    }

    /// A shop's offer comes forward, then the list the game's menu shows, then a fight.
    fn wanted(&self) -> Option<Wanted> {
        let v = self.last.as_ref().filter(|v| v.on)?;
        let guide = v.guide.as_ref()?;
        let page = if v.status.shop.offer.is_some() || !guide.counter.is_empty() {
            "shop"
        } else if let Some(menu) = guide.menu {
            if menu.tab < 4 { "gear" } else { "pack" }
        } else {
            guide.battle.as_ref()?;
            "status"
        };
        // With a scene the status in a boss fight is a page that goes again.
        Some(Wanted { page, scene: page })
    }

    fn pictures(&self, shelf: &mut Shelf<Ask>) {
        let (Some(icons), Some(look)) = (&self.icons, self.look.look()) else { return };
        for (thing, dots) in icons {
            shelf.add(&picture_name(thing, look), 16, 16, |x, y| look.palette[usize::from(dots[y * 16 + x])]);
        }
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let s = Sight { pages: self, room };
        p.el("div", &["wb"], |p| match self.last.as_ref().filter(|v| v.on) {
            None => {
                let other = self.last.as_ref().is_some_and(|v| v.other_version);
                let words = if other {
                    "The companion needs the US/Europe or Japanese cartridge."
                } else {
                    "Start a game to see Shion's journey."
                };
                p.say("div", &["empty quiet"], words);
            }
            Some(v) => match id {
                "map" => map::map(p, s, v),
                "gear" => cards::gear(p, s, v),
                "pack" => cards::pack(p, s, v),
                "shop" => cards::shop(p, s, v),
                _ => cards::status(p, s, v),
            },
        });
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        self.differs = true;
        match ask {
            Ask::Map => {}
            Ask::Fog => {
                let reader = &mut self.watched.view;
                reader.hidden = !reader.hidden;
                kept.set(SEEN, &reader.seen_record());
                // Shown at once: the game may be paused.
                if let Some(map) = self.last.as_mut().and_then(|v| v.map.as_mut()) {
                    map.hidden = reader.hidden;
                }
            }
            Ask::Rooms => self.rooms = !self.rooms,
            Ask::Gear(kind) => self.gear_tab = kind,
            Ask::Choose(kind, thing) => self.gear_choice[kind] = Some(thing),
            Ask::Pack(tab) => self.pack_tab = tab,
            Ask::Turn(list, page) => self.turned[list as usize] = page,
            Ask::Pick(house, name) => self.picked = Some((house, name)),
            Ask::AllPrices => self.picked = None,
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
        self.differs = true;
    }

    fn changed(&mut self) -> bool {
        if self.worn.as_ref() != self.look.look() {
            self.worn = self.look.look().cloned();
            self.differs = true;
        }
        std::mem::take(&mut self.differs)
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
