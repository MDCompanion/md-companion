// SPDX-License-Identifier: GPL-3.0-only
//! The Table page: the whole table with the ball and the creatures, and how things stand. When asked for, a ring round
//! everything that can be hit now, and in words what to hit next and what it pays.

use crate::mission::{Goal, Mission};
use crate::picture::{Art, Painter, ACROSS, LOOK};
use crate::table::{same_code, HEIGHT, WIDTH};
use crate::view::{Reader, Seen};
use mdpages::nav::Wanted;
use mdpages::ui::{Colour, Look, Own, Page, Pen};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::watched::Watched;

const STYLE: &str = "
.cb { display: flex; width: 100%; height: 100%; gap: calc(var(--mm) * 2.5); font-size: calc(var(--mm) * 5); line-height: 1.22; color: #ffffff; }
.cb .table { flex: none; }
.cb .fill { width: 100%; height: 100%; }
.cb .words { flex: 1; height: 100%; overflow: auto; display: flex; flex-direction: column; }
.cb .words > * { flex: none; }
.cb .line { display: flex; justify-content: space-between; gap: calc(var(--mm) * 3); }
.cb .more { white-space: nowrap; font-weight: bold; }
.cb .title { font-size: calc(var(--mm) * 6.5); font-weight: bold; }
.cb .title .more { color: #ffd02e; }
.cb .head { font-weight: bold; margin-top: calc(var(--mm) * 2.5); }
.cb .done { color: #6dff93; }
.cb .how { padding-left: calc(var(--mm) * 4); color: #ffe9b0; }
.cb .note { margin-top: calc(var(--mm) * 2.5); }
.cb .gate { color: #ffd02e; }
.cb .bonus { color: #3fe0ff; }
.cb .sign { color: #ff7ad9; }
.cb.wait { align-items: center; justify-content: center; }
";

const THEMED: &str = "
.look .cb, .look .cb .how { color: var(--gs-text); }
.look .cb .title, .look .cb .title span { font-size: var(--gs-head); color: var(--gs-score); }
.look .cb .line { flex-wrap: wrap; row-gap: 0; }
.look .cb .more { white-space: normal; }
";

const fn rgb(c: u32) -> Colour {
    [(c >> 16) as u8, (c >> 8) as u8, c as u8, 255]
}
const GATE: Colour = rgb(0xffd02e);
const BONUS: Colour = rgb(0x3fe0ff);
const SIGN: Colour = rgb(0xff7ad9);
const WHITE: Colour = rgb(0xffffff);
const BLACK: Colour = rgb(0);

fn points(n: i32) -> String {
    let digits = n.to_string();
    let mut out = String::new();
    for (i, digit) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(digit);
    }
    out
}

/// The rings round what can be hit now: the spots, their colour and size. The diamond and the wall wear a big one.
fn rings(m: &Mission) -> impl Iterator<Item = (&Goal, Colour, i32)> {
    let size = |name: &str| {
        let has = |parts: &[&str]| parts.iter().any(|p| name.contains(p));
        if has(&["brick", "layer", "Wall"]) { 46 } else if has(&["letters", "targets"]) { 9 } else { 18 }
    };
    m.signs
        .iter()
        .map(|g| (g, SIGN))
        .chain(m.bonus.iter().map(|g| (g, BONUS)))
        .chain(m.goals.iter().map(|g| (g, GATE)))
        .map(move |(g, colour)| (g, colour, size(&g.name)))
}

fn ring(pen: &mut Pen, x: f32, y: f32, r: f32, colour: Colour, unit: f32) {
    for (colour, width) in [(BLACK, 0.7), (colour, 0.36)] {
        let width = width * unit;
        pen.circle(x, y, r + width / 2.0, width, colour);
    }
}

/// The colours of the rings that are on the table now, each with the class that colours its line.
fn key(m: &Mission) -> Vec<(&'static str, &'static str)> {
    let drawn = |g: &Goal| !g.spots.is_empty();
    let next = if m.gate == "shut" { "Yellow rings: to open the gate" } else { "Yellow rings: to the next level" };
    [
        (m.goals.iter().any(drawn), "gate", next),
        (m.bonus.iter().any(drawn), "bonus", "Blue rings: to the bonus stage"),
        (m.signs.iter().any(drawn), "sign", "Pink rings: to higher points"),
    ]
    .into_iter()
    .filter_map(|(up, class, words)| up.then_some((class, words)))
    .collect()
}

fn draw_table(pen: &mut Pen, art: &Art, v: &Seen, ringed: bool, mm: f32) {
    let k = (pen.height / HEIGHT as f32).min(pen.width / WIDTH as f32);
    let whole = [ACROSS as f32 * k, HEIGHT as f32 * k];
    pen.within([0.0, 0.0, WIDTH as f32 * k, whole[1]], |pen| {
        pen.land(&art.land, None, [0.0, 0.0, whole[0], whole[1]], BLACK);
        // The look of a creature, from the column beside the table, with its middle at x, y.
        let look = |pen: &mut Pen, is: i32, x: i32, y: i32| {
            let Some(n) = art.looks.iter().position(|&l| l == is) else { return false };
            let [left, top] = [(x - LOOK / 2) as f32 * k, (y - LOOK / 2) as f32 * k];
            let at = [left - WIDTH as f32 * k, top - (n as i32 * LOOK) as f32 * k, whole[0], whole[1]];
            pen.within([left, top, LOOK as f32 * k, LOOK as f32 * k], |pen| pen.land(&art.land, None, at, BLACK));
            true
        };
        for c in &v.creatures {
            look(pen, c.is, c.x, c.y);
        }
        for (goal, colour, r) in v.mission.iter().filter(|_| ringed).flat_map(rings) {
            for s in &goal.spots {
                ring(pen, s.x as f32 * k, s.y as f32 * k, r as f32 * k, colour, mm);
            }
        }
        if let Some(ball) = v.ball {
            let [x, y] = [ball.x as f32 * k, ball.y as f32 * k];
            if !look(pen, 1, ball.x, ball.y) {
                ring(pen, x, y, 6.0 * k, WHITE, mm);
            }
            ring(pen, x, y, 13.0 * k, WHITE, mm);
        }
    });
}

type P<'a> = Page<'a, Act<()>>;

/// Words at the left, and at the right end.
fn line(p: &mut P, classes: &[&str], text: &str, text_class: &str, more: &str) {
    let mut all = vec!["line"];
    all.extend_from_slice(classes);
    p.el("div", &all, |p| {
        p.say("span", &[text_class], text);
        if !more.is_empty() {
            p.say("span", &["more"], more);
        }
    });
}

fn goal_lines(p: &mut P, g: &Goal, explain: bool) {
    let done = if g.done { "done" } else { "" };
    line(p, &["goal", done], &g.name, "", if g.done { "done" } else { &g.left });
    if !explain || g.done {
        return;
    }
    if let Some(how) = &g.how {
        p.say("div", &["how"], how);
    }
    let each = g.each.filter(|&n| n != 0).map(|n| format!("{} each", points(n)));
    let all = g.pays.filter(|&n| n != 0).map(|n| {
        if each.is_some() { format!("{} for all", points(n)) } else { points(n) }
    });
    let pays: Vec<String> = each.into_iter().chain(all).collect();
    if !pays.is_empty() {
        p.say("div", &["how"], &format!("Pays {}", pays.join(", ")));
    }
}

/// The level and the multiplier, then the guide or only how things stand, and the score for the next extra ball.
fn mission_lines(p: &mut P, m: &Mission, guide: bool, ringed: bool) {
    let times = if m.times > 1 { format!("points x{}", m.times) } else { String::new() };
    line(p, &["title"], &format!("Level {}", m.level), "", &times);
    if guide {
        step_lines(p, m);
    } else {
        if m.gate != "none" {
            p.say("div", &["head"], &format!("Gate {}", m.gate));
        }
        for (class, words) in key(m).into_iter().filter(|_| ringed) {
            p.say("div", &[class], words);
        }
    }
    if let Some(at) = m.extra_ball_at {
        p.say("div", &["note"], &format!("Extra ball at {}", points(at)));
    }
    if !guide {
        p.say("div", &["note"], "Step guide under Display brings the steps.");
    }
}

/// Every goal has a line; only what is under way is explained, so that the page does not fill up.
fn step_lines(p: &mut P, m: &Mission) {
    let gate = if m.gate == "shut" { "To open the gate" } else { "To the next level" };
    p.say("div", &["head", "gate"], gate);
    let next = m.goals.iter().position(|g| !g.done);
    // Where the ball can work at several things at once, each of them that has a target standing is explained.
    let mut explained = 0;
    for (i, g) in m.goals.iter().enumerate() {
        let explain = !g.done && (Some(i) == next || !g.spots.is_empty()) && explained < 2;
        explained += usize::from(explain);
        goal_lines(p, g, explain);
    }
    if let Some(bonus) = &m.bonus {
        p.say("div", &["head", "bonus"], "To the bonus stage");
        goal_lines(p, bonus, true);
    }
    if let Some(signs) = &m.signs {
        p.say("div", &["head", "sign"], "To higher points");
        goal_lines(p, signs, m.goals.len() + usize::from(m.bonus.is_some()) < 5);
    }
}

pub struct TablePage {
    watched: Watched<Reader>,
    painter: Painter,
    known: bool,
    look: Option<Look>,
    /// The player's choices: the steps in words, the rings on the table.
    guide: bool,
    ringed: bool,
}

impl TablePage {
    pub fn new(rom: &[u8]) -> Self {
        let (watched, painter) = (Watched::new(Reader::default()), Painter::default());
        let known = same_code(rom);
        let look = if known { crate::scoreboard::read(rom) } else { None };
        TablePage { watched, painter, known, look, guide: false, ringed: false }
    }

    pub(crate) fn choose(&mut self, kept: &Kept) {
        self.guide = kept.is_on(crate::STEP_GUIDE.name, false);
        self.ringed = kept.is_on(crate::TARGET_RINGS.name, false);
    }

    /// What the page was last drawn from.
    pub fn seen(&self) -> Option<&Seen> {
        self.watched.seen()
    }
}

impl Game for TablePage {
    type Ask = ();

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.0, 6.5], look: &[THEMED] };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.choose(kept);
        if self.known {
            self.painter.after_frame(c);
        }
        self.watched.after_frame(c);
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("table", "Table")]
    }

    // The page draws nothing without its own cartridge's code.
    fn added_now(&self, _key: &str) -> mdpages::Now {
        if self.known { mdpages::Now::Unknown } else { mdpages::Now::Absent }
    }

    fn wanted(&self) -> Option<Wanted> {
        let v = self.seen()?;
        (v.mission.is_some() || (v.away && self.painter.art.is_some())).then_some(Wanted { page: "table", scene: "" })
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut P<'a>) {
        let shown = self.seen().filter(|v| v.mission.is_some() || v.ball.is_some() || v.away);
        let (Some(v), Some(art)) = (shown, &self.painter.art) else {
            let words = if self.guide || self.ringed {
                "Start a game to see the whole table and your next target."
            } else {
                "Start a game to see the whole table."
            };
            return p.el("div", &["cb", "wait"], |p| p.say("div", &[], words));
        };
        let width = (room.height * WIDTH as f32 / HEIGHT as f32).min(room.width * 0.5).floor();
        let own = Own { width: Some(width), ..Own::default() };
        let mm = room.unit;
        let (guide, ringed) = (self.guide, self.ringed);
        p.el("div", &["cb"], |p| {
            p.sized("div", &["table"], own, |p| p.drawing(&["fill"], move |pen| draw_table(pen, art, v, ringed, mm)));
            p.el("div", &["words"], |p| {
                if let Some(n) = v.bonus_ball {
                    p.say("div", &["title"], &format!("Bonus ball {n} of 3"));
                    if guide {
                        p.say("div", &["head", "bonus"], "Use the D-pad to guard the left edge.");
                    }
                    p.say("div", &["how"], "The third miss ends the bonus.");
                } else if v.away {
                    p.say("div", &["title"], "Bonus stage");
                    p.say("div", &["how"], "The table waits as you left it.");
                } else if let Some(m) = &v.mission {
                    mission_lines(p, m, guide, ringed);
                }
            });
        });
    }

    fn ask(&mut self, _ask: (), _kept: &mut Kept) -> Option<&'static str> {
        None
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.painter.reset();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::table::Spot;

    #[test]
    fn the_key_names_only_the_rings_on_the_table() {
        let goal = |spots| Goal { spots, ..Goal::default() };
        let mission = Mission {
            level: 1,
            gate: "shut",
            goals: vec![goal(vec![Spot { x: 1, y: 1 }])],
            bonus: Some(goal(Vec::new())),
            signs: None,
            times: 1,
            extra_ball_at: None,
        };
        assert_eq!(key(&mission), [("gate", "Yellow rings: to open the gate")]);
    }
}
