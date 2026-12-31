// SPDX-License-Identifier: GPL-3.0-only
//! The Weapons, Plan and Crew pages, in the pause screen's colours.

use super::{Ask, Of, Sight, P};
use crate::tactics::{CopilotStats, Foe, Goal, Tactics};
use mdpages::sheet::{self, Rect, Sheet};
use mdpages::ui::Pen;
use mdpages::{Act, Room};

const SCREEN: u32 = 0;
const BOX: u32 = 0x123a3a;
const HEAD: u32 = 0x226666;
const LIT: u32 = 0x1a4a4a;
const LINE: u32 = 0x3f8f8f;
const TEXT: u32 = 0xffffff;
const GOOD: u32 = 0x6cf03c;
const LOW: u32 = 0xeeee00;
const BAD: u32 = 0xff9a4a;
const BEST: u32 = 0x1e5a12;
const DANGER: u32 = 0x6a2410;
/// Under the game's look its black, box, line and white stand for these four; the brighter colours keep their meaning.
const OWN: [u32; 4] = [SCREEN, BOX, HEAD, TEXT];
const MEANT: [u32; 3] = [GOOD, LOW, BAD];

/// The letters: about Size 4 on a handheld's second screen, and headings a Size larger. A side column leaves columns out.
#[derive(Clone, Copy)]
struct Letters {
    k: i32,
    big: i32,
    pad: i32,
    /// The height of a letter.
    high: i32,
    narrow: bool,
    themed: bool,
    /// Frames of boxes and buttons.
    line: u32,
}

impl Letters {
    fn new(s: &Sheet, unit: f32, themed: bool) -> Letters {
        // The widest line is about 270 dots of a letter; that of a side column 205.
        let most = sheet::letters(unit);
        let fit = |dots: i32| {
            let cap = most.min(s.w / dots).max(1);
            if !themed {
                return cap;
            }
            // Allow for the wider letters and the whole-pixel scaling of the game's font.
            let sample = "Armour Shots Missions 0123456789";
            s.fitting(sample, s.w * sheet::width(sample, 1) / dots, cap)
        };
        let narrow = fit(280) < most || s.w < 280;
        let k = fit(if narrow { 205 } else { 280 });
        Letters { k, big: if narrow { k } else { k + 1 }, pad: k * 2, high: 7 * k, narrow, themed, line: if themed { HEAD } else { LINE } }
    }

    /// So many times the height of a letter.
    fn rows(&self, times: f32) -> i32 {
        (self.high as f32 * times).round() as i32
    }

    fn padded(&self, times: f32) -> i32 {
        (self.pad as f32 * times).round() as i32
    }
}

/// Where letters go to stand in the middle of a box this high.
fn middle(y: i32, h: i32, k: i32) -> i32 {
    y + (h - 7 * k + 1).div_euclid(2)
}

fn right(s: &mut Sheet, words: &str, x: i32, y: i32, k: i32, rgb: u32) {
    s.text(words, x - s.width(words, k), y, k, rgb);
}

fn button(s: &mut Sheet, n: usize, at: Rect, words: &str, k: i32, on: bool, line: u32) {
    s.fill(at, if on { DANGER } else { HEAD });
    s.frame(at, (k >> 1).max(2), line);
    s.centred(words, at, middle(at[1], at[3], k), k, TEXT);
    s.spot(n, at);
}

/// Words alone in the middle of the page.
fn say(s: &mut Sheet, words: &str, k: i32) {
    let all = s.lines(words, k, (s.w as f32 * 0.86) as i32);
    let step = 7.0 * k as f32 * 1.7;
    for (i, line) in all.iter().enumerate() {
        let y = s.h as f32 / 2.0 + (i as f32 - all.len() as f32 / 2.0) * step;
        s.centred(line, [0, 0, s.w, s.h], y.round() as i32, k, TEXT);
    }
}

