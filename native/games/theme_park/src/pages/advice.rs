// SPDX-License-Identifier: GPL-3.0-only
//! The Visitors, Warnings and Secrets pages: what they want now, what is about to go wrong, and the game's own rules with
//! today's figures.

use super::park::{map, Marked};
use super::{Ask, Pages, P};
use crate::guide::{busload, date, fair_ticket, ride_name, ticket_advice, Guide, MONTH};
use crate::park::Park;
use mdpages::ui::{thousands, when};
use mdpages::{Act, Room};

pub const SHEET: &str = "
.tp .wants { flex: 1; min-height: 0; overflow: auto; }
.tp .want { display: flex; gap: calc(var(--mm) * 3); min-height: calc(var(--mm) * 12); padding: var(--mm) 0; border-bottom: 1px solid #555f68; }
.tp .want b { flex: none; width: calc(var(--mm) * 10); text-align: end; }
.tp .want .what { flex: 1; min-width: 0; }
.tp .note { flex-direction: column; justify-content: flex-start; }
.tp .line.tickets { grid-template-columns: 2.4fr 1.2fr 1.8fr 1.6fr; }
.tp .line.coming { grid-template-columns: 3fr 1.3fr 2.6fr; }
";

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Topic {
    #[default]
    Ticket,
    Shops,
    Rides,
    Research,
}

const TOPICS: [(Topic, &str); 4] =
    [(Topic::Ticket, "Ticket"), (Topic::Shops, "Shops"), (Topic::Rides, "Rides"), (Topic::Research, "Research")];

fn say(p: &mut P, words: &str) {
    p.say("div", &[], words);
}

fn plural(n: usize, one: &str) -> String {
    format!("{} {one}{}", thousands(n), if n == 1 { "" } else { "s" })
}

/// A thought's name, and what can be done about it.
fn want_words(g: &Guide, id: &str) -> (&'static str, &'static str) {
    let sells = |drink: bool| {
        g.shops.iter().any(|s| g.shop_offers.iter().any(|o| o.kind == s.kind && if drink { o.drink } else { o.food } > 1))
    };
    match id {
        "hungry" if sells(false) => ("Hungry", "Food is far: put a shop near them."),
        "hungry" => ("Hungry", "No food shop yet: build one."),
        "thirsty" if sells(true) => ("Thirsty", "Drinks are far: put a shop near them."),
        "thirsty" => ("Thirsty", "No drinks shop yet: build one."),
        "stuffed" => ("Sick from too much", "Too much food or drink. It wears off."),
        "toilet" => ("Need a toilet", "Build toilets, under Features."),
        "bored" => ("Bored", "They tried nearly all. Add a ride."),
        "queue" => ("Queue too long", "Shorten it, or let the ride hold more."),
        "tired" => ("Tired", "Home soon. An entertainer rests them."),
        "poor" => ("Short of money", "Under 400 left. Low prices still sell."),
        "litter" => ("Fed up with litter", "Hire a handyman."),
        _ => ("Unhappy", "They buy less. See what else they want."),
    }
}

pub fn visitors<'a>(p: &mut P<'a>, pages: &'a Pages, g: &'a Guide, park: Option<&'a Park>, room: Room<'a>) {
    let chosen = pages.want.and_then(|id| g.wants.iter().find(|w| w.id == id));
    if let (Some(want), Some(park)) = (chosen, park) {
        let title = format!("{}: {}", want_words(g, want.id).0, want.count);
        return map(p, pages, park, Some(Marked { title, at: &want.at }), room);
    }
    let n = g.visitors.len();
    p.el("div", &["tp", "column"], |p| {
        p.say("h3", &[], &format!("{} inside", plural(n, "visitor")));
        if n == 0 {
            return say(p, "Nobody is inside. Open the gate and give them a ride they can reach.");
        }
        let happy = g.mood.all.iter().filter(|&&x| x > g.mood.happy).count();
        let sad = g.mood.all.iter().filter(|&&x| x < g.mood.unhappy).count();
        let what = if g.wants.is_empty() {
            "Nobody is missing anything."
        } else if park.is_some() {
            "Tap a line for the map."
        } else {
            "Close this screen for the map."
        };
        say(p, &format!("{happy} happy, {sad} unhappy. {what}"));
        p.el("div", &["wants"], |p| {
            for w in &g.wants {
                let (name, words) = want_words(g, w.id);
                p.press("div", &["want"], Act::Do(Ask::Want(w.id)), |p| {
                    p.say("b", &[], &w.count.to_string());
                    p.el("div", &["what"], |p| {
                        p.say("div", &[when(w.count * 2 >= n, "bad")], name);
                        say(p, words);
                    });
                });
            }
        });
    });
}

