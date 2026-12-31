// SPDX-License-Identifier: GPL-3.0-only
//! The Weapons page, in plain pixels: what is in hand, what the one on the ground would make of it, and a table of all
//! ten pairs. Also the colours and helpers it shares with foes.rs.

use crate::weapons::{name_of, Arms, Figure, Hand, Room, COLOURS, NAMES, SHOTS};
use mdpages::sheet::{letters, part, step, Rect, Sheet};
use mdpages::ui::{Look, Pen, SMALL_HIGH};

/// The top strip's blue, made dark enough to read on.
pub const BACK: u32 = 0x112244;
pub const BAND: u32 = 0x1a3260;
pub const LINE: u32 = 0x5f86d8;
pub const TEXT: u32 = 0xffffff;
const HAND_BACK: u32 = 0x5a4600;
pub const YELLOW: u32 = 0xffd84a;
pub const GOOD: u32 = 0x79e08a;
const BAD: u32 = 0xff9a5a;
const BUTTON: u32 = 0x224488;
const BUTTON_ON: u32 = 0x7a5c00;
/// The names of the weapons where the game's wide letters leave no room for the whole ones.
const SHORT: &[&str] = &["", "Force", "Light", "Chase", "Fire"];

/// A sheet in the look the page wears: its letters, and its ground, band, line and words for the page's own.
pub fn dressed<'s, 'p>(pen: &'s mut Pen<'p>, look: Option<&Look>) -> Sheet<'s, 'p> {
    Sheet::inked(pen, [BACK, BAND, LINE, TEXT], &[YELLOW, GOOD, BAD], look)
}

/// A shot by its weapons' names, short ones in the game's look.
fn joined(shot: usize, game: bool, plus: &str) -> String {
    let names = if game { SHORT } else { NAMES };
    SHOTS[shot].of.iter().map(|&w| names[w as usize]).collect::<Vec<_>>().join(plus)
}

/// A shot's name as the lines of words have it.
fn said(shot: usize, game: bool) -> String {
    if game { joined(shot, true, "+") } else { name_of(shot) }
}

/// The table's headings, one or two lines each.
fn heads(game: bool) -> [&'static [&'static str]; 6] {
    if game {
        [&["Hit"], &["Hits", "/s"], &["Harm", "/s"], &["Reach"], &["Seek"], &["Wall"]]
    } else {
        [&["Hit"], &["Hits/s"], &["Harm/s"], &["Reach"], &["Seek"], &["Wall"]]
    }
}

/// The widths of the table's six columns: the heading, and in the wider letters the widest value too.
fn columns(s: &Sheet, k: i32, game: bool) -> [i32; 6] {
    let values = ["000", "000", "000", "Short", "", ""];
    let heads = heads(game);
    std::array::from_fn(|i| {
        let head = heads[i].iter().map(|line| s.width(line, k)).max().unwrap_or(0);
        if game { head.max(s.width(values[i], k)) } else { head }
    })
}

/// Where the widest name ends.
fn name_end(s: &Sheet, k: i32, pad: i32, game: bool) -> i32 {
    pad + 11 * k + (0..SHOTS.len()).map(|n| s.width(&joined(n, game, "+"), k)).max().unwrap_or(0)
}

/// `n` layout units in whole pixels.
pub fn units(unit: f32, n: f32) -> i32 {
    (unit * n).round() as i32
}

/// A share of a length, cut to whole pixels.
pub fn share(long: i32, of: f32) -> i32 {
    (f64::from(long) * f64::from(of)) as i32
}

pub fn button(s: &mut Sheet, at: Rect, words: &[&str], k: i32, on: bool, game: bool) {
    let [_, y, w, h] = at;
    let off = if game { BAND } else { BUTTON };
    s.fill(at, if on { BUTTON_ON } else { off });
    s.frame(at, part(k, 0.5).max(2), if on { YELLOW } else { LINE });
    let top = y + ((h - step(k) * words.len() as i32 + part(k, 2.5)) >> 1);
    for (i, line) in (0..).zip(words) {
        s.centred(line, at, top + i * step(k), s.fitting(line, w - 4 * k, k), if on { YELLOW } else { TEXT });
    }
}

