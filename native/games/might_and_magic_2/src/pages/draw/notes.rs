// SPDX-License-Identifier: GPL-3.0-only
//! The Notes page: what is here with the skills check, the town and its prices with the blacksmith's lists, the
//! journal, and the quest log.

use super::codex::{keys, search};
use super::fight::tone;
use super::style::{button, can_walk, level, square, unsaved, walk_line, walking, Sight, P};
use crate::foes::Compared;
use crate::pages::{Ask, Level, Notes, JOURNAL_SEARCH};
use crate::panels::Square;
use crate::story::JOURNAL_SHOWN;
use crate::town::{ShopItem, ShopView, TownView};
use mdpages::ui::when;
use mdpages::Act;

fn here(p: &mut P, s: &Sight) {
    let v = s.here();
    let title = if v.title.is_empty() { "What's here".into() } else { format!("What's here: {}", v.title) };
    p.say("div", &["title"], &title);
    p.el("div", &["here"], |p| {
        if v.lines.is_empty() {
            p.text(match v.level {
                "off" => "Place notes are off, as in the original game.",
                "seen" => "Nothing the party has stood next to yet.",
                _ => "No notes for this place.",
            });
        }
        for l in &v.lines {
            p.say("div", &["line", when(!l.seen, "unseen")], &format!("{}{}", square(l.x, l.y), l.text));
        }
    });
    p.say("h2", &[], "Skills check");
    p.el("div", &["skills"], |p| {
        if s.skills().is_empty() {
            p.text("No party");
        }
        for skill in s.skills().iter().filter(|s| s.need > 0 || s.have > 0) {
            p.el("div", &["line"], |p| {
                let name = match (skill.need, skill.have) {
                    (2.., have) => format!("{} {have} of {}", skill.name, skill.need),
                    (_, 0) => format!("{}: no", skill.name),
                    _ => format!("{}: yes", skill.name),
                };
                p.say("b", &[if skill.ok { "ok" } else { "lack" }], &name);
                let who = if skill.who.is_empty() { String::new() } else { format!(" Has it: {}.", skill.who.join(", ")) };
                let taught = if skill.taught.is_empty() || skill.ok { String::new() } else { format!(" Taught: {}.", skill.taught) };
                p.text(&format!(" {}{who}{taught}", skill.matters));
            });
        }
    });
}

/// An item in a shop, with the members grouped by outcome so that a list fits a small screen.
fn goods(p: &mut P, item: &ShopItem) {
    p.el("div", &["line"], |p| {
        p.say("b", &[], &item.name);
        let what = if item.what.is_empty() { String::new() } else { format!(", {}", item.what) };
        p.text(&format!(" {} gold{what}", item.price));
        let mut tell = |name: &str, about: &str, who: &dyn Fn(&Compared) -> Option<String>| {
            let who: Vec<String> = item.members.iter().filter_map(who).collect();
            if !who.is_empty() {
                p.say("div", &[name], &format!("{about}: {}.", who.join(", ")));
            }
        };
        let changed = |m: &Compared| format!("{} {:+}", m.name, m.change);
        tell(tone(1), "Better for", &|m| (m.can && m.change > 0).then(|| changed(m)));
        tell("", "Can use, no gain", &|m| (m.can && m.change == 0).then(|| m.name.clone()));
        tell(tone(-1), "Worse for", &|m| (m.can && m.change < 0).then(|| changed(m)));
        tell("dim", "Cannot use", &|m| (!m.can).then(|| m.name.clone()));
    });
}

fn shop(p: &mut P, s: &Sight, shop: &ShopView) {
    p.say("h2", &[], if shop.at { "The blacksmith (the party is here)" } else { "The blacksmith's lists" });
    for list in &shop.lists {
        p.el("div", &["card"], |p| {
            let more = if list.title == "Today's specials" { " (the bonus changes by the day)" } else { "" };
            p.press("div", &["summary"], Act::Do(Ask::List(list.title)), |p| p.text(&format!("{}{more}", list.title)));
            if s.pages.is_list_open(list.title) {
                list.items.iter().for_each(|item| goods(p, item));
            }
        });
    }
}

fn town(p: &mut P, s: &Sight, v: &TownView) {
    if !v.title.is_empty() {
        p.say("h2", &[], &if v.inside { v.title.clone() } else { format!("{} (the last town visited)", v.title) });
    }
    if !v.on {
        p.say("div", &["dim"], v.why);
    }
    // While the party is in the town, each service it has found has a Walk button.
    let walkable = can_walk(s) && v.inside && !walking(s);
    for l in &v.lines {
        let words = format!("{}{}{}", square(l.x, l.y), l.text, if l.here { " (here)" } else { "" });
        match l.x.zip(l.y).filter(|_| walkable && l.seen && !l.here) {
            Some((x, y)) => p.el("div", &["line haswalk"], |p| {
                p.say("span", &[], &words);
                button(p, &["walkbtn"], false, Ask::WalkTo(Square { x, y }), "Walk");
            }),
            None => p.say("div", &["line", if l.here { "ok" } else { when(!l.seen, "unseen") }], &words),
        }
    }
    if let Some(prices) = &v.prices {
        p.say("h2", &[], "Training and temple prices");
        p.say("div", &["line"], &format!("Temple donation: {} gold.", prices.donation));
        for l in &prices.lines {
            p.say("div", &["line"], &format!("{}: training {}; healing {}; alignment {}.", l.name, l.training, l.healing, l.alignment));
        }
        p.say("div", &["dim"], prices.note);
    }
    match &v.shop {
        Some(shown) => shop(p, s, shown),
        None if !v.shop_why.is_empty() && v.area >= 0 => p.say("div", &["dim"], v.shop_why),
        None => {}
    }
}