pub struct Warning {
    pub tone: &'static str,
    pub title: String,
    pub text: String,
}

fn warning(tone: &'static str, title: impl Into<String>, text: impl Into<String>) -> Warning {
    Warning { tone, title: title.into(), text: text.into() }
}

pub fn warnings(g: &Guide) -> Vec<Warning> {
    let mut out = Vec::new();
    let mechanics = g.staff[1].have;
    for r in &g.rides {
        let wear = format!("Wear {} of {}", r.wear, r.end);
        if r.mending {
            let title = format!("{}: a mechanic is on it", ride_name(r.kind));
            out.push(warning("", title, format!("{wear}. It stands still until mended.")));
        } else if r.left <= 6 || r.wear > 95 {
            let turns = plural(r.left.max(1) as usize, "turn");
            let text = if mechanics == 0 {
                format!("{wear}, and no mechanic. Hire one now.")
            } else if r.wear > 95 {
                format!("{wear}. Every mechanic is busy: hire another.")
            } else {
                format!("{wear}. A mechanic comes by themselves only above 95: send one now.")
            };
            out.push(warning("bad", format!("{} blows up in about {turns}", ride_name(r.kind)), text));
        }
    }
    if g.strike {
        out.push(warning("bad", "Your staff are on strike", "The talks failed. New ones come within about a month."));
    }
    if g.no_goods {
        out.push(warning("bad", "No goods for your shops", "The talks with the suppliers failed. New ones come within about a month."));
    }
    let money = &g.money;
    let costs: Vec<String> = [("wages", money.wages), ("loan", money.interest), ("research", money.research)]
        .iter()
        .filter(|(_, n)| *n != 0)
        .map(|(what, n)| format!("{what} {}", thousands(n)))
        .collect();
    let listed = if costs.is_empty() { String::new() } else { format!(": {}", costs.join(", ")) };
    let sums = format!(
        "{} gate and shops brought {}. A month costs {}{listed}.",
        if money.whole { "Last month" } else { "This month so far" },
        thousands(money.income),
        thousands(money.wages + money.interest + money.research),
    );
    if g.cash < 0 {
        let text = format!("Below zero on two New Year's Eves running ends the game. {sums}");
        out.insert(0, warning("bad", "You owe money", text));
    } else if let Some(dry) = &money.dry {
        out.push(warning("bad", format!("Money gone by {dry}"), format!("{sums} What you build comes on top.")));
    } else {
        let title = format!("{} a month to the good", thousands(money.net));
        out.push(warning("good", title, format!("{sums} What you build comes off that.")));
    }
    if g.visitors.len() > 135 {
        let text = format!("{} are inside. Above 150 a whole bus is turned away: raise the ticket.", g.visitors.len());
        out.push(warning("bad", "The park is full", text));
    }
    let when_talks = |from: i64| {
        if g.now > from {
            "They can come any month now.".to_string()
        } else {
            format!("None before {}.", date(from))
        }
    };
    if !g.strike && g.staff.iter().any(|s| s.have > 0) {
        out.push(warning("", "Wage talks", when_talks(g.talks.staff)));
    }
    let feeds = |kind| g.shop_offers.iter().any(|o| o.kind == kind && o.food + o.drink > 0);
    if !g.no_goods && g.shops.iter().any(|s| feeds(s.kind)) {
        out.push(warning("", "Talks with your suppliers", when_talks(g.talks.goods)));
    }
    out
}

pub fn warnings_page(p: &mut P, g: &Guide) {
    p.el("div", &["tp", "column"], |p| {
        if let Some(talk) = &g.talk {
            let percent = |n: i32| format!("{:.1}%", f64::from(n) / 10.0);
            if talk.who == "staff" {
                p.say("h3", &[], "Wage talks");
                say(p, &format!("At current rates, wages cost {} a month.", thousands(g.money.wages)));
                say(p, &format!("You offer to raise wages by {}. Staff ask for {}.", percent(talk.offer), percent(talk.asked)));
                p.say("div", &["good"], "When staff ask for less, try pressing Right to raise your offer by 2 percentage points.");
                say(p, "Smaller steps can stall the talks. Bigger steps can cost more.");
                return say(p, "If talks fail, your staff go on strike.");
            }
            p.say("h3", &[], "Talks with suppliers");
            say(p, &format!("You offer {}. They ask {}.", percent(talk.offer), percent(talk.asked)));
            p.say("div", &["good"], "Each time their figure drops, press Right until yours is 2.0 higher.");
            say(p, "Hold still, or go up by 1.0 or less from the start, and there is no deal.");
            say(p, "Bigger steps settle sooner, but dearer: 3.0 at a time costs about twice as much.");
            return say(p, "No deal means no goods: your shops sell nothing.");
        }
        for w in warnings(g) {
            p.el("div", &["row", "note"], |p| {
                p.say("div", &[w.tone], &w.title);
                say(p, &w.text);
            });
        }
    });
}

