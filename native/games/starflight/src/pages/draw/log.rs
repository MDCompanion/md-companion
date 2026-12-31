// SPDX-License-Identifier: GPL-3.0-only
//! The Log: every message the game showed, the newest first, with its date and the place it was heard. Coordinates in a
//! message are marked, and a tap shows them on the galaxy map. "With places" keeps only the messages that name one. A long log
//! is turned like the pages of a book, so that only a few messages are ever laid out.

use super::style::{press, tabs, P};
use crate::leads::Lead;
use crate::log::Message;
use crate::pages::sight::Sight;
use crate::pages::Ask;
use mdpages::Act;
use shared::sentence::paragraphs;

/// The most messages laid out at once.
const SHOWN: usize = 40;

/// The text with each lead's coordinates as a button.
fn marked(p: &mut P, text: &str, leads: &[&Lead]) {
    let upper = text.to_ascii_uppercase();
    let mut marks: Vec<(usize, usize, &str)> = Vec::new();
    for l in leads.iter().filter(|l| !l.text.is_empty()) {
        let words = l.text.to_ascii_uppercase();
        for (at, _) in upper.match_indices(&words) {
            let end = at + words.len();
            if marks.iter().all(|m| at >= m.1 || end <= m.0) {
                marks.push((at, end, &l.id));
            }
        }
    }
    marks.sort_unstable();
    let mut from = 0;
    for (at, end, id) in marks {
        p.text(&text[from..at]);
        p.press("span", &["b inline place"], Act::Do(Ask::LeadMap(id.into())), |p| p.text(&text[at..end]));
        from = end;
    }
    p.text(&text[from..]);
}

