// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Shadow Dancer: the ground of the stage in the game's own tiles, the player's place, and, once
//! asked for, the hostages who are left and what each gives.

use crate::map::{self, Plan, PAGE};
use crate::resting::{LIST, OVER};
use mdpages::artmap::{brightness, Builder, Facts, Pace};
use mdpages::map::{At, Follow, Folding, Map, MapView, Open};
use mdpages::ui::{when, Colour, Gesture, Look, Page, Pen};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style};
use shared::watched::Watched;
use shared::{serde_json, Bytes, View};
use std::rc::Rc;

const PLAYER_X: i32 = 0x1360;
const PLAYER_Y: i32 = 0x1362;
const HOSTAGES_LEFT: i32 = 0x13df;
const DEMO: i32 = 0xd0c;
const CAMERA_X: i32 = 0x1f84;
const CAMERA_Y: i32 = 0x1f86;
/// Kinds in the stage's list: a hostage, the one who makes the weapon stronger, and a life nobody can see.
const HOSTAGE: i32 = 0x58;
const POWER: i32 = 0x59;
const LIFE: i32 = 0x75;
/// What a hostage gives, by round, stage and the hostage's own number; then what each of those is worth.
const GIVES: i32 = 0x9c26;
const WORTH: [&str; 8] =
    ["500 points", "1,000 points", "2,000 points", "4,000 points", "8,000 points", "8,000 points", "1 UP", "2 UP"];

#[derive(Clone, Copy)]
pub struct Captive {
    pub x: i32,
    pub y: i32,
    pub gives: &'static str,
}
say::fields!(Captive { x, y, gives });

/// The stage's part of the plan in pixels: between its ends, without the rows of filling above and under it.
#[derive(Clone, Copy)]
struct Stretch {
    left: i32,
    top: i32,
    width: i32,
    height: i32,
}

fn stretch(rom: &[u8], ram: &[u8]) -> Option<Stretch> {
    let stage = map::stage(ram).filter(|_| map::same_code(rom))?;
    let ground = Plan::read(rom, ram, 0);
    if ground.width == 0 || ground.height == 0 {
        return None;
    }
    let [left, right] = map::ends(rom, stage);
    let [first, after] = map::rows(rom, stage);
    Some(Stretch { left, top: first * PAGE, width: right - left, height: (after - first) * PAGE })
}

/// Places are pixels of the picture of the stage.
pub struct Position {
    /// Eight to a round, counted from 0.
    pub stage: i32,
    pub x: i32,
    pub y: i32,
    pub screen_x: i32,
    pub screen_y: i32,
    /// Hostages still to be freed.
    pub captives: Vec<Captive>,
    /// Lives nobody can see, still there.
    pub lives: Vec<Captive>,
}
say::fields!(Position { stage, x, y, screen_x, screen_y, captives, lives });

/// Compare feet in the stage. Folding and the offsets used to draw the dots change their apparent distance.
fn nearest_left(at: &Position, width: usize, height: usize) -> Option<usize> {
    let inside = |x: i32, y: i32| (x as usize) < width && (y as usize) < height;
    if !inside(at.x, at.y) {
        return None;
    }
    let mut best = i64::MAX;
    let mut nearest = None;
    for (i, c) in at.captives.iter().enumerate() {
        if !inside(c.x, c.y) {
            return None;
        }
        if c.x >= at.x {
            continue;
        }
        let distance = i64::from(at.x - c.x).pow(2) + i64::from(at.y - c.y).pow(2);
        if distance < best {
            best = distance;
            nearest = Some(i);
        } else if distance == best {
            nearest = None;
        }
    }
    nearest
}

pub struct Seen {
    pub at: Option<Position>,
}
say::fields!(Seen { at });