fn line(p: &mut P, columns: &str, class: &str, words: &[&str]) {
    p.el("div", &["line", columns, class], |p| {
        for (n, word) in words.iter().enumerate() {
            p.say("span", &[when(n == 0, "first")], word);
        }
    });
}

fn tickets(p: &mut P, g: &Guide) {
    let fair = fair_ticket(&g.gate, 0);
    if fair == 0 {
        return say(p, "Nobody comes until there is a ride. Each ride's fun sets what a ticket is worth.");
    }
    let (full, most) = ticket_advice(&g.gate);
    line(p, "tickets", "heads", &["Ticket", "", "On a bus", "Takes"]);
    for (name, ticket) in [("Yours", g.gate.ticket), ("Fullest bus", full), ("Most money", most)] {
        let n = busload(&g.gate, ticket);
        let takes = thousands(n * ticket * i64::from(g.people));
        line(p, "tickets", when(name == "Yours", "on"), &[name, &thousands(ticket), &n.to_string(), &takes]);
    }
    say(p, &format!("A fair price today: {}. At {} nobody comes.", thousands(fair), thousands(2 * fair)));
    say(p, "It grows with the fun of your rides, and half as much with stalls. A second ride of a kind adds half, a third a third.");
    say(
        p,
        &format!(
            "Every visitor you see counts as {} at the till. A ticket of {} costs each {} mood on the way in.",
            g.people,
            thousands(g.gate.ticket),
            g.gate.ticket >> 4
        ),
    );
    if g.gate.dropped > 0 {
        let words = format!(
            "Too many went home without trying your rides: {} of {} seats stay empty. Shorter queues help.",
            g.gate.dropped, g.gate.seats
        );
        p.say("div", &["bad"], &words);
    }
}

fn research(p: &mut P, g: &Guide, shown: bool) {
    if g.research != 0 {
        say(p, &format!("You spend {} a month.", thousands(g.research)));
    } else {
        p.say("div", &["bad"], "You spend nothing on research, so nothing new will come.");
    }
    say(p, "The bank screen sets it, up to 2,500 a month. What counts is the total ever spent: every 680 is one step.");
    let label = if shown { "Hide what comes next" } else { "Show what comes next" };
    p.button(&[], Act::Do(Ask::Next), |p| p.text(label));
    if !shown {
        return;
    }
    p.el("div", &["wants"], |p| {
        for n in &g.next {
            let shop = if n.what == "shop" && !n.name.ends_with(" shop") { " (shop)" } else { "" };
            let when_due = if g.research != 0 {
                let months = ((n.need + g.research - 1) / g.research).max(1);
                date(g.now + months * MONTH)
            } else {
                "-".into()
            };
            line(p, "coming", "", &[&format!("{}{shop}", n.name), &thousands(n.need), &when_due]);
        }
    });
}

pub fn secrets(p: &mut P, g: &Guide, topic: Topic, next: bool) {
    p.el("div", &["tp", "column"], |p| {
        p.el("div", &["tabs"], |p| {
            for (id, name) in TOPICS {
                p.button(&[when(id == topic, "on")], Act::Do(Ask::Topic(id)), |p| p.text(name));
            }
        });
        match topic {
            Topic::Ticket => tickets(p, g),
            Topic::Shops => {
                say(p, &format!("Prices: up to 125% of cost nobody minds. Every 4% more costs 1 mood, and above {}% many walk past.", 100 + g.bear));
                say(p, "Salt in the chips: each step up costs 32 mood, but from average on they get thirsty and buy drinks.");
                say(p, "Ice in the cola: each step up is worth 32 mood and costs you nothing. Set it to loads.");
                say(p, "Sugar, fat, water in the beer: each step up costs 32 mood and saves you nothing. Set them to trace.");
                say(p, &format!("Stalls: a prize costs you {} times what it says. Check Earns under Choose.", g.people));
            }
            Topic::Rides => {
                say(p, "Every turn wears a ride, more so the older it is. Mending does not make it young again.");
                say(p, "Mechanics go by themselves only above 95 wear. The castle, snakes ride and rocket ship blow up at 120: send one early.");
                say(p, "A ride that smokes has used half its life. A nearly empty turn wears it just as much.");
                say(p, "Queues: mood falls faster the longer they have been in the park, and faster still at a worn ride.");
                say(p, "Coming off, a visitor gains half the ride's fun in mood, and up to 31 more.");
            }
            Topic::Research => research(p, g, next),
        }
    });
}
