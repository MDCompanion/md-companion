// SPDX-License-Identifier: GPL-3.0-only
//! Squad: three men of a line and their eight figures. Next match: your nine against theirs, and what that comes to in a
//! tackle. Season: the division, what is left and what it takes. Match: the whole pitch in the game's own art with both
//! sides, the ball and what lies there. Market: who is for sale. Figures: what each one does. Before and after comes
//! forward in the gym and on the market. The look is the letters of the password page and the colours of the gym, read
//! from the cartridge, so the pages wear them from the first moment.

use crate::compare::credits;
use crate::facts::*;
use crate::rules::{percent, slide_wins, tackles_to_put_off, FULL, MEANINGS};
use crate::screen::{self, Screen};
use crate::view::{page_for, MarketMan, Reader, Seen, SquadMan};
use mdpages::artmap::{Builder, Facts, Pace};
use mdpages::compare::{draw, Scales};
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::nav::Wanted;
use mdpages::ui::{when, Colour, Look, Own, Page, Pen};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style};
use shared::watched::Watched;
use shared::Bytes;

const STYLE: &str = "
.sb2 { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.4); width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 5.2); line-height: 1.25; }
.sb2 > * { flex: none; }
.sb2 h3 { margin: 0; font-size: calc(var(--mm) * 6.4); line-height: 1.15; font-weight: bold; }
.sb2 p { margin: 0; }
.sb2.figures { gap: calc(var(--mm) * 0.4); }
.sb2 .line { display: flex; justify-content: space-between; gap: calc(var(--mm) * 2); }
.sb2 .good { color: #8be9a0; }
.sb2 .bad { color: #ffaaa5; }
.sb2 .me { color: #8cc8ff; }
.sb2 .them { color: #ffa070; }
.sb2 .row { display: flex; gap: calc(var(--mm) * 2); padding-top: calc(var(--mm) * 0.35); padding-bottom: calc(var(--mm) * 0.35); border-top: 1px solid #6a6a88; }
.sb2 .row > * { flex: 1; text-align: end; white-space: nowrap; }
.sb2 .row > .lead { flex: 2; text-align: start; }
.sb2 .pick { display: flex; gap: calc(var(--mm) * 1.2); }
.sb2 button { flex: 1; min-height: calc(var(--mm) * 11); box-sizing: border-box; border: 2px solid #6a6a88; border-radius: calc(var(--mm) * 1.5); }
.sb2 button.on { color: #8cc8ff; border-color: #8cc8ff; }
.sb2.match { flex-direction: row; gap: calc(var(--mm) * 2.5); }
.sb2.match .pitch { flex: none; height: 100%; }
.sb2.match .fill { width: 100%; height: 100%; }
.sb2.match .side { flex: 1; height: 100%; overflow: auto; display: flex; flex-direction: column; gap: calc(var(--mm) * 0.8); }
.sb2.match .side > * { flex: none; }
.sb2.match .view-key { display: flex; align-items: center; gap: calc(var(--mm) * 1.4); }
.sb2.match .view-frame { flex: none; width: calc(var(--mm) * 7); height: calc(var(--mm) * 4); box-sizing: border-box; border: calc(var(--mm) * 0.5) solid #ffffff; }
.table { width: 100%; height: 100%; }
.sb2.narrow .row { flex-wrap: wrap; row-gap: 0; }
.sb2.narrow .row > * { white-space: normal; }
.sb2.narrow .row > .lead { flex: 1 0 100%; }
.sb2.narrow .pick { flex-wrap: wrap; }
.sb2.narrow button { flex: 1 1 40%; }
";

/// Under this many layout units, as in the column beside the picture, a row's label stands above its values.
const NARROW: f32 = 90.0;

/// With the game's look: square boxes on the gym's dark ground, rows parted by the frame's light colour, buttons in its
/// frame and the chosen one turned about. A long cell takes a second line, as the game's letters are wide.
const LOOK: &str = "
.look .sb2 .row { border-top: 2px solid var(--gs-light); }
.look .sb2 .row > * { white-space: normal; }
.look .sb2 button { color: var(--gs-text); background: var(--gs-back); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); }
.look .sb2 button.on { color: var(--gs-back); background: var(--gs-text); border-color: var(--gs-text); frame: none; }
";

/// The whole font lies in the cartridge, 32 bytes a tile: capitals (colour 8), the digits 0 to 9 (colour 1), small
/// letters (colour 15), "+" and "-". The colours are the gym's palette line: white, its dark blue-grey and its steel.
const FONT_ROM: usize = 0x2d7ec;
const LINE_ROM: usize = 0x29ede;
const LETTERS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdefghijklmnopqrstuvwxyz+-";
/// The marks the font lacks, drawn here, eight rows each, bit 7 the leftmost dot.
const MARKS: [(u8, [u8; 8]); 6] = [
    (b'.', [0, 0, 0, 0, 0, 0xc0, 0xc0, 0]),
    (b',', [0, 0, 0, 0, 0, 0x60, 0x60, 0xc0]),
    (b':', [0, 0xc0, 0xc0, 0, 0xc0, 0xc0, 0, 0]),
    (b'\'', [0xc0, 0xc0, 0x80, 0, 0, 0, 0, 0]),
    (b'/', [0x06, 0x0c, 0x0c, 0x18, 0x30, 0x30, 0x60, 0]),
    (b'%', [0xc2, 0xc6, 0x0c, 0x18, 0x30, 0x66, 0x86, 0]),
];
const WHITE: u8 = 2;
const DARK: u8 = 6;
const STEEL: u8 = 3;
const SHADE: u8 = 5;
const FRAME: [u16; 9] = [0x90, 0x91, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98];

fn letter(code: usize) -> Option<char> {
    let c = u8::try_from(code).ok()?;
    (LETTERS.contains(&c) || MARKS.iter().any(|m| m.0 == c)).then_some(c as char)
}

const FACTS: StyleFacts = StyleFacts {
    text: WHITE,
    back: DARK,
    shadows: &[0],
    frame: Some(FRAME),
    frame_line: Some(0),
    ..StyleFacts::new(0, 0x7a, letter)
};

/// Sets a dot of a tile in a copy of video memory.
fn dot(vram: &mut [u8], tile: usize, x: usize, y: usize, colour: u8) {
    vram[tile * 32 + y * 4 + x / 2] |= if x % 2 == 1 { colour } else { colour << 4 };
}

/// None when the cartridge has no such letters.
fn style(rom: &[u8]) -> Option<Look> {
    let font = rom.get(FONT_ROM..FONT_ROM + LETTERS.len() * 32)?;
    let mut vram = vec![0u8; 0x10000];
    for (tile, &c) in font.chunks(32).zip(LETTERS) {
        for (to, &pair) in vram[usize::from(c) * 32..][..32].iter_mut().zip(tile) {
            *to = if pair & 0xf0 != 0 { WHITE << 4 } else { 0 } | if pair & 0x0f != 0 { WHITE } else { 0 };
        }
    }
    for (c, rows) in MARKS {
        for (y, row) in rows.iter().enumerate() {
            (0..8).filter(|x| row & (0x80 >> x) != 0).for_each(|x| dot(&mut vram, usize::from(c), x, y, WHITE));
        }
    }
    // A plain steel edge round the page, two dots wide with a shaded one inside it.
    for (i, &tile) in FRAME.iter().enumerate() {
        for y in 0..8 {
            for x in 0..8 {
                let (col, row) = (i % 3, i / 3);
                let across = match col {
                    0 => x,
                    2 => 7 - x,
                    _ => 8,
                };
                let down = match row {
                    0 => y,
                    2 => 7 - y,
                    _ => 8,
                };
                let edge = across.min(down);
                let colour = if edge < 2 { STEEL } else if edge == 2 { SHADE } else { DARK };
                dot(&mut vram, usize::from(tile), x, y, colour);
            }
        }
    }
    let mut cram = [0u16; 64];
    for (i, colour) in cram.iter_mut().take(16).enumerate() {
        *colour = rom.u16((LINE_ROM + 2 * i) as i32) as u16;
    }
    // The pages' own back and letters must be the ones the gym has.
    if cram[usize::from(WHITE)] != 0xeee || cram[usize::from(DARK)] != 0x422 {
        return None;
    }
    read_from(&FACTS, &Source { vram: &vram, cram: &cram, reg: &[0; 24] })
}

const fn rgb(c: u32) -> Colour {
    [(c >> 16) as u8, (c >> 8) as u8, c as u8, 255]
}
const MY_MEN: Colour = rgb(0x1850ff);
const THEIR_MEN: Colour = rgb(0xff4010);
const BRIGHT: Colour = rgb(0xffffff);
const BLACK: Colour = rgb(0);
const GAIN: Colour = rgb(0x8be9a0);
const PLAIN: Colour = rgb(0x141821);

/// The pitch as the cartridge lays it out: 20 x 36 blocks of 4 x 4 cells, bit 7 of a block's number for one upside down.
/// The copy in work RAM also holds coins, power-ups and domes, whose tiles change as the view moves; the page draws
/// those itself.
const BLOCKS_ROM: i32 = 0x2e0ec;
const CELLS_ROM: i32 = 0x2b23e;

struct PitchArt;

impl Facts for PitchArt {
    fn key(&mut self, _c: &Console) -> String {
        "pitch".into()
    }
    fn size(&mut self, _c: &Console) -> Option<[usize; 2]> {
        Some([PITCH_WIDTH as usize, PITCH_HEIGHT as usize])
    }
    fn in_play(&mut self, c: &Console) -> bool {
        screen::standing() == Screen::Match && c.vdp.reg[1] & 0x40 != 0 && c.vdp.cram.iter().any(|&colour| colour != 0)
    }
    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        let block = c.rom.u8(BLOCKS_ROM + (y >> 2) * 20 + (x >> 2));
        let flip = block & 0x80;
        let row = if flip != 0 { 3 - (y & 3) } else { y & 3 };
        let entry = c.rom.u16(CELLS_ROM + (block & 0x7f) * 32 + (row * 4 + (x & 3)) * 2);
        (entry ^ if flip != 0 { 0x1000 } else { 0 }) as u16
    }
}

/// A disc with a ring round it, the ring centred on the radius.
fn disc(pen: &mut Pen, [x, y]: [f32; 2], r: f32, fill: Colour, edge: Colour, thick: f32) {
    pen.circle(x, y, r + thick / 2.0, 0.0, edge);
    pen.circle(x, y, (r - thick / 2.0).max(0.0), 0.0, fill);
}

/// The whole pitch at `k` pixels a game pixel, from `left`, `top`.
fn draw_pitch(pen: &mut Pen, m: &Match, land: Option<&std::sync::Arc<mdpages::ui::Land>>, [left, top]: [f32; 2], k: f32) {
    let (w, h) = (PITCH_WIDTH as f32 * k, PITCH_HEIGHT as f32 * k);
    let at = |x: i32, y: i32| [left + x as f32 * k, top + y as f32 * k];
    pen.fill(left, top, w, h, rgb(0x30343c));
    if let Some(land) = land {
        pen.land(land, None, [left, top, w, h], PLAIN);
    }
    let r = (16.0 * k).max(5.0);
    // The original pitch window. Widescreen can keep its extra width with black sides during a replay.
    let [x, y] = at(m.camera.x, m.camera.y);
    pen.edge(x, y, 320.0 * k, 184.0 * k, (3.0 * k).max(1.0), BRIGHT);
    for (side, lit) in m.stars.iter().enumerate() {
        let on_left = (side == 0) == m.left_is_mine;
        for (i, _) in lit.iter().enumerate().filter(|l| *l.1) {
            let row = if on_left { 0x180 } else { 0x260 } + i as i32 * 32 + 16;
            let spot = at(if on_left { 10 } else { PITCH_WIDTH - 10 }, row);
            disc(pen, spot, r * 0.8, if side != 0 { THEIR_MEN } else { MY_MEN }, BRIGHT, 2.0);
        }
    }
    for d in &m.domes {
        disc(pen, at(d.x, d.y), r * 1.3, rgb(0x181830), rgb(0xc8d0dc), (4.0 * k).max(2.0));
        disc(pen, at(d.x, d.y), r * 0.5, rgb(0xc8d0dc), BLACK, 2.0);
    }
    let mut number = 0;
    for thing in &m.lying {
        let [x, y] = at(thing.x, thing.y);
        let money = thing.kind == "money";
        let s = r * if money { 0.8 } else { 1.5 };
        pen.fill(x - s - 2.0, y - s - 2.0, 2.0 * s + 4.0, 2.0 * s + 4.0, BLACK);
        pen.fill(x - s, y - s, 2.0 * s, 2.0 * s, if money { BRIGHT } else { GAIN });
        if money {
            continue;
        }
        // The number it has in the words beside the pitch.
        number += 1;
        let words = number.to_string();
        let size = (s * 2.0).round();
        let wide = pen.width_of(&words, size);
        pen.text(&words, x - wide / 2.0, y + size * 0.36, size, BLACK);
    }
    let mut man = |p: &Player, colour: Colour| {
        if p.steered {
            disc(pen, at(p.x, p.y), r * 1.7, BRIGHT, BLACK, 2.0);
        }
        let tired = p.energy * 4 < FULL;
        let edge = if tired { rgb(0xffe040) } else { BRIGHT };
        disc(pen, at(p.x, p.y), r, colour, edge, (if tired { 7.0 } else { 3.0 } * k).max(2.0));
    };
    m.away.iter().for_each(|p| man(p, THEIR_MEN));
    m.home.iter().for_each(|p| man(p, MY_MEN));
    disc(pen, at(m.ball.x, m.ball.y), r * 0.75, BRIGHT, BLACK, (4.0 * k).max(2.0));
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Group(usize),
}

type P<'a> = Page<'a, Act<Ask>>;

/// Words at the left and at the right.
fn line(p: &mut P, left: &str, right: &str, class: &str) {
    p.el("div", &["line"], |p| {
        p.say("span", &[], left);
        p.say("span", &[class], right);
    });
}

/// A row of a table; `classes` colours whole columns.
fn row(p: &mut P, cells: &[String], classes: &[&str], mine: bool) {
    p.el("div", &["row", if mine { "me" } else { "" }], |p| {
        for (i, cell) in cells.iter().enumerate() {
            p.say("span", &[if i == 0 { "lead" } else { "" }, classes.get(i).copied().unwrap_or("")], cell);
        }
    });
}

fn table(p: &mut P, heads: &[&str], rows: &[Vec<String>], classes: &[&str], mine: Option<usize>) {
    p.el("div", &[], |p| {
        row(p, &heads.iter().map(|&h| h.to_string()).collect::<Vec<_>>(), classes, false);
        for (i, cells) in rows.iter().enumerate() {
            row(p, cells, classes, mine == Some(i));
        }
    });
}

fn men_table(p: &mut P, names: &[&str], figures: &[&[i32]], more: [Vec<String>; 2]) {
    let heads: Vec<&str> = std::iter::once("").chain(names.iter().copied()).collect();
    let mut rows: Vec<Vec<String>> = (0..8)
        .map(|i| std::iter::once(FIGURES[i].to_string()).chain(figures.iter().map(|f| f[i].to_string())).collect())
        .collect();
    rows.extend(more);
    table(p, &heads, &rows, &[], None);
}

fn ordinal(n: i32) -> String {
    format!("{n}{}", ["th", "st", "nd", "rd"].get(n as usize).copied().unwrap_or("th"))
}

/// The lines of three on the Squad page.
const LINES: [&str; 4] = ["Defence", "Midfield", "Attack", "Bench"];

/// The line the Squad page shows: the one picked there, until the game's own line moves.
fn shown_line(picked: Option<(usize, i32)>, row: i32) -> usize {
    picked.filter(|p| p.1 == row).map_or(row.min(3) as usize, |p| p.0)
}

/// Men to a table on the Squad page: the line of three, but two in the game's large letters where the page is narrow.
fn squad_to_table(look: bool, narrow: bool) -> usize {
    if look && narrow { 2 } else { 3 }
}

/// The longest word of a name that stands whole beside another man in the column: eight of the game's large letters.
const LONGEST: usize = 8;

/// The tables of a list of men, at most `most` to each. In a narrow page a table with a longer name in it is parted into
/// one man a table, which has room for seventeen letters.
fn tables<T>(men: &[T], most: usize, narrow: bool, name: fn(&T) -> &str) -> Vec<&[T]> {
    let long = |some: &[T]| some.iter().any(|m| name(m).split(' ').any(|word| word.len() > LONGEST));
    men.chunks(most).flat_map(|some| some.chunks(if narrow && long(some) { 1 } else { most })).collect()
}

fn squad_page(p: &mut P, v: &Seen, squad: &[SquadMan], picked: Option<(usize, i32)>, most: usize, narrow: bool) {
    let group = shown_line(picked, v.row);
    p.el("div", &["pick"], |p| {
        for (g, name) in LINES.iter().enumerate() {
            p.button(&[if g == group { "on" } else { "" }], Act::Do(Ask::Group(g)), |p| p.say("span", &[], name));
        }
    });
    let Some(men) = squad.get(group * 3..group * 3 + 3) else { return };
    const SHORT: [&str; 12] =
        ["Goal", "Left", "Right", "Left", "Right", "Centre", "Left wing", "Right wing", "Centre", "Sub 1", "Sub 2", "Sub 3"];
    let mut next = group * 3;
    for men in tables(men, most, narrow, |m| m.name.as_str()) {
        let first = next;
        next += men.len();
        let names: Vec<&str> = men.iter().map(|m| m.name.as_str()).collect();
        let figures: Vec<&[i32]> = men.iter().map(|m| m.figures.as_slice()).collect();
        let places = std::iter::once("Place".into()).chain((0..men.len()).map(|i| SHORT[first + i].into())).collect();
        let worths = std::iter::once("Worth".into()).chain(men.iter().map(|m| credits(m.worth))).collect();
        men_table(p, &names, &figures, [places, worths]);
    }
    let bank = credits(v.money.map_or(0, |m| m.bank));
    line(p, &format!("The gym trains to {} now.", squad[0].limit), &format!("Bank {bank}"), "");
}

/// Men to a table on the Market page: the page scrolls down and never sideways. Two columns of the game's large letters
/// stand beside the figures' names, or three of the app's, as on the Squad page.
fn men_to_table(look: bool) -> usize {
    if look { 2 } else { 3 }
}

fn market_page(p: &mut P, v: &Seen, market: &[MarketMan], look: bool, narrow: bool) {
    let bank = credits(v.money.map_or(0, |m| m.bank));
    if market.is_empty() {
        p.say("h3", &[], "Nobody is for sale now.");
        p.say("p", &[], "Men come and go between matches. The key TRA on the manager's page opens the market when somebody is there.");
        return line(p, "Bank", &bank, "");
    }
    for market in tables(market, men_to_table(look), narrow, |m| m.name.as_str()) {
        let names: Vec<&str> = market.iter().map(|m| m.name.as_str()).collect();
        let figures: Vec<&[i32]> = market.iter().map(|m| m.figures.as_slice()).collect();
        let group = |g: i32| GROUPS.get(g as usize).copied().unwrap_or("").to_string();
        let lines = std::iter::once("Line".into()).chain(market.iter().map(|m| group(m.group))).collect();
        let worths = std::iter::once("Worth".into()).chain(market.iter().map(|m| credits(m.worth))).collect();
        men_table(p, &names, &figures, [lines, worths]);
    }
    line(p, "Your player's worth reduces the fee.", &format!("Bank now {bank}"), "");
}

fn next_page(p: &mut P, v: &Seen) {
    let Some(next) = &v.next else { return p.say("p", &[], "Waiting for the next fixture.") };
    let (mine, theirs) = (&next.mine, &next.theirs);
    let standing = v.division.as_ref().map_or(String::new(), |_| {
        format!("{}, {} points", ordinal(next.rival.place), next.rival.points)
    });
    p.el("div", &["line"], |p| {
        p.say("h3", &[], &next.rival.name);
        p.say("span", &[], &standing);
    });
    let mut rows: Vec<Vec<String>> =
        (0..8).map(|i| vec![FIGURES[i].into(), mine[i].to_string(), theirs[i].to_string()]).collect();
    let wins = |a: i32, d: i32| percent(slide_wins(a, d, false));
    rows.push(vec!["Slide tackle wins".into(), wins(mine[ATT], theirs[DEF]), wins(theirs[ATT], mine[DEF])]);
    let tackles = |power, stamina| tackles_to_put_off(power, stamina).to_string();
    rows.push(vec!["Tackles to put one off".into(), tackles(mine[POW], theirs[STA]), tackles(theirs[POW], mine[STA])]);
    table(p, &["The nine on the pitch", "You", "They"], &rows, &["", "me", "them"], None);
}

/// Matches of a league season.
const MATCHES: i32 = 14;

fn season_page(p: &mut P, v: &Seen) {
    let found = v.division.as_ref().and_then(|clubs| clubs.iter().find(|c| c.mine).map(|me| (clubs, me)));
    let Some((clubs, me)) = found else { return p.say("p", &[], "Start a league season to see the table.") };
    let at = (me.place - 1) as usize;
    let left = (MATCHES - me.played).max(0);
    let gap = clubs[if at != 0 { 0 } else { 1 }].points - me.points;
    let from = match gap {
        1.. => format!("{gap} behind 1st"),
        0 => format!("level with {}", if at != 0 { "1st" } else { "2nd" }),
        _ => format!("{} ahead", -gap),
    };
    p.el("div", &["line"], |p| {
        p.say("h3", &[], &format!("Division {}", me.division));
        p.say("span", &[], &format!("{from}, {left} to play"));
    });
    let rows: Vec<Vec<String>> = clubs
        .iter()
        .map(|c| {
            std::iter::once(format!("{} {}", c.place, c.name))
                .chain([c.played, c.won, c.drawn, c.lost, c.points].map(|n| n.to_string()))
                .collect()
        })
        .collect();
    table(p, &["", "Pl", "W", "D", "L", "Pts"], &rows, &[], Some(at));
    p.say("p", &[], "Win 10, draw 5. Each 10 you score: 1.");
    let rule = if me.division == 2 {
        "First goes up. Second plays off for it. Any lower: game over."
    } else {
        "First wins the league. Any lower: game over."
    };
    p.say("p", &[], rule);
}

fn figures_page(p: &mut P) {
    for (name, meaning) in FIGURES.iter().zip(MEANINGS) {
        p.el("p", &[], |p| {
            p.say("span", &["me"], &format!("{name}: "));
            p.say("span", &[], meaning);
        });
    }
}

/// The words beside the pitch.
fn match_lines(p: &mut P, v: &Seen, m: &Match) {
    let lit = |side: usize| m.stars[side].iter().filter(|&&on| on).count();
    p.el("div", &["line"], |p| {
        p.say("h3", &["me"], &format!("You {}", m.score[0]));
        p.say("h3", &["them"], &format!("{} They", m.score[1]));
    });
    let clock = format!("{}:{:02}", m.time / 60, m.time % 60);
    line(p, if m.half != 0 { "Second half" } else { "First half" }, &clock, if m.time <= 15 && m.time != 0 { "bad" } else { "" });
    let points = |side: usize| format!("{}   stars {}/5", ["x1", "x1.5", "x2"][m.multiplier[side] as usize], lit(side));
    line(p, "Your points", &points(0), if m.multiplier[0] != 0 { "good" } else { "" });
    line(p, "Theirs", &points(1), if m.multiplier[1] != 0 { "bad" } else { "" });
    if let (false, Some(money)) = (m.practice, v.money) {
        let words = format!("{} of {}", credits(money.picked), credits(money.pool));
        line(p, "Money", &words, if money.picked >= money.pool { "good" } else { "" });
    }
    let powers: Vec<&Lying> = m.lying.iter().filter(|t| t.kind != "money").collect();
    let coins = m.lying.len() - powers.len();
    if coins != 0 {
        line(p, "Coins out", &coins.to_string(), "");
    }
    if !m.working.is_empty() {
        let (class, whose) = if m.working_mine { ("good", "Yours") } else { ("bad", "Theirs") };
        p.say("div", &[class], &format!("{whose}: {}", m.working));
    }
    for (i, thing) in powers.iter().enumerate() {
        p.say("div", &["good"], &format!("{} {}", i + 1, thing.name));
    }
    let weakest = |side: &[Player]| {
        let mut hurt: Vec<(&str, Player)> =
            PLACES.iter().copied().zip(side.iter().copied()).filter(|(_, p)| p.energy < FULL).collect();
        hurt.sort_by_key(|(_, p)| p.energy);
        hurt
    };
    let (hurt, theirs) = (weakest(&m.home), weakest(&m.away));
    if !hurt.is_empty() || !theirs.is_empty() {
        p.say("div", &[], "Least energy:");
    }
    let share = |p: &Player| percent(f64::from(p.energy) / f64::from(FULL));
    // The two worst of yours, and what a man carried off now would lose for good.
    for (place, man) in hurt.iter().take(2) {
        line(p, place, &share(man), if man.energy * 4 < FULL { "bad" } else { "" });
        if man.loses != 0 {
            p.say("div", &["bad"], &format!("Off now: loses {} for good", man.loses));
        }
    }
    if let Some((place, man)) = theirs.first() {
        p.el("div", &["line", "them"], |p| {
            p.say("span", &[], place);
            p.say("span", &[], &share(man));
        });
    }
    p.el("div", &["view-key"], |p| {
        p.el("div", &["view-frame"], |_| {});
        p.say("span", &[], "Original view");
    });
}

pub struct TeamPages {
    watched: Watched<Reader>,
    look: Option<Look>,
    pitch: Builder<PitchArt>,
    /// The line of three picked on the Squad page, and the game's own line when it was: the game's next move wins.
    picked: Option<(usize, i32)>,
    known: bool,
    /// The serial that the gym's comparison asks for.
    us_code: bool,
}

impl TeamPages {
    pub fn new(rom: &[u8], run: u32) -> Self {
        let known = known_cartridge(rom);
        TeamPages {
            watched: Watched::new(Reader::default()),
            look: if known { style(rom) } else { None },
            pitch: Builder::new(PitchArt, Pace::default(), run),
            picked: None,
            known,
            us_code: rom.get(0x183..0x18e).is_some_and(|code| code == b"T-69026 -00"),
        }
    }

    /// What the page was last drawn from.
    pub fn seen(&self) -> Option<&Seen> {
        self.watched.seen()
    }

    fn match_page<'a>(&'a self, p: &mut P<'a>, v: &'a Seen, m: &'a Match, room: Room<'a>) {
        let k = (room.height / PITCH_HEIGHT as f32).min(room.width * 0.5 / PITCH_WIDTH as f32);
        let own = Own { width: Some((PITCH_WIDTH as f32 * k).floor()), ..Own::default() };
        let land = self.pitch.picture().map(|made| made.land.clone());
        p.el("div", &["sb2", "match"], |p| {
            p.sized("div", &["pitch"], own, |p| {
                p.drawing(&["fill"], move |pen| {
                    let k = (pen.width / PITCH_WIDTH as f32).min(pen.height / PITCH_HEIGHT as f32);
                    let left = ((pen.width - PITCH_WIDTH as f32 * k) / 2.0).floor();
                    draw_pitch(pen, m, land.as_ref(), [left, 0.0], k);
                });
            });
            p.el("div", &["side"], |p| match_lines(p, v, m));
        });
    }
}

impl Game for TeamPages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[LOOK] };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        if self.known {
            self.pitch.after_frame(c);
        }
        self.watched.after_frame(c);
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            // Every page says only that it needs the US version.
            _ if !self.known => Now::Absent,
            "gym-match" | "short" | "capped" | "rate" if !self.us_code => Now::Absent,
            "line" => match self.seen().filter(|v| v.squad.is_some()) {
                Some(v) => Now::Chosen(LINES[shown_line(self.picked, v.row)].into()),
                None => Now::Unknown,
            },
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        let mut all: Vec<Entry> = [
            ("squad", "Squad"),
            ("next", "Next match"),
            ("match", "Match"),
            ("season", "Season"),
            ("market", "Market"),
            ("figures", "Figures"),
        ]
        .map(|(id, title)| Entry::new(id, title))
        .into();
        if let Some(compare) = self.seen().and_then(|s| s.compare.as_ref()) {
            all.push(Entry::new("compare", if compare.kind == "gym" { "Training" } else { "Trade" }));
        }
        all
    }

    fn wanted(&self) -> Option<Wanted> {
        let seen = self.seen()?;
        let page = if seen.compare.is_some() { Some("compare") } else { page_for(seen) };
        Some(page.map_or(Wanted::STAY, |page| Wanted { page, scene: "" }))
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(v) = self.seen() else { return };
        if !v.known {
            return p.say("div", &["sb2"], "These panels need the US version.");
        }
        if id == "compare" {
            let Some(table) = v.compare.as_ref().map(|c| c.table.table()) else { return };
            let scales = Scales::of(room.unit, 5.2, 6.4).larger(1.0);
            let back = room.look.map_or(PLAIN, |l| l.back);
            return p.drawing(&["table"], move |pen| draw(&table, scales, pen, back, None, 1.0));
        }
        if let ("match", Some(m)) = (id, &v.r#match) {
            return self.match_page(p, v, m, room);
        }
        let kind = if id == "figures" { "figures" } else { "plain" };
        // In the season's table the label that moves up is the club's name.
        let narrow = matches!(id, "squad" | "market" | "next" | "season") && room.units() < NARROW;
        p.el("div", &["sb2", kind, when(narrow, "narrow")], |p| {
            let none = "Start a league or cup.";
            match id {
                "squad" => match &v.squad {
                    Some(squad) => squad_page(p, v, squad, self.picked, squad_to_table(room.look.is_some(), narrow), narrow),
                    None => p.say("p", &[], none),
                },
                "market" => match &v.squad {
                    Some(_) => market_page(p, v, &v.market, room.look.is_some(), narrow),
                    None => p.say("p", &[], none),
                },
                "next" => next_page(p, v),
                "season" => season_page(p, v),
                "figures" => figures_page(p),
                _ => p.say("p", &[], "Start a match to see the pitch."),
            }
        });
    }

    fn ask(&mut self, ask: Ask, _kept: &mut Kept) -> Option<&'static str> {
        let Ask::Group(group) = ask;
        self.picked = self.seen().map(|v| (group, v.row));
        None
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.pitch.reset();
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn every_man_for_sale_has_a_column_within_the_page() {
        let men: Vec<usize> = (0..18).collect();
        for (look, most) in [(true, 2), (false, 3)] {
            let tables: Vec<&[usize]> = men.chunks(super::men_to_table(look)).collect();
            assert!(tables.iter().all(|t| t.len() <= most));
            assert_eq!(tables.concat(), men);
        }
    }

    #[test]
    fn a_long_name_takes_a_table_to_itself_only_in_a_narrow_page() {
        let men = ["Ab", "Abcdefghi", "Abcd Efgh", "Ij"];
        let sizes = |narrow| super::tables(&men, 2, narrow, |m| m).iter().map(|t| t.len()).collect::<Vec<_>>();
        assert_eq!(sizes(true), [1, 1, 2]);
        assert_eq!(sizes(false), [2, 2]);
    }

    #[test]
    fn only_the_large_letters_in_a_narrow_page_part_the_line_of_three() {
        assert_eq!(super::squad_to_table(true, true), 2);
        for (look, narrow) in [(true, false), (false, true), (false, false)] {
            assert_eq!(super::squad_to_table(look, narrow), 3);
        }
    }
}
