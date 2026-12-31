// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of QuackShot: the map of the area with Donald and what he carries, and his figures. In the letters of
//! the status bar and the box round a place's name on the plane's map.

use crate::status::{area, Donald, Reader, Seen};
use crate::wideview::{area_size, in_play, map_entry, shows_area, state, FLIES, HIDDEN_ROWS, PLAYS};
use mdengine::vdp::Vdp;
use mdpages::artmap::{Builder, Facts, Pace};
use mdpages::gamestyle::{self, read_from, Source, StyleFacts};
use mdpages::map::{Map, MapView, Open};
use mdpages::ui::{contrast, when, Gesture, Look, Page};
use mdpages::unpack::nemesis;
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::lookwatch::LookWatch;
use shared::watched::Watched;
use widescreen::Machine;

const STYLE: &str = "
.qs { overflow: auto; height: 100%; font-size: calc(var(--mm) * 5); line-height: 1.45; }
.qs b { color: #ffd561; font-size: 1.15em; font-weight: bold; }
.qs .low, .qs-map .low { color: #ff9770; }
.qs.flight { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
.qs.flight b { font-size: 1.35em; }
.qs-map { display: flex; flex-direction: column; height: 100%; font-size: calc(var(--mm) * 5); }
.qs-map .stats { flex: none; display: flex; flex-wrap: wrap; justify-content: space-between; gap: calc(var(--mm) * 0.5) calc(var(--mm) * 2); line-height: 1.3; padding-bottom: calc(var(--mm) * 1); }
.qs-map .stats span { white-space: nowrap; }
.qs-map .low { font-weight: bold; }
.qs-map .room { flex: 1; min-height: 0; }
";

const LOOK: &str = "
.look .qs { line-height: 1.4; }
.look .qs b { color: var(--gs-gold); font-size: var(--gs-head); }
";

/// Pixels of the area across and down the page at least: a long street would shrink to a thin line.
const NEAR: [f32; 2] = [640.0, 336.0];
/// Donald's dot, in layout units.
const DOT: f32 = 1.6;

/// The foreground alone: the far plane scrolls at a speed of its own.
#[derive(Default)]
struct Land;

impl Facts for Land {
    fn key(&mut self, c: &Console) -> String {
        area(c.ram)
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        let (width, height) = area_size(c.ram, 0);
        Some([width as usize, height as usize])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        in_play(&Machine { rom: c.rom, ram: c.ram, vdp: c.vdp })
    }

    fn prepare(&mut self, c: &Console) -> bool {
        shows_area(&Machine { rom: c.rom, ram: c.ram, vdp: c.vdp })
    }

    /// Without the rows that always lie behind the status bar.
    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        let shown = layer == 0 && y < area_size(c.ram, 0).1 / 8 - HIDDEN_ROWS;
        if shown { map_entry(c.ram, 0, x, y) as u16 } else { 0 }
    }
}

/// Tile n is character n. The game writes the digit 0 for an O, whose tile is laid in once more after the last. "\0": a
/// second quotation mark that the pages do not use.
const CODES: &[u8] = b"\x000123456789ABCDEFGHIJKLMNPQRSTUVWXYZ?!.,\"\x00-:;'O";
const O: usize = CODES.len() - 1;
/// The letters and the box.
const TILES: usize = 0x3c;
/// In the cartridge: the packed tiles from tile 1 on with their number, and the palette line of the flight.
const PACKED_AT: (usize, usize) = (0x1bf80, 170);
const LINE_AT: usize = 0x7d900;

const FACTS: StyleFacts = StyleFacts {
    text: 1,
    back: 15,
    // The green top and the gold middle of the letters. Their dark blue shadow is not drawn.
    edges: &[2, 5],
    shadows: &[14],
    // Corners and sides are mirrored.
    frame: Some([0x35, 0x36, 0x835, 0x37, 0x3b, 0x837, 0x1035, 0x1036, 0x1835]),
    frame_line: Some(0),
    accents: &[("green", 0, 2), ("gold", 0, 5), ("shadow", 0, 14)],
    accept: |look| look.back == [0x22, 0x22, 0x22, 255],
    ..StyleFacts::new(0, TILES - 1, |code| CODES.get(code).filter(|&&c| c != 0).map(|&c| c as char))
};

fn read(vdp: &Vdp) -> Option<Look> {
    let mut vram = vec![0; 0x10000];
    vram[..TILES * 32].copy_from_slice(&vdp.vram[..TILES * 32]);
    vram.copy_within(32..64, O * 32);
    let look = read_from(&FACTS, &Source { vram: &vram, cram: &vdp.cram, reg: &vdp.reg[..] })?;
    ((FACTS.accept)(&look) && contrast(look.text, look.back) >= 4.5).then_some(look)
}

/// The same look from the cartridge.
fn from_rom(rom: &[u8]) -> Option<Look> {
    let mut own = vec![0; 32];
    own.extend(nemesis(rom, PACKED_AT.0, PACKED_AT.1)?.get(..(TILES - 1) * 32)?);
    own.copy_within(32..64, O * 32);
    own.extend(rom.get(LINE_AT..)?.get(..32)?);
    gamestyle::from_rom(&FACTS, &own, 0, TILES * 32)
}

/// The map: dragged and pinched.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Ask;

type P<'a> = Page<'a, Act<Ask>>;

pub struct Pages {
    pub watched: Watched<Reader>,
    /// The cartridge's look. In a version that keeps it elsewhere `watch` reads it from the running game.
    look: Option<Look>,
    watch: LookWatch,
    land: Builder<Land>,
    view: MapView,
}

fn status_page(p: &mut P, v: &Seen) {
    p.el("div", &["qs"], |p| {
        let place = &v.status.place;
        let Some(d) = &v.status.donald else {
            let words = if place.is_empty() { "Choose a destination to see the figures.".into() } else { format!("Flight to {place}") };
            p.say("b", &[], &words);
            if !v.landing.is_empty() {
                p.say("div", &[], v.landing);
            }
            return;
        };
        p.say("b", &[], place);
        p.say("div", &[when(d.power <= 1, "low")], &format!("Power {} / 8", d.power));
        for words in [
            format!("Lives {}", d.lives),
            format!("Temper {} / 5", d.temper),
            format!("Plunger {}", d.plunger),
            format!("Popcorn {} · {} shots", d.popcorn, d.popcorn / 5),
            format!("Gum {}", d.gum),
            format!("Score {}", d.score),
        ] {
            p.say("div", &[], &words);
        }
    });
}

fn flight(p: &mut P, v: &Seen) {
    let place = &v.status.place;
    p.el("div", &["qs", "flight"], |p| {
        if place.is_empty() {
            p.say("div", &[], "The terrain appears during play.");
        } else {
            p.say("div", &[], "Flight to");
            p.say("b", &[], place);
            if !v.landing.is_empty() {
                p.say("div", &[], v.landing);
            }
        }
    });
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        Pages {
            watched: Watched::new(Reader),
            // The letters are there on the plane's map and in play.
            watch: LookWatch::new(kept, read, u32::MAX, &[]),
            look: None,
            land: Builder::new(Land, Pace::default(), run),
            view: MapView::new(ratio),
        }
    }

    /// The game's look from its cartridge, so that already the first words wear it.
    pub fn with_rom(mut self, rom: &[u8]) -> Pages {
        self.look = from_rom(rom);
        self
    }

    fn map<'a>(&'a self, p: &mut P<'a>, d: &'a Donald, room: Room<'a>) {
        p.el("div", &["qs-map"], |p| {
            p.el("div", &["stats"], |p| {
                let low = d.power <= 1;
                p.say("span", &[when(low, "low")], &format!("Power {}/8{}", d.power, when(low, " · Low")));
                p.say("span", &[], &format!("Plunger {}", d.plunger));
                p.say("span", &[], &format!("Popcorn {} shots", d.popcorn / 5));
                p.say("span", &[], &format!("Gum {}", d.gum));
            });
            let made = self.land.picture().filter(|made| made.key.split('#').next() == Some(&d.area));
            let Some(made) = made else { return p.say("div", &[], "Reading terrain…") };
            p.grip(&["room"], Act::Do(Ask), move |pen| {
                let whole = (pen.width / made.land.width() as f32).min(pen.height / made.land.height() as f32);
                let open = Open::At(whole.max((pen.width / NEAR[0]).min(pen.height / NEAR[1])));
                let map = Map::new(&made.key, &made.land, Some([d.x as f32, d.y as f32]), open);
                self.view.draw(pen, room.now, &map, |pen, at| {
                    let Some([x, y]) = at.target.map(|t| at.to(t)) else { return };
                    let radius = DOT * room.unit;
                    for (radius, colour) in [(radius + room.ratio, [0x17, 0x12, 0x1a, 255]), (radius - room.ratio, [0xff, 0xdc, 0x56, 255])] {
                        pen.circle(x, y, radius, radius, colour);
                    }
                });
            });
        });
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[LOOK] };
    const FIRST: &'static str = "map";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        if self.look.is_none() && [FLIES, PLAYS].contains(&state(c.ram)) {
            self.watch.after_frame(c);
        }
        self.land.after_frame(c);
        self.watched.after_frame(c);
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref().or(self.watch.look())
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("status", "Status"), Entry::new("map", "Map")]
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(v) = self.watched.seen() else { return };
        match &v.status.donald {
            _ if id != "map" => status_page(p, v),
            Some(donald) => self.map(p, donald, room),
            None => flight(p, v),
        }
    }

    fn ask(&mut self, _ask: Ask, _kept: &mut Kept) -> Option<&'static str> {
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

#[cfg(test)]
mod tests {
    #[test]
    fn a_cartridge_without_the_font_gives_no_look() {
        assert!(super::from_rom(&[]).is_none());
        assert!(super::from_rom(&vec![0; 0x100000]).is_none());
    }
}
