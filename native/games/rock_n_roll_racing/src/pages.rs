// SPDX-License-Identifier: GPL-3.0-only
//! Three pages that can come by themselves: the shop's table of now and after, the race on the whole track, and the season,
//! in the white capitals of the game's garage and shops, first from the cartridge and then from the console.

use crate::figures::car_table;
use crate::memory::{known_layout, PLANETS};
use crate::race::{in_race, outlook, track_key, Race, Racer, Reader, Season, Seen};
use crate::shop::{dollars, ordinal};
use crate::track::{ground_at, TILES_ACROSS, TILES_DOWN};
use mdpages::artmap::{Builder, Facts, Pace};
use mdpages::compare::{draw, Scales};
use mdpages::gamestyle::{self, StyleFacts, StyleWatch};
use mdpages::nav::Wanted;
use mdpages::ui::{contrast, Colour, Look, Page, Pen};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style};
use shared::watched::Watched;

const STYLE: &str = "
.racer { width: 100%; height: 100%; }
.note { display: flex; align-items: center; justify-content: center; height: 100%; text-align: center; font-size: calc(var(--mm) * 5.2); line-height: 1.4; }
";

/// Character c is tile $774 + c in the last palette line.
const FONT: usize = 0x774;
const SPACE: u16 = FONT as u16 + 0x20;

/// The pages stand on that line's black, with its red and gold.
const LOOK: StyleFacts = StyleFacts {
    text: 5,
    back: 10,
    shadows: &[0],
    frame: Some([SPACE; 9]),
    frame_line: Some(3),
    still_lines: &[3],
    accents: &[("wine", 3, 4), ("red", 3, 1), ("gold", 3, 13), ("green", 3, 15)],
    capitals: true,
    // In a race other tiles and colours stand there.
    accept: |look| look.back[..3] == [0; 3] && contrast(look.text, look.back) >= 15.0,
    ..StyleFacts::new(FONT, 0x5a, letter)
};

/// The garage loader at $F88 reads a little-endian length followed by groups of eight
/// tokens. Both the alphabet and palette fit within the first turn of its zeroed 4 KiB
/// history, so the output itself can serve as the history.
fn unpack(block: &[u8], out: &mut [u8]) -> Option<()> {
    let mut bytes = block.iter().copied();
    if usize::from(u16::from_le_bytes([bytes.next()?, bytes.next()?])) != out.len() {
        return None;
    }
    let mut written = 0;
    while written < out.len() {
        let flags = bytes.next()?;
        for bit in 0..8 {
            let low = bytes.next()?;
            if flags & (1 << bit) != 0 {
                out[written] = low;
                written += 1;
            } else {
                let high = bytes.next()?;
                let start = usize::from(u16::from_le_bytes([low, high]) & 0xfff);
                for offset in 0..usize::from(high >> 4) + 3 {
                    let src = (start + offset) & 0xfff;
                    let value = if src < written { out[src] } else { 0 };
                    *out.get_mut(written)? = value;
                    written += 1;
                }
            }
            if written == out.len() {
                return Some(());
            }
        }
    }
    None
}

fn garage_look(rom: &[u8]) -> Option<Look> {
    // Assets 0 and 2 in the directory at $6B000, excluding alignment padding.
    // The first tile is space, while the shared reader indexes by character code.
    const LINE: usize = (0x20 + 64) * 32;
    let mut data = vec![0; LINE + 32];
    unpack(rom.get(0x6b37c..0x6b687)?, &mut data[0x20 * 32..LINE])?;
    unpack(rom.get(0x6bb2a..0x6bb50)?, &mut data[LINE..])?;
    gamestyle::from_rom(&LOOK, &data, 0, LINE)
}

fn letter(code: usize) -> Option<char> {
    match code {
        0x27 => Some('\u{2019}'),
        0x25 => None,
        0x21..=0x5a => Some(code as u8 as char),
        _ => None,
    }
}

const fn rgb(c: u32) -> Colour {
    [(c >> 16) as u8, (c >> 8) as u8, c as u8, 255]
}
/// A colour written as `#rrggbb`.
fn paint(words: &str) -> Colour {
    rgb(u32::from_str_radix(words.trim_start_matches('#'), 16).unwrap_or(0xe4e4ea))
}

