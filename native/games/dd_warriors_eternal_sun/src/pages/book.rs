// SPDX-License-Identifier: GPL-3.0-only
//! The other pages of the book of maps: the journal with its goals, the guide notes, and a pin of the player's own.

use super::map::{crawl_of, letter_of};
use super::{Ask, Leaf, Pages, P};
use crate::companion::{Book, SheetView};
use crate::guide::place_name;
use mdpages::ui::when;
use mdpages::Act;

/// The way back to the map, and what this page is.
pub fn head(p: &mut P, title: &str) {
    p.el("div", &["bookhead"], |p| {
        p.button(&[], Act::Do(Ask::Leaf(Leaf::Sheet)), |p| p.text("Map"));
        p.say("b", &[], title);
    });
}

/// What the player should know about gaps in the record.
pub fn missing(p: &mut P, book: &Book) {
    if book.partial {
        p.say("div", &["small"], "Some steps are not on record. Squares may be missing or from another walk.");
    }
    if book.unread {
        let words = "Part of the map could not be read. It is left as it is. New visits go in a separate record.";
        p.say("div", &["small"], words);
    }
}

/// What the marks on the land mean: only the ones that are on it. `art`: it is shown as its picture.
fn land_key(sheet: &SheetView, art: bool) -> String {
    let all = [
        (true, "Gold: the party"),
        (art, "dark: not seen yet"),
        (!sheet.ways.is_empty(), "green: stairs"),
        (!sheet.pins.is_empty(), "red: your pins"),
    ];
    let count = if sheet.walked == 1 { "1 square".into() } else { format!("{} squares", sheet.walked) };
    let layout = match (sheet.layer == "full", sheet.full, sheet.checked) {
        (false, ..) => "",
        (_, true, _) => " Full layout shown.",
        (_, _, true) => " The full layout shows while you are here.",
        _ => " Full layout unavailable. This area is not checked yet.",
    };
    let marks: Vec<&str> = all.iter().filter(|m| m.0).map(|m| m.1).collect();
    format!("{}. {count} walked above ground.{layout}", marks.join(", "))
}

pub fn journal(p: &mut P, pages: &Pages, book: &Book) {
    p.el("div", &["wotes"], |p| {
        head(p, "Journal");
        if !book.goals.is_empty() {
            p.el("section", &[], |p| {
                for g in &book.goals {
                    let state = if g.done { "Done" } else { "To do" };
                    p.say("div", &[when(g.done, "done")], &format!("{state}: {}", g.text));
                }
            });
        }
        for line in book.journal.iter().rev() {
            p.el("section", &[], |p| {
                p.say("div", &[], &line.text);
                if line.place != "land" {
                    p.say("div", &["small"], place_name(&line.place, None));
                }
            });
        }
        if book.journal.is_empty() {
            p.say("div", &[], "Nothing has happened yet.");
        }
        if let Some(sheet) = &book.sheet {
            let key = match crawl_of(sheet, &book.notes) {
                Some(floor) => floor.key(floor.way_back(&floor.stairs).as_ref(), "stairs"),
                None => land_key(sheet, pages.art.land().is_some()),
            };
            p.say("section", &[], &format!("The map. {key}"));
        }
        missing(p, book);
    });
}

pub fn notes(p: &mut P, book: &Book) {
    p.el("div", &["wotes"], |p| {
        head(p, book.sheet.as_ref().map_or("Notes", |s| s.title));
        for (i, n) in book.notes.iter().enumerate() {
            p.el("section", &[], |p| {
                p.say("div", &[], &format!("{}  {}", letter_of(i), n.text));
                if !n.walked {
                    p.say("div", &["small"], &format!("Column {}, row {}. Not walked yet.", n.x, n.y));
                }
            });
        }
        if !book.hint.is_empty() {
            p.say("section", &[], &format!("Hint: {}", book.hint));
        } else if book.notes.is_empty() {
            let checked = book.sheet.as_ref().is_some_and(|s| s.checked && s.land.is_none());
            p.say("div", &[], if checked { "No notes for the squares walked so far." } else { "There are no notes for this place." });
        }
    });
}

/// Marks that need no typing.
const PINS: [&str; 6] = ["Danger", "Treasure", "Locked", "Stairs", "Shop", "Come back"];

pub fn pin(p: &mut P, book: &Book, place: &str, at: [i32; 2]) {
    let Some(sheet) = &book.sheet else { return };
    let on = |x: i32, y: i32| [x, y] == at;
    // Above ground every pin of the land is known, also one outside the sheet's window of squares.
    let now = match &sheet.land {
        Some(land) => land.pins.iter().find(|p| on(p.x, p.y)),
        None => sheet.pins.iter().find(|p| on(sheet.left + p.x, sheet.top + p.y)),
    };
    let set = |p: &mut P, words: &str, text: &'static str| {
        p.button(&[], Act::Do(Ask::Pin(place.to_string(), at, text)), |p| p.text(words));
    };
    p.el("div", &["wotes"], |p| {
        head(p, &format!("Pin at {}, {}", at[0], at[1]));
        if let Some(now) = now {
            p.say("div", &[], &format!("Now: {}", now.text));
        }
        p.el("div", &["pins"], |p| {
            PINS.iter().for_each(|text| set(p, text, text));
            let words = now.map_or(String::new(), |now| now.text.clone());
            p.button(&[], Act::Do(Ask::Write(place.to_string(), at, words)), |p| p.text("Own note"));
        });
        if now.is_some() {
            set(p, "Take away", "");
        }
    });
}
