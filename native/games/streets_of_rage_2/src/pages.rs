// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Streets of Rage 2: the player's state, and in plain pixels the foes, the moves and the fighters.

use crate::facts::{Fighter, Foe, Id, Weapon, What, FIGHTERS, MOVES, PRICE};
use crate::look;
use crate::status::{Reader, Side, Street};
use mdpages::sheet::{part, Rect, Sheet};
use mdpages::ui::{Look, Page, Pen, SMALL_HIGH};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wanted};
use shared::streetpages::{self, Beside};
use shared::watched::Watched;

const BACK: u32 = 0x0b1018;
const PLATE: u32 = 0x18222f;
const LINE: u32 = 0x4d6480;
const TEXT: u32 = 0xffffff;
const CHOSEN: u32 = 0xffd21e;
const CHOSEN_BOX: u32 = 0x4a3a00;
const BEST: u32 = 0x6df09a;
const HARM: u32 = 0xff9d3c;
const BLOOD: u32 = 0xff5a4a;
const EMPTY: u32 = 0x05080c;
/// The two players' marks.
const PLAYER: [u32; 2] = [0xff8f80, 0x8fb8ff];
/// What the look's colours take the place of, and what the pages mean something by.
const OWN: [u32; 4] = [BACK, PLATE, LINE, TEXT];
const MEANT: [u32; 6] = [CHOSEN, BEST, HARM, BLOOD, PLAYER[0], PLAYER[1]];

const STYLE: &str = ".board { width: 100%; height: 100%; }";
/// Name in `Kept`: the player's answer to "How to beat it".
const HELP: &str = "help";

pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(help) = record("help.json") {
        kept.fill(HELP, if help == b"true" { "on" } else { "off" });
    }
}

pub struct FightPages {
    pub watched: Watched<Reader>,
    look: Option<Look>,
}

/// Shows and hides how a guardian is beaten.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Help;

type P<'a> = Page<'a, Act<Help>>;

impl FightPages {
    pub fn new(kept: &Kept) -> FightPages {
        FightPages { watched: Watched::new(Reader { help: kept.is_on(HELP, false), ..Reader::default() }), look: None }
    }

    /// The game's look from its cartridge, so that already the first words wear it.
    pub fn with_rom(mut self, rom: &[u8]) -> FightPages {
        self.look = look::from_rom(rom);
        self
    }
}

impl shared::pages::Follows for FightPages {}

impl Game for FightPages {
    type Ask = Help;

    const STYLE: Style = Style { sheets: &[streetpages::STYLE, STYLE], letters: [5.0, 5.0], look: &[] };
    const FIRST: &'static str = "foes";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.watched.after_frame(c);
    }

    fn beside(&mut self, sides: [i32; 2], figures: &[i32]) {
        self.watched.view.beside = Beside { sides, figures: figures.to_vec() };
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.watched.view.forget();
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            "help" => Now::Chosen(if self.watched.view.help { "On" } else { "Off" }.into()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        [("status", "Status"), ("foes", "Foes"), ("moves", "Moves"), ("fighters", "Fighters")].map(|(id, title)| Entry::new(id, title)).into()
    }

    fn wanted(&self) -> Option<Wanted> {
        let seen = self.watched.seen()?;
        let fight = seen.street.as_ref().is_some_and(|s| !s.foes.is_empty());
        let page = if seen.choosing.is_some() { "fighters" } else { fight.then_some("foes")? };
        Some(Wanted { page, scene: "" })
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        // Nothing is seen before the game's first frame; the pages then say what they wait for.
        let seen = self.watched.seen();
        let (unit, look) = (room.unit, room.look);
        match (id, seen.and_then(|seen| seen.street.as_ref())) {
            ("status", _) => streetpages::status(p, seen.and_then(|seen| seen.status.as_ref())),
            ("fighters", street) => {
                let mine = || street.iter().flat_map(|s| &s.sides).map(|side| side.fighter).collect();
                let chosen: Vec<usize> = seen.and_then(|seen| seen.choosing.clone()).unwrap_or_else(mine);
                p.board(&["board"], [], move |pen| fighters(pen, &chosen, unit, look));
            }
            (_, None) => p.say("div", &["street"], "Enter a stage."),
            ("moves", Some(street)) => p.board(&["board"], [], move |pen| moves(pen, &street.sides, unit, look)),
            (_, Some(street)) => p.board(&["board"], [Act::Do(Help)], move |pen| foes(pen, street, unit, look)),
        }
    }

    fn ask(&mut self, _ask: Help, kept: &mut Kept) -> Option<&'static str> {
        let help = !self.watched.view.help;
        self.watched.view.help = help;
        if let Some(street) = self.watched.seen_mut().and_then(|seen| seen.street.as_mut()) {
            street.help = help;
        }
        kept.turn(HELP, help);
        None
    }
}