const WHITE: Colour = rgb(0xeeeeee);
const GOLD: Colour = rgb(0xeeaa00);
const GREEN: Colour = rgb(0x35d04a);
const RED: Colour = rgb(0xff4b3e);
const WINE: Colour = rgb(0x660000);
const HOLLOW: Colour = rgb(0x4a4a55);
const DARK: Colour = rgb(0x0a0a0a);
const BRIGHT: Colour = rgb(0xffffff);
/// Behind the pages before the game has shown its look.
const PLAIN: Colour = rgb(0x141821);

enum Mark {
    Text(f32, f32, f32, Colour, String),
    Rect([f32; 4], Colour),
    Disc([f32; 3], Colour),
}

type Measure<'m> = &'m mut dyn FnMut(&str, f32) -> f32;

/// A page as marks in screen pixels, and how wide its words reach.
struct Sheet<'m> {
    marks: Vec<Mark>,
    widest: f32,
    measure: Measure<'m>,
}

impl Sheet<'_> {
    fn measure(&mut self, words: &str, px: f32) -> f32 {
        (self.measure)(words, px)
    }
    /// Words whose capitals stand between `y` and `y` + 0.7 em; returns where they end.
    fn text(&mut self, words: &str, x: f32, y: f32, px: f32, colour: Colour) -> f32 {
        self.marks.push(Mark::Text(x.round(), y.round(), px, colour, words.into()));
        let end = x + self.measure(words, px);
        self.widest = self.widest.max(end);
        end
    }
    fn right(&mut self, words: &str, x: f32, y: f32, px: f32, colour: Colour) {
        let wide = self.measure(words, px);
        self.text(words, x - wide, y, px, colour);
    }
    fn rect(&mut self, x: f32, y: f32, w: f32, h: f32, colour: Colour) {
        self.marks.push(Mark::Rect([x.round(), y.round(), w.round().max(1.0), h.round().max(1.0)], colour));
    }
    fn disc(&mut self, x: f32, y: f32, r: f32, colour: Colour) {
        self.marks.push(Mark::Disc([x.round(), y.round(), r], colour));
    }
    /// A disc with a word in its middle, dark on light paint and light on dark.
    #[allow(clippy::too_many_arguments)]
    fn badge(&mut self, words: &str, x: f32, y: f32, r: f32, px: f32, colour: Colour, ring: Colour) {
        self.disc(x, y, r, ring);
        self.disc(x, y, r * 0.86, colour);
        let [red, green, blue, _] = colour.map(f32::from);
        let ink = if red * 0.3 + green * 0.6 + blue * 0.1 > 120.0 { DARK } else { BRIGHT };
        let wide = self.measure(words, px);
        self.text(words, x - wide / 2.0, y - px * 0.35, px, ink);
    }
}

fn armour_colour(racer: &Racer) -> Colour {
    if racer.armour * 3 <= racer.full {
        RED
    } else if racer.armour * 3 <= racer.full * 2 {
        GOLD
    } else {
        GREEN
    }
}

/// What lies on the track, in a mark of its own.
fn thing(sheet: &mut Sheet, kind: &str, x: f32, y: f32, r: f32) {
    match kind {
        "cash" => {
            sheet.disc(x, y, r, DARK);
            sheet.disc(x, y, r * 0.8, GREEN);
            sheet.rect(x - r * 0.15, y - r * 0.5, r * 0.3, r, DARK);
        }
        "fix" => {
            let red = rgb(0xe00000);
            sheet.rect(x - r, y - r, r * 2.0, r * 2.0, DARK);
            sheet.rect(x - r * 0.8, y - r * 0.8, r * 1.6, r * 1.6, BRIGHT);
            sheet.rect(x - r * 0.2, y - r * 0.6, r * 0.4, r * 1.2, red);
            sheet.rect(x - r * 0.6, y - r * 0.2, r * 1.2, r * 0.4, red);
        }
        "mine" => {
            sheet.disc(x, y, r, BRIGHT);
            sheet.disc(x, y, r * 0.8, rgb(0xe00000));
            sheet.disc(x, y, r * 0.35, DARK);
        }
        _ => {
            sheet.disc(x, y, r, rgb(0xc8b4ff));
            sheet.disc(x, y, r * 0.75, rgb(0x1a1030));
        }
    }
}

