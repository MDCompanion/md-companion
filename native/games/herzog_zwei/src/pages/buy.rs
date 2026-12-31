// SPDX-License-Identifier: GPL-3.0-only
//! The Buy page: everything this battlefield's order menu sells, compared before the money goes. First the units, in three
//! tables (Fight, Drive, Beats); a tap on one opens its page: every order in plain words, what it costs with the unit, what
//! that leaves and when it is ready. A tap on an order buys it; with "Explain orders" on it only shows the words, and Buy
//! buys. Again repeats the last purchase in one tap. With the game's own menu open the page shows the unit and order the
//! player's cursor is on.
//!
//! It is one drawing, laid out in the page's letters. A page too small for them takes smaller ones.

use super::{Ask, Desk, BAD, P};
use crate::figures::{duel, mech_shots, order_words, unit_kind, unit_short, Figures, Weapon};
use crate::panels::SQUARES;
use crate::reader::HzViews;
use mdpages::compare::{wrap, GAIN};
use mdpages::ui::{Colour, Pen};
use mdpages::{Act, Room};

pub const STYLE: &str = "
.hz-buy { width: 100%; height: 100%; color: #dfe4ec; }
.look .hz-buy { color: var(--gs-text); }
";

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Tab {
    #[default]
    Fight,
    Drive,
    Beats,
}

struct Unit {
    kind: i32,
    name: String,
    price: i32,
    /// The price with its cheapest order.
    least: i32,
    figures: Option<Figures>,
}

pub struct Order {
    pub order: i32,
    name: String,
    /// With the unit.
    pub cost: i32,
    words: String,
}

/// What the page shows.
pub struct Layout {
    on: bool,
    pub money: i32,
    units: Vec<Unit>,
    /// The unit whose page is open, by its place among the units, its orders, and the one picked.
    open: Option<usize>,
    pub orders: Vec<Order>,
    picked: usize,
    explain: bool,
    /// The last unit and order bought, to buy again with one tap, where this battlefield sells it: the words and the cost.
    again: Option<(Ask, String, i32)>,
    /// Why the HQ takes no order now, or empty; and the same in full.
    pub busy: &'static str,
    note: String,
}

impl Layout {
    pub fn new(views: &HzViews, desk: &Desk) -> Layout {
        let battle = &views.battle;
        let me = battle.sides.as_ref().map(|s| &s[0]);
        let shop = if battle.on { &views.shop[..] } else { &[] };
        let figures = |kind: i32| views.figures.iter().find(|f| f.r#type == kind).cloned();
        let unit = |u: &crate::touch::ShopItem| Unit { kind: u.r#type, name: u.name.clone(), price: u.price, least: u.least(), figures: figures(u.r#type) };
        let units: Vec<Unit> = shop.iter().map(unit).collect();
        let open = units.iter().position(|u| Some(u.kind) == desk.unit);
        let order = |o: &crate::touch::ShopOrder, u: &Unit| Order {
            order: o.order,
            name: o.name.clone(),
            cost: u.price + o.fee,
            words: u.figures.as_ref().map_or(String::new(), |f| order_words(o.order, f, views.edge)),
        };
        let orders: Vec<Order> = open.map_or(Vec::new(), |n| shop[n].orders.iter().map(|o| order(o, &units[n])).collect());
        let last = me.and_then(|m| m.last);
        let find = |wanted: Option<i32>| orders.iter().position(|o| Some(o.order) == wanted);
        let usual = last.filter(|l| Some(l.r#type) == desk.unit).map(|l| l.order);
        let picked = find(desk.order).or_else(|| find(usual)).unwrap_or(0);
        let building = || me.and_then(|m| m.building.as_ref()).map(|b| b.r#type.clone());
        let (busy, why) = match me.map_or("none", |m| m.production) {
            _ if battle.carried.is_some() => ("Hands full", "Put down your unit first or you'll change its orders.".into()),
            "building" => {
                let seconds = me.map_or(0, |m| m.seconds);
                ("HQ is building", format!("Your HQ is building {}, ready in {seconds} s.", building().unwrap_or_else(|| "a unit".into())))
            }
            "ready" => ("One is waiting", format!("{} is ready at your HQ: collect it first.", building().unwrap_or_else(|| "A unit".into()))),
            _ => ("", String::new()),
        };
        let again = last.and_then(|last| {
            let unit = shop.iter().find(|u| u.r#type == last.r#type)?;
            let order = unit.orders.iter().find(|o| o.order == last.order)?;
            Some((Ask::Buy { unit: last.r#type, order: last.order }, format!("{}, {}", unit.name, order.name), unit.price + order.fee))
        });
        let note = if !battle.on {
            "Shown during a battle.".into()
        } else if views.note.is_empty() {
            why
        } else {
            views.note.clone()
        };
        Layout { on: battle.on, money: me.map_or(0, |m| m.money), units, open, orders, picked, explain: views.explain, again, busy, note }
    }

    /// Everything that can be pressed on it.
    fn asks(&self) -> Vec<Ask> {
        let mut all = vec![Ask::Tab(Tab::Fight), Ask::Tab(Tab::Drive), Ask::Tab(Tab::Beats), Ask::Unit(None), Ask::Explain];
        all.extend(self.units.iter().map(|u| Ask::Unit(Some(u.kind))));
        all.extend(self.again.iter().map(|a| a.0));
        if let Some(open) = self.open {
            let unit = self.units[open].kind;
            all.extend(self.orders.iter().flat_map(|o| [Ask::Order(o.order), Ask::Buy { unit, order: o.order }]));
        }
        all
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Tone {
    Text,
    Figure,
    Good,
    Bad,
    Line,
    Band,
}

enum Op {
    /// `columns`: digits all as wide, to stand under each other.
    Text { x: f32, y: f32, tone: Tone, words: String, columns: bool },
    /// An arrow down.
    Down { x: f32, y: f32, tone: Tone },
    Rect { at: [f32; 4], tone: Tone },
}

/// How wide a text is; with `true` in the digits for tables.
type Measure<'a> = &'a mut dyn FnMut(&str, bool) -> f32;

/// The page laid out in letters `u` pixels high.
struct Placed<'a> {
    u: f32,
    /// The width of a thin line.
    line: f32,
    measure: Measure<'a>,
    ops: Vec<Op>,
    taps: Vec<([f32; 4], Ask)>,
    /// How far the words reach to the right; more than the page is wide: smaller letters.
    widest: f32,
    height: f32,
}

/// A table's cell. `down`: an arrow down before it, the foe wins: no side's colour, and to be told without any.
struct Cell {
    words: String,
    tone: Tone,
    down: bool,
}

impl Cell {
    fn new(words: impl ToString, tone: Tone) -> Cell {
        Cell { words: words.to_string(), tone, down: false }
    }

    fn dash() -> Cell {
        Cell::new("-", Tone::Text)
    }
}

/// A table's heads, each unit's cells and what the columns mean. The best of a column is green.
fn table(tab: Tab, v: &Layout, edge: f64) -> (Vec<&'static str>, Vec<Vec<Cell>>, String) {
    let harm = |f: &Figures| f64::from(f.weapon().map_or(0, |w: Weapon| w.harm));
    let reach = |f: &Figures| f64::from(f.weapon().map_or(0, |w| w.reach));
    let rate = |f: &Figures| f.weapon().map_or(0.0, |w| 60.0 / f64::from(w.every));
    let best = |get: &dyn Fn(&Figures) -> f64| v.units.iter().filter_map(|u| u.figures.as_ref()).map(get).fold(0.0, f64::max);
    let cell = |n: f64, top: f64, words: String| if n == 0.0 { Cell::dash() } else { Cell::new(words, if n == top { Tone::Good } else { Tone::Text }) };
    // Cells for a unit without figures.
    let bare = |n: usize| (0..n).map(|_| Cell::dash());
    match tab {
        Tab::Fight => {
            let armour = |f: &Figures| f64::from(f.armour);
            let two = |n: f64| ((n * 100.0).round() / 100.0).to_string();
            let columns: [(&dyn Fn(&Figures) -> f64, &dyn Fn(f64) -> String); 4] =
                [(&armour, &|n| n.to_string()), (&harm, &|n| n.to_string()), (&rate, &two), (&reach, &|n| n.to_string())];
            let row = |u: &Unit| {
                let mut row = vec![Cell::new(u.least, if v.money < u.least { Tone::Bad } else { Tone::Figure })];
                match &u.figures {
                    Some(f) => row.extend(columns.iter().map(|(get, say)| cell(get(f), best(get), say(get(f))))),
                    None => row.extend(bare(4)),
                }
                row
            };
            let legend = "From includes the cheapest order. Rate in shots per second. Reach in squares, 10 per screen. SAM hits only the mech, GRM all. Others cannot hit a flying mech.";
            (vec!["From", "Armour", "Harm", "Rate", "Reach"], v.units.iter().map(row).collect(), legend.into())
        }
        Tab::Drive => {
            let speed = |f: &Figures| (f.speed + 0.5).floor();
            let quick = v.units.iter().filter_map(|u| u.figures.as_ref()).map(|f| f.build).fold(f64::INFINITY, f64::min);
            let row = |u: &Unit| {
                let left = v.money - u.least;
                let mut row: Vec<Cell> = match &u.figures {
                    None => bare(4).collect(),
                    Some(f) => {
                        let fuel = match f.drives {
                            _ if f.speed == 0.0 => Cell::dash(),
                            None => Cell::new("Any", Tone::Good),
                            Some(squares) => Cell::new(squares, Tone::Text),
                        };
                        let shots = [f.gun, f.missile].into_iter().flatten().map(|w| w.count).find(|&n| n != 0);
                        let ready = Cell::new(format!("{:.1}s", f.build), if f.build == quick { Tone::Good } else { Tone::Text });
                        let fast = speed(f);
                        vec![cell(fast, best(&speed), fast.to_string()), fuel, shots.map_or_else(Cell::dash, |n| Cell::new(n, Tone::Text)), ready]
                    }
                };
                row.push(Cell::new(left, if left < 0 { Tone::Bad } else { Tone::Figure }));
                row
            };
            let legend = format!("Fuel: squares on a full tank, the map is {SQUARES} wide. Stuck at a cliff burns fuel too. Left: after the cheapest order.");
            (vec!["Speed", "Fuel", "Shots", "Ready", "Left"], v.units.iter().map(row).collect(), legend)
        }
        Tab::Beats => {
            let mut heads: Vec<&str> = v.units.iter().map(|u| unit_short(u.kind).unwrap_or("?")).collect();
            heads.push("Mech");
            let row = |u: &Unit| {
                let Some(f) = &u.figures else { return bare(v.units.len() + 1).collect() };
                let against = |foe: &Unit| {
                    let Some(foe) = &foe.figures else { return Cell::dash() };
                    let (shots, wins) = duel(f, foe, edge);
                    let tone = [Tone::Bad, Tone::Text, Tone::Good][(wins + 1) as usize];
                    Cell { down: wins < 0, ..Cell::new(shots.map_or("-".into(), |n| n.to_string()), tone) }
                };
                let mut row: Vec<Cell> = v.units.iter().map(against).collect();
                row.push(mech_shots(f).map_or_else(Cell::dash, |n| Cell::new(n, Tone::Text)));
                row
            };
            let legend = "Shots to destroy each foe. Green: yours wins alone. Arrow down: the foe wins. A dash: it never can.";
            (heads, v.units.iter().map(row).collect(), legend.into())
        }
    }
}

impl Placed<'_> {
    fn wide(&mut self, words: &str) -> f32 {
        (self.measure)(words, false)
    }

    fn text(&mut self, words: &str, x: f32, y: f32, tone: Tone) {
        self.widest = self.widest.max(x + self.wide(words));
        self.ops.push(Op::Text { x: x.round(), y: y.round(), tone, words: words.into(), columns: false });
    }

    fn right(&mut self, words: &str, x: f32, y: f32, tone: Tone) {
        let wide = self.wide(words);
        self.text(words, x - wide, y, tone);
    }

    /// The letters are seven tenths of their size tall: their top for a line in the middle of a box.
    fn middle(&self, y: f32, h: f32) -> f32 {
        y + (h - self.u * 0.7) / 2.0
    }

    fn button(&mut self, [x, y, w, h]: [f32; 4], tone: Tone, ask: Option<Ask>) {
        let t = (self.u * 0.075).round().max(1.0);
        let sides = [([x, y, w, h], Tone::Band), ([x, y, w, t], tone), ([x, y + h - t, w, t], tone), ([x, y, t, h], tone), ([x + w - t, y, t, h], tone)];
        self.ops.extend(sides.map(|(at, tone)| Op::Rect { at: at.map(f32::round), tone }));
        self.taps.extend(ask.map(|ask| ([x, y, w, h], ask)));
    }

    fn rule(&mut self, y: f32, w: f32) {
        self.ops.push(Op::Rect { at: [0.0, y.round(), w, self.line], tone: Tone::Line });
    }

    fn cut(&mut self, words: &str, w: f32) -> Vec<String> {
        let measure = &mut self.measure;
        if words.is_empty() { Vec::new() } else { wrap(words, 0.0, w, &mut |words, _| measure(words, false)) }
    }

    fn tall(&mut self, words: &str, w: f32) -> f32 {
        self.cut(words, w).len() as f32 * self.u * 1.15
    }

    /// Writes on as many lines as it takes, and gives their height.
    fn lines(&mut self, words: &str, x: f32, y: f32, w: f32, tone: Tone) -> f32 {
        let all = self.cut(words, w);
        for (i, line) in all.iter().enumerate() {
            self.text(line, x, y + i as f32 * self.u * 1.15, tone);
        }
        all.len() as f32 * self.u * 1.15
    }

    /// One unit: its orders, one under the other, and what the picked one does and comes to.
    fn unit(&mut self, v: &Layout, unit: &Unit, width: f32, height: f32) {
        let u = self.u;
        let money = format!("P1 {}G", v.money);
        let Some(picked) = v.orders.get(v.picked) else { return };
        let top = u * 1.9;
        let back = self.wide("Units") + u;
        self.button([0.0, 0.0, back, top], Tone::Line, Some(Ask::Unit(None)));
        let head = self.middle(0.0, top);
        self.text("Units", u * 0.5, head, Tone::Text);
        let title = unit_kind(unit.kind).map_or(unit.name.clone(), |kind| format!("{}: {kind}", unit.name));
        let fixed = back + u * 1.7 + self.wide(&money);
        let fits = fixed + self.wide(&title) <= width;
        let minimum = fixed + self.wide(&unit.name);
        self.widest = self.widest.max(minimum);
        // With explanations off, even a shortage or a busy HQ leaves the order buttons asking to buy.
        let x = back + u * 0.7;
        self.text(if fits { &title } else { &unit.name }, x, head - u * 0.5, Tone::Text);
        self.right(&money, width, head - u * 0.5, Tone::Figure);
        let (cue, tone) = if v.explain { ("Tap order to preview", Tone::Good) } else { ("Tap order to buy", Tone::Figure) };
        self.text(cue, x, head + u * 0.5, tone);
        let pad = u * 0.3;
        let foot = self.tall(&v.note, width - pad);
        let y0 = top + u * 0.35;
        let room = height.max(y0 + u * 12.0) - y0 - if foot > 0.0 { foot + u * 0.2 } else { 0.0 };
        let total = |o: &Order| format!("Total {}G", o.cost);
        let mut column = self.wide("Explain orders");
        for o in &v.orders {
            column = column.max(self.wide(&o.name)).max(self.wide(&total(o)));
        }
        let column = column + u;
        let each = (u * 2.7).min(room / (v.orders.len() + 1) as f32);
        let h = each - u * 0.2;
        for (i, o) in v.orders.iter().enumerate() {
            let y = y0 + i as f32 * each;
            let ask = if v.explain { Ask::Order(o.order) } else { Ask::Buy { unit: unit.kind, order: o.order } };
            self.button([0.0, y, column, h], if i == v.picked { Tone::Figure } else { Tone::Line }, Some(ask));
            let from = y + (h - u * 1.75) / 2.0;
            self.text(&o.name, u * 0.5, from, Tone::Text);
            self.text(&total(o), u * 0.5, from + u * 1.05, if o.cost > v.money { Tone::Bad } else { Tone::Figure });
        }
        let under = y0 + v.orders.len() as f32 * each;
        self.button([0.0, under, column, h], if v.explain { Tone::Good } else { Tone::Line }, Some(Ask::Explain));
        let middle = self.middle(under, h);
        self.text("Explain orders", u * 0.5, middle, if v.explain { Tone::Good } else { Tone::Text });

        let x = column + u * 0.7;
        let w = width - x;
        let mut y = y0 + self.lines(&picked.words, x, y0, w, Tone::Text) + u * 0.4;
        let bar = u * 2.2;
        let short = v.money < picked.cost;
        let mut sums = vec![("Leaves you", format!("{}G", v.money - picked.cost), if short { Tone::Bad } else { Tone::Figure })];
        sums.extend(unit.figures.as_ref().map(|f| ("Ready in", format!("{:.1}s", f.build), Tone::Figure)));
        y = y.max(y0 + room - bar - u * 0.3 - sums.len() as f32 * u * 1.15);
        for (label, value, tone) in sums {
            self.text(label, x, y, Tone::Text);
            self.right(&value, width, y, tone);
            y += u * 1.15;
        }
        y += u * 0.1;
        let can = v.busy.is_empty() && !short;
        let label = match (v.busy, short, v.explain) {
            ("", true, _) => format!("{}G short", picked.cost - v.money),
            ("", _, true) => format!("Buy {}G", picked.cost),
            ("", ..) => total(picked),
            (busy, ..) => busy.into(),
        };
        // With the words asked for, this is the button that buys; else each order is.
        let mut at = x;
        if v.explain {
            let ask = can.then_some(Ask::Buy { unit: unit.kind, order: picked.order });
            self.button([x, y, w, bar], if can { Tone::Figure } else { Tone::Line }, ask);
            at += (w - self.wide(&label)) / 2.0;
        }
        let tone = if short && v.busy.is_empty() { Tone::Bad } else if can { Tone::Figure } else { Tone::Text };
        let middle = self.middle(y, bar);
        self.text(&label, at, middle, tone);
        y = (y + bar + u * 0.2).max(under + each);
        if foot > 0.0 {
            y += self.lines(&v.note, pad, y, width - pad, Tone::Text);
        }
        if w < u * 9.0 {
            // The words need a column to stand in.
            self.widest = self.widest.max(width + 1.0);
        }
        self.height = y;
    }

    fn cell_wide(&mut self, cell: &Cell) -> f32 {
        (self.measure)(&cell.words, true) + if cell.down { self.u * 0.75 } else { 0.0 }
    }

    fn tables(&mut self, v: &Layout, tab: Tab, edge: f64, width: f32, height: f32) {
        let u = self.u;
        let pad = u * 0.3;
        let money = format!("P1 {}G", v.money);
        let high = u * 1.9;
        let each = (u * 6.0).min((width - self.wide(&money) - u * 0.8) / 3.0);
        let head = self.middle(0.0, high);
        for (i, (id, name)) in [(Tab::Fight, "Fight"), (Tab::Drive, "Drive"), (Tab::Beats, "Beats")].into_iter().enumerate() {
            let (x, w, on) = (i as f32 * each, each - u * 0.25, id == tab);
            self.button([x, 0.0, w, high], if on { Tone::Figure } else { Tone::Line }, Some(Ask::Tab(id)));
            let wide = self.wide(name);
            self.text(name, x + (w - wide) / 2.0, head, if on { Tone::Figure } else { Tone::Text });
        }
        self.right(&money, width, head, Tone::Figure);
        let (heads, rows, legend) = table(tab, v, edge);
        let names = v.units.iter().map(|unit| self.wide(&unit.name)).fold(0.0, f32::max) + pad;
        let mut columns = Vec::new();
        for (i, head) in heads.iter().enumerate() {
            let wide = self.wide(head);
            columns.push(rows.iter().fold(wide, |wide, row| wide.max(self.cell_wide(&row[i]))));
        }
        let count = columns.len() as f32;
        let takes = names + columns.iter().sum::<f32>() + pad;
        let gap = (u * 0.35).min((width - takes) / count).max(u * 0.15);
        let need = takes + gap * count;
        self.widest = self.widest.max(need);
        let spare = (width - need).max(0.0) / count;
        let mut x = names;
        let ends: Vec<f32> = columns.iter().map(|c| { x += c + gap + spare; x }).collect();
        let mut y = high + u * 0.3;
        for (head, &end) in heads.iter().zip(&ends) {
            self.right(head, end, y, Tone::Text);
        }
        y += u * 1.05;
        let foot = self.tall(&legend, width - pad) + self.tall(&v.note, width - pad) + if v.again.is_some() { u * 1.95 } else { 0.0 } + u * 0.25;
        let row_high = (u * 2.1).min((height - y - foot) / v.units.len().max(1) as f32).max(u * 1.2);
        for (unit, row) in v.units.iter().zip(&rows) {
            self.rule(y, width);
            let line = self.middle(y, row_high);
            self.text(&unit.name, pad, line, Tone::Text);
            for (cell, &end) in row.iter().zip(&ends) {
                let words = (self.measure)(&cell.words, true);
                self.ops.push(Op::Text { x: (end - words).round(), y: line.round(), tone: cell.tone, words: cell.words.clone(), columns: true });
                if cell.down {
                    let wide = self.cell_wide(cell);
                    self.ops.push(Op::Down { x: (end - wide).round(), y: line.round(), tone: cell.tone });
                }
            }
            self.taps.push(([0.0, y, width, row_high], Ask::Unit(Some(unit.kind))));
            y += row_high;
        }
        self.rule(y, width);
        y += u * 0.2;
        if let Some((ask, name, cost)) = &v.again {
            let h = u * 1.75;
            self.button([0.0, y, width, h], Tone::Line, Some(*ask));
            let price = format!("{cost}G");
            let room = width - self.wide(&price) - u * 1.5;
            let whole = format!("Again: {name}");
            let line = self.middle(y, h);
            let words = if self.wide(&whole) <= room { &whole } else { name };
            self.text(words, u * 0.5, line, Tone::Text);
            self.right(&price, width - u * 0.5, line, if *cost > v.money { Tone::Bad } else { Tone::Figure });
            y += u * 1.95;
        }
        y += self.lines(&v.note, pad, y, width - pad, Tone::Figure);
        y += self.lines(&legend, pad, y, width - pad, Tone::Text);
        self.height = y;
    }
}

fn place<'a>(v: &Layout, tab: Tab, edge: f64, width: f32, height: f32, k: f32, measure: Measure<'a>) -> Placed<'a> {
    let line = (k / 2.0).round().max(1.0);
    let mut page = Placed { u: 10.0 * k, line, measure, ops: Vec::new(), taps: Vec::new(), widest: 0.0, height: 0.0 };
    if !v.on {
        let pad = page.u * 0.3;
        page.height = page.lines(&v.note, pad, pad, width - 2.0 * pad, Tone::Text) + pad;
    } else if let Some(open) = v.open {
        page.unit(v, &v.units[open], width, height);
    } else {
        page.tables(v, tab, edge, width, height);
    }
    page
}

/// Seven rows of an arrow down, the highest bit on the left.
const DOWN: [u8; 7] = [0, 0xfe, 0x7c, 0x38, 0x10, 0, 0];

/// The widest digit.
fn digit(pen: &mut Pen, size: f32) -> f32 {
    ('0'..='9').map(|d| pen.width_of(d.encode_utf8(&mut [0; 4]), size)).fold(0.0, f32::max)
}

pub fn buy<'a>(p: &mut P<'a>, v: Layout, tab: Tab, edge: f64, room: Room<'a>) {
    let figure = room.look.and_then(|l| l.accents.iter().find(|a| a.0 == "figure")).map_or([0xff, 0xd3, 0x6b, 255], |a| a.1);
    let asks = v.asks();
    p.board(&["hz-buy"], asks.clone().into_iter().map(Act::Do), move |pen| {
        let (width, height) = (pen.width.floor(), pen.height.floor());
        let mut k = (room.unit * super::BODY / 10.0).floor().max(1.0);
        let (ops, taps) = loop {
            let size = 10.0 * k;
            let each = digit(pen, size);
            let mut measure = |words: &str, columns: bool| {
                if !columns {
                    return pen.width_of(words, size);
                }
                words.chars().map(|c| if c.is_ascii_digit() { each } else { pen.width_of(c.encode_utf8(&mut [0; 4]), size) }).sum()
            };
            let page = place(&v, tab, edge, width, height, k, &mut measure);
            if k <= 1.0 || page.widest <= width + 0.5 && page.height <= height + 0.5 {
                break (page.ops, page.taps);
            }
            k -= 1.0;
        };
        let size = 10.0 * k;
        let text = pen.colour;
        let colour = |tone: Tone| -> Colour {
            match tone {
                Tone::Text => text,
                Tone::Figure => figure,
                Tone::Good => GAIN,
                Tone::Bad => BAD,
                Tone::Line => [0x5a, 0x64, 0x78, 255],
                Tone::Band => [0x10, 0x14, 0x1d, 255],
            }
        };
        for op in ops {
            match op {
                Op::Rect { at: [x, y, w, h], tone } => pen.fill(x, y, w, h, colour(tone)),
                Op::Down { x, y, tone } => {
                    for (row, bits) in DOWN.iter().enumerate() {
                        let (from, wide) = (bits.leading_zeros() as f32, bits.count_ones() as f32);
                        pen.fill(x + from * k, y + row as f32 * k, wide * k, k, colour(tone));
                    }
                }
                Op::Text { x, y, tone, words, columns } => {
                    let base = y + size * 0.7;
                    // Digits of one width already stand under each other.
                    let each = digit(pen, size);
                    if !columns || words.chars().all(|c| !c.is_ascii_digit() || pen.width_of(c.encode_utf8(&mut [0; 4]), size) == each) {
                        pen.text(&words, x, base, size, colour(tone));
                        continue;
                    }
                    let mut x = x;
                    for c in words.chars() {
                        let own = pen.width_of(c.encode_utf8(&mut [0; 4]), size);
                        let wide = if c.is_ascii_digit() { each } else { own };
                        pen.text(c.encode_utf8(&mut [0; 4]), x + ((wide - own) / 2.0).floor(), base, size, colour(tone));
                        x += wide;
                    }
                }
            }
        }
        for (at, ask) in taps {
            if let Some(n) = asks.iter().position(|&a| a == ask) {
                pen.spot(n, at);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::panels::Battle;
    use crate::touch::{ShopItem, ShopOrder};
    use std::rc::Rc;

    fn item(kind: i32, name: &str, price: i32, order: i32, fee: i32) -> ShopItem {
        ShopItem { r#type: kind, name: name.into(), price, orders: vec![ShopOrder { order, name: "Guard".into(), fee }] }
    }

    #[test]
    fn the_whole_cost_is_shown_and_every_tap_can_be_asked_for() {
        let views = HzViews {
            battle: Battle { on: true, ..Battle::default() },
            shop: Rc::new(vec![item(0, "AMR-51D", 1300, 5, 100), item(4, "SUPPLY", 1500, 15, 580)]),
            busy: false,
            note: String::new(),
            figures: Rc::default(),
            edge: Default::default(),
            computer: true,
            purse: false,
            explain: false,
        };
        for unit in [None, Some(4)] {
            let v = Layout::new(&views, &Desk { unit, ..Desk::default() });
            assert_eq!(v.units.iter().map(|u| u.least).collect::<Vec<_>>(), [1400, 2080]);
            assert_eq!(v.orders.first().map(|o| o.cost), unit.map(|_| 2080));
            let mut measure = |words: &str, _| words.len() as f32 * 20.0;
            let page = place(&v, Tab::Fight, 1.0, 1200.0, 800.0, 4.0, &mut measure);
            assert!(!page.taps.is_empty() && page.taps.iter().all(|t| v.asks().contains(&t.1)));
        }
    }
}