/// One page as a sheet of pixels, with the actions of its spots.
fn sheet<'a>(p: &mut P<'a>, room: Room<'a>, actions: Vec<Ask>, draw: impl Fn(&mut Sheet, Letters) + 'a) {
    p.board(&["sheets"], actions.into_iter().map(Act::Do), move |pen: &mut Pen| {
        let mut s = Sheet::inked(pen, OWN, &MEANT, room.look);
        let l = Letters::new(&s, room.unit, room.look.is_some());
        draw(&mut s, l);
    });
}

/// The enemy near or tapped, with the shots each weapon needs for it, then every kind that is left.
pub fn weapons<'a, G: Of>(p: &mut P<'a>, s: Sight<'a, G>) {
    let t = &s.views.tactics;
    let (foe, zone, armour) = (s.pages.foe, s.pages.zone, s.views.status.armour);
    // The spots: the box at the top, the button below, then the rows.
    let row = |f: &Foe| Ask::Foe(if f.kind == foe { 0 } else { f.kind });
    let actions = [Ask::Foe(0), Ask::Zone].into_iter().chain(t.foes.iter().map(row)).collect();
    sheet(p, s.room, actions, move |s, l| draw_weapons(s, l, t, foe, zone, armour));
}

fn draw_weapons(s: &mut Sheet, l: Letters, t: &Tactics, foe: i32, zone: bool, armour: i32) {
    if !t.on || t.weapons.is_empty() {
        return say(s, "In flight, compare shots per enemy for each weapon.", l.k);
    }
    let Letters { k, big, pad, high: row, narrow, .. } = l;
    let picked = t.foes.iter().find(|f| f.kind == foe);
    let near = t.near.as_ref();
    // Its title, its armour, what a hit of it takes, whether it is in a zone, and the shots.
    let on = match picked {
        Some(f) => Some((f.name.clone(), f.armour, f.hit_in(zone), zone, if zone { &f.zone } else { &f.normal })),
        None => near.map(|n| (format!("Near: {}", n.name), n.armour, n.hit, n.zone, &n.shots)),
    };
    let top = l.rows(7.6);
    s.fill([0, 0, s.w, top], if on.as_ref().is_some_and(|o| o.3) { DANGER } else { BOX });
    if let Some((title, own, hit, zone, shots)) = on {
        s.text(&title, pad * 2, pad * 2, big, TEXT);
        right(s, &format!("Armour {own}"), s.w - pad * 2, pad * 2, big, GOOD);
        let each = (s.w - pad * 2) / t.weapons.len() as i32;
        let y = pad * 4 + 7 * big;
        for (i, weapon) in t.weapons.iter().enumerate() {
            let [x, w, h] = [pad + i as i32 * each, each - pad, l.rows(3.0)];
            let best = i as i32 == shots.best;
            let short = !weapon.free && weapon.rounds < shots.needs[i];
            s.fill([x, y, w, h], if best { BEST } else { SCREEN });
            s.frame([x, y, w, h], if best { k } else { 2 }, if best { GOOD } else { l.line });
            let needed = shots.needs[i].to_string();
            let space = w - pad * 5 - s.width(&needed, k * 2);
            s.say(&weapon.name, x + pad * 2, y + pad, space, k, TEXT);
            if !weapon.free {
                s.say(&format!("{} left", weapon.rounds), x + pad * 2, y + h - pad - row, space, k, if short { BAD } else { TEXT });
            }
            let rgb = if best { GOOD } else if short { BAD } else { TEXT };
            right(s, &needed, x + w - pad * 2, middle(y, h, k * 2), k * 2, rgb);
        }
        let last = (armour + hit - 1) / hit.max(1);
        let line = match (zone, shots.best) {
            (true, ..0) => "Danger zone! End the zone first.".into(),
            (true, _) => format!("Danger zone! It takes {hit} a hit. You last {last}."),
            _ => format!("It takes {hit} a hit. You last {last} hits."),
        };
        s.text(&line, pad * 2, top - row - l.padded(1.5), k, if last <= 3 { BAD } else { LOW });
    } else {
        let words = "No enemy near. The numbers are the shots each weapon needs. Green is the one to use.";
        for (i, line) in s.lines(words, k, s.w - pad * 6).iter().enumerate() {
            s.text(line, pad * 3, pad * 3 + l.rows(1.6) * i as i32, k, TEXT);
        }
    }
    if picked.is_some() {
        s.spot(0, [0, 0, s.w, top]);
    }

    let foot = l.rows(2.1);
    let mut heads: Vec<&str> = t.weapons.iter().map(|w| &w.name[..]).collect();
    if !narrow {
        heads.insert(0, "Armour");
        heads.push("Hit");
    }
    let first = !narrow as usize;
    let name = |f: &Foe| if narrow { f.name.clone() } else { format!("{} x{}", f.name, f.left) };
    let names = t.foes.iter().map(|f| s.width(&name(f), k)).max().unwrap_or(0).max(20 * k) + pad * 2;
    let wide: Vec<f32> = heads.iter().map(|h| (s.width(h, k).max(s.width("000", k)) as f32) + pad as f32 * 1.5).collect();
    let spare = ((s.w - names) as f32 - wide.iter().sum::<f32>()).max(0.0) / heads.len() as f32;
    let mut x = names as f32;
    let ends: Vec<i32> = wide.iter().map(|w| (x += w + spare, x).1 as i32 - pad).collect();
    let (head_y, head_h) = (top + pad, l.rows(1.6));
    let y = middle(head_y, head_h, k);
    s.fill([0, head_y, s.w, head_h], HEAD);
    s.text(if zone { "In a zone" } else { "Shots" }, pad * 2, y, k, TEXT);
    heads.iter().zip(&ends).for_each(|(head, &end)| right(s, head, end, y, k, TEXT));
    let from = head_y + head_h;
    let high = l.rows(2.2).min((s.h - foot - pad - from) / t.foes.len().max(1) as i32);
    for (i, f) in t.foes.iter().enumerate() {
        let top = from + i as i32 * high;
        let y = middle(top, high, k);
        let shots = if zone { &f.zone } else { &f.normal };
        let here = Some(f.kind) == picked.map(|p| p.kind).or(near.map(|n| n.kind));
        s.fill([0, top, s.w, high - 2], if here { HEAD } else if i % 2 == 1 { SCREEN } else { BOX });
        s.text(&f.name, pad * 2, y, k, TEXT);
        if !narrow {
            s.text(&format!("x{}", f.left), pad * 2 + s.width(&f.name, k) + 5 * k, y, k, LOW);
            right(s, &f.armour.to_string(), ends[0], y, k, TEXT);
        }
        for (j, needs) in shots.needs.iter().enumerate() {
            let end = ends[j + first];
            let best = j as i32 == shots.best;
            if best {
                let start = if j + first > 0 { ends[j + first - 1] } else { names };
                s.fill([start + l.padded(1.5), top, end - start - pad, high - 2], BEST);
            }
            right(s, &needs.to_string(), end, y, k, if best { GOOD } else { TEXT });
        }
        if !narrow {
            let hit = f.hit_in(zone);
            right(s, &hit.to_string(), ends[ends.len() - 1], y, k, if hit >= 75 { BAD } else { TEXT });
        }
        s.spot(2 + i, [0, top, s.w, high]);
    }
    let half = (s.w as f32 * 0.42).round() as i32;
    if !narrow {
        s.text("Tap an enemy to keep it above.", pad, middle(s.h - foot, foot, k), k, TEXT);
    }
    button(s, 1, [s.w - half, s.h - foot, half, foot], if zone { "Danger zone: on" } else { "Danger zone: off" }, k, zone, l.line);
}

