// SPDX-License-Identifier: GPL-3.0-only
//! The figures of the pause screen with each mission and its state, a mission's briefing and targets after a press; and the
//! pause screen's own pages.

use super::hidden::{Shot, MISSION_SIZE};
use super::level::{figure, fit_rows, swatch, NARROW};
use super::{marks, style, Ask, Of, Sight, P};
use crate::facts::Figure;
use crate::map::Line;
use crate::status::StatusView;
use crate::words::{brief, plain_words};
use mdpages::ui::{thousands, when, Own, Pen};
use mdpages::Act;

/// The height of a row where the lists fit, and the least, in units.
const ROW: f32 = 12.0;
const LEAST: f32 = 8.0;
/// A line of the briefing, in units.
const STEP: f32 = 6.5;

/// A mission's state: the game's own word, or how many so far.
fn state(line: &Line) -> String {
    match (&line.count, &line.state) {
        (Some([so_far, of]), _) => format!("{so_far} of {of}"),
        (None, Some(state)) if !state.is_empty() => plain_words(state),
        _ => if marks::is_done(line) { "Done" } else { "" }.into(),
    }
}

/// The figures, three to a line. Gives how many there are.
fn figures(p: &mut P, s: &StatusView) -> usize {
    let some = |label, value: Option<i32>, figure| value.map(|value| (label, value.to_string(), s.level(figure)));
    let all: Vec<(&str, String, i32)> = [
        Some(("Fuel", s.fuel.to_string(), s.level(Figure::Fuel))),
        Some(("Armour", s.armour.to_string(), s.level(Figure::Armour))),
        Some(("Load", s.load.to_string(), 0)),
        some("Guns", s.guns, Figure::Guns),
        some("Hydras", s.hydras, Figure::Hydras),
        some("Hellfires", s.hellfires, Figure::Hellfires),
        Some(("Lives", s.lives.to_string(), 0)),
        s.score.map(|score| ("Score", thousands(score), 0)),
        Some(("Campaign", s.campaign.to_string(), 0)),
    ]
    .into_iter()
    .flatten()
    .filter(|_| s.on)
    .collect();
    p.el("div", &["figures"], |p| all.iter().for_each(|(label, value, low)| figure(p, label, value, *low)));
    all.len()
}

pub fn status<'a, G: Of>(p: &mut P<'a>, s: Sight<'a, G>) {
    let legend = s.views.map.legend.as_deref().unwrap_or_default();
    p.el("div", &["strike list"], |p| match s.pages.line.and_then(|n| Some((n, legend.get(n)?))) {
        Some((n, line)) if !line.is_hidden() => detail(p, s, n, line),
        _ => list(p, s),
    });
}

fn list<'a, G: Of>(p: &mut P<'a>, s: Sight<'a, G>) {
    let (status, room) = (&s.views.status, s.room);
    let count = figures(p, status);
    let all = if status.on { marks::lines(&s.views.map, true) } else { Vec::new() };
    let (missions, others): (Vec<_>, Vec<_>) = all.into_iter().filter(|(_, l)| l.mission > 0 || l.brief.is_some()).partition(|(_, l)| l.mission > 0);
    p.el("div", &["items"], |p| {
        if missions.is_empty() && others.is_empty() {
            let why = if status.on { "Nothing to list until a flight begins" } else { "Press Start to begin a campaign" };
            return p.say("div", &["note"], why);
        }
        // A line of figures is a Size larger in the game's look.
        let line = room.look.map_or(6.4 * room.unit, |_| ((room.unit * style::BODY / 10.0).floor().max(1.0) + 1.0) * 12.5);
        let high = room.height - count.div_ceil(3) as f32 * line - room.unit;
        let (rows, row) = fit_rows(missions.len().max(others.len()), high, ROW * room.unit, LEAST * room.unit, room.unit);
        let two = room.units() < NARROW;
        for column in missions.chunks(rows).chain(others.chunks(rows)) {
            p.el("div", &["col"], |p| {
                for &(n, line) in column {
                    let own = Own { height: Some(row), ..Own::default() };
                    p.press_sized("button", &[], own, Act::Do(Ask::Line(n)), |p| {
                        swatch(p, s, n);
                        p.el("div", &["words", when(two, "two")], |p| {
                            p.say("span", &[], &marks::title(line));
                            let done = marks::is_done(line);
                            let mission = line.mission > 0;
                            let words = if mission { state(line) } else { marks::count(line) };
                            p.say("b", &[when(done, "done"), when(mission && !done, "live")], &words);
                        });
                    });
                }
            });
        }
    });
}

/// How many targets are left, and their armour where the records have it.
fn targets(line: &Line) -> String {
    if line.total == 0 {
        return String::new();
    }
    let left = format!("{} of {} left", line.left, line.total);
    let armour: Vec<i32> = line.targets.iter().flatten().copied().filter(|&a| a > 0).collect();
    let (Some(low), Some(high)) = (armour.iter().min(), armour.iter().max()) else { return left };
    let armour = match armour.len() {
        ..=4 => armour.iter().map(i32::to_string).collect::<Vec<_>>().join(", "),
        _ if low == high => low.to_string(),
        _ => format!("{low} to {high}"),
    };
    format!("{left}, armour {armour}")
}