/// Two small squares in the colours of the marks in the strip.
fn marks(s: &mut Sheet, of: &[i32], x: i32, y: i32, k: i32) {
    for (i, &w) in (0..).zip(of) {
        s.fill([x + i * 5 * k, y + k, 4 * k, 5 * k], COLOURS[w as usize] as u32);
    }
}

fn partner(s: &mut Sheet, hand: Hand, pickup: i32, y: i32, row: i32, k: i32, pad: i32, game: bool) {
    let Some(shot) = hand.shot() else { return };
    let names = if game { SHORT } else { NAMES };
    let held = match (hand.first, hand.second) {
        (0, w) | (w, 0) => names[w as usize].to_owned(),
        (a, b) => format!("{}{}{}", names[a as usize], if game { "+" } else { " / " }, names[b as usize]),
    };
    let wide = if pickup == 0 { s.w - 2 * pad } else { (s.w - 3 * pad) / 2 };
    s.fill([0, y, s.w, s.h - y], BAND);
    let y = y + ((row - SMALL_HIGH * k) >> 1);
    let holds = if game { "has" } else { "holds" };
    s.say(&format!("P2 {holds} {held}"), pad, y, wide, k, TEXT);
    s.say(&format!("Using {}", said(shot, game)), pad, y + row, wide, k, YELLOW);
    if pickup != 0 {
        let Some(after) = hand.take(pickup).0.shot() else { return };
        let x = s.w - pad - wide;
        s.say(&format!("If P2 takes {}", names[pickup as usize]), x, y, wide, k, GOOD);
        let gap = if game { " " } else { "  " };
        s.say(&format!("Shot{gap}{}", said(after, game)), x, y + row, wide, k, GOOD);
    }
}

/// The table at the foot of the page. Returns its top.
fn table(
    s: &mut Sheet,
    figures: &[Figure],
    k: i32,
    pad: i32,
    unit: f32,
    [now, after, picked]: [Option<usize>; 3],
    p2: Option<(Hand, i32)>,
    game: bool,
) -> i32 {
    let count = SHOTS.len() as i32;
    let named: Vec<String> = (0..SHOTS.len()).map(|n| joined(n, game, "+")).collect();
    let name = pad + 11 * k;
    let name_end = name_end(s, k, pad, game);
    let heads = heads(game);
    let deep = if game { 2 } else { 1 };
    let wide = columns(s, k, game);
    let gap = ((s.w - pad - name_end - wide.iter().sum::<i32>()) / heads.len() as i32).max(k);
    /// What stands in a column: words, or a square for yes.
    enum Cell {
        Words(String),
        Yes(bool),
    }
    let cells = |s: &mut Sheet, all: [Cell; 6], y: i32, rgb: u32| {
        let mut end = name_end;
        for (cell, wide) in all.into_iter().zip(wide) {
            end += wide + gap;
            match cell {
                Cell::Words(words) => {
                    let x = end - s.width(&words, k);
                    s.text(&words, x, y, k, rgb);
                }
                Cell::Yes(true) => s.fill([end - (wide >> 1) - 3 * k, y + (k >> 1), 6 * k, 6 * k], rgb),
                Cell::Yes(false) => {}
            }
        }
    };
    let row = units(unit, 5.2).min(share(s.h, 0.68) / (count + deep)).max(step(k));
    let top = s.h - row * (count + deep);
    // Keep the buttons and preview in place even as a pickup comes and goes.
    let row = if let Some((hand, pickup)) = p2 {
        let row = (s.h - top) / (count + deep + 2);
        partner(s, hand, pickup, top + (count + deep) * row, row, k, pad, game);
        row
    } else {
        row
    };
    let in_row = |y: i32| y + ((row - SMALL_HIGH * k) >> 1);
    s.fill([0, top, s.w, row * deep], BAND);
    s.text(if game { "P1 shots" } else { "P1 shot guide" }, pad, in_row(top), k, YELLOW);
    for line in 0..deep {
        let words = heads.map(|head| Cell::Words(head.get(line as usize).copied().unwrap_or("").into()));
        cells(s, words, in_row(top + line * row), YELLOW);
    }
    for (i, (shot, f)) in SHOTS.iter().zip(figures).enumerate() {
        let y = top + row * (i as i32 + deep);
        let at = [0, y, s.w, row];
        let is = |of: Option<usize>| of == Some(i);
        // The first three actions of the page are the buttons'.
        s.spot(3 + i, at);
        if is(now) {
            s.fill(at, HAND_BACK);
        } else if i % 2 == 1 {
            s.fill(at, BAND);
        }
        if is(after) && !is(now) {
            s.frame(at, (k >> 1).max(2), GOOD);
        } else if is(picked) {
            s.frame(at, (k >> 1).max(2), LINE);
        }
        let ink = if is(now) { YELLOW } else if is(after) { GOOD } else { TEXT };
        marks(s, shot.of, pad, in_row(y), k);
        s.text(&named[i], name, in_row(y), k, ink);
        let reach = if shot.reach >= 320 { "Far" } else if shot.reach > 140 { "Half" } else { "Short" };
        let figure = |n: i32| Cell::Words(n.to_string());
        let all = [figure(f.hit), figure(f.hits), figure(f.near), Cell::Words(reach.into()), Cell::Yes(shot.seeks), Cell::Yes(shot.walls)];
        cells(s, all, in_row(y), ink);
    }
    top
}

