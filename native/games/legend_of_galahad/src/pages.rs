// SPDX-License-Identifier: GPL-3.0-only
//! The pages: a map of the part of the level the player is in, and in a shop the tables of now and after.

use crate::map::{entry, part_at, room, Place};
use crate::memory::{in_play, known_layout, PART};
use crate::status::{Reader, Seen};
use mdpages::artmap::{brightness, Builder, Facts, Pace};
use mdpages::compare::{draw, Scales};
use mdpages::map::{At, Folding, Follow, Map, MapView, Open};
use mdpages::ui::{when, Colour, Gesture, Look, Page, Pen};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wanted};
use shared::comparetable::CompareTable;
use shared::serde_json;
use shared::watched::Watched;
use shared::Bytes;

/// The letters on the map, in layout units.
const LETTER: f32 = 5.2;
/// Seconds until a dragged map goes back to the player.
const HOLD: f64 = 4.0;
/// Its name in `Kept`: whether the keys, doors and chests are shown.
const SHOW: &str = "finds-shown";

const BLACK: Colour = [0, 0, 0, 255];
const WHITE: Colour = [255, 255, 255, 255];
const RED: Colour = [0xff, 0x3b, 0x2d, 255];

const STYLE: &str = "
.lg { display: flex; flex-direction: column; height: 100%; font-size: calc(var(--mm) * 5.2); line-height: 1.15; color: #ffffff; }
.lg .room { flex: 1; min-height: 0; font-family: plain; font-weight: bold; }
.lg .wait { padding: 1em; }
.lg .below { flex: none; box-sizing: border-box; padding: calc(var(--mm)) 0.3em; }
.lg .row { display: flex; align-items: center; justify-content: space-between; gap: 0.6em; min-height: calc(var(--mm) * 13); }
.lg button { min-height: calc(var(--mm) * 12); padding: 0 0.8em; font-weight: bold; color: #ffffff; background: #1d3f7a; border: 2px solid #a9c8ff; border-radius: 0.4em; }
.lg button.on { background: #1c4a2c; border-color: #5dff8a; }
.lg .finds { display: grid; grid-template-columns: 1fr 1fr; gap: 0.15em 0.6em; padding-top: 0.2em; }
.lg .line { display: flex; gap: 0.3em; }
.lg .finds b { min-width: 1.1em; color: #5dff8a; }
.lg .finds b.k { color: #ffe25b; }
.lg .finds b.p { color: #ff9df0; }
.lg .finds b.d { color: #ffb066; }
.lg .finds b.s { color: #9ad0ff; }
.lg .finds b.x { color: #ff6a5d; }
.lg-table { height: 100%; }
";

const LOOK: &str = "
.look .lg { color: var(--gs-text); }
.look .lg-table, .look .lg button.on, .themed .pp-list button.on { color: var(--gs-back); background: var(--gs-text); }
.look .lg .room, .look .lg-table .room { font-family: game; }
.look .lg .row { flex-wrap: wrap; }
.look .lg button { color: var(--gs-text); background: var(--gs-back); border-radius: 0; border-color: transparent; frame: var(--gs-button-fw); }
.look .lg .below { max-height: 55%; overflow: auto; }
.look .lg .line span { flex: 1; min-width: 0; }
.look .lg .finds b { background: var(--gs-text); text-align: center; }
";

/// The colour of a mark and the class of its letter: the key, the portal, a door, the shop, what kills; everything else
/// is a find.
fn colour(letter: &str) -> (Colour, &'static str) {
    match letter {
        "K" => ([0xff, 0xe2, 0x5b, 255], "k"),
        "P" => ([0xff, 0x9d, 0xf0, 255], "p"),
        "D" => ([0xff, 0xb0, 0x66, 255], "d"),
        "S" => ([0x9a, 0xd0, 0xff, 255], "s"),
        "X" => ([0xff, 0x6a, 0x5d, 255], "x"),
        _ => ([0x5d, 0xff, 0x8a, 255], ""),
    }
}

/// The ground of the part the player is in, as one picture.
#[derive(Default)]
struct Art {
    room: Option<[i32; 4]>,
}

impl Facts for Art {
    /// Asked first in every frame.
    fn key(&mut self, c: &Console) -> String {
        self.room = if known_layout(c.rom) { room(c.ram) } else { None };
        self.room.map_or(String::new(), |_| crate::map::area_key(c.ram))
    }

    fn size(&mut self, _c: &Console) -> Option<[usize; 2]> {
        self.room.map(|at| [((at[2] - at[0]) * 16) as usize, ((at[3] - at[1]) * 16) as usize])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        in_play(c.ram)
    }

    /// The ground alone: the far view moves at a speed of its own. Asked for both planes, one entry for both.
    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        let Some(at) = self.room else { return 0 };
        let (column, row) = (at[0] + (x >> 1), at[1] + (y >> 1));
        if part_at(c.ram.u16(crate::memory::LEVEL), column, row) != c.ram.u8(PART) & 1 {
            return 0;
        }
        entry(c.ram, at[0] * 2 + x, at[1] * 2 + y) as u16
    }

    /// The display is off for the lines under the picture; the colours tell when it is dark.
    fn dark(&self, _c: &Console) -> bool {
        false
    }

    /// The ground wears the last of the four palettes. Two of the others change all the time.
    fn colours(&self, c: &Console) -> u32 {
        brightness(&c.vdp.cram[48..])
    }
}

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    Show,
}

pub struct Pages {
    look: Option<Look>,
    pub watched: Watched<Reader>,
    land: Builder<Art>,
    view: MapView,
    /// The running copy holds the tables the pages read from; not known before the first frame.
    tables: Option<bool>,
    show: bool,
}

type P<'a> = Page<'a, Act<Ask>>;

pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(bytes) = record(SHOW) {
        let on = bytes.first() == Some(&1) || serde_json::from_slice::<bool>(&bytes).unwrap_or(false);
        kept.fill(SHOW, if on { "on" } else { "off" });
    }
}

fn dot(pen: &mut Pen, x: f32, y: f32, radius: f32, fill: Colour, ratio: f32) {
    pen.circle(x, y, radius, radius, fill);
    pen.circle(x, y, radius + ratio / 2.0, ratio, BLACK);
}

fn marks(pen: &mut Pen, at: &At, place: &Place, show: bool, letter: f32, ratio: f32) {
    let radius = letter * 0.62;
    let more = if show { &place.marks[..] } else { &[] };
    for m in place.shop.iter().chain(more) {
        let [x, y] = at.to([m.x as f32, m.y as f32]);
        if x < -radius || y < -radius || x > pen.width + radius || y > pen.height + radius {
            continue;
        }
        dot(pen, x, y, radius, colour(m.letter).0, ratio);
        let size = letter.round();
        let long = pen.width_of(m.letter, size);
        pen.text(m.letter, x - long / 2.0, y + size * 0.36, size, BLACK);
    }
    at.frame(pen, [place.screen_x, place.screen_y, 320, 192].map(|n| n as f32), 1.5 * ratio, WHITE);
    let [x, y] = at.to([place.x as f32, place.y as f32]);
    dot(pen, x, y, letter * 0.45, WHITE, ratio);
    dot(pen, x, y, letter * 0.3, RED, ratio);
}

fn key_line(place: &Place, show: bool) -> &'static str {
    if place.has_key {
        "You have the key"
    } else if show && place.key_past {
        "Key: past the door"
    } else {
        "No key yet"
    }
}

fn table<'a>(p: &mut P<'a>, table: &CompareTable, room: Room<'a>) {
    let table = table.table();
    // The shop's dark ink behind these rows keeps the red and green
    // comparisons legible against the rest of the pale window.
    let back = room.look.map_or([0x14, 0x18, 0x21, 255], |l| l.text);
    let scales = Scales::of(room.unit, Pages::STYLE.letters[0], Pages::STYLE.letters[1]);
    p.el("div", &["lg-table"], |p| {
        p.drawing(&["room"], move |pen| draw(&table, scales, pen, back, None, 1.0));
    });
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        Pages {
            look: None,
            watched: Watched::new(Reader::default()),
            land: Builder::new(Art::default(), Pace::default(), run),
            view: MapView::new(ratio),
            tables: None,
            show: kept.is_on(SHOW, false),
        }
    }

    pub fn with_rom(mut self, rom: &[u8]) -> Self {
        self.look = crate::look::read(rom);
        self
    }

    /// What the pages are told.
    pub fn told(&self) -> Option<Seen> {
        self.watched.seen().map(|seen| Seen {
            shop: seen.shop.clone(),
            at: seen.at.clone(),
            runes: seen.runes.clone(),
            show: self.show,
        })
    }

    fn map_page<'a>(&'a self, p: &mut P<'a>, room: Room<'a>) {
        let at = self.watched.seen().and_then(|seen| seen.at.as_ref());
        let made = self.land.picture().filter(|made| at.is_some_and(|at| made.key.split('#').next() == Some(&at.key)));
        let (Some(place), Some(made)) = (at, made) else {
            let words = if at.is_some() { "Drawing the level…" } else { "Start a level to see its map." };
            return p.el("div", &["lg"], |p| p.say("div", &["wait"], words));
        };
        let (show, letter) = (self.show, LETTER * room.unit);
        let runes = self.watched.seen().and_then(|seen| seen.runes.as_deref());
        p.el("div", &["lg"], |p| {
            p.grip(&["room"], Act::Do(Ask::Map), move |pen| {
                // The part is shown whole, a long one in rows. A pinch or the wheel changes that until the next part.
                let here = [place.x as f32, place.y as f32];
                let map = Map {
                    follow: Follow::After(HOLD),
                    fold: Folding::Always,
                    ..Map::new(&made.key, &made.land, Some(here), Open::Fit)
                };
                self.view.draw(pen, room.now, &map, |pen, at| marks(pen, at, place, show, letter, room.ratio));
            });
            p.el("div", &["below"], |p| {
                p.el("div", &["row"], |p| {
                    p.say("div", &[], key_line(place, show));
                    p.button(&[when(show, "on")], Act::Do(Ask::Show), |p| {
                        p.text(if show { "Hide keys, doors, chests" } else { "Show keys, doors, chests" })
                    });
                });
                if let Some(runes) = runes {
                    p.say("div", &[], runes);
                }
                if show && !place.lines.is_empty() {
                    p.el("div", &["finds"], |p| {
                        for line in &place.lines {
                            p.el("div", &["line"], |p| {
                                p.say("b", &[colour(line.letter).1], line.letter);
                                p.say("span", &[], &line.text);
                            });
                        }
                    });
                }
            });
        });
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[LOOK] };
    const FIRST: &'static str = "map";

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        let known = known_layout(c.rom);
        self.tables = Some(known);
        if known {
            self.land.after_frame(c);
        }
        self.watched.after_frame(c);
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            _ if self.tables != Some(true) => Now::Absent,
            "finds" => Now::Chosen(if self.show { "On" } else { "Off" }.into()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        [("map", "Map"), ("swords", "Swords"), ("armour", "Armour"), ("bomb", "Rune bomb")]
            .map(|(id, title)| Entry::new(id, title))
            .into()
    }

    /// The thing on show in a shop, else the map.
    fn wanted(&self) -> Option<Wanted> {
        let seen = self.watched.seen()?;
        let page = match &seen.shop {
            Some(shop) => shop.on,
            None => seen.at.as_ref().map(|_| "map")?,
        };
        Some(Wanted { page, scene: "" })
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        if id == "map" {
            return self.map_page(p, room);
        }
        match self.watched.seen().and_then(|seen| seen.shop.as_ref()) {
            Some(shop) => {
                let of = match id {
                    "swords" => &shop.swords,
                    "armour" => &shop.armour,
                    _ => &shop.bomb,
                };
                table(p, of, room);
            }
            None => p.el("div", &["lg"], |p| p.say("div", &["wait"], "Visit a shop.")),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        if ask == Ask::Show {
            self.show = !self.show;
            kept.turn(SHOW, self.show);
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.land.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
