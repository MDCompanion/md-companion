// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: Taz's figures, and a map of the land the console has shown round him.

use crate::status::{Reader, Status, MOST_HEALTH};
use crate::trail::{HEIGHT, WIDTH};
use crate::wideview::level;
use mdpages::gamestyle::{self, StyleFacts, StyleWatch};
use mdpages::map::UNSEEN;
use mdpages::ui::{contrast, when, Colour, Look, Own, Page, Pen};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::watched::Watched;
use shared::{Bytes, View};
use widescreen::Machine;

const STYLE: &str = "
.taz { display: flex; flex-direction: column; gap: .55em; overflow: auto; height: 100%; color: #ffecc4; font-size: calc(var(--mm) * 5); line-height: 1.3; }
.taz strong { color: #ffbf5c; font-size: 1.25em; font-weight: bold; }
.taz b { font-weight: bold; }
.taz .line { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: .25em; }
.taz .track { background: #433135; height: calc(var(--mm) * 2); flex: none; }
.taz .track .full { height: 100%; background: #f6aa43; }
.taz .track.low .full { background: #ff7765; }
.taz-map { height: 100%; }
";

/// The game draws no boxes round its words.
const LOOK: &str = "
.themed .pp-nav .pp-name, .themed .pp-nav .pp-chev, .themed .pp-list button, .themed .pp-list button.on { font-size: var(--gs-body); border: 2px solid var(--gs-grey); frame: none; }
.look .taz { color: var(--gs-text); line-height: 1.35; }
.look .taz strong { font-size: var(--gs-head); color: var(--gs-orange); }
.look .taz .line span { color: var(--gs-tan); }
.look .taz .line b { font-size: var(--gs-large); }
.look .taz .track { background: var(--gs-grey); }
.look .taz .track .full { background: var(--gs-orange); }
.look .taz .track.low .full { background: #ff7765; }
";

/// The capitals of the title's menu, which stay in video memory: tile $760 + c is the character c. Two signs are solid shapes.
const FACTS: StyleFacts = StyleFacts {
    text: 12,
    back: 15,
    // Their grey right edge.
    shadows: &[13, 0],
    // No window: nine spaces.
    frame: Some([0x780; 9]),
    frame_line: Some(1),
    // Taz's fur, and that edge.
    accents: &[("orange", 1, 2), ("tan", 1, 1), ("grey", 1, 13)],
    still_lines: &[1],
    accept: |look| look.back[..3] == [0; 3] && contrast(look.text, look.back) >= 15.0,
    ..StyleFacts::new(0x760, b'Z' as usize, |code| Some(code as u8 as char).filter(|&c| c > ' ' && c != '&' && c != '@'))
};

/// The menu at $3D1B2 asks the loader at $56CBE for 512 rows starting at the space tile.
/// Other screens use the same block with different inks.
fn from_rom(rom: &[u8]) -> Option<Look> {
    const SPACE: usize = 0x20 * 32;
    const LINE: usize = SPACE + 512 * 4;
    if rom.len() != 0x80000 || rom.u32(0x694) != 0x7fc2c || rom.u32(0x664) != 0x6d0d2 || rom.u32(0x7fc2c) != 0x0004_0200 {
        return None;
    }
    let mut own = vec![0; LINE + 32];
    unpack(&rom[0x7fc30..], &mut own[SPACE..LINE])?;
    own[LINE..].copy_from_slice(&rom[0x6d0d6..0x6d0f6]);
    gamestyle::from_rom(&FACTS, &own, 0, LINE)
}

/// Each prefix names a run (length less one, colour). Six set bits introduce a literal run.
fn unpack(data: &[u8], tiles: &mut [u8]) -> Option<()> {
    let mut input = data.iter();
    let mut codes = Vec::with_capacity(0xfc);
    loop {
        let width = *input.next()?;
        if width == 0xff {
            break;
        }
        if !(1..=8).contains(&width) {
            return None;
        }
        let end = codes.len() + (1 << (8 - width));
        if end > 0xfc {
            return None;
        }
        let run = *input.next()?;
        let ink = match run & 15 {
            14 => 13,
            15 => FACTS.text,
            other => other,
        };
        codes.resize(end, (usize::from(width), (run & 0xf0) | ink));
    }
    let stream = input.as_slice();
    let peek = |bit: usize| {
        let word = u16::from_be_bytes(*stream.get(bit / 8..)?.first_chunk()?);
        Some((word >> (8 - bit % 8)) as u8)
    };
    let mut bit = 0;
    let mut pixel = 0;
    while pixel < tiles.len() * 2 {
        let prefix = peek(bit)?;
        let (width, run) = if prefix >= 0xfc { (14, peek(bit + 6)?) } else { *codes.get(usize::from(prefix))? };
        bit += width;
        let end = (pixel + usize::from(run >> 4) + 1).min(tiles.len() * 2);
        for p in pixel..end {
            if p % 2 == 0 {
                tiles[p / 2] = run << 4;
            } else {
                tiles[p / 2] |= run & 15;
            }
        }
        pixel = end;
    }
    Some(())
}

/// Empty, partly filled and full cells.
const LAND: [Colour; 3] = [[0x2c, 0x3c, 0x4b, 255], [0x8d, 0x83, 0x78, 255], [0xf6, 0xc8, 0x86, 255]];
const VIEW: Colour = [0x6e, 0xff, 0xe0, 255];

type P<'a> = Page<'a, Act<()>>;

pub struct Pages {
    pub watched: Watched<Reader>,
    look: StyleWatch,
    last_frame: u64,
}

impl Default for Pages {
    fn default() -> Self {
        Pages { watched: Watched::new(Reader::default()), look: StyleWatch::default(), last_frame: 0 }
    }
}

impl Pages {
    pub(crate) fn with_letters(mut self, rom: &[u8]) -> Self {
        if let Some(look) = from_rom(rom) {
            self.look.start_with(look);
        }
        self
    }
}

fn status_page(p: &mut P, status: Option<&Status>) {
    p.el("div", &["taz"], |p| {
        let Some(s) = status else { return p.text("Waiting for a level") };
        let line = |p: &mut P, label: &str, value: &str| {
            p.el("div", &["line"], |p| {
                p.say("span", &[], label);
                p.say("b", &[], value);
            });
        };
        let bar = |p: &mut P, percent: f32, low: bool| {
            p.el("div", &["track", when(low, "low")], |p| p.sized("div", &["full"], Own::percent(percent), |_| {}));
        };
        p.say("strong", &[], &format!("Level {}", s.level));
        line(p, "Health", &format!("{} / {MOST_HEALTH}", s.health));
        bar(p, 100.0 * s.health as f32 / MOST_HEALTH as f32, s.health <= 4);
        line(p, "Lives", &s.lives.to_string());
        line(p, "Safety timer", &if s.timer == 0 { "Off".into() } else { s.timer.to_string() });
        line(p, "Camera", &format!("{}%", s.position));
        bar(p, s.position as f32, false);
    });
}

fn map(pen: &mut Pen, terrain: &[u8], ratio: f32) {
    let unit = (pen.width / WIDTH as f32).min(pen.height / HEIGHT as f32).floor().max(1.0);
    let (left, top) = (((pen.width - WIDTH as f32 * unit) / 2.0).floor(), ((pen.height - HEIGHT as f32 * unit) / 2.0).floor());
    pen.fill(left, top, WIDTH as f32 * unit, HEIGHT as f32 * unit, UNSEEN);
    for (y, row) in terrain.chunks(WIDTH as usize).enumerate() {
        let mut x = 0;
        for run in row.chunk_by(|a, b| a == b) {
            if run[0] != 0 {
                pen.fill(left + x as f32 * unit, top + y as f32 * unit, run.len() as f32 * unit, unit, LAND[run[0] as usize - 1]);
            }
            x += run.len();
        }
    }
    // What the console shows: 40 by 28 cells.
    pen.edge(left + 30.0 * unit, top + 14.0 * unit, 40.0 * unit, 28.0 * unit, 2.0 * ratio, VIEW);
}

impl Game for Pages {
    type Ask = ();

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[LOOK] };
    const STRIP: &'static str = "status";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.look.after_frame(&FACTS, c);
        self.watched.view.trail.after_frame(&Machine { rom: c.rom, ram: c.ram, vdp: c.vdp }, c.frame);
        let rewound = c.frame <= self.last_frame;
        self.last_frame = c.frame;
        if self.watched.after_frame(c) {
            return;
        }
        // Between regular reads a rewind or a level change can leave the previous figures on the strip.
        // Losing the trail alone need not invalidate health, lives or the camera.
        let Some(Some(last)) = self.watched.seen() else { return };
        let lost_trail = last.terrain.is_some() && self.watched.view.trail.cells().is_none();
        if rewound || Some(last.level) != level(c.ram) || lost_trail {
            let current = self.watched.view.read(c.rom, c.ram, c.frame);
            if let Some(seen) = self.watched.seen_mut() {
                *seen = current;
            }
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.look()
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("status", "Status"), Entry::new("map", "Map")]
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let status = self.watched.seen().and_then(Option::as_ref);
        if id != "map" {
            return status_page(p, status);
        }
        let Some(terrain) = status.and_then(|s| s.terrain.as_ref()) else {
            return p.say("div", &["taz"], "Waiting for terrain");
        };
        p.drawing(&["taz-map"], move |pen| map(pen, terrain, room.ratio));
    }

    fn ask(&mut self, _ask: (), _kept: &mut Kept) -> Option<&'static str> {
        None
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.watched.view.trail = Default::default();
        if let Some(seen) = self.watched.seen_mut() {
            *seen = None;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn menu_inks_apply_to_prefixes_but_not_literal_runs() {
        // 00 draws two edge pixels, 010 draws one face pixel, 111111 introduces a raw colour.
        let packed = [2, 0x1e, 3, 0x0f, 0xff, 0b00010111, 0b11100001, 0b11000000];
        let mut tiles = [0; 2];
        assert_eq!(unpack(&packed, &mut tiles), Some(()));
        assert_eq!(tiles, [0xdd, 0xce]);
        assert_eq!(unpack(&packed[..7], &mut tiles), None);
        assert!(from_rom(&[]).is_none());
    }
}