const LEGEND: [(&str, &str); 4] = [("cash", "$1,000"), ("fix", "Repair"), ("mine", "Mine"), ("oil", "Oil")];

/// The race page at one Size: its marks, where the track's picture goes and whether all of it fits.
struct Drawn {
    marks: Vec<Mark>,
    /// Left, width and height of the track's part on the page, and screen pixels to a pixel of it.
    map: [f32; 4],
    fits: bool,
}

fn race_at(race: &Race, width: f32, height: f32, size: f32, measure: Measure) -> Drawn {
    let mut sheet = Sheet { marks: Vec::new(), widest: 0.0, measure };
    let (body, head) = (size * 10.0, size * 10.0 + 10.0);
    let pad = body * 0.35;
    let mut line = body * 1.35;
    let beside = width >= body * 26.0;
    let arms_rows = race.arms.iter().map(Vec::len).max().unwrap_or(0) as f32;
    let two = race.arms.len() > 1;
    let legend: Vec<_> = LEGEND.iter().filter(|(kind, _)| race.things.iter().any(|t| t.kind == *kind)).collect();
    let arms_high = if two { (arms_rows + 1.0) * 2.0 * line * 0.8 } else { arms_rows * line };
    let words = head * 1.3 + if beside { (4.0 * line).max(arms_high) } else { 4.0 * line + arms_high + pad };
    // The map: as wide as the page, no taller than what the words leave.
    let road = race.road;
    let key = if legend.is_empty() { 0.0 } else { body * 1.2 };
    let room = height - words - key - pad * 2.0;
    let scale = (width / road.w as f32).min(room / road.h as f32).max(0.0);
    let (w, h) = ((road.w as f32 * scale).floor(), (road.h as f32 * scale).floor());
    let x0 = ((width - w) / 2.0).floor();
    let at = |x: i32, y: i32| (x0 + (x - road.x) as f32 * scale, (y - road.y) as f32 * scale);
    let r = body * 0.62;
    for lying in &race.things {
        let (x, y) = at(lying.x, lying.y);
        thing(&mut sheet, lying.kind, x, y, body * 0.3);
    }
    // Room to spare opens the lines under the map.
    let spare = (height - h.max(0.0) - key - words - pad * 4.0).max(0.0);
    line += (body * 0.6).min(spare / if beside { 4.0 } else { 4.0 + arms_rows });
    // The leader's mark over the ones behind, the player's own over all.
    let mut order: Vec<&Racer> = race.racers.iter().filter(|q| !q.finished).collect();
    order.sort_by_key(|q| (q.human, -q.place));
    let number = |racer: &Racer| if race.waiting { String::new() } else { racer.place.to_string() };
    for racer in order {
        let (x, y) = at(racer.x, racer.y);
        if racer.human {
            sheet.disc(x, y, r * 1.45, DARK);
        }
        let (radius, ring) = if racer.human { (r * 1.3, BRIGHT) } else { (r, DARK) };
        sheet.badge(&number(racer), x, y, radius, body, paint(racer.paint), ring);
    }
    let mut y = h.max(0.0) + pad;
    if !legend.is_empty() {
        let mut x = pad;
        for (kind, name) in &legend {
            thing(&mut sheet, kind, x + body * 0.35, y + body * 0.35, body * 0.32);
            x = sheet.text(name, x + body * 0.95, y, body, WHITE) + body * 0.9;
        }
        y += key;
    }
    // The heading: lap and place.
    let mine = &race.racers[0];
    sheet.rect(0.0, y, width, head * 1.15, WINE);
    let lap = |racer: &Racer| race.laps.min(race.laps - racer.laps_left + 1);
    let top = y + head * 0.22;
    if two {
        sheet.text(&format!("{} laps", race.laps), pad, top, head, WHITE);
    } else {
        let words = if mine.finished { "Finished".into() } else { format!("Lap {} of {}", lap(mine), race.laps) };
        let end = sheet.text(&words, pad, top, head, WHITE);
        let place = if race.waiting { "Get ready".into() } else { format!("You are {}", ordinal(mine.place)) };
        // A narrow page keeps the place alone.
        let shown = if end + head + sheet.measure(&place, head) <= width - pad {
            place
        } else if race.waiting {
            String::new()
        } else {
            ordinal(mine.place)
        };
        sheet.right(&shown, width - pad, top, head, GOLD);
    }
    y += head * 1.3 + (line - body * 1.35) * 0.7;
    // The four cars by place.
    let split = if beside { (width * if two { 0.62 } else { 0.6 }).round() } else { width };
    let bar = (split * 0.3).min(body * 6.0);
    let mut row_y = y;
    let mut by_place: Vec<&Racer> = race.racers.iter().collect();
    by_place.sort_by_key(|q| q.place);
    for racer in by_place {
        let middle = row_y + body * 0.35;
        let ring = if racer.human { BRIGHT } else { HOLLOW };
        sheet.badge(&number(racer), pad + r, middle, r, body, paint(racer.paint), ring);
        let colour = if racer.human { GOLD } else { WHITE };
        let end = sheet.text(racer.name, pad + r * 2.0 + body * 0.35, row_y, body, colour);
        let status = if racer.finished { "Home".into() } else { format!("Lap {}", lap(racer)) };
        let bar_at = split - pad - bar;
        let wide = sheet.measure("Home", body).max(sheet.measure("Lap 8", body));
        let status_at = bar_at - body * 0.5 - wide;
        if end > status_at {
            sheet.widest = width + 1.0;
        }
        sheet.text(&status, status_at, row_y, body, WHITE);
        if racer.armour != 0 {
            // Armour as blocks, one for each point of damage it still takes.
            let step = bar / 12.0;
            for i in 0..racer.full {
                let colour = if i < racer.armour { armour_colour(racer) } else { HOLLOW };
                let x = bar_at + i as f32 * step;
                sheet.rect(x, row_y - body * 0.02, step - (step * 0.18).max(2.0), body * 0.74, colour);
            }
        } else if !racer.finished {
            sheet.text("Wreck", bar_at, row_y, body, RED);
        }
        row_y += line;
    }
    // What each player still has to fire on this lap.
    let mut arms_y = if beside { y } else { row_y + pad };
    let arms_x = if beside { split + body * 0.5 } else { pad };
    let arms_line = if two { line * 0.8 } else { line };
    for (p, arms) in race.arms.iter().enumerate() {
        if two {
            sheet.text(race.racers[p].name, arms_x, arms_y, body, GOLD);
            arms_y += arms_line;
        }
        for arm in arms {
            let end = sheet.text(arm.name, arms_x, arms_y, body, WHITE);
            let count = format!("{}/{}", arm.left, arm.each);
            let from = width - pad - sheet.measure(&count, body);
            if end + body * 0.3 > from {
                sheet.widest = width + 1.0;
            }
            sheet.text(&count, from, arms_y, body, if arm.left != 0 { WHITE } else { RED });
            arms_y += arms_line;
        }
    }
    let fits = sheet.widest <= width && row_y.max(arms_y) <= height && room >= (height * 0.25).min(body * 5.0);
    Drawn { marks: sheet.marks, map: [x0, w, h, scale], fits }
}