/// The missions in the order to do them, what each counts, and what loses the campaign: after one press, as it names
/// missions still to come.
pub fn plan<'a, G: Of>(p: &mut P<'a>, s: Sight<'a, G>) {
    let t = &s.views.tactics;
    let (shown, picked) = (s.pages.plan, s.pages.goal);
    let chosen = t.goals.iter().find(|g| g.mission == picked).or(t.goals.iter().find(|g| g.first)).or(t.goals.first());
    // The spots: the button that shows or hides it, the one for the map, then the missions.
    let line = chosen.and_then(|g| s.views.map.legend.as_ref()?.iter().position(|l| l.mission == g.mission));
    let actions = [Ask::Plan(!shown), Ask::OnMap(line.unwrap_or(0))].into_iter().chain(t.goals.iter().map(|g| Ask::Goal(g.mission)));
    sheet(p, s.room, actions.collect(), move |s, l| match chosen.filter(|_| t.on) {
        None => say(s, "In flight, check mission order, requirements and how you can lose the campaign.", l.k),
        Some(_) if !shown => {
            say(s, "Which mission to do first and why, what each one needs, and what loses the campaign. It names missions still to come.", l.k);
            let w = s.w.min(s.width("Show the plan", l.big) + l.pad * 12);
            button(s, 0, [(s.w - w) >> 1, (s.h as f32 * 0.68).round() as i32, w, l.rows(2.6)], "Show the plan", l.big, false, l.line);
        }
        Some(chosen) => draw_plan(s, l, t, chosen, line.is_some()),
    });
}