/// Screen pixels to a pixel of a letter, for about Size 4 on a handheld's second screen, less where the page is small.
fn letters(s: &Sheet, unit: f32) -> i32 {
    mdpages::sheet::letters(unit).min(s.w / 300).min(s.h / 205).max(1)
}

/// The height at which a line of letters stands in the middle of a row.
fn middle(y: i32, high: i32, k: i32) -> i32 {
    y + ((high - SMALL_HIGH * k) >> 1)
}

fn cost() -> String {
    format!("Normally {PRICE} HP on hit for Special, hit or miss for Forward.")
}

/// One scale for all the words of a column in the game's letters. In the small font each line has its own.
fn even<'a>(s: &Sheet, look: Option<&Look>, words: impl Iterator<Item = &'a str>, wide: i32, k: i32) -> i32 {
    look.and_then(|_| words.map(|words| s.fitting(words, wide, k)).min()).unwrap_or(k)
}

/// What the special moves cost, on more lines in the game's wider letters.
fn cost_lines(s: &Sheet, look: Option<&Look>, wide: i32, k: i32) -> Vec<String> {
    if look.is_some() { s.lines(&cost(), k, wide) } else { vec![cost()] }
}

type Figure = (&'static str, Box<dyn Fn(&Fighter) -> i32>);

/// The four side by side; `chosen` holds the fighter under each player's mark.
fn fighters(pen: &mut Pen, chosen: &[usize], unit: f32, look: Option<&Look>) {
    let s = &mut Sheet::inked(pen, OWN, &MEANT, look);
    let k = letters(s, unit);
    let pad = k * 2;
    let mut figures: Vec<Figure> = vec![
        ("Walks in a second", Box::new(|f| f.walk)),
        ("Jumps up", Box::new(|f| f.jump)),
        ("Reach of a blow", Box::new(|f| f.reach)),
    ];
    let own = figures.len();
    figures.extend(MOVES.iter().map(|m| (m.name, Box::new(|f: &Fighter| f.harm[m.id as usize]) as Box<dyn Fn(&Fighter) -> i32>)));
    let head = SMALL_HIGH * k * 2 + pad * 2;
    let costs = cost_lines(s, look, s.w - pad * 2, k);
    let foot = (SMALL_HIGH * k + pad) * costs.len() as i32 + pad;
    let high = (s.h - head - foot) / (figures.len() as i32 + 1);
    let first = (s.w as f32 * 0.36).round() as i32;
    let wide = (s.w - first) / FIGHTERS.len() as i32;
    let column = |i: usize| first + i as i32 * wide;
    for (i, f) in FIGHTERS.iter().enumerate() {
        let at = [column(i), 0, wide - k, s.h - foot];
        let on = chosen.contains(&i);
        // In the game's look the frame alone marks the chosen one: the brown is not the game's.
        s.fill(at, if on && look.is_none() { CHOSEN_BOX } else { PLATE });
        let n = s.fitting("Skate", at[2] - pad * 2, k * 2);
        s.centred(f.name, at, head - pad - SMALL_HIGH * n, n, if on { CHOSEN } else { TEXT });
        if on {
            s.frame(at, k, CHOSEN);
        }
    }
    let small = even(s, look, figures.iter().map(|f| f.0), first - pad * 2, k);
    let mut y = head;
    for (n, (name, of)) in figures.iter().enumerate() {
        if n == own {
            s.text("Harm of", pad, middle(y, high, k), k, HARM);
            s.fill([0, y, s.w, (k >> 1).max(1)], LINE);
            y += high;
        }
        let at = middle(y, high, k);
        s.text(name, pad, middle(y, high, small), small, TEXT);
        let all = FIGHTERS.iter().map(of);
        let best = all.clone().max();
        for (i, figure) in all.enumerate() {
            s.centred(&figure.to_string(), [column(i), y, wide - k, high], at, k, if Some(figure) == best { BEST } else { TEXT });
        }
        y += high;
    }
    for (i, words) in (0..).zip(&costs) {
        s.say(words, pad, s.h - foot + pad + i * (SMALL_HIGH * k + pad), s.w - pad * 2, k, TEXT);
    }
}

fn weapon_words(w: &Weapon) -> String {
    let harm = if w.harm != 0 { format!("{} a blow", w.harm) } else { "throw it".into() };
    let falls = match w.falls {
        0 => "gone at the next fall".into(),
        1 => "may fall 1 more time".into(),
        n => format!("may fall {n} more times"),
    };
    format!("{}: {harm}, {falls}", w.name)
}

/// Every move of the fighter in hand; with two players both.
fn moves(pen: &mut Pen, sides: &[Side], unit: f32, look: Option<&Look>) {
    let s = &mut Sheet::inked(pen, OWN, &MEANT, look);
    let k = letters(s, unit);
    let pad = k * 2;
    let two = sides.len() > 1;
    let armed: Vec<(&Side, &Weapon)> = sides.iter().filter_map(|p| Some((p, p.weapon.as_ref()?))).collect();
    let line = SMALL_HIGH * k + pad * 2;
    let head = SMALL_HIGH * k * 2 + pad * 2;
    let costs = cost_lines(s, look, s.w - pad * 2, k);
    let foot = line * (costs.len() + armed.len()) as i32;
    let high = (s.h - head - foot) / MOVES.len() as i32;
    let column = (s.w as f32 * 0.15).round() as i32;
    let press = (s.w as f32 * 0.34).round() as i32;
    let end = s.w - column * sides.len() as i32;
    let title = if two { "Moves" } else { sides.first().map_or("", |p| FIGHTERS[p.fighter].name) };
    s.text(title, pad, pad, k * 2, CHOSEN);
    for (x, p) in (end..).step_by(column.max(1) as usize).zip(sides) {
        let (name, most, colour) = if two { (FIGHTERS[p.fighter].name, part(k, 1.5), PLAYER[p.player]) } else { ("Harm", k, HARM) };
        let n = s.fitting(name, column - pad, most);
        s.centred(name, [x, 0, column, head], head - pad - SMALL_HIGH * n, n, colour);
    }
    let names = even(s, look, MOVES.iter().map(|m| m.name), press - pad * 2, k);
    let presses = even(s, look, MOVES.iter().map(|m| m.press), end - press - pad, k);
    for (n, m) in (0..).zip(&MOVES) {
        let y = head + n * high;
        s.fill([0, y, s.w, high - (k >> 1).max(1)], PLATE);
        s.say(m.name, pad, middle(y, high, names), press - pad * 2, names, TEXT);
        s.say(m.press, press, middle(y, high, presses), end - press - pad, presses, CHOSEN);
        for (x, p) in (end..).step_by(column.max(1) as usize).zip(sides) {
            let big = part(k, 1.25);
            s.centred(&FIGHTERS[p.fighter].harm[m.id as usize].to_string(), [x, y, column, high], middle(y, high, big), big, HARM);
        }
    }
    let mut y = s.h - foot + pad;
    for (p, weapon) in armed {
        let whose = if two { format!("{}'s ", FIGHTERS[p.fighter].name) } else { String::new() };
        s.say(&format!("{whose}{}", weapon_words(weapon)), pad, y, s.w - pad * 2, k, BEST);
        y += line;
    }
    for words in &costs {
        s.say(words, pad, y, s.w - pad * 2, k, TEXT);
        y += line;
    }
}

/// What helps against a guardian, from the figures of the two.
fn help_against(foe: &Foe, fighter: &Fighter) -> Vec<String> {
    let harm = |id: Id| fighter.harm[id as usize];
    let mut best = [Id::Forward, Id::Dash, Id::Throw, Id::Charge];
    best.sort_by_key(|&id| -harm(id));
    let best = best[..2].iter().map(|&id| {
        let times = (foe.left + harm(id) - 1) / harm(id);
        format!("{} {}", MOVES[id as usize].name, if times == 1 { "once".into() } else { format!("{times} times") })
    });
    let mut out = vec![format!("Beats it: {}.", best.collect::<Vec<_>>().join(" or "))];
    if foe.reach >= fighter.reach {
        out.push(format!("It reaches {}, your fist {}: do not wait for it.", foe.reach, fighter.reach));
    } else if foe.reach != 0 {
        out.push(format!("Your fist reaches {}, its blows {}: strike first.", fighter.reach, foe.reach));
    }
    out.push("Blows miss off your line: step up or down.".into());
    out.push("While your special runs nothing can hit you.".into());
    out
}

fn foes(pen: &mut Pen, v: &Street, unit: f32, look: Option<&Look>) {
    let s = &mut Sheet::inked(pen, OWN, &MEANT, look);
    let k = letters(s, unit);
    let pad = k * 3;
    let line = SMALL_HIGH * k + pad;
    let inner = s.w - pad * 2;
    let guardian = v.foes.iter().find(|f| f.guardian);

    // At the foot: what lies about and what is in the hands.
    let held = v.sides.iter().filter_map(|p| {
        let whose = if v.sides.len() > 1 { format!("{}: ", FIGHTERS[p.fighter].name) } else { "In hand. ".into() };
        Some((format!("{whose}{}", weapon_words(p.weapon.as_ref()?)), BEST))
    });
    let lying = v.ground.iter().filter(|g| v.help || !g.is_life()).take(3).map(|g| {
        let what = match &g.what {
            What::Thing(words) => words.to_string(),
            What::Weapon(weapon) => weapon_words(weapon),
        };
        (format!("On the {}: {what}", g.r#where), CHOSEN)
    });
    let low: Vec<(String, u32)> = held.chain(lying).collect();
    let foot = if low.is_empty() { 0 } else { low.len() as i32 * line + pad };
    for (i, (words, colour)) in (0..).zip(&low) {
        s.say(words, pad, s.h - foot + pad + i * line, inner, k, *colour);
    }

    let mut bottom = s.h - foot;
    if guardian.is_some() || v.ground.iter().any(|g| g.is_life()) {
        let words = match guardian {
            _ if v.help => "Hide",
            Some(_) => "How to beat it",
            None => "Show what is hidden",
        };
        let against = guardian.filter(|_| v.help);
        let lines = against.map_or(Vec::new(), |g| help_against(g, &FIGHTERS[v.sides.first().map_or(0, |p| p.fighter)]));
        let h = SMALL_HIGH * k + pad * 3;
        bottom -= h + lines.len() as i32 * line + pad;
        let w = s.width(words, k) + pad * 6;
        let button: Rect = [if v.help { s.w - w } else { (s.w - w) >> 1 }, bottom + pad, w, h];
        s.fill(button, LINE);
        s.frame(button, k, TEXT);
        let at = middle(button[1], h, k);
        s.centred(words, button, at, k, TEXT);
        s.spot(0, button);
        if let Some(g) = against {
            s.text(&format!("Against {}", g.name), pad, at, k, CHOSEN);
        }
        for (i, words) in (0..).zip(&lines) {
            s.say(words, pad, button[1] + h + pad + i * line, inner, k, TEXT);
        }
    }
    if v.foes.is_empty() {
        return s.centred("No foes listed.", [0, 0, s.w, bottom], middle(0, bottom, k), k, TEXT);
    }
    // A guardian takes the room of two, and no row grows past a fifth of the page.
    let rows = |f: &Foe| if f.guardian { 2 } else { 1 };
    let row = (bottom / v.foes.iter().map(rows).sum::<i32>()).min(s.h / 5);
    let mut y = 0;
    for f in &v.foes {
        let high = row * rows(f);
        s.fill([0, y, s.w, high - k], PLATE);
        if f.guardian {
            s.frame([0, y, s.w, high - k], k, BLOOD);
        }
        let big = if f.guardian { k * 2 } else { part(k, 1.5) }.min((high - pad * 3) / 2 / SMALL_HIGH).max(1);
        s.text(&f.name, pad, y + pad, big, if f.guardian { CHOSEN } else { TEXT });
        let count = if f.left == f.full { f.left.to_string() } else { format!("{}, had {}", f.left, f.full) };
        s.text(&count, s.w - pad - s.width(&count, big), y + pad, big, TEXT);
        if f.hit != 0 {
            let from = pad * 3 + s.width(&f.name, big);
            let words = format!("hits for up to {}, reaches {}", f.hit, f.reach);
            let n = s.fitting(&words, s.w - from - s.width(&count, big) - pad * 3, k);
            s.text(&words, from, y + pad + (big - n) * SMALL_HIGH, n, HARM);
        }
        let top = y + pad * 2 + big * SMALL_HIGH;
        let h = (y + high - k - pad - top).max(k);
        // No bar while there is nothing to compare with: a full one would claim an unhurt foe.
        if !f.unseen || f.left < f.full {
            s.fill([pad, top, inner, h], EMPTY);
            s.fill([pad, top, (inner as f32 * f.left as f32 / f.full.max(1) as f32).round() as i32, h], BLOOD);
            if look.is_some() {
                s.frame([pad, top, inner, h], (k >> 1).max(1), LINE);
            }
        }
        y += high;
    }
}
