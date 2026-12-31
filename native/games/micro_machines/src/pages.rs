// SPDX-License-Identifier: GPL-3.0-only
//! The Race page: the whole track in the game's own art with every car on it, and the race and the challenge in words.
//! Between the races it shows how the challenge stands.

use crate::look;
use crate::status::{qualifying_place, Car, Reader, Seen, Status, LAST_RACE};
use crate::track::{known_cartridge, road, track_entry, track_key, Road, RACING, TRACK, VEHICLE};
use mdpages::artmap::{Builder, Facts, Pace, Picture};
use mdpages::map::{At, Follow, Map, MapView, Open};
use mdpages::nav::Wanted;
use mdpages::sheet::Sheet;
use mdpages::ui::{contrast, Colour, Gesture, Look, Own, Page, Pen, SMALL_HIGH};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style};
use shared::watched::Watched;
use shared::Bytes;

const STYLE: &str = "
.machines { display: flex; width: 100%; height: 100%; background: #10131c; }
.machines.tall { flex-direction: column; }
.machines .track { flex: 1; }
.machines .words { flex: none; }
.machines .fill { width: 100%; height: 100%; }
.note { display: flex; align-items: center; justify-content: center; height: 100%; text-align: center; font-size: calc(var(--mm) * 5.2); line-height: 1.4; }
";

/// The colours the game means to show; fades and the pause work from them towards the chip's.
const COLOURS: i32 = 0x8164;
/// Colours that blink are a step behind.
const BLINKING: usize = 8;

const fn rgb(c: u32) -> Colour {
    [(c >> 16) as u8, (c >> 8) as u8, c as u8, 255]
}
/// The cars' colours, as the game paints them: orange, green, red, blue.
const CAR_COLOURS: [Colour; 4] = [rgb(0xffb04a), rgb(0x35c845), rgb(0xff4438), rgb(0x4f7cff)];
/// A rival has no name before the challenge has begun.
const CAR_WORDS: [&str; 4] = ["Orange", "Green", "Red", "Blue"];
const BACK: Colour = rgb(0x10131c);
const INK: Colour = rgb(0x0a0a0a);
const WHITE: Colour = rgb(0xffffff);
const SOFT: Colour = rgb(0xdfe8ff);
const GOLD: Colour = rgb(0xffd84a);
const OUT: Colour = rgb(0xff9a8a);

/// A colour of the look for what stands out; the words' own until the menu has shown it.
fn stands(look: &Look, entry: usize) -> Colour {
    Some(look.palette[entry]).filter(|c| c[3] != 0).unwrap_or(look.text)
}

/// A colour as a sheet takes it.
fn hex(c: Colour) -> u32 {
    u32::from_be_bytes([0, c[0], c[1], c[2]])
}

/// A disc in a car's colour with its place in the race on it; the player's has a white rim and is bigger.
fn mark(pen: &mut Pen, look: Option<&Look>, x: f32, y: f32, r: f32, colour: i32, place: usize, yours: bool) {
    let (x, y) = (x.round(), y.round());
    let r = if yours { r * 1.2 } else { r }.round();
    let rim = (r * 0.16).round().max(1.0);
    pen.circle(x, y, r + rim * 2.0, 0.0, INK);
    if yours {
        pen.circle(x, y, r + rim, 0.0, WHITE);
    }
    pen.circle(x, y, r - if yours { rim } else { 0.0 }, 0.0, CAR_COLOURS[colour as usize & 3]);
    let k = (r * 1.25 / SMALL_HIGH as f32).floor().max(1.0) as i32;
    let figure = place.to_string();
    let mut s = Sheet::dressed_over(pen, look);
    let wide = s.width(&figure, k);
    s.text(&figure, x as i32 - wide / 2, y as i32 - 7 * k / 2, k, hex(INK));
}

/// An arrow head on the road, white with a dark rim. `turn` in radians, 0 to the right.
fn arrow(pen: &mut Pen, x: f32, y: f32, r: f32, turn: f32) {
    let (sin, cos) = turn.sin_cos();
    for (grow, colour) in [(0.24, INK), (0.0, WHITE)] {
        // A chevron: two arms that meet in front.
        let side = 0.95 + grow / 2.0;
        let (front, back) = (0.75 + grow, 0.05 - grow);
        let corners = [[front, 0.0], [front - side, side], [back - side, side], [back, 0.0], [back - side, -side], [front - side, -side]]
            .map(|[along, aside]: [f32; 2]| [x + (along * cos - aside * sin) * r, y + (along * sin + aside * cos) * r]);
        pen.polygon(&corners, colour);
    }
}

/// The line a lap begins at: a chequered bar across the road.
fn start_line(pen: &mut Pen, x: f32, y: f32, half: f32, turn: f32) {
    let across = turn.cos().abs() > turn.sin().abs();
    let cell = (half / 5.0).round().max(2.0);
    let n = (half / cell).round() as i32;
    let mut cells = |i: i32, j: i32, w: f32, h: f32, colour: Colour| {
        let (a, b) = if across { (j, i) } else { (i, j) };
        let (w, h) = if across { (h, w) } else { (w, h) };
        pen.fill(x.round() + a as f32 * cell, y.round() + b as f32 * cell, w, h, colour);
    };
    cells(-n, -1, 2.0 * n as f32 * cell, 2.0 * cell, INK);
    for i in -n..n {
        cells(i, (i & 1) - 1, cell, cell, WHITE);
    }
}

/// Everything over the track's picture.
fn marks(pen: &mut Pen, look: Option<&Look>, at: &At, seen: &Seen, unit: f32) {
    let (Some(game), Some(corner)) = (&seen.game, seen.at) else { return };
    let scale = at.scale[0];
    for (i, arrow_at) in seen.arrows.iter().enumerate() {
        let [x, y] = at.to([arrow_at.x as f32, arrow_at.y as f32]);
        if i == 0 {
            start_line(pen, x, y, (1.4 * unit).max(48.0 * scale), arrow_at.turn as f32);
        } else {
            arrow(pen, x, y, (1.1 * unit).max(14.0 * scale), arrow_at.turn as f32);
        }
    }
    // The leader's mark over the others', the player's over all.
    let mut cars: Vec<(usize, &Car)> = (1..).zip(&game.cars).collect();
    cars.reverse();
    cars.sort_by_key(|(_, car)| car.car == 0);
    for (place, car) in cars {
        let [x, y] = at.to([(car.x - corner.x) as f32, (car.y - corner.y) as f32]);
        mark(pen, look, x, y, 1.9 * unit, car.colour, place, car.car == 0);
    }
}

/// The title over the page: which race, and its name.
fn title(game: &Status) -> (String, String) {
    let pair = |first: &str, second: &str| (first.to_string(), second.to_string());
    match (game.kind, game.race) {
        ("pair", _) => pair("Head to head", "Points, of 8"),
        ("bonus", _) => pair("Bonus race", "Beat the clock for a life"),
        (_, 0) => pair("Qualifying race", "Finish a lap in first place"),
        (_, LAST_RACE) => pair("The last race", "Win it to be champion"),
        (_, race) => (format!("Race {race} of {LAST_RACE}"), game.name.clone()),
    }
}

/// The two lines about what comes next in the challenge.
fn next(game: &Status) -> Vec<String> {
    let mut lines = Vec::new();
    if game.kind != "challenge" || game.race == 0 || game.race == LAST_RACE {
        return lines;
    }
    if let Some(wins) = game.wins {
        lines.push(format!("Win {wins} more for a bonus race"));
    }
    if let Some(races) = game.races {
        let times = if races == 1 { "time" } else { "times" };
        lines.push(format!("Top two {races} more {times}: a rival is out"));
    }
    lines
}

/// The drivers who stand so, in a line; the player among those in the race.
fn names(game: &Status, standing: &str) -> String {
    game.drivers
        .iter()
        .filter(|d| d.standing == standing || (standing == "racing" && d.standing == "you"))
        .map(|d| if d.standing == "you" { "You" } else { d.name })
        .collect::<Vec<_>>()
        .join(", ")
}

/// Words one below the other from the top of the page, in the look's letters if the page wears one.
struct Column<'p, 'a> {
    pen: &'p mut Pen<'a>,
    look: Option<&'p Look>,
    x: i32,
    y: i32,
    wide: i32,
    gap: i32,
    /// The dots of the letters, for words and for headings and figures.
    word: i32,
    head: i32,
    /// The colours of words, quiet words, what stands out and who is out.
    white: u32,
    soft: u32,
    gold: u32,
    out: u32,
}

impl<'p, 'a> Column<'p, 'a> {
    fn new(pen: &'p mut Pen<'a>, look: Option<&'p Look>, unit: f32, pad: f32) -> Self {
        let wide = (pen.width - pad * 2.0) as i32;
        pen.fill(0.0, 0.0, pen.width, pen.height, look.map_or(BACK, |l| l.back));
        let (word, head) = ((unit * 0.56).round().max(1.0) as i32, (unit * 0.8).round().max(1.0) as i32);
        let [white, soft, gold, out] = look.map_or([WHITE, SOFT, GOLD, OUT], |l| [l.text, l.text, stands(l, look::GOLD), stands(l, look::RED)]).map(hex);
        let gap = (unit * 0.55).round() as i32;
        Column { pen, look, x: pad as i32, y: pad as i32, wide, gap, word, head, white, soft, gold, out }
    }
    fn sheet(&mut self) -> Sheet<'_, 'a> {
        Sheet::dressed_over(self.pen, self.look)
    }
    fn space(&mut self, n: i32) {
        self.y += self.gap * n;
    }
    fn words(&mut self, text: &str, k: i32, colour: u32) {
        let (x, wide, step) = (self.x, self.wide, SMALL_HIGH * k + self.gap * 2);
        let mut y = self.y;
        let mut s = self.sheet();
        for line in s.lines(text, k, wide) {
            s.say(&line, x, y, wide, k, colour);
            y += step;
        }
        self.y = y;
    }
    /// Words with a figure in the headings' size at the right.
    fn figure(&mut self, text: &str, value: &str) {
        let (x, y, wide, word, head, soft, white) = (self.x, self.y, self.wide, self.word, self.head, self.soft, self.white);
        let mut s = self.sheet();
        let across = s.width(value, head);
        s.say(text, x, y + (head - word) * SMALL_HIGH, wide - across, word, soft);
        s.say(value, x + wide - across, y, across, head, white);
        self.y += SMALL_HIGH * head + self.gap * 2;
    }
}

/// The words beside the track during a race: the race, laps to go, the cars in their order, lives and what comes next.
fn draw_race(pen: &mut Pen, look: Option<&Look>, game: &Status, unit: f32, place: Option<usize>) {
    let pad = (unit * 1.2).round();
    let mut c = Column::new(pen, look, unit, pad);
    let (word, head, white, soft, gold) = (c.word, c.head, c.white, c.soft, c.gold);
    let (first, second) = title(game);
    let wide = c.wide;
    let size = if c.sheet().lines(&first, head, wide).len() > 1 { word } else { head };
    c.words(&first, size, white);
    if !second.is_empty() {
        c.words(&second, word, gold);
    }
    c.space(2);
    if game.kind != "bonus" {
        // Keep the player's place in one spot under the qualifying rule, even as the standings move.
        if game.kind == "challenge" && game.race == 0 {
            let line = match place {
                Some(1) => "You lead",
                Some(2) => "In 2nd",
                Some(3) => "In 3rd",
                Some(4) => "In 4th",
                _ => "", // Leave the row clear until the standings catch up.
            };
            c.words(line, head, if place == Some(1) { gold } else { white });
        } else if game.kind == "challenge" {
            if game.laps == 1 {
                c.words("Final lap", head, gold);
            } else if game.laps > 1 {
                c.figure("Laps to go", &game.laps.to_string());
            }
        }
        c.space(2);
        let r = (unit * 1.9).round();
        let high = (SMALL_HIGH as f32 * head as f32 + unit * 1.6).round() as i32;
        let letters = SMALL_HIGH * head / 2;
        for (i, car) in game.cars.iter().enumerate() {
            let y = c.y + high / 2;
            mark(c.pen, c.look, pad + (r * 1.5).round(), y as f32, r, car.colour, i + 1, car.car == 0);
            let name = if car.name.is_empty() { CAR_WORDS[car.colour as usize & 3] } else { car.name };
            let (left, right) = ((pad + (r * 3.6).round()) as i32, c.x + c.wide);
            let mut s = c.sheet();
            let mut end = right;
            if game.kind == "pair" {
                let points = car.points.to_string();
                end -= s.width(&points, head);
                s.say(&points, end, y - letters, right - end, head, white);
                end -= head;
            }
            s.say(name, left, y - letters, end - left, head, if car.car == 0 { gold } else { white });
            c.y += high;
        }
        c.space(2);
    }
    if game.kind != "pair" {
        c.figure("Lives", &game.lives.to_string());
    }
    c.space(2);
    for line in next(game) {
        c.words(&line, word, soft);
    }
}

/// Between the races: the state of the challenge and all eleven drivers.
fn draw_challenge(pen: &mut Pen, look: Option<&Look>, game: &Status, unit: f32) {
    let mut c = Column::new(pen, look, unit, (unit * 2.5).round());
    let (word, head, white, soft, gold, out) = (c.word, c.head, c.white, c.soft, c.gold, c.out);
    let (first, second) = title(game);
    c.words(&first, head, white);
    if !second.is_empty() {
        c.words(&second, word, gold);
    }
    c.space(3);
    c.words(&format!("Lives {}", game.lives), head, white);
    for line in next(game) {
        c.words(&line, word, soft);
    }
    c.space(3);
    for (label, standing, colour) in [("In the race", "racing", white), ("Still to come", "waiting", white), ("Out", "out", out)] {
        let list = names(game, standing);
        if !list.is_empty() {
            c.words(label, word, gold);
            c.words(&list, head, colour);
            c.space(2);
        }
    }
}

/// The track's picture for the builder of it: the road and a block round it.
#[derive(Default)]
struct Ground {
    road: Option<(String, Road)>,
}

impl Facts for Ground {
    fn key(&mut self, c: &Console) -> String {
        track_key(c.ram)
    }
    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        if c.ram.u8(RACING) == 0 {
            return None;
        }
        let key = format!("{}-{}", c.ram.u16(VEHICLE), c.ram.u16(TRACK));
        if !self.road.as_ref().is_some_and(|(of, _)| *of == key) {
            self.road = road(c.rom, c.ram).map(|road| (key, road));
        }
        self.road.as_ref().map(|(_, road)| [road.width as usize, road.height as usize])
    }
    /// The track is up and neither fading nor paused.
    fn in_play(&mut self, c: &Console) -> bool {
        let other = (0..64).filter(|&i| i32::from(c.vdp.cram[i]) != c.ram.u16(COLOURS + i as i32 * 2) & 0xeee).count();
        c.ram.u8(RACING) != 0 && other <= BLINKING
    }
    /// The floor under a table moves on its own and is left dark.
    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        match &self.road {
            Some((_, road)) if layer == 0 => track_entry(c.ram, road.x / 8 + x, road.y / 8 + y) as u16,
            _ => 0,
        }
    }
    fn colours(&self, _c: &Console) -> u32 {
        0
    }
}