fn draw_plan(s: &mut Sheet, l: Letters, t: &Tactics, chosen: &Goal, on_map: bool) {
    let Letters { k, pad, high: row, narrow, .. } = l;
    let (head, high) = (l.rows(1.6), l.rows(1.9));
    // In a side column what loses the campaign goes under the missions.
    let side = if narrow { 0 } else { (s.w as f32 * 0.56).round() as i32 };
    let left = if narrow { s.w } else { side - pad };
    let loss = if narrow { head + t.goals.len() as i32 * high + pad } else { 0 };
    s.fill([0, 0, left, head], HEAD);
    s.text("Missions", pad * 2, middle(0, head, k), k, TEXT);
    s.fill([side, loss, s.w - side, head], DANGER);
    s.text("Loses the campaign", side + pad * 2, middle(loss, head, k), k, TEXT);
    for (i, g) in t.goals.iter().enumerate() {
        let top = head + i as i32 * high;
        let y = middle(top, high, k);
        // The game's line colour is too light under its green words, so there the chosen mission is framed.
        let picked = g.mission == chosen.mission;
        s.fill([0, top, left, high - 2], if picked && !l.themed { HEAD } else if i % 2 == 1 { SCREEN } else { BOX });
        if picked && l.themed {
            s.frame([0, top, left, high - 2], (k >> 1).max(2), GOOD);
        }
        let (state, rgb) = match g {
            Goal { done: true, .. } => ("Done".into(), GOOD),
            Goal { first: true, .. } => ("First".into(), GOOD),
            Goal { waits: 1.., .. } => (format!("After {}", g.waits), BAD),
            _ => ("Open".to_string(), LOW),
        };
        let space = left - pad * 5 - s.width(&state, k);
        s.say(&format!("{}. {}", g.mission, g.name), pad * 2, y, space, k, if g.done { GOOD } else { TEXT });
        right(s, &state, left - pad * 2, y, k, rgb);
        s.spot(2 + i, [0, top, left, high]);
    }
    let end = if narrow { s.h - l.rows(14.0) } else { head + 8 * high };
    let mends = t.seats > 0 && t.mend > 0;
    let held = (t.losses.len() as f32 + if mends { 1.2 } else { 0.0 }).max(1.0);
    let step = l.rows(1.5).min(((end - loss - head - pad) as f32 / held) as i32);
    for (i, line) in t.losses.iter().enumerate() {
        s.text(line, side + pad * 2, loss + head + pad + i as i32 * step, k, TEXT);
    }
    if mends {
        s.text(&format!("Landed: {} armour each", t.mend), side + pad * 2, end - row - pad, k, GOOD);
    }

    // The mission in hand, and the people on board.
    let foot = l.rows(2.1);
    let (top, low) = (end + pad, s.h - foot - pad);
    s.fill([0, top, s.w, low - top], BOX);
    let mut y = top + l.padded(1.5);
    s.text(&format!("{}. {}", chosen.mission, chosen.name), pad * 2, y, k, GOOD);
    y += l.rows(1.5);
    let next = l.rows(1.42);
    let room = (((low - y) as f32 / (row as f32 * 1.42)) as usize).max(1);
    let wide = s.w - pad * 4;
    let mut why = if chosen.why.is_empty() { Vec::new() } else { s.lines(&format!("{}.", chosen.why), k, wide) };
    why.truncate(2);
    let needs = match chosen {
        Goal { done: true, .. } => "Done.".into(),
        Goal { needs, .. } if !needs.is_empty() => format!("{needs}."),
        _ => "The tables do not say. Read its briefing on Status and missions.".to_string(),
    };
    let mut needs = s.lines(&needs, k, wide);
    needs.truncate(room.saturating_sub(why.len()).max(1));
    for (line, rgb) in needs.iter().map(|line| (line, TEXT)).chain(why.iter().map(|line| (line, LOW))) {
        s.text(line, pad * 2, y, k, rgb);
        y += next;
    }
    let people = if t.seats > 0 { format!("On board {} of {}.", t.load, t.seats) } else { "No seats for people here.".into() };
    s.text(&people, pad, middle(s.h - foot, foot, k), k, if t.seats > 0 && t.load >= t.seats { BAD } else { TEXT });
    let w = s.width("Hide", k) + pad * 6;
    button(s, 0, [s.w - w, s.h - foot, w, foot], "Hide", k, false, l.line);
    if on_map && !chosen.at.is_empty() {
        let map = s.width("On the map", k) + pad * 5;
        button(s, 1, [s.w - w - map - pad, s.h - foot, map, foot], "On the map", k, false, l.line);
    }
}