/// The two ways of shooting, before the first stage. Returns how high they are.
fn ways(s: &mut Sheet, room: &Room, y: i32, k: i32, pad: i32) -> i32 {
    let half = (s.w - 3 * pad) / 2;
    let big = part(k, 1.4);
    let all = [
        (false, "Free shot", "You run on while you fire. You shoot the way you go."),
        (true, "Fixed shot", "You stand still while you fire and aim all round."),
    ];
    let deep = all.iter().map(|way| s.lines(way.2, k, half - 2 * pad).len() as i32).max().unwrap_or(0);
    let h = pad * 2 + step(big) + deep * step(k);
    for (i, (fixed, head, text)) in (0..).zip(all) {
        let at = [pad + i * (half + pad), y, half, h];
        let on = room.fixed == fixed;
        s.fill(at, if on { HAND_BACK } else { BAND });
        s.frame(at, (k >> 1).max(2), if on { YELLOW } else { LINE });
        s.text(head, at[0] + pad, y + pad, big, if on { YELLOW } else { TEXT });
        s.write(text, at[0] + pad, y + pad + step(big), half - 2 * pad, k, TEXT);
    }
    h
}

/// Its actions are the three buttons, then a row for each shot.
pub fn weapons(pen: &mut Pen, a: &Arms, figures: &[Figure], picked: Option<usize>, unit: f32, look: Option<&Look>) {
    let s = &mut dressed(pen, look);
    let game = look.is_some();
    let pad = units(unit, 1.2);
    // 260 letter pixels are what the table's widest names and its headings take.
    let mut k = letters(unit).min((s.w - 2 * pad) / 260).max(1);
    // The game's letters are wider: the table is measured, and they give way only if it cannot stand.
    while game && k > 2 && name_end(s, k, pad, game) + columns(s, k, game).iter().sum::<i32>() + 6 * k + pad > s.w {
        k -= 1;
    }
    let now = a.hand.shot();
    let next = (a.lies != 0).then(|| a.hand.take(a.lies));
    let after = next.as_ref().and_then(|(hand, _)| hand.shot());
    // The table takes what it needs from the bottom up; what is above it is for the moment.
    let top = table(s, figures, k, pad, unit, [now, after, picked], a.partner, game);

    let near = |shot: Option<usize>| shot.map_or(0, |n| figures[n].near);
    let mut y = pad;
    let wide = s.w - 2 * pad;
    if let Some(room) = &a.room {
        y += ways(s, room, y, k, pad) + pad;
    } else if a.hand.first != 0 && a.hand.second != 0 {
        let w = (s.w - 4 * pad) / 3;
        let h = (step(k) * 2 + pad).max(units(unit, 11.0));
        for firing in 1..=3 {
            let at = [pad + (firing - 1) * (w + pad), y, w, h];
            let shot = Hand { firing, ..a.hand }.shot();
            let name = shot.map_or(String::new(), |n| said(n, game));
            let active = firing == a.hand.firing;
            let label = if active { "P1 now" } else if firing == 3 { "Pair" } else { "Held" };
            button(s, at, &[&name, &format!("{label}  {}/s", near(shot))], k, active, game);
            s.spot(firing as usize - 1, at);
        }
        y += h + pad;
    } else if let Some(now) = now {
        s.text(&format!("P1 uses {}", said(now, game)), pad, y, part(k, 1.6), YELLOW);
        y += step(part(k, 1.6));
        if next.is_none() {
            y = s.write("One weapon. Pick up a second to fire both as one.", pad, y, wide, k, TEXT) + (pad >> 1);
        }
    } else {
        y = s.write("P1 has no active shot. Try a throw or slide.", pad, y, wide, k, TEXT);
    }

    if let (Some((_, left)), Some(after)) = (&next, after) {
        // Damage a second before and after taking it, instead of the description.
        let harm = [near(now), near(Some(after))];
        let lies = if game { format!("Ground: {}", SHORT[a.lies as usize]) } else { format!("On the ground: {}", NAMES[a.lies as usize]) };
        s.text(&lies, pad, y, k, GOOD);
        let how = format!("Take it: Down and {}", a.shot_button);
        s.text(&how, s.w - pad - s.width(&how, k), y, k, TEXT);
        y += step(k);
        let outcome = if a.partner.is_some() { "If P1 takes it" } else { "After pickup" };
        let name = format!("{outcome}  {}", said(after, game));
        let change = format!("{} to {} harm/s", harm[0], harm[1]);
        // In the wider letters the name and the change stand on a line each.
        let both = if game { name.clone() } else { format!("{name}  {change}") };
        let big = s.fitting(&both, wide, part(k, 1.3));
        s.text(&name, pad, y, big, TEXT);
        let rgb = if harm[1] > harm[0] { GOOD } else if harm[1] < harm[0] { BAD } else { TEXT };
        if game {
            y += step(big);
        }
        s.text(&change, s.w - pad - s.width(&change, big), y, big, rgb);
        y += step(big);
        let leaves = if *left != 0 { format!("You leave {}.", if game { SHORT } else { NAMES }[*left as usize]) } else { "You leave nothing.".into() };
        s.write(&leaves, pad, y, wide, k, TEXT);
        return;
    }
    let Some(about) = picked.or(now).filter(|_| y < top) else { return };
    let f = &figures[about];
    let mut words = picked.map_or(String::new(), |n| if game { format!("{}. ", said(n, game)) } else { format!("Preview  {}. ", name_of(n)) });
    words += SHOTS[about].does;
    if f.far == 0 {
        words += " Far away nothing.";
    } else if f.far != f.near {
        words += &format!(" Far away {} a second.", f.far);
    }
    let mut all = s.lines(&words, k, wide);
    let note = if game { "Harm/s: target near and still." } else { "Harm/s assumes a nearby target standing still." };
    all.extend(s.lines(note, k, wide));
    for line in all {
        if y + (SMALL_HIGH + 1) * k > top {
            break;
        }
        s.text(&line, pad, y, k, TEXT);
        y += step(k);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::weapons::index_of;

    #[test]
    fn the_games_look_has_short_names() {
        let pair = index_of(2, 3).expect("a pair");
        assert_eq!([said(pair, true), said(pair, false)], ["Light+Chase".to_owned(), "Lightning + Chaser".to_owned()]);
    }
}