fn journal(p: &mut P, s: &Sight) {
    let v = s.journal();
    if v.total == 0 {
        return p.text("No messages yet. Each one is saved with its map square.");
    }
    if v.lines.is_empty() && v.search.is_empty() {
        p.text("No line in this area yet.");
    } else if v.lines.is_empty() {
        p.text(&format!("No line holds \"{}\".", v.search));
    }
    for l in &v.lines {
        p.el("div", &["line"], |p| {
            let about: Vec<&str> = [&*l.r#where, &*l.when].into_iter().filter(|words| !words.is_empty()).collect();
            p.say("div", &["dim"], &about.join(". "));
            p.text(&l.text);
        });
    }
}

/// How many lines there are, the search, and the buttons to newer and older lines.
fn journal_head(p: &mut P, s: &Sight) {
    let v = s.journal();
    let found = if v.search.is_empty() { String::new() } else { format!("; {} hold \"{}\"", v.matched, v.search) };
    let last = v.from + v.lines.len();
    let shown = if v.matched > JOURNAL_SHOWN { format!("; {} to {last} shown, newest first", v.from + 1) } else { String::new() };
    p.say("div", &["small"], &format!("{} lines kept{found}{shown}", v.total));
    if v.total == 0 {
        return;
    }
    let typed = s.pages.typed(JOURNAL_SEARCH);
    p.el("div", &["codexrow"], |p| {
        search(p, typed, &s.settings.search, "Search words", Ask::SearchJournal);
        if typed.is_none() && v.from > 0 {
            button(p, &[], false, Ask::Lines(v.from - JOURNAL_SHOWN), "Newer");
        }
        if typed.is_none() && v.matched > last {
            button(p, &[], false, Ask::Lines(last), "Older");
        }
    });
    if typed.is_some() {
        keys(p);
    }
}

fn quests(p: &mut P, s: &Sight) {
    let v = s.quests();
    let from = if v.done > 0 { format!(" ({} from the game's own flags, the rest from signs)", v.from_game) } else { String::new() };
    p.say("div", &["dim"], &format!("{} of {} steps done{from}.", v.done, v.total));
    if v.groups.is_empty() {
        p.say("div", &["dim"], "Nothing met yet. Hints gives a nudge for each step; Full gives every step and its square.");
    }
    for g in &v.groups {
        p.say("h2", &[], g.title);
        for l in &g.lines {
            let place = if l.r#where.is_empty() || l.hint { String::new() } else { format!(" ({})", l.r#where) };
            let untracked = when(l.untracked && !l.done, " [not tracked]");
            let source = match l.source {
                "game" => " [from the game]",
                "signs" => " [from signs]",
                _ => "",
            };
            let words = format!("{} {}{place}{untracked}{source}", if l.done { "✓" } else { "•" }, l.text);
            p.say("div", &["line", if l.done { "ok" } else { when(l.hint, "unseen") }], &words);
        }
    }
}

pub fn notes(p: &mut P, s: &Sight) {
    let half = s.pages.notes;
    p.el("div", &["mm2 list place"], |p| {
        p.el("div", &["buttons"], |p| {
            for (is, words) in [(Notes::Here, "Here"), (Notes::Town, "Town"), (Notes::Journal, "Journal"), (Notes::Quests, "Quests")] {
                button(p, &[], half == is, Ask::Notes(is), words);
            }
            match half {
                Notes::Journal => level(p, s, &[], false, Level::Journal, "Show", Some("Area").filter(|_| s.settings.journal == "area")),
                Notes::Quests => level(p, s, &[], false, Level::Quests, "Reveal", None),
                _ => level(p, s, &[], false, Level::Place, "Place", None),
            }
        });
        if half == Notes::Journal {
            journal_head(p, s);
        }
        unsaved(p, s);
        let line = walk_line(s, false);
        if half == Notes::Town && !line.is_empty() {
            p.el("div", &["walkrow"], |p| {
                p.say("div", &["small walkline", s.walk().state], line);
                if walking(s) {
                    button(p, &["walkbtn"], true, Ask::StopWalk, "Stop");
                }
            });
        }
        match half {
            Notes::Here => p.el("div", &["scroll here-part"], |p| here(p, s)),
            Notes::Town => p.el("div", &["scroll town"], |p| town(p, s, s.town())),
            // A name of its own gives each part of the journal its own scroll offset.
            Notes::Journal => p.el("div", &["scroll journal", &format!("from{}", s.journal().from)], |p| journal(p, s)),
            Notes::Quests => p.el("div", &["scroll quests"], |p| quests(p, s)),
        }
    });
}
