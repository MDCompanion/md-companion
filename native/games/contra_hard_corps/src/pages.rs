// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Contra: Hard Corps: the players' state, and in plain pixels the weapons, the heroes and the ways
//! through the game.

use crate::buttons::WEAPON;
use crate::facts::{is_us, Guardian, Way, BOMB, BOMB_SLOT, HEROES};
use crate::look;
use crate::status::{Player, Reader, Weapons, NO_GAME};
use mdpages::sheet::{part, Rect, Sheet};
use mdpages::ui::{when, Look, Page, Pen, SMALL_HIGH};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wanted, Wish};
use shared::watched::Watched;

const BACK: u32 = 0x0b1018;
const PLATE: u32 = 0x18222f;
const LINE: u32 = 0x4d6480;
const TEXT: u32 = 0xffffff;
/// What he does not hold: still light enough to read.
const AWAY: u32 = 0xa9ccff;
const CHOSEN: u32 = 0xffd21e;
const CHOSEN_BOX: u32 = 0x4a3a00;
const HERE: u32 = 0x155c33;
const HERE_LINE: u32 = 0x6df09a;
const NEAR: u32 = 0xff9d3c;
const FAR: u32 = 0x5fc4ff;
const BLOOD: u32 = 0xff5a4a;
const EMPTY: u32 = 0x05080c;
const DARK: u32 = 0x201400;
/// With the game's look its own colours stand for the ground, plates, lines and words; those with a meaning stay.
const OWN: [u32; 4] = [BACK, PLATE, LINE, TEXT];
const MEANT: [u32; 6] = [AWAY, CHOSEN, HERE_LINE, NEAR, FAR, BLOOD];
const LETTERS: [&str; 5] = ["A", "A", "B", "C", "D"];
/// The harm a second at which a bar is full.
const MOST: i32 = 350;

/// Name in `Kept`: the player's answer to "Show the ways".
const WAYS: &str = "ways";