fn season_at(view: &Season, width: f32, height: f32, size: f32, measure: Measure) -> (Vec<Mark>, bool) {
    let mut sheet = Sheet { marks: Vec::new(), widest: 0.0, measure };
    let (body, head) = (size * 10.0, size * 10.0 + 10.0);
    let pad = body * 0.35;
    let left = view.races - view.run;
    let planet = format!("{}, division {}", PLANETS.get(view.planet as usize).copied().unwrap_or(""), view.division);
    let race = if left > 0 { format!("Race {} of {}", view.run + 1, view.races) } else { "Season over".into() };
    let one_line = sheet.measure(&planet, head) + sheet.measure(&race, head) + pad * 2.0 + head <= width;
    sheet.rect(0.0, 0.0, width, head * if one_line { 1.3 } else { 2.4 }, WINE);
    sheet.text(&planet, pad, head * 0.3, head, WHITE);
    if one_line {
        sheet.right(&race, width - pad, head * 0.3, head, GOLD);
    } else {
        sheet.text(&race, pad, head * 1.4, head, GOLD);
    }
    let mut y = head * if one_line { 1.3 } else { 2.4 } + body * 0.6;
    let thousands = |n: i32| dollars(i64::from(n))[1..].to_string();
    for player in &view.players {
        if view.players.len() > 1 {
            sheet.text(player.name, pad, y, body, GOLD);
            y += body * 1.2;
        }
        sheet.text(&format!("{} of {} points", thousands(player.have), thousands(view.need)), pad, y, head, WHITE);
        y += head * 1.1;
        let share = (player.have as f32 / view.need as f32).min(1.0);
        sheet.rect(pad, y, width - pad * 2.0, body * 0.7, HOLLOW);
        if share > 0.0 {
            sheet.rect(pad, y, (width - pad * 2.0) * share, body * 0.7, if share < 1.0 { GOLD } else { GREEN });
        }
        y += body * 1.2;
        let (words, good) = outlook(player.have, view.need, left);
        let mut lines: Vec<String> = Vec::new();
        for word in words.split(' ') {
            match lines.last_mut() {
                Some(last) if sheet.measure(&format!("{last} {word}"), body) <= width - pad * 2.0 => {
                    *last = format!("{last} {word}");
                }
                _ => lines.push(word.into()),
            }
        }
        for line in lines {
            sheet.text(&line, pad, y, body, if good { WHITE } else { RED });
            y += body * 1.2;
        }
        y += body * 0.3;
    }
    sheet.rect(0.0, y, width, body * 0.1, WINE);
    y += body * 0.6;
    sheet.text("What a race brings", pad, y, body, GOLD);
    y += body * 1.4;
    for (i, place) in view.places.iter().enumerate() {
        let px = if view.players.len() > 1 { body } else { head };
        let colour = if i != 0 { WHITE } else { GOLD };
        sheet.text(&ordinal(i as i32 + 1), pad, y, px, colour);
        let money = pad + sheet.measure("4th", px) + px;
        let words = if place.money != 0 { dollars(place.money) } else { "No money".into() };
        let end = sheet.text(&words, money, y, px, WHITE);
        let words = if place.points != 0 { format!("{} points", thousands(place.points)) } else { "No points".into() };
        let at = (end + body).max(width - pad - sheet.measure("400 points", px));
        sheet.text(&words, at, y, px, WHITE);
        y += px * 1.3;
    }
    let fits = sheet.widest <= width && y <= height + body * 0.4;
    (sheet.marks, fits)
}

