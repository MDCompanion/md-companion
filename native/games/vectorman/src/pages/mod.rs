// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Vectorman: the map of the day in the game's own art, with what the TV sets hold, the ways and
//! the photons after a tap each; the status bar made large; the weapons with the morphs; the guardian; and the points.

mod draw;
mod marks;
mod words;

use crate::facts::{BLOCK, GROUND};
use crate::look;
use crate::map::Layer;
use crate::status::{day_of, Asked, Reader, Seen};
use draw::Draw;
use mdpages::artmap::{brightness, Builder, Facts, Pace};
use mdpages::map::{Folding, Follow, Map, MapView, Open};
use mdpages::sheet::Sheet;
use mdpages::ui::{Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wanted};
use shared::pages::button_names;
use shared::watched::Watched;
use shared::Bytes;

/// What can be pressed: each turns one of `Asked` over, but for the map itself.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    Sets,
    Ways,
    Photons,
    Whole,
    Morphs,
    Beat,
    More,
}

/// The names in `Kept`, in the order of `Ask`.
const NAMES: [(Ask, &str); 7] = [
    (Ask::Sets, "sets"),
    (Ask::Ways, "ways"),
    (Ask::Photons, "photons"),
    (Ask::Whole, "whole"),
    (Ask::Morphs, "morphs"),
    (Ask::Beat, "beat"),
    (Ask::More, "more"),
];

/// Pixels of the day across the map as it opens: two and a half pictures of the game.
const ACROSS: f32 = 800.0;

const STYLE: &str = "
.board { width: 100%; height: 100%; }
.vm { height: 100%; display: flex; flex-direction: column; overflow: hidden; background: #000; }
.vm .map { flex: 1; min-height: 0; }
.vm .under { flex: none; height: calc(18.2 * var(--mm)); }
.wait { padding: 0 1em; text-align: center; font-size: calc(5.2 * var(--mm)); line-height: 1.4; }
";

/// The words of the map and of the other pages before a day.
const NO_DAY: [&str; 2] = ["Start a day to see the map.", "Start a day."];

fn flag(asked: &mut Asked, ask: Ask) -> Option<&mut bool> {
    Some(match ask {
        Ask::Map => return None,
        Ask::Sets => &mut asked.sets,
        Ask::Ways => &mut asked.ways,
        Ask::Photons => &mut asked.photons,
        Ask::Whole => &mut asked.whole,
        Ask::Morphs => &mut asked.morphs,
        Ask::Beat => &mut asked.beat,
        Ask::More => &mut asked.more,
    })
}

/// The map of the day: the ground alone, as what is behind it moves at a speed of its own.
#[derive(Default)]
struct Ground(Option<Layer>);

impl Ground {
    fn read(&mut self, c: &Console) -> bool {
        self.0 = day_of(c.ram).and_then(|_| Layer::read(c.rom, c.ram, c.ram.u16(GROUND), 32));
        self.0.is_some()
    }
}

impl Facts for Ground {
    fn key(&mut self, c: &Console) -> String {
        format!("day {}", day_of(c.ram).map_or(0, |day| day + 1))
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        self.read(c).then_some(())?;
        let ground = self.0?;
        Some([(ground.width * BLOCK) as usize, (ground.height * BLOCK) as usize])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        self.read(c)
    }

    fn prepare(&mut self, c: &Console) -> bool {
        self.read(c)
    }

    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        self.0.map_or(0, |ground| ground.direct(c.rom, c.ram, x, y) as u16)
    }

    /// His own colours and the lights of a day change all the time; those of the bar at the foot only with the picture.
    fn colours(&self, c: &Console) -> u32 {
        brightness(&c.vdp.cram[48..])
    }
}

pub struct Pages {
    pub watched: Watched<Reader>,
    map: Builder<Ground>,
    view: MapView,
    /// The button that shoots with the two choices of the game's options, as the player has them.
    shoot: [String; 2],
    look: Option<Look>,
}

type P<'a> = Page<'a, Act<Ask>>;

/// What the program before this one kept: a record of the same names.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    let Some(text) = record("vectorman-asked.json").and_then(|bytes| String::from_utf8(bytes).ok()) else { return };
    for (_, name) in NAMES {
        if text.contains(&format!("\"{name}\":true")) {
            kept.fill(name, "on");
        }
    }
}