const STYLE: &str = "
.board { width: 100%; height: 100%; }
.status { overflow-y: auto; height: 100%; font-size: calc(5.2 * var(--mm)); line-height: 1.5; }
.status b { font-weight: bold; }
.players { display: flex; flex-wrap: wrap; gap: calc(2 * var(--mm)); }
.player { flex: 1 1 calc(60 * var(--mm)); border: calc(0.6 * var(--mm)) solid #e04040; border-radius: calc(1.5 * var(--mm)); padding: calc(1.5 * var(--mm)) calc(2.5 * var(--mm)); }
.second { border-color: #4080ff; }
.head { display: flex; align-items: baseline; gap: 0.5em; font-size: calc(6 * var(--mm)); }
.tag { font-weight: bold; color: #ff6060; }
.second .tag { color: #70a0ff; }
.row { display: flex; justify-content: space-between; gap: 1em; }
.weapons { display: flex; flex-wrap: wrap; gap: 0.4em; }
.chip { padding: 0 0.45em; border: 0.1em solid #b8bec6; border-radius: 0.3em; color: #b8bec6; }
.chip.held { font-weight: bold; background: #ffd040; color: #201000; border-color: #ffd040; }
.continues { margin-top: calc(2 * var(--mm)); }
.look .player { background: var(--gs-back); border-radius: 0; }
.look .chip { color: var(--gs-text); border-color: var(--gs-text); border-radius: 0; }
.look .chip.held { color: #201000; border-color: #ffd040; }
";

pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(ways) = record("ways.json") {
        kept.fill(WAYS, if ways == b"true" { "on" } else { "off" });
    }
}

pub struct ContraPages {
    pub watched: Watched<Reader>,
    asked: Option<i32>,
    look: Option<Look>,
    /// The cartridge is the US build, the only one the pages draw for.
    us: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// The weapon of this slot.
    Weapon(i32),
    /// Shows and hides the ways through the game.
    Ways,
}

type P<'a> = Page<'a, Act<Ask>>;

impl ContraPages {
    pub fn new(kept: &Kept) -> ContraPages {
        let reader = Reader { ways: kept.is_on(WAYS, false), ..Reader::default() };
        ContraPages { watched: Watched::new(reader), asked: None, look: None, us: false }
    }

    /// The game's look from its cartridge, so that already the first words wear it.
    pub fn with_rom(mut self, rom: &[u8]) -> ContraPages {
        self.look = look::from_rom(rom);
        self.us = is_us(rom);
        self
    }
}

impl shared::pages::Follows for ContraPages {}

impl Game for ContraPages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.0], look: &[] };
    const FIRST: &'static str = "status";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.watched.after_frame(c);
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            "player-one-shortcuts" => Now::Unknown,
            _ if !self.us => Now::Absent,
            "show-ways" => Now::Chosen(if self.watched.view.ways { "On" } else { "Off" }.into()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        [("status", "Status"), ("weapons", "Weapons"), ("heroes", "Heroes"), ("ways", "Ways")].map(|(id, title)| Entry::new(id, title)).into()
    }

    fn wanted(&self) -> Option<Wanted> {
        let more = self.watched.seen()?.pages.as_ref()?;
        let page = if more.choosing.is_some() {
            "heroes"
        } else if more.weapons.is_some() {
            "weapons"
        } else {
            // Between two stages.
            return Some(Wanted::STAY);
        };
        Some(Wanted { page, scene: "" })
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let note = |p: &mut P, words: &str| p.el("div", &["status"], |p| p.say("div", &[], words));
        let Some(seen) = self.watched.seen() else { return note(p, NO_GAME) };
        let (unit, look) = (room.unit, room.look);
        let without = seen.note.unwrap_or("");
        let weapons = seen.pages.as_ref().and_then(|more| more.weapons.as_ref());
        match (id, &seen.pages) {
            ("weapons", _) => match weapons {
                Some(v) => {
                    let taken = rows_of(v.held).into_iter().filter(|slot| v.taps && v.held & 1 << slot != 0);
                    p.board(&["board"], taken.map(|slot| Act::Do(Ask::Weapon(slot))), move |pen| draw_weapons(pen, v, unit, look));
                }
                None => note(p, seen.note.unwrap_or("Out of lives.")),
            },
            ("heroes", Some(more)) => {
                let mine = || weapons.map(|w| w.hero).into_iter().collect();
                let chosen: Vec<i32> = more.choosing.clone().unwrap_or_else(mine);
                p.board(&["board"], [], move |pen| draw_heroes(pen, &chosen, unit, look));
            }
            ("ways", Some(more)) => {
                p.board(&["board"], [Act::Do(Ask::Ways)], move |pen| draw_ways(pen, more.way.as_ref(), more.ways, unit, look));
            }
            ("status", _) => match &seen.players {
                Some(players) => p.el("div", &["status"], |p| {
                    p.el("div", &["players"], |p| players.iter().for_each(|one| card(p, one)));
                    row(p, "continues", "Continues left", seen.continues.unwrap_or(0));
                }),
                None => note(p, without),
            },
            _ => note(p, without),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Weapon(slot) => {
                self.asked = Some(slot);
                self.watched.view.wanted = Some(slot);
            }
            Ask::Ways => {
                let ways = !self.watched.view.ways;
                self.watched.view.ways = ways;
                if let Some(more) = self.watched.seen_mut().and_then(|seen| seen.pages.as_mut()) {
                    more.ways = ways;
                }
                kept.turn(WAYS, ways);
            }
        }
        None
    }

    fn wish(&mut self) -> Option<Wish> {
        self.asked.take().map(|slot| Wish::Press { what: WEAPON, numbers: [slot, 0] })
    }

    fn came(&mut self, _said: &[String], busy: bool) {
        if !busy {
            self.watched.view.wanted = None;
        }
    }
}

fn row(p: &mut P, class: &'static str, words: &str, count: i32) {
    p.el("div", &["row", class], |p| {
        p.text(words);
        p.say("b", &[], &count.to_string());
    });
}

fn card(p: &mut P, one: &Player) {
    p.el("section", &["player", when(one.player == 2, "second")], |p| {
        p.el("div", &["head"], |p| {
            p.say("span", &["tag"], &format!("{}P", one.player));
            p.say("b", &[], &one.character);
        });
        row(p, "", "Lives", one.lives);
        p.say("div", &["row"], "Weapons");
        p.el("div", &["weapons"], |p| {
            for weapon in &one.weapons {
                p.say("span", &["chip", when(weapon.held, "held")], weapon.r#box);
            }
        });
        p.el("div", &["row"], |p| {
            p.text("Bombs");
            let class: &[&str] = if one.bombs.held { &["chip", "held"] } else { &[] };
            p.say("b", class, &one.bombs.count.to_string());
        });
    });
}

/// Screen pixels to a pixel of a letter, for about Size 4 on a handheld's second screen, less where the page is small.
fn letters(s: &Sheet, unit: f32) -> i32 {
    mdpages::sheet::letters(unit).min(s.w / 300).min(s.h / 225).max(1)
}

/// The part of `whole`, in pixels.
fn share(whole: i32, times: f32) -> i32 {
    (whole as f32 * times).round() as i32
}

/// Where a line of letters begins to stand in the middle of a row.
fn middle(y: i32, high: i32, k: i32) -> i32 {
    y + ((high - SMALL_HIGH * k) >> 1)
}

fn bar(s: &mut Sheet, [x, y, w, h]: Rect, count: i32, full: i32, rgb: u32) {
    s.fill([x, y, w, h], EMPTY);
    s.fill([x, y, share(w, (count as f32 / full as f32).clamp(0.0, 1.0)), h], rgb);
}

/// The rows of the page, by slot: the first gun is there only while no weapon has taken its box.
fn rows_of(held: i32) -> Vec<i32> {
    (if held & 1 != 0 { 0 } else { 1 }..=BOMB_SLOT).collect()
}

fn draw_guardians(s: &mut Sheet, v: &Weapons, [_, from, _, high]: Rect, k: i32) {
    let pad = k * 3;
    let gun = HEROES[v.hero as usize].weapons.get(v.hand as usize);
    let each = high / v.guardians.len() as i32;
    let big = v.guardians.len() == 1;
    for (i, &Guardian { left, full }) in (0..).zip(&v.guardians) {
        let y = from + i * each;
        let n = if big { k * 2 } else { part(k, 1.5) };
        let count = format!("{left} of {full}");
        let name = if big { "Guardian".into() } else { format!("Guardian {}", i + 1) };
        s.text(&name, pad, y + pad + (n - k) * SMALL_HIGH, k, TEXT);
        s.text(&count, s.w - pad - s.width(&count, n), y + pad, n, TEXT);
        let top = y + pad * 2 + n * SMALL_HIGH;
        let gun = gun.filter(|_| big);
        let foot = if gun.is_some() { SMALL_HIGH * k + pad } else { 0 };
        bar(s, [pad, top, s.w - pad * 2, (each - (top - y) - pad - foot).max(k * 2)], left, full, BLOOD);
        if let Some(gun) = gun {
            let harm = if v.both { gun.two } else { gun.one }[0];
            let seconds = (left + harm - 1) / harm;
            let words = format!("{}, close up, about {seconds} second{}", gun.name, if seconds == 1 { "" } else { "s" });
            s.text(&words, pad, y + each - foot, k, NEAR);
        }
    }
}

fn draw_weapons(pen: &mut Pen, v: &Weapons, unit: f32, look: Option<&Look>) {
    let s = &mut Sheet::inked(pen, OWN, &MEANT, look);
    let k = letters(s, unit);
    let pad = k * 3;
    let hero = &HEROES[v.hero as usize];
    let head = SMALL_HIGH * k * 2 + pad * 3;
    let foot = share(s.h, 0.23);
    let rows = rows_of(v.held);
    let high = (s.h - head - foot) / rows.len() as i32;
    let badge = share(s.w, 0.075);
    let far = s.w - share(s.w, 0.19);
    let near = far - share(s.w, 0.19);
    let hit = near - share(s.w, 0.12);
    let wide = share(s.w, 0.17);
    s.text(hero.name, pad, pad, k * 2, TEXT);
    let columns = [(hit, ["Harm", "a hit"], TEXT), (near, ["a second", "close up"], NEAR), (far, ["a second", "far off"], FAR)];
    for (x, [above, below], rgb) in columns {
        s.text(above, x, pad, k, rgb);
        s.text(below, x, pad * 2 + SMALL_HIGH * k, k, rgb);
    }
    let mut spots = 0..;
    for (i, &slot) in (0..).zip(&rows) {
        let at @ [_, y, w, h] = [0, head + i * high, s.w, high - k];
        let bomb = slot == BOMB_SLOT;
        let weapon = if bomb { &BOMB } else { &hero.weapons[slot as usize] };
        let has = v.held & 1 << slot != 0;
        let in_hand = v.hand == slot;
        let flies = v.cases.contains(&slot);
        s.fill(at, if flies { HERE } else if in_hand { CHOSEN_BOX } else { PLATE });
        let square = [pad, y + k * 2, badge - pad, h - k * 4];
        if has {
            s.fill(square, if in_hand { CHOSEN } else { LINE });
        } else {
            s.frame(square, k, LINE);
        }
        let mark = LETTERS.get(slot as usize).map_or_else(|| v.bombs.to_string(), |letter| letter.to_string());
        let m = part(k, 1.75);
        let ink = if !has { AWAY } else if in_hand { DARK } else { TEXT };
        s.centred(&mark, square, middle(square[1], square[3], m), m, ink);
        let colour = if in_hand { CHOSEN } else if has { TEXT } else { AWAY };
        let room = hit - badge - pad * 2;
        let n = s.fitting(weapon.name, room, part(k, 1.25));
        // A bomb is one more. A weapon he has already is worth points only.
        let does = match (flies, bomb, has) {
            (false, ..) => weapon.does,
            (_, true, _) => "Flying now, one more",
            (_, _, true) => "Flying now, only points",
            _ => "Flying now, new",
        };
        let from = y + ((h - SMALL_HIGH * (n + k) - pad) >> 1);
        s.text(weapon.name, badge + pad, from, n, colour);
        s.say(does, badge + pad, from + SMALL_HIGH * n + pad, room, k, if flies { HERE_LINE } else { colour });
        let figure = part(k, 1.5);
        let top = y + ((h - SMALL_HIGH * figure - k * 5) >> 1);
        s.text(&v.hits.get(slot as usize).unwrap_or(&0).to_string(), hit, top, figure, colour);
        let harm = if v.both { weapon.two } else { weapon.one };
        if bomb {
            s.say(&format!("About {} each", harm[0]), near, middle(y, h, k), w - near - pad, k, colour);
        } else {
            for (x, count, rgb) in [(near, harm[0], NEAR), (far, harm[1], FAR)] {
                s.text(&count.to_string(), x, top, figure, colour);
                bar(s, [x, top + SMALL_HIGH * figure + k * 2, wide, k * 3], count, MOST, rgb);
            }
        }
        // A pending tap belongs to player 1, who may have lost the weapon or dropped out.
        let can_tap = has && v.taps;
        if in_hand || (can_tap && v.wanted == slot) {
            s.frame(at, k, if in_hand { CHOSEN } else { TEXT });
        }
        if can_tap {
            s.spot(spots.next().unwrap_or(0), at);
        }
    }
    let below = [0, s.h - foot, s.w, foot];
    if !v.guardians.is_empty() {
        return draw_guardians(s, v, below, k);
    }
    let words = [
        if v.taps { "Tap a weapon you have to take it in hand." } else { "Player 2's weapons." },
        "Losing a life loses the weapon in hand,",
        "unless you have the Tweak that keeps it.",
    ];
    for (i, line) in (0..).zip(words) {
        s.centred(line, below, below[1] + pad * 2 + i * (SMALL_HIGH * k + pad * 2), k, TEXT);
    }
}

/// The four heroes side by side; `chosen` are the ones under the players' marks.
fn draw_heroes(pen: &mut Pen, chosen: &[i32], unit: f32, look: Option<&Look>) {
    let s = &mut Sheet::inked(pen, OWN, &MEANT, look);
    let k = letters(s, unit);
    let pad = k * 2;
    let line = SMALL_HIGH * k + k * 2;
    let wide = s.w / HEROES.len() as i32;
    let foot = line * 2 + pad * 2;
    let top = SMALL_HIGH * k * 2 + pad * 3;
    let facts = line * 3 + pad;
    let each = (s.h - foot - top - facts) / 4;
    for (i, hero) in (0..).zip(&HEROES) {
        let at = [i * wide + (k >> 1), 0, wide - k, s.h - foot];
        let on = chosen.contains(&i);
        s.fill(at, if on { CHOSEN_BOX } else { PLATE });
        s.centred(hero.name, at, pad * 2, k * 2, if on { CHOSEN } else { TEXT });
        let (x, inside) = (at[0] + pad, at[2] - pad * 2);
        let mut y = top;
        for (words, usual) in [(hero.size, "Normal"), (hero.moves, "One jump")] {
            for own in s.lines(words, k, inside) {
                s.centred(&own, at, y, k, if words == usual { TEXT } else { CHOSEN });
                y += line;
            }
        }
        for (n, weapon) in (0..).zip(&hero.weapons[1..]) {
            let y = top + facts + n * each;
            s.fill([at[0], y, at[2], (k >> 1).max(1)], LINE);
            let letter = LETTERS[n as usize + 1];
            let after = s.width(letter, k) + 4 * k;
            s.text(letter, x, y + pad, k, CHOSEN);
            for (l, words) in (0..).zip(s.lines(weapon.name, k, inside - after)) {
                s.text(&words, x + after, y + pad + l * line, k, TEXT);
            }
            let low = y + each - k * 3 - pad;
            let half = (inside - pad) / 2;
            for (side, (harm, rgb)) in (0..).zip(weapon.one.into_iter().zip([NEAR, FAR])) {
                let x = x + side * (half + pad);
                s.text(&harm.to_string(), x, low - SMALL_HIGH * k - k, k, rgb);
                bar(s, [x, low, half, k * 3], harm, MOST, rgb);
            }
        }
        if on {
            s.frame(at, k, CHOSEN);
        }
    }
    let y = s.h - foot + pad;
    let mut x = pad;
    let key = [("Harm a second", TEXT), ("close up,", NEAR), ("far off.", FAR), ("You find A to D on the way.", TEXT)];
    let long = |n: i32| key.iter().map(|(words, _)| s.width(words, n) + 4 * n).sum::<i32>() - 4 * n;
    // The game's own letters are wider.
    let n = if look.is_some() { (1..=k).rev().find(|&n| long(n) <= s.w - pad).unwrap_or(1) } else { k };
    for (words, rgb) in key {
        s.text(words, x, y, n, rgb);
        x += s.width(words, n) + 4 * n;
    }
    s.say("All run and slide alike, and start with the same gun.", pad, y + line, s.w - pad * 2, k, TEXT);
}

struct Road {
    first: &'static str,
    part: &'static str,
    choice: &'static str,
    place: &'static str,
    ends: &'static str,
}

const ROADS: [Road; 4] = [
    Road {
        first: "highway",
        part: "nest",
        choice: "Fight on",
        place: "The alien nest",
        ends: "You destroy the alien and get out.",
    },
    Road {
        first: "highway",
        part: "station",
        choice: "Surrender",
        place: "The space station",
        ends: "You save the Earth and die up there.",
    },
    Road {
        first: "research",
        part: "base",
        choice: "Fight on",
        place: "The sea and the island base",
        ends: "Refuse the colonel and go home a hero. Join him and it is game over.",
    },
    Road {
        first: "research",
        part: "train",
        choice: "Surrender",
        place: "The army train",
        ends: "You beat the colonel and ride home.",
    },
];

const ARENA: [&str; 2] =
    ["Hidden door in the shaft of the junkyard, to arena fights.", "They end the game too. You are lost in the past."];

/// The ways show only when asked for.
fn draw_ways(pen: &mut Pen, way: Option<&Way>, shown: bool, unit: f32, look: Option<&Look>) {
    let s = &mut Sheet::inked(pen, OWN, &MEANT, look);
    let most = letters(s, unit);
    if !shown {
        return ask_for_ways(s, most);
    }
    // On a low page the letters shrink until the longest road is there to its last word.
    let k = (1..=most).rev().find(|&k| roads_at(k) + road_high(s, k) <= s.h).unwrap_or(1);
    ways(s, way, k);
}

fn button(s: &mut Sheet, words: &str, x: impl Fn(i32) -> i32, y: i32, k: i32, n: i32) -> Rect {
    let pad = k * 3;
    let w = s.width(words, n) + pad * 6;
    let at = [x(w), y, w, SMALL_HIGH * n + pad * 4];
    s.fill(at, LINE);
    s.frame(at, k, TEXT);
    s.centred(words, at, middle(y, at[3], n), n, TEXT);
    s.spot(0, at);
    at
}

fn ask_for_ways(s: &mut Sheet, k: i32) {
    let page = [0, 0, s.w, s.h];
    let words = ["Your choices lead to other stages", "and to six endings.", "This page tells all of them."];
    for (i, words) in (0..).zip(words) {
        s.centred(words, page, share(s.h, 0.24) + i * (SMALL_HIGH * k + k * 5), k, TEXT);
    }
    let w = s.w;
    button(s, "Show the ways", |own| (w - own) >> 1, share(s.h, 0.56), k, part(k, 1.5));
}

/// The space between two boxes of the ways, a line of letters, the height of a box of one line and of one with two.
fn measures(k: i32) -> [i32; 4] {
    let line = SMALL_HIGH * k + k * 2;
    [k * 2, line, SMALL_HIGH * k + k * 12, line * 2 + k * 12]
}

/// The height at which the four roads begin.
fn roads_at(k: i32) -> i32 {
    let [gap, line, row, two] = measures(k);
    row * 2 + two * 2 + line + gap * 5
}

/// What a road says, with its colour; the width of its box is a quarter of the page.
fn road_words(s: &Sheet, k: i32, road: &Road) -> [(Vec<String>, u32); 4] {
    let inside = (s.w - k * 6) / 4 - k * 4;
    let after = if road.first == "highway" { "After Joe" } else { "After the center" };
    [(after, TEXT), (road.choice, NEAR), (&format!("5. {}", road.place), TEXT), (road.ends, HERE_LINE)]
        .map(|(words, rgb)| (s.lines(words, k, inside), rgb))
}

fn road_high(s: &Sheet, k: i32) -> i32 {
    let [_, line, ..] = measures(k);
    let high = |road: &Road| road_words(s, k, road).iter().map(|(words, _)| words.len() as i32 * line + k * 2).sum::<i32>();
    k * 3 + ROADS.iter().map(high).max().unwrap_or(0)
}

fn ways(s: &mut Sheet, way: Option<&Way>, k: i32) {
    let [gap, line, row, two] = measures(k);
    let here = |part: &str| way.is_some_and(|w| w.part == part);
    let first = way.and_then(|w| w.first);
    let open = |road: &str| first.is_none_or(|first| first == road);
    let place = |s: &mut Sheet, at: Rect, words: &[&str], here: bool, open: bool| {
        s.fill(at, if here { CHOSEN_BOX } else { PLATE });
        s.frame(at, if here { k } else { (k >> 1).max(1) }, if here { CHOSEN } else { LINE });
        let y = at[1] + ((at[3] - line * words.len() as i32 + k * 2) >> 1);
        for (i, words) in (0..).zip(words) {
            s.centred(words, at, y + i * line, k, if here { CHOSEN } else if open { TEXT } else { AWAY });
        }
    };
    let w = s.w;
    let hide = button(s, "Hide", |own| w - own, 0, k, k);
    let half = (w - gap) >> 1;
    let right = half + gap;
    place(s, [0, 0, hide[0] - gap, row], &["1. The city. Then you choose"], here("city"), true);
    let mut y = row + gap;
    place(s, [0, y, half, two], &["Chase Joe", "2. The highway"], here("highway"), open("highway"));
    place(s, [right, y, half, two], &["Save the center", "2. The way to the center"], here("research"), open("research"));
    y += two + gap;
    place(s, [0, y, half, row], &["3. The junkyard"], here("junkyard"), true);
    place(s, [right, y, half, row], &["4. The jungle"], here("jungle"), true);
    y += row + gap;
    if ARENA.iter().any(|words| s.width(words, k) > w) {
        let words: Vec<String> = ARENA.iter().flat_map(|words| s.lines(words, k, w - k * 6)).collect();
        let words: Vec<&str> = words.iter().map(String::as_str).collect();
        place(s, [0, y, w, line * 3 + k * 6], &words, here("arena"), true);
    } else {
        place(s, [0, y, w, two], &ARENA, here("arena"), true);
    }
    y += two + gap;
    s.centred("At the end of the jungle you choose again", [0, y, w, line], y + k, k, TEXT);
    y += line + gap;
    let quarter = (w - gap * 3) / 4;
    for (i, road) in (0..).zip(&ROADS) {
        let at = [i * (quarter + gap), y, quarter, s.h - y];
        let here = here(road.part);
        s.fill(at, if here { CHOSEN_BOX } else { PLATE });
        s.frame(at, if here { k } else { (k >> 1).max(1) }, if here { CHOSEN } else { LINE });
        let mut y = y + k * 3;
        for (words, rgb) in road_words(s, k, road) {
            for words in words {
                s.centred(&words, at, y, k, if open(road.first) { rgb } else { AWAY });
                y += line;
            }
            y += k * 2;
        }
    }
}