fn write(pen: &mut Pen, marks: Vec<Mark>) {
    for mark in marks {
        match mark {
            Mark::Text(x, y, px, colour, words) => {
                pen.text(&words, x, y + px * 0.7, px, colour);
            }
            Mark::Rect([x, y, w, h], colour) => pen.fill(x, y, w, h, colour),
            Mark::Disc([x, y, r], colour) => pen.circle(x, y, r, 0.0, colour),
        }
    }
}

/// The track's ground for the builder of its picture.
struct Track;

impl Facts for Track {
    fn key(&mut self, c: &Console) -> String {
        track_key(c.ram)
    }
    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        (known_layout(c.rom) && in_race(c.ram)).then_some([TILES_ACROSS as usize * 8, TILES_DOWN as usize * 8])
    }
    fn in_play(&mut self, c: &Console) -> bool {
        in_race(c.ram)
    }
    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        ground_at(c.rom, c.ram, layer, x, y) as u16
    }
    /// Lava and lights glow in turn: the colours never hold still as a whole.
    fn colours(&self, _c: &Console) -> u32 {
        0
    }
}

pub struct RacePages {
    watched: Watched<Reader>,
    look: StyleWatch,
    track: Builder<Track>,
    known: bool,
    /// Keep the table location because fitted_upgrades recognises only one layout.
    shop: Option<i32>,
    /// The player's choice for `COME_FORWARD`.
    forward: bool,
}

impl RacePages {
    pub fn new(rom: &[u8], run: u32) -> Self {
        let known = known_layout(rom);
        let mut look = StyleWatch::default();
        if known {
            if let Some(initial) = garage_look(rom) {
                look.start_with(initial);
            }
        }
        RacePages {
            watched: Watched::new(Reader::default()),
            look,
            track: Builder::new(Track, Pace::default(), run),
            known,
            shop: known.then(|| car_table(rom)).filter(|&at| at >= 0),
            forward: true,
        }
    }