/// The words as lines that fit this width.
fn broken(pen: &mut Pen, words: &str, size: f32) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for word in words.split_whitespace() {
        let longer = out.last().map(|last| format!("{last} {word}")).filter(|line| pen.width_of(line, size) <= pen.width);
        match longer {
            Some(line) => *out.last_mut().expect("there was a last one") = line,
            None => out.push(word.into()),
        }
    }
    out
}

fn detail<'a, G: Of>(p: &mut P<'a>, s: Sight<'a, G>, n: usize, line: &'a Line) {
    let unit = s.room.unit;
    p.el("div", &["top"], |p| {
        p.button(&[], Act::Do(Ask::List), |p| p.text("Back"));
        p.say("div", &["title"], &marks::title(line));
        p.say("b", &[when(marks::is_done(line), "done")], &state(line));
    });
    let mut about: Vec<String> = line.title.iter().map(|t| plain_words(t)).collect();
    about.extend(line.armour.map(|a| format!("armour {a}")));
    about.extend(line.notes.iter().flatten().map(|note| plain_words(note).to_lowercase()));
    for words in [about.join(", "), targets(line)] {
        if !words.is_empty() {
            p.say("div", &["about"], &words);
        }
    }
    let themed = s.room.look.is_some();
    let size = if themed { (unit * style::BODY / 10.0).floor().max(1.0) * 10.0 } else { 5.0 * unit };
    p.drawing(&["brief"], move |pen| {
        let all = broken(pen, &brief(line.brief.as_deref().unwrap_or("")), size);
        let step = STEP * unit;
        let fit = ((pen.height / step) as usize).max(1);
        let pages = all.len().div_ceil(fit).max(1) as i32;
        let page = s.pages.brief.get().0.min(pages - 1);
        s.pages.brief.set((page, pages));
        for (i, words) in all.iter().skip(page as usize * fit).take(fit).enumerate() {
            pen.text(words, 0.0, i as f32 * step + (step + size * 0.7) / 2.0, size, pen.colour);
        }
    });
    p.el("div", &["foot"], |p| {
        let counted = s.views.tactics.goals.iter().any(|g| g.mission == line.mission && !g.at.is_empty());
        if line.total > 0 || line.mission > 0 && counted {
            p.button(&[], Act::Do(Ask::OnMap(n)), |p| p.text("Show on map"));
        }
        // Drawn after the briefing, which says how many pages it has.
        p.board(&["wide"], [Act::Do(Ask::Brief(-1)), Act::Do(Ask::Brief(1))], move |pen| {
            let (page, pages) = s.pages.brief.get();
            if pages < 2 {
                return;
            }
            let middle = pen.height / 2.0;
            pen.text(&format!("Page {} of {pages}", page + 1), 3.0 * unit, middle + size * 0.35, size, pen.colour);
            let side = 12.0 * unit;
            for (n, by) in [(0, -1.0), (1, 1.0)] {
                let on = if by < 0.0 { page > 0 } else { page < pages - 1 };
                let left = pen.width - (2 - n) as f32 * (side + unit) + unit;
                let [r, g, b, _] = pen.colour;
                let colour = [r, g, b, if on { 255 } else { 90 }];
                pen.edge(left, 0.0, side, pen.height, (unit / 4.0).round(), colour);
                let (x, long) = (left + side / 2.0, 2.5 * unit * by);
                pen.polygon(&[[x - 3.0 * unit, middle - long], [x + 3.0 * unit, middle - long], [x, middle + long]], colour);
                if on {
                    pen.spot(n, [left, 0.0, side, pen.height]);
                }
            }
        });
    });
}

/// A page of the pause screen: the map and the status page fill the room as the main screen does; the Mission page's frame,
/// which moves, has dots of a whole size.
pub fn shot<'a, G: Of>(p: &mut P<'a>, s: Sight<'a, G>, shot: Shot) {
    s.pages.shot.set(Some((shot, s.pages.frame)));
    let Some(land) = s.pages.hidden.picture(shot) else {
        return p.say("div", &["wait"], if s.views.status.on { "Loading…" } else { "Start a mission to see this." });
    };
    if shot != Shot::Mission {
        return p.drawing(&["shot"], move |pen| pen.land(land, None, [0.0, 0.0, pen.width, pen.height], [0, 0, 0, 255]));
    }
    p.grip(&["shot"], Act::Do(Ask::Mission), move |pen| {
        s.pages.mission_wide.set(pen.width);
        let [w, h] = MISSION_SIZE;
        let k = (pen.width / w).min(pen.height / h).floor().max(1.0);
        let at = [(pen.width - w * k) / 2.0, (pen.height - h * k) / 2.0].map(f32::floor);
        pen.land(land, None, [at[0], at[1], w * k, h * k], [0, 0, 0, 255]);
    });
}