/// The map: dragged and pinched.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Ask;

pub struct RacePages {
    watched: Watched<Reader>,
    land: Builder<Ground>,
    view: MapView,
    known: bool,
    look: Option<Look>,
    /// The track that matches both the current race and the last reading of the cars and arrows.
    up: String,
    place: Option<usize>,
}

impl RacePages {
    pub fn new(rom: &[u8], ratio: f32, run: u32) -> Self {
        RacePages {
            watched: Watched::new(Reader::default()),
            land: Builder::new(Ground::default(), Pace::default(), run),
            view: MapView::new(ratio),
            known: known_cartridge(rom),
            look: None,
            up: String::new(),
            place: None,
        }
    }

    /// With the game's own letters from the cartridge, before the first page shows.
    pub fn with_rom(mut self, rom: &[u8]) -> Self {
        self.look = look::read(rom);
        self
    }

    /// Opens the page with the colours for what stands out that the menu showed the last time.
    pub(crate) fn recall(&mut self, kept: &Kept) {
        let Some((own, last)) = self.look.as_mut().zip(kept.get("look").and_then(Look::read)) else { return };
        // An entry still clear has no contrast to speak of and stays as it is.
        for entry in [look::GOLD, look::RED] {
            if last.palette[entry][3] != 0 && contrast(last.palette[entry], own.back) >= 4.5 {
                own.palette[entry] = last.palette[entry];
            }
        }
    }