    /// What the page was last drawn from.
    pub fn seen(&self) -> Option<&Seen> {
        self.watched.seen()
    }
}

impl Game for RacePages {
    type Ask = ();

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[] };

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.forward = kept.is_on(crate::COME_FORWARD.name, true);
        if self.known {
            self.look.after_frame(&LOOK, c);
            self.track.after_frame(c);
        }
        self.watched.after_frame(c);
    }

    fn look(&self) -> Option<&Look> {
        self.look.look()
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            _ if !self.known => Now::Absent,
            "shop-fitted" if self.shop != Some(0xe150) => Now::Absent,
            _ if self.shop.is_none() && (key.starts_with("shop-") || key == "lost-upgrades") => Now::Absent,
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        let mut all = vec![Entry::new("race", "Race"), Entry::new("season", "Season")];
        if self.seen().is_some_and(|s| s.compare.is_some()) {
            all.push(Entry::new("shop", "Shop"));
        }
        all
    }

    fn wanted(&self) -> Option<Wanted> {
        let seen = self.seen().filter(|_| self.forward)?;
        let page = if seen.compare.is_some() {
            "shop"
        } else if seen.race.is_some() {
            "race"
        } else if seen.season.is_some() {
            "season"
        } else {
            return None;
        };
        Some(Wanted { page, scene: "" })
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut Page<'a, Act<()>>) {
        let note = |p: &mut Page<'a, Act<()>>, words: &str| p.say("div", &["note"], words);
        let seen = self.seen();
        let larger = Scales::of(room.unit, 5.2, 6.4).larger(1.0);
        let back = room.look.map_or(PLAIN, |l| l.back);
        match id {
            "shop" => {
                let Some(table) = seen.and_then(|s| s.compare.as_ref()).map(|c| c.table()) else { return };
                let wine = room.look.and_then(|l| l.accents.iter().find(|a| a.0 == "wine")).map(|a| a.1);
                p.drawing(&["racer"], move |pen| draw(&table, larger, pen, back, wine, 1.0));
            }
            "season" => {
                let Some(view) = seen.and_then(|s| s.season.as_ref()) else {
                    return note(p, "Points appear between races.");
                };
                p.drawing(&["racer"], move |pen| {
                    let (width, height) = (pen.width, pen.height);
                    let mut size = larger.body;
                    let marks = loop {
                        let (marks, fits) = season_at(view, width, height, size, &mut |words, px| pen.width_of(words, px));
                        if fits || size <= 1.0 {
                            break marks;
                        }
                        size -= 1.0;
                    };
                    write(pen, marks);
                });
            }
            _ => {
                let Some(race) = seen.and_then(|s| s.race.as_ref()) else {
                    return note(p, "Start a race to see the track.");
                };
                let own = format!("{}#", race.key);
                let land = self.track.picture().filter(|t| t.key.starts_with(&own)).map(|t| t.land.clone());
                p.drawing(&["racer"], move |pen| {
                    let (width, height) = (pen.width, pen.height);
                    let mut size = larger.body;
                    let drawn = loop {
                        let drawn = race_at(race, width, height, size, &mut |words, px| pen.width_of(words, px));
                        if drawn.fits || size <= 1.0 {
                            break drawn;
                        }
                        size -= 1.0;
                    };
                    let [x, w, h, scale] = drawn.map;
                    if let Some(land) = &land {
                        let road = race.road;
                        let whole = [
                            x - road.x as f32 * scale,
                            -(road.y as f32) * scale,
                            (TILES_ACROSS * 8) as f32 * scale,
                            (TILES_DOWN * 8) as f32 * scale,
                        ];
                        pen.land(land, None, whole, back);
                        // Only the part with road in it shows.
                        pen.fill(0.0, 0.0, x, h, back);
                        pen.fill(x + w, 0.0, width - x - w, h, back);
                        pen.fill(0.0, h, width, height - h, back);
                    }
                    write(pen, drawn.marks);
                });
            }
        }
    }

    fn ask(&mut self, _ask: (), _kept: &mut Kept) -> Option<&'static str> {
        None
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.track.reset();
    }
}
