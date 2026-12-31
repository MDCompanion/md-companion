// SPDX-License-Identifier: GPL-3.0-only
//! The run in hand, the taxi and the log of runs.

use super::deck::{button, deck, line, nav, pages, pair, photo, wallet};
use super::matrix::connection;
use super::{short_of_rent, step, Ask, Rows, Sight, P};
use crate::guide::{Guide, Screen};
use crate::offer::yen;
use crate::runs::{LogView, Logged, Money, RunView, Stop, KEEP_RUNS};
use mdpages::ui::{when, Colour, Pen};
use shared::clock::Local;

/// What is done at each end of the run.
fn verbs(run: &RunView) -> [&'static str; 2] {
    match &run.r#type[..] {
        "Delivery" => ["Collect", "Deliver"],
        "Escort" => ["Meet", "Escort"],
        _ => ["Start", "Finish"],
    }
}

/// The next step in one line, for the map of a low screen.
pub fn next_step(run: &RunView) -> String {
    let verb = match (verbs(run), run.next) {
        (["Start", _], _) => "Next",
        ([from, _], "from") => from,
        ([_, to], _) => to,
    };
    format!("{verb}   {}   {}", run.next_place().name, yen(run.pay.into()))
}

/// The run in two sentences.
pub fn sentences(run: &RunView) -> [String; 2] {
    let (from, to) = (&run.from, &run.to);
    let way = match () {
        _ if from.district != to.district => format!("{} ({}) to {} ({})", from.name, from.district_name, to.name, to.district_name),
        _ if from.district == run.area => format!("{} to {}", from.name, to.name),
        _ => format!("{} to {} ({})", from.name, to.name, to.district_name),
    };
    let stage = match run.stage {
        "offered" => "On offer, or just taken",
        "taken" => "Taken",
        _ if run.r#type == "Escort" => "Client with you",
        _ => "Package in hand",
    };
    let next = run.next_place();
    let place = match () {
        _ if run.next_here => "green on the map".into(),
        _ if run.street => format!("in {}: take a taxi", next.district_name),
        _ => format!("in {}", next.district_name),
    };
    [format!("{}, {} nuyen: {way}.", run.r#type, run.pay), format!("{stage}. Next: {} ({place}).", next.name)]
}

fn ride(stop: &Stop) -> String {
    match (stop.ride, stop.fare) {
        ("visa", _) => "Needs a visa".into(),
        ("later", Some(fare)) => format!("Not yet (e.g. ¥{fare})"),
        ("later", None) => "Not yet".into(),
        (_, Some(fare)) => format!("Example ¥{fare}"),
        _ => "Rides there".into(),
    }
}

pub fn taxi<'a>(p: &mut P<'a>, s: Sight<'a>, guide: &'a Guide) {
    let (v, run) = (&s.v.taxi, &s.v.run);
    let find = |area: i32| v.stops.iter().position(|stop| stop.area == area);
    let here = find(v.here);
    let wanted = s.pages.stop.or(run.on.then(|| run.next_place().district));
    let at = wanted.and_then(find).or(here).unwrap_or(0);
    let stop = &v.stops[at];
    // The game's map steps through the districts to the left.
    let steps = here.map(|here| (at + v.stops.len() - here) % v.stops.len());
    let (terminal, nuyen) = (guide.screen == Screen::Terminal, s.v.party[0].nuyen);
    deck(p, s, |p| {
        let other = |by| Ask::Stop(v.stops[step(at, by, v.stops.len())].area);
        nav(p, other(-1), other(1), |p| {
            p.say("div", &["title"], &stop.name);
            p.say("div", &["tag"], &format!("{} of {}{}", at + 1, v.stops.len(), if stop.visited { "  /  Visited" } else { "" }));
        });
        p.el("div", &["glass"], |p| {
            let how = match steps {
                _ if v.waiting => "Pay Stoker first".into(),
                None => "Find a blue terminal".into(),
                Some(0) => "You are here".into(),
                _ if stop.ride == "visa" => "Get a visa".into(),
                Some(1) => "Press Left once".into(),
                Some(n) => format!("Press Left {n} times"),
            };
            let price = match () {
                _ if v.waiting && short_of_rent(s.v) > 0 => format!("{} short", yen(short_of_rent(s.v))),
                _ if stop.ride == "here" => String::new(),
                _ => ride(stop),
            };
            pair(p, ["title", &how], ["price", &price]);
            if let Some(fare) = stop.fare.filter(|_| stop.ride == "yes") {
                line(p, |p| {
                    p.say("div", &[], &format!("{} held", yen(nuyen)));
                    wallet(p, nuyen, fare.into(), "if paid");
                });
            }
            p.say("div", &[], stop.note);
        });
        if terminal {
            connection(p, guide);
        } else if !v.waiting {
            p.say("div", &["note"], "Walk up to a blue terminal and call a taxi.");
        }
        let most = match (terminal, s.narrow()) {
            (true, true) => 1,
            (true, false) => 3,
            (false, true) => 4,
            (false, false) => 6,
        };
        pages(p, s, Rows::Places, [stop.places.len(), most, 0], "Places", |p, n| p.say("div", &["place"], &stop.places[n]));
    });
}

/// The run in hand, or what to do without one.
fn job(p: &mut P, s: Sight, guide: &Guide) {
    let (run, nuyen) = (&s.v.run, s.v.party[0].nuyen);
    let offered = guide.screen == Screen::Fixer && run.stage == "offered";
    if run.on {
        let title = match () {
            _ if offered => "Offer",
            _ if run.stage == "carrying" => "In transit",
            _ => "Next stop",
        };
        p.el("div", &["banner"], |p| {
            p.say("div", &["title"], &format!("{title}  /  {}", run.r#type));
            p.say("div", &["price"], &yen(run.pay.into()));
        });
        p.el("div", &["person"], |p| {
            let portrait = s.pages.display.as_ref().filter(|d| offered && d.screen == Screen::Fixer);
            photo(p, s, portrait.and_then(|d| d.image.as_ref()), 24.0);
            p.el("div", &["details"], |p| {
                for ((place, side), verb) in [(&run.from, "from"), (&run.to, "to")].into_iter().zip(verbs(run)) {
                    let next = side == run.next;
                    p.say("div", &[if next { "price" } else { "tag" }], &format!("{verb}  /  {}", place.district_name));
                    p.say("div", &[if next { "title" } else { "note" }], &place.name);
                }
            });
        });
        if !offered && run.street && !run.next_here {
            p.say("div", &["glass"], &format!("Call a taxi for {}.", run.next_place().district_name));
        }
    } else {
        p.el("div", &["banner"], |p| {
            p.say("div", &["title"], "Run log");
            p.say("div", &["price"], &format!("{} earned", yen(s.v.log.earned)));
        });
        if let Some(goal) = s.v.goals.current.as_ref().filter(|_| s.pages.goals_on) {
            p.say("div", &["glass"], goal.title);
        }
        if !guide.cleared_rent && short_of_rent(s.v) > 0 {
            p.say("div", &["note"], "Ask the fixer in the Jump House for a delivery.");
        }
    }
    if !guide.cleared_rent {
        let short = short_of_rent(s.v);
        let rent = if short > 0 { format!("{} short for rent", yen(short)) } else { "Ready to pay Stoker".into() };
        pair(p, ["price", &format!("{} held", yen(nuyen))], ["", &rent]);
    }
}

const NUYEN: Colour = [0xf2, 0xd1, 0x6b, 255];
const KARMA: Colour = [0xc3, 0x9a, 0xf2, 255];

/// Nuyen and karma over time, each against its own highest, in steps: a value holds until it changes.
fn chart(pen: &mut Pen, money: &[Money]) {
    let (Some(first), Some(last)) = (money.first(), money.last()) else { return };
    let thick = (pen.height / 24.0).round().max(2.0);
    let (wide, high) = (pen.width - thick * 4.0, pen.height - thick * 4.0);
    let span = last.at - first.at;
    for (value, colour) in [((|m| m.nuyen) as fn(&Money) -> i64, NUYEN), (|m| m.karma, KARMA)] {
        let most = money.iter().map(value).max().unwrap_or(0).max(1) as f32;
        let place = |(n, m): (usize, &Money)| {
            let along = if span > 0.0 { ((m.at - first.at) / span) as f32 } else { n as f32 / (money.len() - 1).max(1) as f32 };
            [(thick * 2.0 + along * wide).round(), (thick * 2.0 + high - value(m) as f32 / most * high).round()]
        };
        let mut from = place((0, first));
        for to in money.iter().enumerate().map(place).chain([[thick * 2.0 + wide, place((0, last))[1]]]) {
            let half = thick / 2.0;
            pen.fill(from[0] - half, from[1] - half, to[0] - from[0] + thick, thick, colour);
            pen.fill(to[0] - half, from[1].min(to[1]) - half, thick, (to[1] - from[1]).abs() + thick, colour);
            from = to;
        }
    }
}

/// Day, month and time of milliseconds since 1970.
fn date(at: f64) -> String {
    const MONTHS: [&str; 12] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    let Local { month, day, hour, minute, .. } = shared::clock::local(at as u64);
    format!("{day} {} {hour:02}:{minute:02}", MONTHS[month.min(11)])
}

/// "A (X)" and "B (X)" as "A to B (X)".
fn route(run: &Logged) -> String {
    let split = |text: &'_ str| text.strip_suffix(')').and_then(|t| t.rsplit_once(" (")).map(|(a, b)| (a.to_string(), b.to_string()));
    match (split(&run.from), split(&run.to)) {
        (Some((from, one)), Some((to, other))) if one == other => format!("{from} to {to} ({one})"),
        _ => format!("{} to {}", run.from, run.to),
    }
}

fn logged(p: &mut P, run: &Logged) {
    let (name, words) = match run.outcome {
        "open" => ("price", "Under way"),
        "paid" => ("paid", "Paid"),
        _ => ("danger", "Not paid"),
    };
    p.el("div", &["entry"], |p| {
        p.say("span", &[name], words);
        p.say("span", &["num"], &format!(" {}, {}", run.r#type, run.pay));
        let place = if run.r#where.is_empty() { String::new() } else { format!("{}, ", run.r#where) };
        p.say("span", &[], &format!(": {}. {place}{}", route(run), date(run.at)));
    });
}

fn history<'a>(p: &mut P<'a>, s: Sight<'a>, v: &'a LogView) {
    if let (Some(last), Some(top)) = (v.money.last(), v.money.iter().map(|m| m.nuyen).max()) {
        p.el("div", &[], |p| {
            p.say("span", &["nuyen"], "Nuyen");
            p.say("span", &[], &format!(" now {} (top {}), ", &yen(last.nuyen)['¥'.len_utf8()..], &yen(top)['¥'.len_utf8()..]));
            p.say("span", &["karma"], "karma");
            p.say("span", &[], &format!(" now {}", last.karma));
        });
        if v.money.len() > 1 {
            p.drawing(&["chart"], |pen| chart(pen, &v.money));
        }
    }
    if v.runs.is_empty() {
        p.say("div", &["tag"], "No runs taken yet.");
    }
    pages(p, s, Rows::Runs, [v.runs.len(), if s.low() { 1 } else { 4 }, 0], "Runs", |p, n| logged(p, &v.runs[n]));
    line(p, |p| {
        let earned = &yen(v.earned)['¥'.len_utf8()..];
        let runs = if v.full {
            format!("Of the last {KEEP_RUNS} runs: {}", v.taken)
        } else {
            format!("{} run{}", v.taken, if v.taken == 1 { "" } else { "s" })
        };
        let mut words = format!("{runs} taken, {} paid: {earned} nuyen.", v.paid);
        if !v.best.is_empty() {
            words += &format!(" Best: {} ({} a run).", v.best, v.best_pay);
        }
        p.say("div", &["words"], &words);
        button(p, &[], Ask::ClearLog, s.twice(Ask::ClearLog, "Clear log"));
    });
}

/// A low screen has room for the job or the history; a button turns from one to the other.
pub fn log<'a>(p: &mut P<'a>, s: Sight<'a>, guide: &'a Guide) {
    let v = &s.v.log;
    let shown = s.pages.history;
    deck(p, s, |p| {
        if !(s.low() && shown) {
            job(p, s, guide);
        }
        if !s.low() || shown {
            history(p, s, v);
        }
        if s.low() {
            let words = if shown {
                "Back to current job".into()
            } else if v.full {
                format!("History   /   last {KEEP_RUNS}")
            } else {
                format!("History   /   {} taken", v.taken)
            };
            button(p, &["wide", when(shown, "on")], Ask::History, &words);
        }
    });
}