fn position(rom: &[u8], ram: &[u8]) -> Option<Position> {
    let r = stretch(rom, ram)?;
    let stage = map::stage(ram)?;
    // Things count their height from another line than the plan does; the camera has both.
    let down = Plan::read(rom, ram, 0).y - ram.s16(CAMERA_Y) - r.top;
    let (mut captives, mut lives) = (Vec::new(), Vec::new());
    for i in 0..64 {
        let at = LIST + i * 8;
        if ram.u16(at) == 0xffff {
            break;
        }
        let kind = ram.u8(at + 2);
        if ram.u8(at) & OVER != 0 || ![HOSTAGE, POWER, LIFE].contains(&kind) {
            continue;
        }
        let own = ram.u8(at + 3) >> 4 & 7;
        let worth = if kind == LIFE { own } else { rom.u8(GIVES + (stage >> 3) * 16 + (stage & 7) * 8 + own) };
        let gives = if kind == POWER { "Power up" } else { WORTH[(worth & 7) as usize] };
        let captive = Captive { x: ram.s16(at + 4) - r.left, y: ram.s16(at + 6) + down, gives };
        if kind == LIFE { &mut lives } else { &mut captives }.push(captive);
    }
    captives.sort_by_key(|c| c.x);
    lives.sort_by_key(|c| c.x);
    Some(Position {
        stage,
        x: ram.s16(PLAYER_X) - r.left,
        y: ram.s16(PLAYER_Y) + down,
        screen_x: ram.s16(CAMERA_X) - r.left,
        screen_y: ram.s16(CAMERA_Y) + down,
        captives,
        lives,
    })
}

#[derive(Default)]
pub struct Reader;

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        Seen { at: position(rom, ram) }
    }
}

/// The ground alone: what is behind it moves at a speed of its own.
#[derive(Default)]
struct Ground {
    plan: Plan,
    left: i32,
    top: i32,
}

impl Facts for Ground {
    fn key(&mut self, c: &Console) -> String {
        map::stage(c.ram).map_or(String::new(), |stage| format!("stage {stage}"))
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        let r = stretch(c.rom, c.ram)?;
        (self.plan, self.left, self.top) = (Plan::read(c.rom, c.ram, 0), r.left, r.top);
        Some([r.width as usize, r.height as usize])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        map::same_code(c.rom) && c.ram.u8(0xcb0) & 3 == 3 && c.vdp.reg[1] & 0x40 != 0 && map::stage(c.ram).is_some()
    }

    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        self.plan.entry(c.rom, x + self.left / 8, y + self.top / 8) as u16
    }

    /// Flames and water go round in the other three palettes all the time; the first fades in with them.
    fn colours(&self, c: &Console) -> u32 {
        brightness(&c.vdp.cram[..16])
    }
}

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// Where the hostages are.
    Show,
}

/// Name in `Kept`: whether the player asked where the hostages are.
const SHOWN: &str = "hostages-shown";

pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(bytes) = record(SHOWN) {
        let on = bytes.first() == Some(&1) || serde_json::from_slice::<bool>(&bytes).unwrap_or(false);
        kept.fill(SHOWN, if on { "on" } else { "off" });
    }
}