pub fn log(p: &mut P, s: &Sight) {
    let only = s.desk.with_places;
    let named = |m: &Message| -> Vec<&Lead> { s.leads().iter().filter(|l| l.system.is_some() && (m.first..=m.last).contains(&l.seq)).collect() };
    let (all, places) = s.log().map_or((&[][..], &[][..]), |l| (&l.messages[..], &l.with_places[..]));
    let count = if only { places.len() } else { all.len() };
    let from = s.desk.older.min(count.saturating_sub(1) / SHOWN * SHOWN);
    let to = count.min(from + SHOWN);
    let shown = (from..to).map(|n| count - 1 - n).map(|n| &all[if only { places[n] } else { n }]);
    tabs(p, [("All".into(), !only, Ask::WithPlaces(false)), ("With places".into(), only, Ask::WithPlaces(true))]);
    if count == 0 {
        return p.el("div", &["scroll"], |p| {
            p.say("b", &["h"], if only { "No message has named a place yet" } else { "Nothing read yet" });
            p.say("p", &["dim"], "Messages are kept newest first.");
        });
    }
    // With a name of its own, each part of the log begins at its top and keeps how far it was scrolled.
    p.el("div", &["scroll gap tight", &format!("from{from}")], |p| {
        if from > 0 {
            press(p, &[], Ask::Messages(from - SHOWN), "Newer");
        }
        for m in shown {
            let leads = named(m);
            p.el("div", &["card msg"], |p| {
                p.el("span", &["row dim"], |p| {
                    p.say("span", &["grow"], m.stardate.as_deref().unwrap_or(""));
                    if let Some(at) = m.galaxy {
                        p.say("span", &[], &format!("Heard at {}", at.key()));
                    }
                });
                let parts = if s.options.easy { paragraphs(&m.lines) } else { vec![m.lines.join(" ")] };
                for part in parts {
                    p.el("p", &[], |p| marked(p, &s.say(&part), &leads));
                }
            });
        }
        if to < count {
            press(p, &[], Ask::Messages(to), "Earlier");
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::addresses::REV01;
    use crate::event::{Above, Body, Context};
    use crate::log::Shelf;
    use crate::objectives::{ObjectiveView, Objectives};
    use crate::pages::desk::Desk;
    use crate::pages::draw::mission::mission;
    use crate::pages::draw::style::STYLE;
    use crate::pages::options;
    use crate::pages::sight::{Known, Logged, Options, Seen};
    use mdpages::ui::{Screen, Ui};
    use mdpages::{Kept, Room};
    use shared::follow::Notes;
    use std::rc::Rc;

    struct Nowhere;

    impl Notes for Nowhere {
        fn note(&self, _: &str) -> Result<Option<Vec<u8>>, ()> {
            Ok(None)
        }
        fn keep_note(&mut self, _: &str, _: Vec<u8>) {}
    }

    /// 250 lines: the first message has two and names a place, each of the others has one.
    fn long() -> Logged {
        let mut shelf = Shelf::new(Box::new(Nowhere));
        shelf.open("a", "TESTA", false, 0, || Objectives::new(&[], &REV01, &[]));
        let log = shelf.log("a").unwrap();
        for n in 0..250_i64 {
            let text = if n == 0 { "GO TO THE THIRD PLANET OF 123,45.".into() } else { format!("LINE {n}.") };
            let body = Body::TextLine { id: format!("rom:{n}"), message: n.max(1), source: Above("message".into()), text };
            assert!(log.add(body, Context::default(), "s", 0));
        }
        Logged::of(log, &[])
    }

    /// The words of a page, with these things opened on it.
    fn said(log: Logged, open: impl Fn(&mut Desk), page: fn(&mut P, &Sight)) -> String {
        let mut desk = Desk::default();
        open(&mut desk);
        let (known, seen) = (Known::default(), Seen { log: Some(Rc::new(log)), ..Seen::default() });
        let options = Options { easy: false, ..options(&Kept::default()) };
        let screen = Screen { width: 1240.0, height: 1080.0, unit: 8.13, ratio: 2.23 };
        let sight = Sight { known: &known, seen: &seen, desk: &desk, options, land: None, room: Room::plain(screen, 0.0) };
        let mut ui = Ui::new(screen, None, STYLE.sheets, (STYLE.letters[0], STYLE.letters[1], "")).unwrap();
        ui.show(|p| page(p, &sight));
        ui.said()
    }

    #[test]
    fn every_message_is_reached_a_few_at_a_time() {
        let newest = said(long(), |_| {}, log);
        assert!(newest.contains("LINE 249.") && newest.contains("LINE 210.") && !newest.contains("LINE 209."), "{newest}");
        assert!(newest.contains("Earlier") && !newest.contains("Newer"), "{newest}");
        // Past the end the oldest are shown.
        for older in [240, 9999] {
            let oldest = said(long(), |desk| desk.older = older, log);
            assert!(oldest.contains("123,45") && oldest.contains("LINE 1.") && !oldest.contains("LINE 100."), "{oldest}");
            assert!(oldest.contains("Newer") && !oldest.contains("Earlier"), "{oldest}");
        }
    }

    #[test]
    fn a_place_named_long_ago_is_found() {
        let places = said(long(), |desk| desk.with_places = true, log);
        assert!(places.contains("123,45") && places.contains("LINE 1.") && !places.contains("LINE 2."), "{places}");
        assert!(!places.contains("Earlier") && !places.contains("Newer"), "{places}");
    }

    #[test]
    fn a_goal_opens_the_first_message() {
        let mut log = long();
        log.objectives = vec![ObjectiveView {
            id: "main-test",
            group: "main",
            done: false,
            title: "Test".into(),
            body: String::new(),
            learned_from: vec![2],
            known_since: None,
            done_how: None,
            done_since: None,
            done_by: Vec::new(),
            from_memory: false,
            tick_only: false,
            hint_count: 0,
            hints: Vec::new(),
            leads: Vec::new(),
        }];
        let open = said(log, |desk| desk.said = Some("main-test".into()), mission);
        assert!(open.contains("Hide message") && open.contains("123,45. LINE 1."), "{open}");
    }
}
