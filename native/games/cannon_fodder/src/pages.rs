// SPDX-License-Identifier: GPL-3.0-only
//! The second screen, in plain pixels: how many men, enemies and buildings, the two things to throw, the aims of the
//! phase in plain words, and the whole map as the ground is now. A tap on Grenades or Rockets makes the next tap throw
//! one; a tap on the map is a tap on that place of the game. All but the squad and its vehicles is marked on the map only
//! when the player asks for it.

use crate::phase::*;
use mdpages::sheet::{Rect, Sheet};
use mdpages::ui::{Colour, Look, Page, PictureId, Tap, SMALL_HIGH};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Shelf, Style, Wish};
use shared::watched::Watched;
use std::cell::RefCell;
use std::rc::Rc;

const BACK: u32 = 0x0b0d12;
const BOX: u32 = 0x1b202b;
const LINE: u32 = 0x8fa0c0;
const TEXT: u32 = 0xffffff;
const CHOSEN: u32 = 0xffe04a;
const CHOSEN_BOX: u32 = 0x4a3f00;
const DARK: u32 = 0x000000;
/// A colour for each side, the same on the map and beside the numbers.
const OURS: u32 = 0xffe04a;
const ENEMY: u32 = 0xff4a3a;
const BUILDING: u32 = 0xff9a30;
const CIVILIAN: u32 = 0x7fd0ff;
const HOSTAGE: u32 = 0xff8af0;
const CRATE: u32 = 0x6fe08a;
const SKIN: u32 = 0xffe0d0;

fn rgb([r, g, b, _]: Colour) -> u32 {
    u32::from_be_bytes([0, r, g, b])
}