    /// What the page was last drawn from.
    pub fn seen(&self) -> Option<&Seen> {
        self.watched.seen()
    }

    fn race<'a>(&'a self, room: Room<'a>, p: &mut Page<'a, Act<Ask>>, seen: &'a Seen, game: &'a Status, made: &'a Picture) {
        let (w, h, unit) = (room.width, room.height, room.unit);
        let (across, down) = (made.land.width() as f32, made.land.height() as f32);
        // A page higher than wide has the words under the track; else they take what the track leaves, and never too
        // little for a name.
        let tall = w < h;
        let (track, words) = if tall {
            let high = (w * down / across).round().min((h / 2.0).floor());
            (Own { height: Some(high), ..Own::default() }, Own::default())
        } else {
            let wide = (w - (h * across / down).ceil()).max((unit * 48.0).round());
            (Own::default(), Own { width: Some(wide), ..Own::default() })
        };
        p.el("div", &["machines", if tall { "tall" } else { "wide" }], |p| {
            p.sized("div", &[if tall { "picture" } else { "track" }], track, |p| {
                p.grip(&["fill"], Act::Do(Ask), move |pen| {
                    let corner = seen.at.map_or([0, 0], |at| [at.x, at.y]);
                    let yours = game.cars.iter().find(|car| car.car == 0);
                    let target = yours.map(|car| [(car.x - corner[0]) as f32, (car.y - corner[1]) as f32]);
                    let mut map = Map::new(&made.key, &made.land, target, Open::Fit);
                    map.follow = Follow::After(3.0);
                    self.view.draw(pen, room.now, &map, |pen, at| marks(pen, room.look, at, seen, unit));
                });
            });
            p.sized("div", &[if tall { "track" } else { "words" }], words, |p| {
                p.drawing(&["fill"], move |pen| draw_race(pen, room.look, game, unit, self.place));
            });
        });
    }
}

