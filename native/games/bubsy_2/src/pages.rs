// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Bubsy II. The map: the whole level in the game's own art, Bubsy on it, the orbs and the flags; once
//! asked for, the ways out, where the ways inside the level lead, the small games and the extra lives. In the hub: the five
//! levels behind the doors by name and which are done. The gift shop: what each thing is, does and costs, and what is left
//! after buying it. All of it is read from work RAM and the cartridge; nothing is written.

use crate::buttons::SHOTS;
use crate::map::{same_code, zones, Ground, BOSS, CAMERA_X, CAMERA_Y, ENTRANCE, FLIGHT, FLOOR, GAME, MUSIC, PIPES, POND};
use crate::map::{SHAFT, WATER, WAY, WING, WORLD};
use crate::resting::{everything, ORB, ORBS_END};
use crate::sprites::{ENTRIES, LIST, THINGS, X, Y};
use mdpages::artmap::Facts;
use mdpages::console::is_dark;
use mdpages::map::{At, Follow, Folding, Map, Open};
use mdpages::ui::{when, Colour, Gesture, Look, Page, Pen};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style, Wanted};
use shared::stagemap::StageMap;
use shared::watched::Watched;
use shared::{Bytes, View};

/// What a thing gives when it is touched, by its type's record in the cartridge.
const TYPES: i32 = 0x1e548;
const TYPE_SIZE: i32 = 40;
const GIVES: i32 = 0x14;
/// One life, two lives, one more go after the last life.
const LIVES: [i32; 3] = [1, 2, 6];
const WAY_OUT: i32 = 0x8d;
const FLAG: i32 = 0x9a;
/// The levels' names: three lines of 20 letters each, six levels to a world.
const NAMES: i32 = 0x1c6e;
const NAME_SIZE: i32 = 0x60;
const LINE: usize = 20;
/// A word for each of a floor's five levels: not 0 once it is done.
const DONE: i32 = 0x4b2;

/// The shop's things in its own order: the word each is counted in, and how many cards it costs.
const COUNTS: [i32; 5] = [SHOTS, 0x436, 0x438, 0x43a, 0x404];
const PRICES: i32 = 0x1b7d0;
/// The number the shop's own code takes for a life.
const LIFE_COSTS: i32 = 0x1d1ce;
const CARDS: i32 = 0x416;
const MOST: i32 = 99;
/// The entry of the chip's list that is the shop's hand, and where the shop puts it: across, down for its first row, and
/// from row to row.
const HAND: i32 = 0x3456;
const HAND_X: i32 = 16;
const HAND_Y: i32 = 74;
const HAND_STEP: i32 = 26;

/// The name of the setting that the button for the ways keeps.
const WAYS: &str = "ways-shown";
/// Between two pieces of a folded level.
const SEAM: Colour = [0x4a, 0x5a, 0xa8, 255];
/// Seconds until the map goes back to Bubsy.
const HOLD: f64 = 4.0;