const STYLE: &str = "
.phase-all { display: flex; flex-direction: column; height: 100%; }
.phase { flex: 1; min-height: 0; }
.phase-tap { flex: none; min-height: calc(var(--mm) * 11); margin-top: calc(var(--mm) * 1.5); box-sizing: border-box; font-size: calc(var(--mm) * 5.2); color: #ffffff; background: #1b202b; border: 2px solid #8fa0c0; border-radius: 4px; }
.phase-tap.on { color: #ffe04a; border-color: #ffe04a; }
.note { display: flex; align-items: center; justify-content: center; height: 100%; text-align: center; font-size: calc(var(--mm) * 5.2); line-height: 1.4; }
";

/// What each aim asks for.
fn aim_words(aim: &str) -> &'static str {
    match aim {
        "enemy" => "Kill every enemy.",
        "buildings" => "Blow up every enemy building.",
        "hostages" => "Bring the hostages to the tent.",
        "civilians" => "Keep every civilian alive.",
        "enemyLeader" => "Bring the enemy leader to the tent alive.",
        "factory" => "Blow up the factory.",
        "computer" => "Blow up the computer.",
        "civilianHome" => "Get the civilian home safely.",
        _ => "",
    }
}

/// The numbers this phase needs, in order: the word, the number and its colour.
fn figures_of(v: &PhaseView) -> Vec<(&'static str, i32, u32)> {
    let squad = match v.squad {
        0 => "Squad 1",
        1 => "Squad 2",
        2 => "Squad 3",
        _ => "Men",
    };
    let mut all = vec![(squad, v.men, OURS), ("Enemies", v.enemies, ENEMY)];
    if v.buildings != 0 || v.aims.contains(&"buildings") {
        all.push(("Buildings", v.buildings, BUILDING));
    }
    if v.aims.iter().any(|&a| a == "hostages" || a == "enemyLeader") {
        all.push(("Hostages", v.hostages, HOSTAGE));
    }
    all
}

/// The line of the aims, or what the next tap does.
fn aim_line(v: &PhaseView, armed: Option<&str>) -> String {
    match armed {
        Some("rocket") => "Tap the map or the game where the rocket goes.".into(),
        Some(_) => "Tap the map or the game where the grenade goes.".into(),
        None => v.aims.iter().map(|a| aim_words(a)).collect::<Vec<_>>().join(" "),
    }
}

/// Where everything goes, in screen pixels.
#[derive(Clone, Debug)]
pub struct Layout {
    /// Screen pixels to a pixel of the letters, for words and for figures.
    word: i32,
    figure: i32,
    map: Rect,
    /// Screen pixels to a map pixel.
    scale: f64,
    figures: Vec<Rect>,
    throws: [Rect; 2],
    aims: Rect,
}

/// `unit` is a layout unit in screen pixels. The numbers stand over the map or beside it, whichever leaves the map larger:
/// the game's maps run from 19 x 60 squares to 120 x 15.
fn layout(s: &Sheet, v: &PhaseView, g: &Ground, unit: f32) -> Layout {
    let (w, h) = (s.w, s.h);
    let unit = f64::from(unit);
    let round = |v: f64| v.round() as i32;
    let pad = round(unit).max(2);
    let (word, figure) = (round(unit * 0.56).max(1), round(unit * 0.85).max(1));
    let half_pad = round(f64::from(pad) / 2.0);
    let tall = pad * 2 + (word + figure) * SMALL_HIGH + half_pad;
    let line = (SMALL_HIGH + 3) * word;
    let (map_w, map_h) = (f64::from(g.columns * SQUARE), f64::from(g.rows * SQUARE));
    let count = figures_of(v).len() as i32;
    let fit = |room_w: i32, room_h: i32| (f64::from(room_w) / map_w).min(f64::from(room_h) / map_h).max(0.05);

    // Reserve the same map and tap area whichever of the three messages is shown.
    let messages = [None, Some("grenade"), Some("rocket")].map(|armed| aim_line(v, armed));
    let height = |wide| {
        messages.iter().map(|msg| s.lines(msg, word, wide - pad * 2).len() as i32).max().unwrap_or(0) * line + pad
    };
    let over = height(w);
    let wide = w / (count + 2);
    let top = Layout {
        word,
        figure,
        scale: fit(w, h - tall - over),
        map: [0, tall + over, w, h - tall - over],
        figures: (0..count).map(|i| [i * wide, 0, wide, tall]).collect(),
        throws: [0, 1].map(|i| [(count + i) * wide + (pad >> 1), pad >> 1, wide - pad, tall - pad]),
        aims: [pad, tall, w - pad * 2, over],
    };
    // Beside it: a column as wide as its longest word, two numbers a row.
    let column = round(unit * 46.0).max(2 * (s.width("Buildings", word) + pad * 3));
    let lines = height(column);
    let (half, down) = (column / 2, (count + 1) / 2);
    let side = Layout {
        word,
        figure,
        scale: fit(w - column, h),
        map: [column, 0, w - column, h],
        figures: (0..count).map(|i| [i % 2 * half, i / 2 * tall, half, tall]).collect(),
        throws: [0, 1].map(|i| [i * half + (pad >> 1), down * tall + lines + (pad >> 1), half - pad, tall + pad]),
        aims: [pad, down * tall, column - pad * 2, lines],
    };
    let fits_beside = down * tall + lines + tall + pad * 2 <= h;
    let mut at = if fits_beside && side.scale > top.scale { side } else { top };
    let [left, above, room_w, room_h] = at.map;
    let (mw, mh) = (round(map_w * at.scale), round(map_h * at.scale));
    at.map = [left + ((room_w - mw) >> 1), above + ((room_h - mh) >> 1), mw, mh];
    at
}

/// A man in letter pixels, 5 wide and 8 high, with a dark edge so that he is seen on any ground.
fn man(s: &mut Sheet, x: f64, feet: f64, k: i32, rgb: u32) {
    let (left, top) = ((x - 2.5 * f64::from(k)).round() as i32, feet.round() as i32 - 8 * k);
    s.fill([left, top - k, 5 * k, 10 * k], DARK);
    s.fill([left - k, top + 2 * k, 7 * k, 5 * k], DARK);
    s.fill([left + k, top, 3 * k, 2 * k], SKIN);
    s.fill([left, top + 3 * k, 5 * k, 3 * k], rgb);
    s.fill([left + k, top + 2 * k, 3 * k, 4 * k], rgb);
    s.fill([left + k, top + 6 * k, k, 2 * k], rgb);
    s.fill([left + 3 * k, top + 6 * k, k, 2 * k], rgb);
}
/// A sign with a letter or a word: things that are no men.
fn sign(s: &mut Sheet, x: f64, y: f64, k: i32, words: &str, rgb: u32) {
    let (w, h) = (s.width(words, k) + 4 * k, (SMALL_HIGH + 4) * k);
    let (left, top) = ((x - f64::from(w) / 2.0).round() as i32, (y - f64::from(h) / 2.0).round() as i32);
    s.fill([left - k, top - k, w + 2 * k, h + 2 * k], DARK);
    s.fill([left, top, w, h], rgb);
    s.text(words, left + 2 * k, top + 2 * k, k, DARK);
}
fn men(kind: &str) -> Option<u32> {
    match kind {
        "man" => Some(OURS),
        "enemy" => Some(ENEMY),
        "civilian" => Some(CIVILIAN),
        "hostage" => Some(HOSTAGE),
        _ => None,
    }
}
/// What the signs say: a letter for a building and for crates of grenades and of rockets, else a word.
fn signs(kind: &str) -> (&'static str, u32) {
    match kind {
        "building" => ("B", BUILDING),
        "enemyVehicle" => ("", ENEMY),
        "grenades" => ("G", CRATE),
        "rockets" => ("R", CRATE),
        "tent" => ("Tent", HOSTAGE),
        "bonus" => ("Prize", CRATE),
        _ => ("", OURS),
    }
}
/// What lies under what: men over signs, the squad over all.
const ORDER: [&str; 11] =
    ["building", "tent", "grenades", "rockets", "bonus", "enemyVehicle", "vehicle", "civilian", "hostage", "enemy", "man"];

/// What the map marks without being asked: the squad and the vehicles it can use.
fn marked(kind: &str, all: bool) -> bool {
    all || matches!(kind, "man" | "vehicle")
}

/// What is on the map, and what the game's picture shows of it in a white frame.
fn draw_marks(s: &mut Sheet, v: &PhaseView, at: &Layout, shown: bool) {
    let (word, scale) = (at.word, at.scale);
    let [left, top, wide, high] = at.map.map(f64::from);
    let x = |x: i32| left + f64::from(x) * scale;
    let y = |y: i32| top + f64::from(y) * scale;
    let k = (word - 1).max(2);
    let within = |n: f64, half: f64, from: f64, room: f64| n.min(from + room - half).max(from + half);
    let mut all: Vec<&Mark> =
        v.marks
            .iter()
            .filter(|m| marked(m.kind, shown))
            .filter(|m| m.x >= -8 && m.y >= 0 && x(m.x + 8) <= left + wide && y(m.y) <= top + high + 2.0)
            .collect();
    all.sort_by_key(|m| ORDER.iter().position(|&kind| kind == m.kind));
    let mut leader = None;
    for m in all {
        let (letter, colour) = signs(m.kind);
        let says = m.word.unwrap_or(letter);
        let half = f64::from(s.width(says, k)) / 2.0 + f64::from(4 * k);
        let mx = within(x(m.x + if m.word.is_some() { 16 } else { 8 }), half, left, wide);
        match men(m.kind) {
            Some(rgb) => {
                let feet = within(y(m.y), f64::from(10 * k), top, high);
                man(s, mx, feet, k, rgb);
                if m.kind == "man" && !v.vehicle && v.leader == Some(Place { x: m.x, y: m.y }) {
                    leader = Some((mx.round() as i32, feet.round() as i32));
                }
            }
            None => sign(s, mx, within(y(m.y) - 8.0 * scale, f64::from(7 * k), top, high), k, says, colour),
        }
    }
    // Neighbouring men can cover each other. Underline the leader last.
    if let Some((x, y)) = leader {
        s.fill([x - 4 * k, y, 8 * k, 4 * k], DARK);
        s.fill([x - 3 * k, y + k, 6 * k, 2 * k], OURS);
    }
    // What the game's picture shows, right of its bar.
    let (x0, y0) = (x(v.view.x + BAR_W - FIELD_X), y(v.view.y));
    let (left_in, top_in) = (x0.max(left), y0.max(top));
    let right = (left + wide).min(x0 + f64::from(SCREEN_W - BAR_W) * scale);
    let bottom = (top + high).min(y0 + f64::from(SCREEN_H) * scale);
    let shown = [left_in, top_in, right - left_in, bottom - top_in].map(|v| v.round() as i32);
    s.frame(shown, (f64::from(word) * 0.75).round().max(2.0) as i32, TEXT);
}

fn draw_figures(s: &mut Sheet, v: &PhaseView, at: &Layout, look: Option<&Look>) {
    let Layout { word, figure, aims, .. } = *at;
    let text = look.map_or(TEXT, |l| rgb(l.text));
    let gap = (f64::from(word) * 1.5).round() as i32;
    let k = (word - 1).max(2);
    // A word over a number; returns the line the number ends on.
    let two = |s: &mut Sheet, b: Rect, words: &str, value: &str, rgb| {
        let top = b[1] + ((b[3] - (word + figure) * SMALL_HIGH - gap) >> 1);
        let fitted = s.fitting(words, b[2], word);
        s.centred(words, b, top + (word - fitted) * SMALL_HIGH / 2, fitted, rgb);
        s.centred(value, b, top + word * SMALL_HIGH + gap, figure, rgb);
        top + word * SMALL_HIGH + gap + figure * SMALL_HIGH
    };
    for (&b, (words, value, rgb)) in at.figures.iter().zip(figures_of(v)) {
        let value = value.to_string();
        let feet = two(s, b, words, &value, text);
        let x = f64::from(b[0]) + f64::from(b[2] - s.width(&value, figure)) / 2.0 - f64::from(5 * figure + k);
        if words == "Buildings" {
            sign(s, x, f64::from(feet) - f64::from(figure * SMALL_HIGH) / 2.0, k, "B", rgb);
        } else {
            man(s, x, f64::from(feet), k, rgb);
        }
    }
    let thick = ((f64::from(word) / 2.0).round() as i32).max(2);
    let throws = [("Grenades", "grenade", v.grenades), ("Rockets", "rocket", v.rockets)];
    for (&b, (words, what, left)) in at.throws.iter().zip(throws) {
        let on = v.armed == Some(what);
        let ink = if let Some(l) = look {
            let edge = (thick / 2).max(1);
            let [x, y, w, h] = b;
            s.frame([x + edge, y + edge, w, h], edge, rgb(l.palette[6]));
            s.frame(b, edge, rgb(l.palette[7]));
            if on {
                s.fill(b, text);
                rgb(l.back)
            } else {
                text
            }
        } else {
            s.fill(b, if on { CHOSEN_BOX } else if left != 0 { BOX } else { BACK });
            s.frame(b, if on { thick * 2 } else { thick }, if on { CHOSEN } else { LINE });
            if on { CHOSEN } else { TEXT }
        };
        two(s, b, words, &left.to_string(), ink);
    }
    for (i, words) in (0..).zip(s.lines(&aim_line(v, v.armed), word, aims[2])) {
        let ink = if v.armed.is_some() { look.map_or(CHOSEN, |l| rgb(l.palette[7])) } else { text };
        s.centred(&words, aims, aims[1] + i * (SMALL_HIGH + 3) * word, word, ink);
    }
}

/// What a tap at a place of the page asks for.
pub fn hit(at: &Layout, x: f32, y: f32) -> Option<Wish> {
    let on = |[left, top, w, h]: Rect| x >= left as f32 && x < (left + w) as f32 && y >= top as f32 && y < (top + h) as f32;
    if let Some(one) = at.throws.iter().position(|&b| on(b)) {
        // By `Heavy`'s numbers.
        return Some(Wish::Press { what: "arm", numbers: [one as i32 + 1, 0] });
    }
    let place = |v: f32, from: i32| ((f64::from(v) - f64::from(from)) / at.scale).round() as i32;
    on(at.map).then(|| Wish::Map { x: place(x, at.map[0]), y: place(y, at.map[1]) })
}

/// The colour of a pixel of a square's picture.
fn dot(picture: &[u8; 256], colours: &[u32], x: usize, y: usize) -> [u8; 4] {
    let c = colours[usize::from(picture[y * 16 + x])];
    [(c >> 16) as u8, (c >> 8) as u8, c as u8, 255]
}

pub struct PhasePages {
    watched: Watched<Reader>,
    look: Option<Look>,
    /// Taps need the precise map and button rectangles measured in the worn font.
    drawn: Rc<RefCell<Option<(i32, Layout)>>>,
    asked: Option<Wish>,
    /// Enemies, hostages, buildings and the other marks are on the map.
    shown: bool,
}

#[derive(Clone, PartialEq)]
pub enum Ask {
    Map,
    /// Show marks or hide them.
    Marks,
}

/// The name in `Kept`.
const MARKS: &str = "marks";

impl PhasePages {
    pub fn new() -> Self {
        PhasePages { watched: Watched::new(Reader::default()), look: None, drawn: Rc::default(), asked: None, shown: false }
    }

    pub fn with_rom(mut self, rom: &[u8]) -> Self {
        self.look = crate::look::read(rom);
        self
    }

    fn phase(&self) -> Option<(&PhaseView, &Ground)> {
        self.watched.seen().and_then(|seen| seen.phase.as_ref().zip(seen.ground.as_deref()))
    }

    /// What the page was last drawn from.
    pub fn seen(&self) -> Option<&Seen> {
        self.watched.seen()
    }
}

impl Game for PhasePages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.0], look: &[crate::look::STYLE] };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.shown = kept.is_on(MARKS, false);
        // Discard the old map and its pending tap even between the regular map reads.
        if self.phase().is_some_and(|(v, _)| Some(v.phase) != current_phase(c.ram)) {
            self.asked = None;
            self.drawn.borrow_mut().take();
            self.watched = Watched::new(Reader::default());
            return;
        }
        self.watched.after_frame(c);
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map")]
    }

    fn pictures(&self, shelf: &mut Shelf<Ask>) {
        let Some((_, g)) = self.phase() else { return };
        for (name, picture) in &g.pictures {
            shelf.add(name, 16, 16, |x, y| dot(picture, &g.colours, x, y));
        }
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut Page<'a, Act<Ask>>) {
        let Some((phase, g)) = self.phase() else {
            p.say("div", &["note"], "Start a phase to see the map.");
            return;
        };
        let pictures: Vec<Option<PictureId>> = g.pictures.iter().map(|(name, _)| room.picture(name)).collect();
        let (drawn, unit, shown, look) = (self.drawn.clone(), room.unit, self.shown, room.look);
        p.el("div", &["phase-all"], |p| {
            p.grip(&["phase"], Act::Do(Ask::Map), move |pen| {
                let mut sheet = Sheet::dressed(pen, look.map_or(BACK, |l| rgb(l.back)), look);
                let at = layout(&sheet, phase, g, unit);
                draw_figures(&mut sheet, phase, &at, look);
                let [left, top, ..] = at.map.map(f64::from);
                let edge = |from: f64, squares: i32| (from + f64::from(squares * SQUARE) * at.scale).round() as f32;
                for (n, &square) in (0..).zip(&g.squares) {
                    let (column, row) = (n % g.columns, n / g.columns);
                    let (x, y) = (edge(left, column), edge(top, row));
                    if let Some(Some(picture)) = pictures.get(square) {
                        pen.picture(*picture, x, y, edge(left, column + 1) - x, edge(top, row + 1) - y);
                    }
                }
                draw_marks(&mut Sheet::dressed_over(pen, look), phase, &at, shown);
                *drawn.borrow_mut() = Some((phase.phase, at));
            });
            let words = if shown { "Hide marks" } else { "Show marks" };
            p.button(&["phase-tap", if shown { "on" } else { "" }], Act::Do(Ask::Marks), |p| p.text(words));
        });
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            MARKS => Now::Chosen(if self.shown { "On" } else { "Off" }.into()),
            _ => Now::Unknown,
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        if ask == Ask::Marks {
            self.shown = !self.shown;
            kept.turn(MARKS, self.shown);
        }
        None
    }

    fn tapped(&mut self, ask: Ask, tap: Tap, kept: &mut Kept) -> Option<&'static str> {
        if ask == Ask::Marks {
            return self.ask(ask, kept);
        }
        self.asked = self.phase().and_then(|(v, _)| {
            let drawn = self.drawn.borrow();
            let (phase, at) = drawn.as_ref()?;
            if *phase != v.phase { return None; }
            hit(at, tap.at[0], tap.at[1])
        });
        None
    }

    fn wish(&mut self) -> Option<Wish> {
        self.asked.take()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_squad_and_its_vehicles_are_marked_until_asked() {
        assert!(!Kept::default().is_on(MARKS, false));
        let marked_of = |all| ORDER.into_iter().filter(|&kind| marked(kind, all)).collect::<Vec<_>>();
        assert_eq!(marked_of(false), ["vehicle", "man"]);
        assert_eq!(marked_of(true), ORDER);
    }
}