impl Game for RacePages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[look::STYLE] };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        let fresh = self.watched.after_frame(c);
        if self.known {
            if let Some(own) = self.look.as_mut().filter(|_| c.frame % 30 == 0) {
                look::ink(c.vdp, c.rom, own);
            }
            self.land.after_frame(c);
            let key = track_key(c.ram);
            if c.ram.u8(RACING) == 0 || (!fresh && self.up != key) {
                self.up.clear();
            } else if fresh {
                self.up = key;
            }
            self.place = if self.up.is_empty() {
                None
            } else {
                self.seen().and_then(|s| s.game.as_ref()).and_then(|game| qualifying_place(game, c.ram))
            };
        }
    }

    fn added_now(&self, _key: &str) -> Now {
        // Every entry is drawn from the known cartridge only.
        if self.known { Now::Unknown } else { Now::Absent }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("race", "Race")]
    }

    fn wanted(&self) -> Option<Wanted> {
        self.seen().and_then(|s| s.game.as_ref()).map(|_| Wanted { page: "race", scene: "" })
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut Page<'a, Act<Ask>>) {
        let note = |p: &mut Page<'a, Act<Ask>>, words: &str| p.say("div", &["note"], words);
        let Some(seen) = self.seen() else { return };
        let Some(game) = &seen.game else {
            return note(p, "Start a challenge to see the whole track here.");
        };
        if !game.racing {
            let unit = room.unit;
            return p.el("div", &["machines"], |p| p.drawing(&["fill"], move |pen| draw_challenge(pen, room.look, game, unit)));
        }
        let own = self.land.picture().and_then(|made| made.key.split('#').next().map(|key| (key, made)));
        match own {
            Some((key, made)) if seen.at.is_some() && self.up == key => self.race(room, p, seen, game, made),
            _ => note(p, "The track comes up with the race."),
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
        self.up.clear();
        self.place = None;
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