const STYLE: &str = "
.sd { display: flex; flex-direction: column; height: 100%; font-size: calc(var(--mm) * 5.4); line-height: 1.15; color: #ffffff; }
.sd .room { flex: 1; min-height: 0; }
.sd .wait { padding: 1em; }
.sd .below { flex: none; box-sizing: border-box; padding: calc(var(--mm) * 1) calc(var(--mm) * 1.5); }
.sd .row { display: flex; align-items: center; justify-content: space-between; gap: calc(var(--mm) * 3); min-height: calc(var(--mm) * 13); }
.sd .left { display: flex; gap: calc(var(--mm) * 1.5); }
.sd .left b { color: #ffe25b; }
.sd button { flex: none; min-height: calc(var(--mm) * 12); padding: 0 calc(var(--mm) * 4); font-weight: bold; color: #ffffff; background: #7a1f1a; border: 2px solid #ffb9a8; border-radius: calc(var(--mm) * 2); }
.sd button.on { background: #1c4a2c; border-color: #5dff8a; }
.sd .gives { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--mm) * 0.8) calc(var(--mm) * 3); padding-top: calc(var(--mm) * 1); }
.sd .gives div { display: flex; gap: calc(var(--mm) * 2); }
.sd .gives b { min-width: calc(var(--mm) * 6.5); color: #ffe25b; }
.sd .gives .best, .sd .gives .best b { color: #5dff8a; }
";

const LOOK: &str = "
.look .sd { font-size: var(--gs-body); color: var(--gs-text); }
.look .sd .left, .look .sd .bearing, .look .sd .gives * { white-space: normal; }
.look .sd.narrow .row { flex-direction: column; align-items: flex-start; }
.look .sd.narrow .row button { padding: 0 calc(var(--mm) * 1.5); }
.look .sd .gives { max-height: calc(var(--mm) * 27); overflow: auto; }
.look .sd.narrow .gives { grid-template-columns: 1fr; }
.look .sd.narrow .room { min-height: 38%; }
.look .sd.narrow .below { display: flex; flex-direction: column; flex: 0 1 auto; min-height: 0; }
.look .sd .left b, .look .sd .gives b { color: var(--gs-points); }
.look .sd .gives .best, .look .sd .gives .best b { color: var(--gs-best); }
.look .sd button, .look .sd button.on { padding: 0 calc(var(--mm) * 3); font-weight: normal; color: var(--gs-text); background: var(--gs-back); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); }
.look .sd button.on, .themed .pp-list button.on { color: var(--gs-selected); }
";

/// The map's own letters, in layout units: Size 4 on the handheld's second screen.
const LETTER: f32 = 5.2;
/// Seconds until the map goes back to the player.
const HOLD: f64 = 4.0;
const WHITE: Colour = [255; 4];
const BLACK: Colour = [0, 0, 0, 255];
const PLAYER: Colour = [0xff, 0x4a, 0x3d, 255];
const BEST: Colour = [0x5d, 0xff, 0x8a, 255];
const POINTS: Colour = [0xff, 0xe2, 0x5b, 255];

/// A mark on the map and its line under it.
struct Line {
    mark: String,
    text: String,
    at: Captive,
    /// Something other than points.
    best: bool,
}

/// What the map marks and the list under it says, from the start of the stage to its end.
fn lines(at: &Position) -> Vec<Line> {
    let best = |c: &Captive| !c.gives.ends_with("points");
    let captives = at.captives.iter().enumerate();
    let captives = captives.map(|(i, c)| Line { mark: (i + 1).to_string(), text: c.gives.into(), at: *c, best: best(c) });
    let lives = at.lives.iter().map(|c| Line { mark: "?".into(), text: format!("{}, hidden", c.gives), at: *c, best: true });
    captives.chain(lives).collect()
}

fn dot(pen: &mut Pen, to: &At, place: [f32; 2], radius: f32, fill: Colour, ratio: f32) -> [f32; 2] {
    let outer = radius + ratio / 2.0;
    let [px, py] = to.mark(place, outer);
    pen.circle(px, py, outer, 0.0, BLACK);
    pen.circle(px, py, radius - ratio / 2.0, 0.0, fill);
    [px, py]
}

fn marks(pen: &mut Pen, to: &At, room: &Room, at: &Position, shown: &[Line], nearest: Option<usize>) {
    let (ratio, size) = (room.ratio, LETTER * room.unit);
    let (letter, best, points) = match room.look {
        Some(look) => ((size / 10.0).floor().max(1.0) * 10.0, look.palette[2], look.palette[6]),
        None => (size, BEST, POINTS),
    };
    to.frame(pen, [at.screen_x as f32, at.screen_y as f32, 320.0, 224.0], 1.5 * ratio, WHITE);
    // The bright row follows the moving target, which can still be on the previous row.
    if let Some([x, y]) = to.target {
        dot(pen, to, [x, y - 24.0], size * 0.4, PLAYER, ratio);
    }
    for (i, line) in shown.iter().enumerate() {
        let fill = if line.best { best } else { points };
        let place = [line.at.x as f32, (line.at.y - 16) as f32];
        let ring = if nearest == Some(i) { 2.0 * ratio } else { 0.0 };
        let width = pen.width_of(&line.mark, letter);
        let mut radius = size * 0.62;
        if room.look.is_some() {
            // Keep the corners of a wider number clear of the rim.
            radius = radius.max((width / 2.0).hypot(letter * 0.35) + ratio);
        }
        let radius = radius + ring;
        let [x, y] = dot(pen, to, place, radius, fill, ratio);
        if ring > 0.0 {
            pen.circle(x, y, radius - ratio / 2.0, ring, WHITE);
        }
        pen.text(&line.mark, x - width / 2.0, y + letter * 0.35, letter, BLACK);
    }
}

pub struct Pages {
    pub watched: Watched<Reader>,
    builder: Builder<Ground>,
    view: MapView,
    show: bool,
    captives_current: bool,
    look: Option<Look>,
    /// Whether the cartridge has the code the map is read by, once the cartridge is available.
    same: Option<bool>,
}

type P<'a> = Page<'a, Act<Ask>>;

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        Pages {
            watched: Watched::new(Reader),
            builder: Builder::new(Ground::default(), Pace::default(), run),
            view: MapView::new(ratio),
            show: kept.is_on(SHOWN, false),
            captives_current: false,
            look: None,
            same: None,
        }
    }

    /// Read the options lettering before the first tab or waiting message is drawn.
    pub fn with_rom(mut self, rom: &[u8]) -> Self {
        self.cartridge(rom);
        self
    }

    // A standalone preview can first supply the cartridge at the first frame.
    fn cartridge(&mut self, rom: &[u8]) {
        if self.same.is_none() {
            let same = map::same_code(rom);
            self.same = Some(same);
            if same {
                self.look = crate::look::read(rom);
            }
        }
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[LOOK] };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.cartridge(c.rom);
        let fresh = self.watched.after_frame(c);
        self.builder.after_frame(c);
        // A rescue or scene change can precede the next reading of the list.
        let position = self.watched.seen().and_then(|s| s.at.as_ref());
        self.captives_current = (fresh || self.captives_current) && position.is_some_and(|at| {
            !at.captives.is_empty()
                && at.captives.len() == c.ram.u8(HOSTAGES_LEFT) as usize
                && c.ram.u8(DEMO) == 0
                && c.ram.u8(0xcb0) & 3 == 3
                && map::stage(c.ram) == Some(at.stage)
                && !self.builder.facts.dark(c)
        });
    }

    fn added_now(&self, key: &str) -> Now {
        // With other code the page has no map and nothing on it.
        if self.same != Some(true) {
            return Now::Absent;
        }
        match key {
            "hostages" => Now::Chosen(if self.show { "On" } else { "Off" }.into()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map")]
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(seen) = self.watched.seen() else { return };
        let themed = room.look.is_some();
        let narrow = themed && room.width < 130.0 * room.unit;
        p.el("div", &["sd", when(narrow, "narrow")], |p| {
            let Some(at) = &seen.at else {
                return p.say("div", &["wait"], "Start a stage.");
            };
            let key = format!("stage {}#", at.stage);
            let Some(picture) = self.builder.picture().filter(|picture| picture.key.starts_with(&key)) else {
                return p.say("div", &["wait"], if themed { "Drawing the stage..." } else { "Drawing the stage…" });
            };
            let show = self.show;
            let nearest = if show && self.captives_current {
                nearest_left(at, picture.land.width(), picture.land.height())
            } else {
                None
            };
            let list = show.then(|| Rc::<[Line]>::from(lines(at)));
            let shown = list.clone();
            p.grip(&["room"], Act::Do(Ask::Map), move |pen| {
                let target = Some([at.x as f32, at.y as f32]);
                let map = Map { follow: Follow::After(HOLD), fold: Folding::Far, ..Map::new(&picture.key, &picture.land, target, Open::Fit) };
                let shown = shown.as_deref().unwrap_or_default();
                self.view.draw(pen, room.now, &map, |pen, to| marks(pen, to, &room, at, shown, nearest));
            });
            // A guardian's room has nobody to free.
            if at.captives.is_empty() && at.lives.is_empty() {
                return;
            }
            p.el("div", &["below"], |p| {
                p.el("div", &["row"], |p| {
                    p.el("div", &[], |p| {
                        p.el("div", &["left"], |p| {
                            if at.captives.is_empty() {
                                p.text(if themed { "All hostages free" } else { "Every hostage is free" });
                            } else {
                                p.say("span", &[], if themed { "Hostages left" } else { "Hostages left:" });
                                p.say("b", &[], &at.captives.len().to_string());
                            }
                        });
                        if let Some(i) = nearest {
                            let prefix = if themed { "No. " } else { "#" };
                            p.say("div", &["bearing"], &format!("{prefix}{} on your left", i + 1));
                        }
                    });
                    p.button(&[when(show, "on")], Act::Do(Ask::Show), |p| {
                        p.text(if show { "Hide locations" } else { "Show locations" });
                    });
                });
                if let Some(list) = list {
                    p.el("div", &["gives"], |p| {
                        for line in list.iter() {
                            p.el("div", &[when(line.best, "best")], |p| {
                                p.say("b", &[], &line.mark);
                                p.say("span", &[], &line.text);
                            });
                        }
                    });
                }
            });
        });
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        if ask == Ask::Show {
            self.show = !self.show;
            kept.turn(SHOWN, self.show);
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.captives_current = false;
        self.builder.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