/// The co-pilots, the vehicles, and the codes of the campaigns reached.
pub fn crew<'a, G: Of>(p: &mut P<'a>, s: Sight<'a, G>) {
    let (t, codes) = (&s.views.tactics, &s.pages.codes);
    let themed = s.room.look.is_some();
    sheet(p, s.room, Vec::new(), move |s, l| {
        let Letters { k, pad, narrow, .. } = l;
        let columns = (s.w / (s.width("8: WWWWWWWWWWW", k) + pad * 3)).max(1);
        let rows = 3 + t.copilots.len() + t.vehicles.len() * 2 + codes.len().div_ceil(columns as usize).max(1);
        let high = l.rows(1.62).min((s.h - pad * 3) / rows as i32);
        let mut table = Table { y: 0, high, l };
        let across = |parts: &[f32]| parts.iter().map(|part| (s.w as f32 * part).round() as i32 - pad * 2).collect::<Vec<_>>();
        // Desert Strike's co-pilots all reload alike.
        let rates = t.copilots.iter().any(|c| c.rate.is_some());
        let ends = match (narrow, rates) {
            (true, true) => across(&[0.62, 0.8, 1.0]),
            (true, false) => across(&[0.75, 1.0]),
            (false, true) => across(&[0.5, 0.67, 0.83, 1.0]),
            (false, false) => across(&[0.55, 0.75, 1.0]),
        };
        let garage = across(&[0.55, 0.75, 1.0]);
        let heads = if narrow { ["Co-pilots", "Reach", "Winch", "Load"] } else { ["Co-pilots", "Fires from", "Winch", "Reloads"] };
        let plain = |words: &[&str]| words.iter().map(|&w| (w.to_string(), TEXT)).collect::<Vec<_>>();
        table.line(s, &plain(&heads[..3 + rates as usize]), &ends, HEAD);
        let most = |of: fn(&CopilotStats) -> i32| t.copilots.iter().map(of).max();
        let [reach, winch, rate] = [most(|c| c.reach), most(|c| c.winch), most(|c| c.rate.unwrap_or(0))];
        for (i, c) in t.copilots.iter().enumerate() {
            let best = |on: bool| if on { GOOD } else { TEXT };
            let mut cells = vec![
                (c.name.clone(), if c.missing { BAD } else { TEXT }),
                (c.reach.to_string(), best(Some(c.reach) == reach)),
                (c.winch.to_string(), best(Some(c.winch) == winch)),
            ];
            cells.extend(c.rate.map(|r| (format!("x{r}"), best(Some(r) == rate))));
            if !narrow && (c.missing || t.on && c.chosen) {
                cells.push(if c.missing { ("Missing".into(), BAD) } else { ("With you".into(), GOOD) });
            }
            let picked = t.on && c.chosen;
            table.line(s, &cells, &ends, if picked && !themed { LIT } else if i % 2 == 1 { SCREEN } else { BOX });
            if picked && themed {
                table.outline(s, 1);
            }
        }
        table.y += pad;
        table.line(s, &plain(&[if t.vehicles.len() > 1 { "Vehicles" } else { "You fly" }, "Armour", "Seats", "Fuel"]), &garage, HEAD);
        for (i, v) in t.vehicles.iter().enumerate() {
            let back = if v.now && !themed { LIT } else if i % 2 == 1 { SCREEN } else { BOX };
            let fuel = match (narrow, v.burns) {
                (true, true) => "Yes",
                (true, false) => "No",
                (false, true) => "Burns it",
                (false, false) => "Needs none",
            };
            let mut cells = plain(&[&v.name, &v.armour.to_string(), &v.seats.to_string(), fuel]);
            cells[0].1 = if v.now { GOOD } else { TEXT };
            table.line(s, &cells, &garage, back);
            table.y -= 2;
            table.line(s, &[(v.weapons.clone(), LOW)], &[], back);
            if v.now && themed {
                table.outline(s, 2);
            }
        }
        table.y += pad;
        table.line(s, &plain(&["Codes you have reached"]), &[], HEAD);
        if codes.is_empty() {
            table.line(s, &plain(&["A code stays here once you win it or type it."]), &[], SCREEN);
        }
        for (i, code) in (0..).zip(codes) {
            let (x, y) = (pad * 2 + i % columns * (s.w / columns), table.y + i / columns * high + pad);
            s.text(&format!("{}:", code.campaign), x, y, k, GOOD);
            let indent = if themed { s.width("8: ", k) } else { 11 * k };
            s.text(&code.letters, x + indent, y, k, TEXT);
        }
    });
}

struct Table {
    y: i32,
    high: i32,
    l: Letters,
}

impl Table {
    /// A line of cells, each with its colour: the first at the left, the others with their right ends at these places.
    fn line(&mut self, s: &mut Sheet, cells: &[(String, u32)], ends: &[i32], back: u32) {
        s.fill([0, self.y, s.w, self.high - 2], back);
        let y = middle(self.y, self.high, self.l.k);
        s.text(&cells[0].0, self.l.pad * 2, y, self.l.k, cells[0].1);
        for ((words, rgb), &end) in cells[1..].iter().zip(ends) {
            right(s, words, end, y, self.l.k, *rgb);
        }
        self.y += self.high;
    }

    /// A frame round the last so many lines.
    fn outline(&self, s: &mut Sheet, lines: i32) {
        let top = self.y - lines * self.high;
        s.frame([0, top, s.w, lines * self.high - 2], (self.l.k >> 1).max(2), GOOD);
    }
}
