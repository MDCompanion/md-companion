// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: the whole table in the cartridge's own art, with the rings and emeralds still on it, and Sonic.

use crate::look;
use crate::status::{has_cork, Reader, Status};
use crate::table::{is_known, Table, HEIGHT, MODE, SHOWDOWN, SKY_BEHIND, TABLE};
use mdpages::artmap::{Builder, Facts, Pace};
use mdpages::map::{At, Follow, Map, MapView, Open, Point};
use mdpages::ui::{when, Colour, Gesture, Look, Own, Page, Pen};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wanted};
use shared::watched::Watched;
use shared::Bytes;

/// The colours the game means to show; a fade works from them towards the chip's.
const COLOURS: i32 = 0x41c4;
/// Colours that blink and glow are a step behind.
const BLINKING: usize = 8;
/// What the words beside the map need, in layout units.
const WORDS: f32 = 38.0;
/// Seconds until the map goes back to Sonic.
const HOLD: f64 = 3.0;

const STYLE: &str = "
.sb { display: flex; height: 100%; box-sizing: border-box; gap: calc(var(--mm) * 2); font-size: calc(var(--mm) * 5); line-height: 1.2; color: #dfe8ff; }
.sb.tall { flex-direction: column; gap: calc(var(--mm) * 1); }
.sb .table { flex: none; }
.sb.tall .table { flex: 1; min-height: 0; }
.sb .room { width: 100%; height: 100%; }
.sb .side { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: center; gap: calc(var(--mm) * 3); }
.sb.tall .side { flex: none; flex-direction: row; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 0 .8em; }
.sb h3 { margin: 0; font-weight: 700; font-size: calc(var(--mm) * 6.6); color: #ffffff; }
.sb .line { display: flex; align-items: center; gap: .5em; }
.sb .words { display: flex; flex-direction: column; min-width: 0; }
.sb.tall .words { flex-direction: row; align-items: center; gap: .4em; }
.sb b { color: #ffffff; font-size: 1.25em; }
.sb .icon { flex: none; width: calc(var(--mm) * 6.4); height: calc(var(--mm) * 6.4); }
.sb .side.offer { gap: calc(var(--mm) * 1.5); overflow: auto; justify-content: flex-start; }
.sb .hint { flex: none; min-height: calc(var(--mm) * 11); padding: 0 .4em; border: 2px solid #6aa0e0; border-radius: 4px; background: #12305c; color: #ffffff; }
.sb .clue { color: #9bffbe; }
.sb .wait { margin: auto; }
";

/// The game's letters are sixteen dots high and wide and show at twice that size, so the words take more room.
const LOOK: &str = "
.look .sb { line-height: 1.1; color: var(--gs-text); }
.look .sb .line { gap: .25em; }
.look .sb.tall .side { gap: 0 .4em; }
.look .sb.tall .words { gap: .2em; }
.look .sb h3, .look .sb b { color: var(--gs-text); font-size: var(--gs-body); }
.look .sb .clue { color: var(--gs-text); }
.look .sb .hint { background: var(--gs-back); border-color: var(--gs-text); color: var(--gs-text); }
";

/// The table in play, read from the cartridge.
struct Tables;

fn opened(c: &Console) -> Option<Table> {
    Table::open(c.rom, c.ram.u16(TABLE)).filter(|_| is_known(c.rom))
}

fn key(table: i32) -> String {
    format!("table-{table}")
}

impl Facts for Tables {
    fn key(&mut self, c: &Console) -> String {
        key(c.ram.u16(TABLE))
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        opened(c).map(|table| [table.width, HEIGHT].map(|n| n as usize))
    }

    /// The table is up and no longer fading.
    fn in_play(&mut self, c: &Console) -> bool {
        let is_meant = |(n, &colour): (usize, &u16)| colour as i32 == c.ram.u16(COLOURS + n as i32 * 2) & 0xeee;
        matches!(c.ram.u16(MODE), 1 | 2) && opened(c).is_some() && c.vdp.cram.iter().enumerate().filter(|&at| !is_meant(at)).count() <= BLINKING
    }

    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        opened(c).map_or(0, |table| table.entry(c.rom, layer, x, y) as u16)
    }

    /// Showdown's sky moves on its own: here its foot stands at the table's foot.
    fn behind(&self, c: &Console) -> [i32; 2] {
        [0, if c.ram.u16(TABLE) == SHOWDOWN { -SKY_BEHIND / 8 } else { 0 }]
    }

    /// They always change.
    fn colours(&self, _c: &Console) -> u32 {
        0
    }
}

pub struct Pages {
    pub watched: Watched<Reader>,
    art: Builder<Tables>,
    view: MapView,
    frame: u64,
    cork: Option<i32>,
    show_hint: bool,
    /// Whether the cartridge's tables, and its pickup of the gem over the cork, are where they are read from; None until it was seen.
    known: Option<(bool, bool)>,
    /// The letters of the display line, once the player's console has shown it.
    look: Option<Look>,
}

#[derive(Clone, Copy, PartialEq)]
pub enum Ask {
    Map,
    Hint(i32),
}

type P<'a> = Page<'a, Act<Ask>>;

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(ratio: f32, run: u32) -> Pages {
        Pages {
            watched: Watched::new(Reader),
            art: Builder::new(Tables, Pace::default(), run),
            view: MapView::new(ratio),
            frame: 0,
            cork: None,
            show_hint: false,
            known: None,
            look: None,
        }
    }
}

const WHITE: Colour = [255; 4];
const GREEN: Colour = [0x27, 0xe0, 0x6f, 255];
const GREEN_EDGE: Colour = [0x04, 0x12, 0x0a, 255];
/// Of an emerald that was found.
const PALE: Colour = [0xa9, 0xc4, 0xb2, 255];

/// An emerald: whole while it is still on the table, an outline once it is found. `r` is half its height.
fn gem(pen: &mut Pen, [x, y]: Point, r: f32, taken: bool) {
    let corners = [[-0.45, -1.0], [0.45, -1.0], [0.85, -0.35], [0.0, 1.0], [-0.85, -0.35]].map(|[dx, dy]| [x + dx * r, y + dy * r]);
    let outline = |pen: &mut Pen, thick: f32, colour: Colour| {
        for (n, &from) in corners.iter().enumerate() {
            pen.line(from, corners[(n + 1) % corners.len()], thick, colour);
        }
    };
    outline(pen, r * 0.62, GREEN_EDGE);
    if !taken {
        pen.polygon(&corners, GREEN);
    }
    outline(pen, r * 0.24, if taken { PALE } else { WHITE });
}

fn ring(pen: &mut Pen, [x, y]: Point, r: f32) {
    pen.circle(x, y, r * 1.75, r * 1.5, [0x1c, 0x12, 0x00, 255]);
    pen.circle(x, y, r * 1.4, r * 0.8, [0xff, 0xd2, 0x3c, 255]);
}

fn sonic(pen: &mut Pen, [x, y]: Point, r: f32) {
    pen.circle(x, y, r, 0.0, [0x1e, 0x4d, 0xff, 255]);
    pen.circle(x, y, r * 1.375, r * 0.75, [0x10, 0x10, 0x10, 255]);
    pen.circle(x, y, r * 1.2, r * 0.4, WHITE);
}

/// Rings small, the emeralds over them, Sonic on top.
fn marks(pen: &mut Pen, at: &At, game: &Status, unit: f32) {
    for place in game.rings.iter().flat_map(|rings| rings.chunks_exact(2)) {
        ring(pen, at.to([place[0] as f32, place[1] as f32]), 0.5 * unit);
    }
    for e in &game.emeralds {
        gem(pen, at.to([e.x as f32, e.y as f32]), if e.taken { 1.7 } else { 2.4 } * unit, e.taken);
    }
    if let Some(target) = at.target {
        sonic(pen, at.to(target), 1.5 * unit);
    }
}

fn words(p: &mut P, game: &Status, unit: f32) {
    let mut line = |label: &str, value: Option<String>, mark: fn(&mut Pen, Point, f32)| {
        p.el("div", &["line"], |p| {
            p.drawing(&["icon"], move |pen| mark(pen, [pen.width / 2.0, pen.height / 2.0], unit));
            p.el("div", &["words"], |p| {
                p.say("span", &[], label);
                if let Some(value) = &value {
                    p.say("b", &[], value);
                }
            });
        });
    };
    let all = game.emeralds.len() as i32;
    if all > 0 {
        let found = if game.taken == all { "All emeralds found" } else { "Emeralds found" };
        line(found, Some(format!("{} of {all}", game.taken)), |pen, at, unit| gem(pen, at, 2.4 * unit, true));
    }
    if let Some(rings) = &game.rings {
        line("Rings left", Some((rings.len() / 2).to_string()), |pen, at, unit| ring(pen, at, 1.5 * unit));
    }
    if game.sonic.is_some() {
        line("Sonic", None, |pen, at, unit| sonic(pen, at, 1.7 * unit));
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 5.2], look: &[LOOK] };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.art.after_frame(c);
        self.known.get_or_insert_with(|| (is_known(c.rom), is_known(c.rom) && has_cork(c.rom)));
        // Only a table has the display line. Twice a second is often enough.
        if self.look.is_none() && c.frame % 30 == 0 && c.ram.u16(MODE) == 2 && self.known.unwrap_or_default().0 {
            let window = usize::from(c.vdp.reg[3] & 0x3e) << 10;
            self.look = look::read(c.rom, c.ram, &c.vdp.vram[..], window);
        }
        let rewound = c.frame < self.frame;
        self.frame = c.frame;
        let read = self.watched.after_frame(c);
        // Offer a hint only on a fresh reading, but withdraw it as soon as the cork breaks or the turn ends.
        let mut cork = None;
        if !rewound && (read || self.cork.is_some()) {
            cork = self.watched.seen().and_then(|v| v.game.as_ref()).and_then(|game| game.cork_hint(c.rom, c.ram));
        }
        if cork != self.cork {
            self.cork = if read { cork } else { None };
            self.show_hint = false;
        }
        if read {
            return;
        }
        let Some(game) = self.watched.seen_mut().and_then(|views| views.game.as_mut()) else { return };
        if rewound || !game.markers_current(c.ram) {
            game.emeralds.clear();
            game.rings = None;
            game.sonic = None;
        }
    }

    fn added_now(&self, key: &str) -> Now {
        let (tables, cork) = self.known.unwrap_or_default();
        match key {
            _ if !tables => Now::Absent,
            "cork-hint" if !cork => Now::Absent,
            "cork-hint" => Now::Chosen(if self.show_hint { "On" } else { "Off" }.into()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map")]
    }

    fn wanted(&self) -> Option<Wanted> {
        self.watched.seen()?.game.as_ref().map(|_| Wanted { page: "map", scene: "" })
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut P<'a>) {
        let game = self.watched.seen().and_then(|views| views.game.as_ref());
        let picture = self.art.picture().filter(|p| game.is_some_and(|g| p.key.split('#').next().map(str::trim) == Some(&key(g.table))));
        let (Some(game), Some(picture)) = (game, picture) else {
            let why = if game.is_some() { "Waiting for the table." } else { "Start a game to see the whole table." };
            return p.el("div", &["sb"], |p| p.say("div", &["wait"], why));
        };
        let is_tall = room.width < room.height;
        let land = &picture.land;
        // Beside the words the map takes the width the whole table needs, and no more than leaves them room.
        let words_wide = if room.look.is_some() { WORDS + 6.0 } else { WORDS };
        let width = (room.width - words_wide * room.unit).min(room.height * land.width() as f32 / land.height() as f32).max(1.0).round();
        let own = if is_tall { Own::default() } else { Own { width: Some(width), height: Some(room.height), ..Own::default() } };
        p.el("div", &["sb", when(is_tall, "tall")], |p| {
            p.sized("div", &["table"], own, |p| {
                p.grip(&["room"], Act::Do(Ask::Map), move |pen| {
                    let sonic = game.sonic.map(|at| [at.x as f32, at.y as f32]);
                    let map = Map { follow: Follow::After(HOLD), ..Map::new(&picture.key, land, sonic, Open::Fit) };
                    self.view.draw(pen, room.now, &map, |pen, at| marks(pen, at, game, room.unit));
                });
            });
            p.el("div", &["side", when(self.cork.is_some(), "offer")], |p| {
                p.say("h3", &[], game.name);
                if let Some(turn) = self.cork {
                    p.button(&["hint"], Act::Do(Ask::Hint(turn)), |p| p.text(if self.show_hint { "Hide hint" } else { "Show hint" }));
                    if self.show_hint {
                        p.say("div", &["clue"], "Break the cork below the centre emerald.");
                    }
                }
                words(p, game, room.unit);
            });
        });
    }

    fn ask(&mut self, ask: Ask, _kept: &mut Kept) -> Option<&'static str> {
        if let Ask::Hint(turn) = ask {
            if self.cork == Some(turn) {
                self.show_hint = !self.show_hint;
            }
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.cork = None;
        self.show_hint = false;
        self.watched = Watched::new(Reader);
        self.art.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