const STYLE: &str = "
.bz { display: flex; flex-direction: column; height: 100%; font-size: calc(5.2 * var(--mm)); line-height: 1.15; color: #ffffff; }
.bz .room { flex: 1; min-height: 0; font-weight: bold; }
.bz .wait { padding: 1em; }
.bz .words { flex: none; padding: calc(1 * var(--mm)) .5em; }
.bz .row { display: flex; align-items: center; justify-content: space-between; gap: .6em; min-height: calc(13 * var(--mm)); }
.bz button { min-height: calc(12 * var(--mm)); padding: 0 .8em; font-weight: bold; color: #ffffff; background: #4a2a86; border: 2px solid #cdb4ff; border-radius: .4em; }
.bz button.on { background: #1c4a2c; border-color: #5dff8a; }
.bz .place { display: flex; flex: 1; flex-wrap: wrap; gap: .6em; }
.bz .orbs { display: flex; align-items: center; }
.bz .key { display: grid; grid-template-columns: auto 1fr auto 1fr; align-items: center; gap: .2em .5em; padding: .2em 0; }
.bz .doors { grid-template-columns: auto 1fr auto; gap: .45em .6em; padding: .4em 0 .8em; }
.bz .mark { min-width: 1.4em; height: 1.4em; line-height: 1.4em; border-radius: 1em; text-align: center; font-weight: bold; color: #000000; background: #ffffff; }
.bz .mark.out, .bz .mark.done { background: #5dff8a; }
.bz .mark.way { background: #7cc8ff; }
.bz .mark.game { background: #e49bff; }
.bz .mark.life { background: #ff9ec4; }
.bz .finished { color: #5dff8a; }
.bz i { width: .8em; height: .8em; border: .1em solid #000000; border-radius: .4em; margin-right: .35em; background: #ffe14a; }
.bz .shop { display: grid; grid-template-columns: 1fr auto auto; gap: 0 .8em; padding: .4em .5em; align-content: space-between; height: 100%; }
.bz .head { font-weight: bold; }
.bz .n { text-align: right; font-weight: bold; align-self: center; }
.bz .good { padding: .25em .4em; border-radius: .3em; }
.bz .good.on { background: #4a2a86; }
.bz .good b { font-size: 1.15em; }
.bz .no { color: #ffb1a6; }
";

/// The shop's things, in its order: what each is and does.
const GOODS: [(&str, &str); 5] = [
    ("Ballzooka shot", "Flies the way Bubsy faces."),
    ("Smart bomb", "Beats every enemy in sight."),
    ("Diving suit", "Put it on before you touch water: a small game waits there."),
    ("Portable hole", "Takes you out of the level."),
    ("Extra life", "One more try."),
];

/// The kinds of the places that are shown once asked for: its class, its letter on the map, its colour there and in words.
const KINDS: [(&str, &str, Colour, &str); 4] = [
    ("out", "E", [0x5d, 0xff, 0x8a, 255], "The end"),
    ("way", "", [0x7c, 0xc8, 0xff, 255], "A way: stop, press Up"),
    ("game", "G", [0xe4, 0x9b, 0xff, 255], "Game: stop, press Up"),
    ("life", "+", [0xff, 0x9e, 0xc4, 255], "Life or continue"),
];
const OUT: usize = 0;
const WAY_KIND: usize = 1;
const GAME_KIND: usize = 2;
const LIFE: usize = 3;
/// In the plane levels nothing is pressed.
const FLY_IN: &str = "A way: fly in";

/// A place in pixels of the level.
pub struct Point {
    pub x: i32,
    pub y: i32,
}
say::fields!(Point { x, y });

pub struct Spot {
    pub x: i32,
    pub y: i32,
    pub kind: &'static str,
    /// Where a way leads.
    pub to: Option<Point>,
}
say::fields!(Spot { x, y, kind, to });

pub struct Door {
    pub mark: String,
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub done: bool,
}
say::fields!(Door { mark, name, x, y, done });

pub struct Place {
    /// Which level this is, for its picture.
    pub key: String,
    pub name: String,
    /// A plane level: its ways are flown into.
    pub flying: bool,
    pub x: i32,
    pub y: i32,
    /// Orbs still there: across and down in turn.
    pub orbs: Vec<i32>,
    /// Flags in the middle of a level: across, down, and 1 when he comes back there.
    pub flags: Vec<i32>,
    pub spots: Vec<Spot>,
    /// In the hub only.
    pub doors: Vec<Door>,
}
say::fields!(Place { key, name, flying, x, y, orbs, flags, spots, doors });

pub struct Offer {
    pub have: i32,
    pub cost: i32,
    /// How many the cards are enough for, up to the 99 he can have in all.
    pub can: i32,
}
say::fields!(Offer { have, cost, can });

pub struct Shop {
    pub cards: i32,
    /// The row the shop's hand is on.
    pub at: i32,
    pub offers: Vec<Offer>,
}
say::fields!(Shop { cards, at, offers });

fn key(world: i32, level: i32) -> String {
    format!("level {world} {level}")
}

fn level_name(rom: &[u8], world: i32, level: i32) -> String {
    match world {
        PIPES => return "The pipes".into(),
        WATER => return "Under water".into(),
        _ if !(MUSIC..BOSS).contains(&world) => return String::new(),
        _ => {}
    }
    let at = (NAMES + ((world - MUSIC) * 6 + level) * NAME_SIZE) as usize;
    let mut words = Vec::new();
    for line in rom.get(at..at + 3 * LINE).unwrap_or_default().chunks(LINE) {
        let text: String = line.iter().take_while(|c| (32..127).contains(*c)).map(|&c| c.to_ascii_lowercase() as char).collect();
        words.extend(text.split_whitespace().map(str::to_string));
    }
    let small = ["a", "and", "for", "from", "in", "of", "or", "the", "with"];
    for (i, word) in words.iter_mut().enumerate() {
        if i > 0 && small.contains(&word.as_str()) {
            continue;
        }
        let mut first = true;
        *word = word.chars().map(|c| if std::mem::replace(&mut first, c == '-') { c.to_ascii_uppercase() } else { c }).collect();
    }
    words.join(" ")
}

fn place(rom: &[u8], ram: &[u8]) -> Option<Place> {
    let ground = Ground::read(ram, rom).filter(|_| same_code(rom))?;
    let world = ram.u16(WORLD);
    if world == BOSS || world == POND {
        return None;
    }
    let floor = ram.u16(FLOOR);
    let level = floor + ram.u16(WING);
    let (mut orbs, mut flags, mut spots, mut doors) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    let spot = |x, y, kind: usize, to| Spot { x, y, kind: KINDS[kind].0, to };
    everything(ram, rom, |listed| {
        // What is awake is where it is now.
        let (x, y) = listed.thing.map_or((listed.x, listed.y), |thing| (ram.s16(thing + X), ram.s16(thing + Y)));
        // Some lists name things below the level's last row, where nobody comes.
        if listed.y >= ground.height * 8 {
            return;
        }
        match listed.kind {
            ORB..=ORBS_END => orbs.extend([x, y]),
            FLAG => flags.extend([x, y - 12, i32::from(listed.passed)]),
            WAY_OUT => spots.push(spot(x, y - 16, OUT, None)),
            kind if LIVES.contains(&rom.u16(TYPES + kind * TYPE_SIZE + GIVES)) => spots.push(spot(x, y, LIFE, None)),
            _ => {}
        }
    });
    let middle = |a: i32, b: i32| (a + b + 1) * 8 / 2;
    for zone in zones(ram, rom) {
        let (x, y) = (middle(zone.left, zone.right), middle(zone.top, zone.bottom));
        let [to_x, to_y] = zone.to;
        match zone.kind {
            WAY | SHAFT if to_x != 0 || to_y != 0 => spots.push(spot(x, y, WAY_KIND, Some(Point { x: to_x * 8, y: to_y * 8 }))),
            GAME if to_x != 0 => spots.push(spot(x, y, GAME_KIND, None)),
            ENTRANCE => {
                let guardian = to_x == BOSS;
                let done = !guardian && ram.u16(DONE + (floor * 5 + to_x - MUSIC) * 2) != 0;
                let mark = if guardian { "G".into() } else { String::new() };
                let name = if guardian { "Guardian".into() } else { level_name(rom, to_x, level) };
                doors.push(Door { mark, name, x, y, done });
            }
            _ => {}
        }
    }
    doors.sort_by_key(|d: &Door| (d.mark == "G", d.x));
    for (i, door) in (1..).zip(&mut doors) {
        if door.mark.is_empty() {
            door.mark = i.to_string();
        }
    }
    let wide = (ground.width * 8).max(1);
    let x = ram.s16(THINGS + X);
    Some(Place {
        key: key(world, level),
        name: level_name(rom, world, level),
        flying: world == FLIGHT,
        x: if ground.ring { x.rem_euclid(wide) } else { x },
        y: ram.s16(THINGS + Y) - 24,
        orbs,
        flags,
        spots,
        doors,
    })
}

/// The row the shop's hand is on, while the chip's list holds it at one.
fn hand(ram: &[u8]) -> Option<i32> {
    let entry = ram.u16(HAND);
    if entry >= ENTRIES as i32 {
        return None;
    }
    let at = LIST + entry * 8;
    let (x, y) = (ram.u16(at + 6) - 128, ram.u16(at) - 128 - HAND_Y);
    (x == HAND_X && y % HAND_STEP == 0 && (0..5).contains(&(y / HAND_STEP))).then(|| y / HAND_STEP)
}

fn shop(rom: &[u8], ram: &[u8], at: i32) -> Shop {
    let cards = ram.u16(CARDS);
    let offers = (0..).zip(COUNTS).map(|(i, word)| {
        let have = ram.u16(word);
        let cost = rom.u16(if i < 4 { PRICES + i * 2 } else { LIFE_COSTS });
        Offer { have, cost, can: (cards / cost.max(1)).min((MOST - have).max(0)) }
    });
    Shop { cards, at, offers: offers.collect() }
}

pub struct Seen {
    pub at: Option<Place>,
    /// The player has asked for the ways out and the rest.
    pub show: bool,
    pub shop: Option<Shop>,
}
say::fields!(Seen { at, show, shop });

#[derive(Default)]
pub struct Reader {
    show: bool,
    /// A lit picture without the level's ground: the shop's page of the game can be it.
    off_level: bool,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let offers = same_code(rom).then(|| hand(ram)).flatten().filter(|_| self.off_level).map(|at| shop(rom, ram, at));
        Seen { at: place(rom, ram), show: self.show, shop: offers }
    }
}

/// The ground alone: what is behind it moves at a speed of its own.
#[derive(Default)]
struct Land {
    ground: Option<Ground>,
}

impl Facts for Land {
    /// Asked first in every frame.
    fn key(&mut self, c: &Console) -> String {
        self.ground = Ground::read(c.ram, c.rom);
        key(Bytes::u16(c.ram, WORLD), Bytes::u16(c.ram, FLOOR) + Bytes::u16(c.ram, WING))
    }

    fn size(&mut self, _c: &Console) -> Option<[usize; 2]> {
        self.ground.map(|g| [g.width, g.height].map(|n| n as usize * 8))
    }

    fn in_play(&mut self, c: &Console) -> bool {
        let camera = [CAMERA_X, CAMERA_Y].map(|at| Bytes::s16(c.ram, at));
        let room = ![BOSS, POND].contains(&Bytes::u16(c.ram, WORLD));
        same_code(c.rom) && room && self.ground.is_some_and(|g| g.on_screen(c.vdp, c.ram, c.rom, camera))
    }

    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        self.ground.map_or(0, |g| g.entry(c.ram, c.rom, x, y)) as u16
    }
}

fn marks(pen: &mut Pen, map: &At, at: &Place, show: bool, room: &Room) {
    let (letter, dot) = (5.2 * room.unit, room.ratio);
    let black = [0, 0, 0, 255];
    let spot = |x: i32, y: i32| map.to([x as f32, y as f32]);
    // A disc with a rim half inside and half outside it.
    let disc = |pen: &mut Pen, [x, y]: [f32; 2], r: f32, fill: Colour| {
        let half = (r * 0.4).clamp(dot, 1.5 * dot) / 2.0;
        pen.circle(x, y, r + half, 0.0, black);
        pen.circle(x, y, r - half, 0.0, fill);
    };
    let badge = |pen: &mut Pen, [x, y]: [f32; 2], mark: &str, fill: Colour| {
        disc(pen, [x, y], letter * 0.72, fill);
        let width = pen.width_of(mark, letter);
        pen.text(mark, x - width / 2.0, y + letter * 0.36, letter, black);
    };
    for &[x, y] in at.orbs.as_chunks::<2>().0 {
        disc(pen, spot(x, y), letter * 0.18, [0xff, 0xe1, 0x4a, 255]);
    }
    for &[x, y, passed] in at.flags.as_chunks::<3>().0 {
        let [x, y] = spot(x, y);
        let size = letter * 0.7;
        let [foot, top, tip, low] = [[x, y + size], [x, y - size], [x + size * 1.2, y - size * 0.4], [x, y + size * 0.2]];
        pen.polygon(&[top, tip, low], if passed != 0 { KINDS[OUT].2 } else { [255; 4] });
        for (from, to) in [(foot, top), (top, tip), (tip, low)] {
            pen.line(from, to, 1.5 * dot, black);
        }
    }
    if show {
        let blue = KINDS[WAY_KIND].2;
        let ways = || at.spots.iter().filter_map(|s| Some((spot(s.x, s.y), s.to.as_ref()?)));
        for (a, to) in ways() {
            let b = spot(to.x, to.y);
            let long = (b[0] - a[0]).hypot(b[1] - a[1]).max(1.0);
            let [dx, dy] = [0, 1].map(|i| (b[i] - a[i]) / long * letter);
            // The arrow's point stands just before the place, where another way may begin.
            let tip = [b[0] - dx * 0.45, b[1] - dy * 0.45];
            let [foot_x, foot_y] = [tip[0] - dx * 0.8, tip[1] - dy * 0.8];
            pen.line(a, [foot_x, foot_y], 5.0 * dot, black);
            pen.line(a, [foot_x, foot_y], 2.5 * dot, blue);
            let head = [tip, [foot_x - dy * 0.45, foot_y + dx * 0.45], [foot_x + dy * 0.45, foot_y - dx * 0.45]];
            pen.polygon(&head, blue);
            for i in 0..3 {
                pen.line(head[i], head[(i + 1) % 3], 1.5 * dot, black);
            }
        }
        for (a, _) in ways() {
            disc(pen, a, letter * 0.72 * 0.6, blue);
        }
        for kind in [LIFE, GAME_KIND, OUT] {
            let (class, mark, fill, _) = KINDS[kind];
            for s in at.spots.iter().filter(|s| s.kind == class) {
                badge(pen, spot(s.x, s.y), mark, fill);
            }
        }
    }
    for door in &at.doors {
        badge(pen, spot(door.x, door.y), &door.mark, if door.done { KINDS[OUT].2 } else { [255; 4] });
    }
    // Bubsy: a ring, so that nothing under it is lost.
    let [x, y] = spot(at.x, at.y);
    let r = letter * 0.85;
    pen.circle(x, y, r + 3.5 * dot, 7.0 * dot, black);
    pen.circle(x, y, r + 2.0 * dot, 4.0 * dot, [0xff, 0x4a, 0x3d, 255]);
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// The map is dragged or pinched.
    Map,
    /// Shows and hides the ways out and the rest.
    Ways,
}

type P<'a> = Page<'a, Act<Ask>>;

/// The words under the map: the level's name, the orbs, the button, and once asked for the key. In the hub, the levels.
fn words(p: &mut P, at: &Place, show: bool) {
    p.el("div", &["words"], |p| {
        if !at.doors.is_empty() {
            return p.el("div", &["key", "doors"], |p| {
                for door in &at.doors {
                    p.say("span", &["mark", when(door.done, "done")], &door.mark);
                    p.say("b", &[], &door.name);
                    let guardian = door.mark == "G";
                    let all = if guardian { "opens when the five are done" } else if door.done { "done" } else { "" };
                    p.say("b", &[when(door.done, "finished")], all);
                }
            });
        }
        let kinds = || KINDS.iter().filter(|kind| at.spots.iter().any(|s| s.kind == kind.0));
        p.el("div", &["row"], |p| {
            p.el("span", &["place"], |p| {
                p.say("b", &[], &at.name);
                p.el("span", &["orbs"], |p| {
                    p.el("i", &[], |_| {});
                    p.say("b", &[], &(at.orbs.len() / 2).to_string());
                });
            });
            if kinds().next().is_some() {
                p.button(&[when(show, "on")], Act::Do(Ask::Ways), |p| p.text(if show { "Hide ways" } else { "Show ways" }));
            }
        });
        if !show || kinds().next().is_none() {
            return;
        }
        p.el("div", &["key"], |p| {
            for &(class, mark, _, text) in kinds() {
                p.say("span", &["mark", class], mark);
                p.say("span", &[], if class == KINDS[WAY_KIND].0 && at.flying { FLY_IN } else { text });
            }
        });
    });
}

fn gift_shop(p: &mut P, shop: &Shop) {
    p.el("div", &["shop"], |p| {
        p.say("span", &["head"], &format!("Cards: {}", shop.cards));
        p.say("span", &["n"], "Have");
        p.say("span", &["n"], "Cost");
        for (i, (offer, (name, does))) in (0..).zip(shop.offers.iter().zip(GOODS)) {
            let on = i == shop.at;
            p.el("div", &["good", when(on, "on")], |p| {
                p.say("b", &[], name);
                p.say("span", &[], does);
            });
            if offer.have > MOST || offer.cost == 0 {
                p.say("span", &["n"], "—");
                p.say("span", &["n"], "—");
                continue;
            }
            let buys = on && offer.can > 0;
            let have = if buys { format!("{} → {}", offer.have, offer.have + 1) } else { offer.have.to_string() };
            if on && offer.can > 1 {
                p.el("div", &["n"], |p| {
                    p.say("div", &["amount"], &have);
                    p.say("div", &[], &format!("can buy {}", offer.can));
                });
            } else {
                p.say("span", &["n", "amount"], &have);
            }
            // Compare each gift with the current card count, regardless of where the hand is.
            let left = shop.cards - offer.cost;
            let balance = if offer.have == MOST {
                "Full".to_string()
            } else if left < 0 {
                format!("{} short", -left)
            } else {
                format!("{left} left")
            };
            p.el("div", &["n"], |p| {
                p.say("div", &["amount"], &offer.cost.to_string());
                p.say("div", &[when(offer.can == 0, "no")], &balance);
            });
        }
    });
}

pub struct Pages {
    pub watched: Watched<Reader>,
    map: StageMap<Land>,
    look: Option<Look>,
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        let reader = Reader { show: kept.is_on(WAYS, false), off_level: false };
        Pages { watched: Watched::new(reader), map: StageMap::new(Land::default(), ratio, run), look: None }
    }
}

impl Pages {
    /// Opens the pages in the colours and the border of the last time.
    pub(crate) fn recall(&mut self, kept: &Kept) {
        if let Some(look) = &mut self.look {
            crate::look::recall(look, kept);
        }
    }

    /// The letters come from the cartridge, before the first page shows.
    pub fn with_rom(mut self, rom: &[u8]) -> Self {
        self.look = crate::look::read(rom);
        self
    }
}

/// What earlier versions kept: the button as the player left it, one byte.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(&[show, ..]) = record(WAYS).as_deref() {
        kept.fill(WAYS, if show == 1 { "on" } else { "off" });
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.0], look: &[crate::look::STYLE] };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        if let Some(look) = &mut self.look {
            crate::look::ink(c.vdp, c.rom, look);
            crate::look::border(c.vdp, look);
        }
        self.map.after_frame(c);
        let camera = [CAMERA_X, CAMERA_Y].map(|at| Bytes::s16(c.ram, at));
        let ground = Ground::read(c.ram, c.rom);
        self.watched.view.off_level = !is_dark(c.vdp) && !ground.is_some_and(|g| g.on_screen(c.vdp, c.ram, c.rom, camera));
        self.watched.after_frame(c);
    }

    fn added_now(&self, key: &str) -> shared::added::Now {
        use shared::added::Now;
        match key {
            "ways" => Now::Chosen(if self.watched.view.show { "On" } else { "Off" }.into()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map"), Entry::new("shop", "Gift shop")]
    }

    fn wanted(&self) -> Option<Wanted> {
        let seen = self.watched.seen()?;
        let page = if seen.shop.is_some() { "shop" } else { seen.at.is_some().then_some("map")? };
        Some(Wanted { page, scene: "" })
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(seen) = self.watched.seen() else { return };
        // Keep the card count, quantities and prices large even where the descriptions need smaller letters.
        let narrow = id == "shop" && room.look.is_some() && room.width < 105.0 * room.unit;
        p.el("div", &["bz", when(narrow, "narrow")], |p| {
            if id == "shop" {
                return match &seen.shop {
                    Some(shop) => gift_shop(p, shop),
                    None => p.say("div", &["wait"], "Finish a level to see what each gift shop item does."),
                };
            }
            let Some(at) = &seen.at else { return p.say("div", &["wait"], "Enter a level.") };
            let Some(picture) = self.map.picture(&at.key) else { return p.say("div", &["wait"], "Drawing the level…") };
            let show = seen.show;
            p.grip(&["room"], Act::Do(Ask::Map), move |pen| {
                let target = Some([at.x as f32, at.y as f32]);
                // The level is shown whole, a long one in rows. A pinch or the wheel changes that until the next level.
                let map = Map {
                    follow: Follow::After(HOLD),
                    fold: Folding::Always,
                    seam: SEAM,
                    ..Map::new(&picture.key, &picture.land, target, Open::Fit)
                };
                self.map.view().draw(pen, room.now, &map, |pen, to| marks(pen, to, at, show, &room));
            });
            words(p, at, show);
        });
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        if ask == Ask::Ways {
            let show = !self.watched.view.show;
            self.watched.view.show = show;
            if let Some(seen) = self.watched.seen_mut() {
                seen.show = show;
            }
            kept.turn(WAYS, show);
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.map.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.map.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.map.moving(now)
    }
}