impl Pages {
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        let mut reader = Reader::default();
        for (ask, name) in NAMES {
            if let Some(on) = flag(&mut reader.asked, ask) {
                *on = kept.is_on(name, false);
            }
        }
        let [a, b, ..] = button_names(kept);
        Pages {
            watched: Watched::new(reader),
            map: Builder::new(Ground::default(), Pace::default(), run),
            view: MapView::new(ratio),
            shoot: [b, a],
            look: None,
        }
    }

    /// The game's look from its cartridge, so that already the first words wear it.
    pub fn with_rom(mut self, rom: &[u8]) -> Pages {
        self.look = look::from_rom(rom);
        self
    }

    fn map_page<'a>(&'a self, p: &mut P<'a>, v: &'a Seen, room: Room<'a>) {
        let Some(status) = &v.status else { return note(p, NO_DAY[0]) };
        let key = format!("day {}", status.day + 1);
        let Some(made) = self.map.picture().filter(|made| made.key.split('#').next() == Some(&key)) else { return note(p, "Drawing the day") };
        let asked = self.watched.view.asked;
        let art = self.watched.view.art();
        p.el("div", &["vm"], |p| {
            p.grip(&["map"], Act::Do(Ask::Map), move |pen| {
                let whole = if asked.whole { " whole" } else { "" };
                let key = format!("{}{whole}", made.key);
                let target = v.me.map(|me| [me.x as f32, me.y as f32]);
                let open = if asked.whole { Open::Fit } else { Open::At(pen.width / ACROSS) };
                let fold = if asked.whole { Folding::Far } else { Folding::No };
                let map = Map { follow: Follow::After(4.0), fold, seam: [0, 0, 0, 255], ..Map::new(&key, &made.land, target, open) };
                let (word, _) = draw::sizes(room.unit);
                self.view.draw(pen, room.now, &map, |pen, at| marks::marks(&mut Sheet::dressed_over(pen, room.look), at, v, word));
            });
            if v.floors.iter().any(|f| f.one_way) {
                note(p, "Dashed floors are one-way. Edges are approximate.");
            } else if !v.floors.is_empty() {
                note(p, "Blue floor lines are a rough guide.");
            }
            let buttons = [Ask::Sets, Ask::Ways, Ask::Photons, Ask::Whole];
            p.board(&["under"], draw::actions(&buttons).collect::<Vec<_>>(), move |pen| {
                marks::under(&mut Draw::new(pen, room, &art), status, v, asked);
            });
        });
    }

    /// A page of words and figures, drawn on the whole screen.
    fn board<'a>(&'a self, p: &mut P<'a>, room: Room<'a>, buttons: &[Ask], draw: impl Fn(&mut Draw) + 'a) {
        let art = self.watched.view.art();
        let actions: Vec<_> = draw::actions(buttons).collect();
        p.board(&["board"], actions, move |pen| draw(&mut Draw::new(pen, room, &art)));
    }
}

fn note(p: &mut P, words: &str) {
    p.say("div", &["wait"], words);
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[] };
    const FIRST: &'static str = "map";

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.map.after_frame(c);
        if self.watched.after_frame(c) {
            let [a, b, ..] = button_names(kept);
            self.shoot = [b, a];
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        // On a cartridge they do not know, the pages only ask for a day to be started.
        if self.watched.view.unknown() {
            return Now::Absent;
        }
        let asked = self.watched.view.asked;
        let on = match key {
            "sets" => asked.sets,
            "ways" => asked.ways,
            "photons" => asked.photons,
            "whole" => asked.whole,
            "morphs" => asked.morphs,
            "beat" => asked.beat,
            "more" => asked.more,
            _ => return Now::Unknown,
        };
        Now::Chosen(if on { "On" } else { "Off" }.into())
    }

    fn entries(&self) -> Vec<Entry> {
        let all = [("status", "Status"), ("map", "Map"), ("weapons", "Weapons"), ("guardian", "Guardian"), ("points", "Points")];
        all.map(|(id, title)| Entry::new(id, title)).into()
    }

    /// The guardian comes forward when it does, and the map again after it.
    fn wanted(&self) -> Option<Wanted> {
        let v = self.watched.seen()?;
        v.status.as_ref()?;
        Some(Wanted { page: if v.guardian.is_some() { "guardian" } else { "map" }, scene: "" })
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(v) = self.watched.seen() else { return note(p, NO_DAY[usize::from(id != "map")]) };
        if id == "map" {
            return self.map_page(p, v, room);
        }
        let Some(s) = &v.status else { return note(p, NO_DAY[1]) };
        let asked = self.watched.view.asked;
        match id {
            "weapons" => {
                let shoot = &self.shoot[usize::from(s.controls == 1)];
                let near = v.near.as_ref();
                self.board(p, room, &[Ask::Morphs, Ask::Sets], move |d| words::weapons(d, s, near, asked, shoot));
            }
            "guardian" => {
                let g = v.guardian.as_ref();
                let buttons: &[Ask] = if words::guardian_button(s, g) { &[Ask::Beat] } else { &[] };
                self.board(p, room, buttons, move |d| words::guardian(d, s, g, asked.beat));
            }
            "points" => self.board(p, room, &[Ask::More], move |d| words::points(d, s, asked.more)),
            _ => self.board(p, room, &[], move |d| words::status(d, s)),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        let on = flag(&mut self.watched.view.asked, ask)?;
        *on = !*on;
        let name = NAMES.iter().find(|(other, _)| *other == ask)?.1;
        kept.turn(name, *on);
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
