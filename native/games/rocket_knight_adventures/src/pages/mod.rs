// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Rocket Knight Adventures: status with the guardian's strength, the map of the part being played,
//! the moves and the difficulty.

mod draw;
mod look;

use crate::facts::{self, known, release_of, RELEASES};
use crate::map::{Ground, PLAN};
use crate::status::{Reader, Seen};
use draw::{Bar, BAR_TILE, BAR_TILES};
use mdpages::artmap::{brightness, Builder, Facts, Pace};
use mdpages::console::colour;
use mdpages::map::{At, Folding, Follow, Map, MapView, Open};
use mdpages::ui::{contrast, Colour, Gesture, Look, Page, Pen};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wanted};
use shared::pages::all_button_names;
use shared::watched::Watched;
use shared::Bytes;

/// What can be pressed: the map itself (dragged), how a guardian is beaten, the finds on the map, the whole part.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    How,
    Finds,
    Whole,
}

/// The 64 colours as the game keeps them: the chip holds other ones below a water line.
const COLOURS: i32 = 0xf680;
/// Frames for which the bar's colours must have held still before its pieces are taken.
const CALM: u32 = 30;
/// Pixels of the stage across the map as it opens: a little under three pictures of the game.
const ACROSS: f32 = 900.0;
/// Letter height of the map's marks in millimetres.
const LETTER: f32 = 4.4;

const STYLE: &str = "
.board { width: 100%; height: 100%; }
.rka { height: 100%; display: flex; flex-direction: column; background: #0a0c26; color: #fff; font-size: calc(var(--mm) * 5.2); line-height: 1.2; }
.rka .room { flex: 1; min-height: 0; width: 100%; }
.rka .words { padding: calc(var(--mm) * 1) calc(var(--mm) * 1.5); }
.rka .taps { display: flex; align-items: center; gap: calc(var(--mm) * 2); white-space: nowrap; }
.rka .title { color: #ffc24a; flex: 1; }
.rka .tap { min-height: calc(var(--mm) * 11); padding: 0 calc(var(--mm) * 3); background: #343a70; border: 2px solid #ffc24a; border-radius: 4px; }
.rka .tap.on { background: #1a1e4a; color: #6df09a; border-color: #6df09a; }
.rka .key { display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 1) calc(var(--mm) * 4); margin-top: calc(var(--mm) * 1.5); }
.rka .key span { display: flex; align-items: center; gap: calc(var(--mm) * 1.2); }
.rka .key b { display: block; width: calc(var(--mm) * 6); height: calc(var(--mm) * 6); border-radius: calc(var(--mm) * 3); color: #000; text-align: center; }
.rka .key .way { background: #5dff8a; }
.rka .key .life { background: #ff8a7a; }
.rka .key .banana { background: #ffe25b; }
.rka .key .apple { background: #ffb35b; }
.rka .key .crystal { background: #ff4a5a; width: calc(var(--mm) * 3.5); height: calc(var(--mm) * 3.5); border-radius: 0; }
.look .rka { background: var(--gs-back); color: var(--gs-text); }
.look .rka .title { color: var(--gs-text); }
.look .rka .tap { background: var(--gs-back); color: var(--gs-text); border-color: var(--gs-text); border-radius: 0; frame: var(--gs-button-fw); }
.look .rka .tap.on { background: var(--gs-text); color: var(--gs-back); }
.look .wait { color: var(--gs-text); }
.wait { padding: calc(var(--mm) * 4); font-size: calc(var(--mm) * 5.2); color: #fff; }
";

/// What the map marks, the best first: its name in the records, the letter, colour and words of the key.
const FINDS: [(&str, &str, Colour, &str); 5] = [
    ("life", "L", [0xff, 0x8a, 0x7a, 255], "Extra life"),
    ("way", "W", [0x5d, 0xff, 0x8a, 255], "Way on"),
    ("banana", "B", [0xff, 0xe2, 0x5b, 255], "Bananas, 4 hearts"),
    ("apple", "A", [0xff, 0xb3, 0x5b, 255], "Apple, 1 heart"),
    ("crystal", "", [0xff, 0x4a, 0x5a, 255], "Crystal, 500 points"),
];

fn colours_of(ram: &[u8]) -> [u16; 64] {
    std::array::from_fn(|n| ram.u16(COLOURS + n as i32 * 2) as u16)
}

/// The ground of the part being played, alone and in the colours above the water.
#[derive(Default)]
struct Land {
    ground: Ground,
    /// A tile with nothing in it.
    blank: u16,
}

impl Facts for Land {
    fn key(&mut self, c: &Console) -> String {
        facts::place(c.ram).map_or(String::new(), |at| at.key)
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        facts::place(c.ram).map(|at| [at.width as usize, at.height as usize])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        let playing = c.vdp.reg[1] & 0x40 != 0 && c.vdp.reg[18] == 4;
        release_of(c.rom).is_some() && playing && facts::place(c.ram).is_some() && Ground::read(c.ram).is_some()
    }

    fn prepare(&mut self, c: &Console) -> bool {
        let empty = c.vdp.vram.chunks_exact(32).position(|tile| tile.iter().all(|&b| b == 0));
        self.blank = empty.unwrap_or(0x7ff).min(0x7ff) as u16;
        let ground = Ground::read(c.ram);
        self.ground = ground.unwrap_or_default();
        ground.is_some()
    }

    fn layout(&mut self, c: &Console) -> Option<u32> {
        Some(c.ram.u32(PLAN))
    }

    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        let Some(at) = facts::place(c.ram) else { return self.blank };
        let [x, y] = [x + (at.left >> 3), y + (at.top >> 3)];
        if facts::belongs(c.ram, x * 8, y * 8) {
            self.ground.entry(c.rom, c.ram, x, y) as u16
        } else {
            self.blank
        }
    }

    fn palette(&self, c: &Console) -> [u16; 64] {
        colours_of(c.ram)
    }

    /// Fire, lava and lamps go round in the later palettes; the first one, the bar's, fades with them.
    fn colours(&self, c: &Console) -> u32 {
        brightness(&colours_of(c.ram)[..16])
    }
}

pub struct Pages {
    pub watched: Watched<Reader>,
    map: Builder<Land>,
    view: MapView,
    bar: Option<Bar>,
    /// The game’s letters, once its first screen has been seen.
    look: Option<Look>,
    /// The bar's brightness when looked at last, and for how many frames it has not changed.
    light: u32,
    calm: u32,
    /// The console's buttons as they are named where the player's hands are.
    names: [String; 8],
    release: Option<usize>,
    finds: bool,
    how: bool,
    whole: bool,
}

type P<'a> = Page<'a, Act<Ask>>;

/// What the program before this one kept: a byte for the finds and one for the guardian's answer.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    let Some(bytes) = record("rocket-shown.bin") else { return };
    for (name, byte) in ["finds", "how"].into_iter().zip(bytes) {
        if byte != 0 {
            kept.fill(name, "on");
        }
    }
}

fn button(p: &mut P, words: &str, on: bool, ask: Ask) {
    let names: &[&str] = if on { &["tap", "on"] } else { &["tap"] };
    p.button(names, Act::Do(ask), |p| p.text(words));
}

/// The console's picture as a white frame, the finds when asked for, and Sparkster as a ring on top.
fn marks(pen: &mut Pen, at: &At, v: &Seen, finds: bool, unit: f32) {
    let Some(me) = v.at else { return };
    let letter = LETTER * unit;
    let white = [255, 255, 255, 255];
    let black = [0, 0, 0, 255];
    at.frame(pen, [me.screen_x as f32, me.screen_y as f32, 320.0, 224.0], 2.0, white);
    if finds {
        // The best last, so that it lies on top.
        for &(kind, sign, colour, _) in FINDS.iter().rev() {
            for thing in v.things.iter().filter(|t| t.find == kind) {
                let [x, y] = at.mark([thing.x as f32, (thing.y - 8) as f32], letter * 0.75);
                if sign.is_empty() {
                    let r = letter * 0.45;
                    pen.polygon(&[[x, y - r - 2.0], [x + r + 2.0, y], [x, y + r + 2.0], [x - r - 2.0, y]], black);
                    pen.polygon(&[[x, y - r], [x + r, y], [x, y + r], [x - r, y]], colour);
                } else {
                    pen.circle(x, y, letter * 0.72 + 2.0, 0.0, black);
                    pen.circle(x, y, letter * 0.72, 0.0, colour);
                    let wide = pen.width_of(sign, letter);
                    pen.text(sign, (x - wide / 2.0).round(), (y + letter * 0.36).round(), letter, black);
                }
            }
        }
    }
    let [x, y] = at.to([me.x as f32, (me.y - 24) as f32]);
    let r = letter * 0.6;
    pen.circle(x, y, r + 2.0, 8.0, black);
    pen.circle(x, y, r, 4.0, [0x5f, 0xd0, 0xff, 255]);
}

impl Pages {
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        Pages {
            watched: Watched::new(Reader::default()),
            map: Builder::new(Land::default(), Pace::default(), run),
            view: MapView::new(ratio),
            bar: None,
            // The one of the last start: its border stays until a stage card shows again.
            look: kept.get("look").and_then(Look::read),
            light: 0,
            calm: 0,
            names: all_button_names(kept),
            release: None,
            finds: kept.is_on("finds", false),
            how: kept.is_on("how", false),
            whole: false,
        }
    }

    /// Takes the letters from the first screen and the border from a stage card, each at its brightest.
    fn take_look(&mut self, c: &Console) {
        if let (Some(had), Some((palette, frame))) = (&mut self.look, look::stage_card(c.vdp)) {
            if had.frame.iter().all(|&n| n == 0) || look::brightness(&palette) > look::brightness(&had.palette) {
                (had.palette, had.frame) = (palette, frame);
            }
        }
        let Some(mut new) = look::first_screen(c.vdp) else { return };
        let of = |l: &Look| contrast(l.text, l.back);
        if self.look.as_ref().is_none_or(|had| of(&new) > of(had)) {
            if let Some(had) = self.look.take() {
                (new.palette, new.frame) = (had.palette, had.frame);
            }
            self.look = Some(new);
        }
    }

    /// Takes the bar's pieces once the game shows it in settled colours.
    fn take_bar(&mut self, c: &Console) {
        if self.bar.is_some() || c.vdp.reg[18] != 4 || !facts::in_game(c.ram) {
            return;
        }
        let colours = colours_of(c.ram);
        let now = brightness(&colours[..16]);
        self.calm = if now == self.light && now > 0 { self.calm + 1 } else { 0 };
        self.light = now;
        if self.calm >= CALM {
            let tiles = c.vdp.vram[BAR_TILE * 32..(BAR_TILE + BAR_TILES) * 32].to_vec();
            let rgb = |word: u16| {
                let [r, g, b, _] = colour(word);
                u32::from(r) << 16 | u32::from(g) << 8 | u32::from(b)
            };
            self.bar = Some(Bar { tiles, colours: std::array::from_fn(|n| rgb(colours[n])) });
        }
    }

    fn map_page<'a>(&'a self, p: &mut P<'a>, v: &'a Seen, room: Room<'a>) {
        let wait = |p: &mut P<'a>| {
            let why = match (&v.hero, &v.place) {
                (None, _) => "Start a game.",
                (_, Some(_)) => "Drawing this part",
                _ => "This part has no map: the game keeps no land for it.",
            };
            p.say("div", &["wait"], why);
        };
        let (Some(place), Some(me)) = (&v.place, v.at) else { return wait(p) };
        let Some(made) = self.map.picture().filter(|made| made.key.split('#').next() == Some(&place.key)) else { return wait(p) };
        let (finds, whole) = (self.finds, self.whole);
        let title = format!("Stage {}, part {}", place.stage, place.part);
        p.el("div", &["rka"], |p| {
            p.grip(&["room"], Act::Do(Ask::Map), move |pen| {
                let key = format!("{}{}", made.key, if whole { " whole" } else { "" });
                let open = if whole { Open::Fit } else { Open::At(pen.width / ACROSS) };
                let fold = if whole { Folding::Far } else { Folding::No };
                let target = Some([me.x as f32, (me.y - 24) as f32]);
                let map = Map { follow: Follow::After(4.0), fold, ..Map::new(&key, &made.land, target, open) };
                self.view.draw(pen, room.now, &map, |pen, at| marks(pen, at, v, finds, room.unit));
            });
            p.el("div", &["words"], |p| {
                p.el("div", &["taps"], |p| {
                    p.say("span", &["title"], &title);
                    button(p, if finds { "Hide finds and ways" } else { "Show finds and ways" }, finds, Ask::Finds);
                    button(p, if whole { "Near me" } else { "Whole map" }, false, Ask::Whole);
                });
                if !finds {
                    return;
                }
                p.el("div", &["key"], |p| {
                    for (kind, sign, _, words) in FINDS {
                        let n = v.things.iter().filter(|t| t.find == kind).count();
                        if n == 0 {
                            continue;
                        }
                        p.el("span", &[], |p| {
                            p.say("b", &[kind], sign);
                            let many = if n > 1 { format!("{words} x {n}") } else { words.to_string() };
                            p.say("span", &[], &many);
                        });
                    }
                    if v.things.is_empty() {
                        p.say("span", &[], "Nothing lies here.");
                    }
                });
            });
        });
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[] };
    const FIRST: &'static str = "map";

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        if self.release.is_none() {
            self.release = release_of(c.rom).and_then(|r| RELEASES.iter().position(|o| std::ptr::eq(o, r)));
        }
        // Only the European cartridge’s letters have been seen.
        if self.release == Some(0) {
            self.take_look(c);
        }
        if self.release.is_some() {
            self.take_bar(c);
            self.map.after_frame(c);
        }
        if self.watched.after_frame(c) {
            self.names = all_button_names(kept);
        }
    }

    fn added_now(&self, key: &str) -> Now {
        let chosen = |on: bool| Now::Chosen(if on { "On" } else { "Off" }.into());
        match key {
            // Another copy has no pages; only the European one counts the duel.
            _ if self.release.is_none() => Now::Absent,
            "duel" if self.release != Some(0) => Now::Absent,
            "finds" => chosen(self.finds),
            "whole-map" => chosen(self.whole),
            "how" => chosen(self.how),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        let all = [("status", "Status"), ("map", "Map"), ("moves", "Moves"), ("difficulty", "Difficulty")];
        all.map(|(id, title)| Entry::new(id, title)).into()
    }

    /// A guardian brings its strength forward; the land brings the map; a flight has no land.
    fn wanted(&self) -> Option<Wanted> {
        let v = self.watched.seen()?;
        let page = match () {
            _ if v.encounter.is_some() || v.guardians.iter().any(draw::great) => "status",
            _ if v.place.is_some() => "map",
            _ if v.hero.is_some() => "status",
            _ => return None,
        };
        Some(Wanted { page, scene: "" })
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(v) = self.watched.seen() else { return };
        if v.release < 0 {
            return p.say("div", &["wait"], "Panels unavailable for this version.");
        }
        let bar = self.bar.as_ref();
        let (unit, look) = (room.unit, room.look);
        match id {
            "map" => self.map_page(p, v, room),
            "moves" => {
                let name = |given: &str| &self.names[usize::from(given.as_bytes()[0] - b'A')];
                let (sword, jump) = v.hero.as_ref().map_or(("A", "B"), |h| (h.sword, h.jump));
                let (sword, jump, rocket) = (name(sword), name(jump), &self.names[4]);
                p.board(&["board"], [], move |pen| draw::moves(pen, unit, look, bar, sword, jump, rocket));
            }
            "difficulty" => {
                let release = &RELEASES[v.release as usize];
                let now = v.hero.as_ref().map_or(-1, |h| h.difficulty);
                p.board(&["board"], [], move |pen| draw::difficulty(pen, unit, look, bar, release, now));
            }
            _ => {
                let answered = v.guardians.first().is_some_and(|g| known(g.kind).is_some());
                let how = self.how;
                p.board(&["board"], answered.then_some(Act::Do(Ask::How)), move |pen| {
                    draw::status(pen, unit, look, bar, v, how);
                });
            }
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Map => {}
            Ask::Whole => self.whole = !self.whole,
            Ask::Finds => {
                self.finds = !self.finds;
                kept.turn("finds", self.finds);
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
