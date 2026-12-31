// SPDX-License-Identifier: GPL-3.0-only
//! Field notes are scoped to the current walk. A player's mark is never
//! evidence that the game awarded a quest or consumed a particular object.
use crate::floor::{side, spot};
use crate::watch::Watch;
use crate::{Ask, Here};
use mdpages::ui::Page;
use mdpages::Act;

type P<'a> = Page<'a, Act<Ask>>;
type Place = (usize, usize);

#[derive(Clone, Debug, PartialEq)]
pub enum Action {
    Section(usize),
    ShowFoes(Place),
    Encounter(Place, usize),
    Forget(Place, usize),
    Hint(Place, usize, u8),
    Mark(Place),
    Trace(Place, Place),
}

#[derive(Default)]
pub struct Journal {
    section: usize,
    choose_foe: bool,
    encounters: [Option<Place>; FOES.len()],
    pub hint: u8,
    pub marks: Vec<(Place, bool)>,
    pub trace: Option<Place>,
}

impl Journal {
    pub fn act(&mut self, at: Place, facing: Option<usize>, action: Action) {
        match action {
            Action::Section(index) if index < 3 => {
                self.section = index;
                self.choose_foe = false;
            }
            Action::ShowFoes(pos) if at == pos => self.choose_foe = !self.choose_foe,
            Action::Encounter(pos, index) if at == pos && self.choose_foe && index < FOES.len() => {
                self.encounters[index] = Some(at);
                self.choose_foe = false;
            }
            Action::Forget(pos, index) if at == pos && index < FOES.len() => self.encounters[index] = None,
            Action::Hint(where_, way, step) if at == where_ && facing == Some(way) => self.hint = step.min(2),
            Action::Mark(where_) if at == where_ => {
                if self.trace == Some(at) { self.trace = None; }
                match self.marks.iter().position(|m| m.0 == at) {
                    Some(i) if self.marks[i].1 => { self.marks.remove(i); }
                    Some(i) => self.marks[i].1 = true,
                    None => self.marks.push((at, false)),
                }
            }
            Action::Trace(from, to) if at == from && self.marks.contains(&(to, false)) => {
                self.trace = (self.trace != Some(to)).then_some(to);
            }
            _ => {}
        }
    }
}

fn choice(p: &mut P, action: Action, label: &str) {
    p.button(&[], Act::Do(Ask::Guide(action)), |p| p.text(label));
}

// Sega CD manual, monster descriptions and cleric abilities. The player
// identifies the encounter. A combat miss never establishes immunity.
const FOES: [(&str, &str); 3] = [
    ("Skeleton", "Save Sleep, Charm and Hold for other foes. A cleric can try to turn the undead."),
    ("Zombie", "Watch for your cleric turning the undead. A turn attempt can fail."),
    ("Giant spider", "Bites can poison. Check each portrait after the fight. Slowed poison is still present."),
];

fn encounters(p: &mut P, at: Place, book: &Journal) {
    p.el("section", &[], |p| {
        p.say("h3", &[], "My encounters");
        choice(p, Action::ShowFoes(at), if book.choose_foe { "Hide names" } else { "Show creature names" });
        if book.choose_foe {
            p.say("div", &[], "Choose a foe you saw here. This records your sighting for this walk.");
            p.el("div", &["choices"], |p| {
                for (i, &(name, _)) in FOES.iter().enumerate() {
                    choice(p, Action::Encounter(at, i), name);
                }
            });
        }
        for (i, location) in book.encounters.iter().enumerate() {
            let Some(&(floor, square)) = location.as_ref() else { continue };
            let (name, tip) = FOES[i];
            p.say("div", &["name"], &format!("{name}, L{} ({}, {})", floor + 1, square % 32, square / 32));
            p.say("div", &[], tip);
            choice(p, Action::Forget(at, i), "Forget sighting");
        }
    });
}

fn clue(face: u32, tile: u32) -> Option<[&'static str; 3]> {
    Some(match face {
        side::LOCK => ["Item mechanism", "Check what you are holding.",
            "This mechanism can take an item. Read nearby inscriptions before offering anything."],
        side::EXAMINE => ["Inscription", "Look closely at the wall ahead.",
            "Select the wall feature and read the message. Mark this square to return to it."],
        side::ALCOVE => ["Alcove", "Check the recess before leaving.",
            "Examine its contents. Keep a quest mark here if you plan to come back."],
        side::SWITCH => ["Used switch", "This switch changed appearance. Its effect elsewhere is unknown.",
            "Compare passages you already know. A door may have changed."],
        side::SECRET => ["Known false wall", "You have crossed this face before.",
            "Compare the facing above with the map before trying to retrace the crossing."],
        _ => match tile {
            spot::PLATE => ["Floor plate", "Compare what changes as you move.",
                "Look back at nearby doors and walls after stepping off. Compare with the view from the plate."],
            spot::MOVES | spot::LEAVES | spot::TRAP => ["Recorded crossing", "Check your arrival point.",
                "Read the crossing on the source floor of Map. A return trip may require another route."],
            _ => return None,
        },
    })
}

/// Give the player the last approach to a landmark, not a straight-line
/// bearing through walls. Only faces already seen are candidates.
fn landmarks(p: &mut P, watch: &Watch, at: Place) {
    let explored = watch.record.floors().floor(at.0);
    let mut shown = Vec::new();
    for &(f, n) in watch.walk.steps.iter().rev().take(32) {
        if f != at.0 || n == at.1 { continue; }
        for (way, facing) in ["N", "E", "S", "W"].into_iter().enumerate() {
            let name = match explored[n].side(way) {
                side::UP => "Stairs up",
                side::DOWN => "Stairs down",
                side::LOCK => "Item mechanism",
                side::EXAMINE => "Inscription",
                side::SWITCH => "Used switch",
                side::ALCOVE => "Alcove",
                _ => continue,
            };
            if shown.contains(&name) { continue; }
            let Some(steps) = watch.walk.backtrack(at, (f, n)) else { continue };
            if shown.is_empty() {
                p.say("h3", &[], "On your recent trail");
                p.say("div", &[], "Past steps in reverse. Doors may have changed.");
            }
            shown.push(name);
            p.say("div", &["name"], &format!("{name}, ({}, {})", n % 32, n / 32));
            p.say("div", &[], &format!("{steps}, face {facing}"));
        }
    }
}

fn camp(p: &mut P, party: &Here, heroes: &[crate::heroes::Hero]) {
    p.el("section", &[], |p| {
        p.say("h3", &[], "Formation and camp");
        p.say("div", &[], "Only the front pair can strike in melee. Check for danger before resting.");
        for hero in heroes {
            let Some(m) = party.members[hero.slot] else { continue };
            // Nothing proves that the order of the records is the marching order, so no hero is put in a row.
            p.say("div", &["name"], &hero.name);
            if let Some(condition) = m.poison {
                p.say("div", &["warn"], condition);
            }
            if let Some(food) = m.food.filter(|&n| n < 50) {
                p.say("div", &["warn"], &format!("Food {food}%"));
            }
            if m.hp <= 0 || m.paralysed {
                p.say("div", &["bad"], if m.hp <= 0 { "Down" } else { "Paralysed" });
                continue;
            }
            let lost = i32::from(m.max_hp) - i32::from(m.hp);
            if lost > 0 {
                p.say("div", &[], &format!("Missing {lost} HP, see Healing"));
            }
            for magic in &hero.magic {
                if let Some(tool) = magic.lacks {
                    p.say("div", &["warn"], &format!("{} needs a {tool}", magic.of));
                    continue;
                }
                let pending: usize = magic.levels.iter().map(|s| s.learning).sum();
                p.say("div", &[], &format!("{}: {} ready, {pending} pending", magic.of, magic.ready()));
            }
        }
    });
}

pub fn page(watch: &Watch, here: Option<&Here>, heroes: &[crate::heroes::Hero], p: &mut P) {
    p.el("div", &["eye", "list"], |p| {
        let Some((level, cell)) = watch.position() else {
            p.text("Stand in the dungeon to review this square.");
            return;
        };
        let Some(h) = here.filter(|h| (h.level as usize, h.square as usize) == (level + 1, cell)) else {
            p.text("Waiting for the party.");
            return;
        };
        let at = (level, cell);
        let book = &watch.walk.journal;
        let known = watch.record.floors().floor(level)[cell];
        p.el("div", &["choices"], |p| {
            for (i, name) in ["Explore", "Camp", "Creatures"].into_iter().enumerate() {
                if i == book.section {
                    p.el("button", &["name"], |p| p.text(name));
                } else {
                    choice(p, Action::Section(i), name);
                }
            }
        });
        match book.section {
            1 => return camp(p, h, heroes),
            2 => return encounters(p, at, book),
            _ => {}
        }
        p.say("h3", &[], &format!("Level {}, ({}, {}), {}", level + 1, cell % 32, cell / 32, h.facing));
        if let Some([name, hint, detail]) = clue(known.side(h.way), known.spot()) {
            p.say("div", &["name"], name);
            if book.hint >= 1 { p.say("div", &[], hint); }
            if book.hint >= 2 { p.say("div", &[], detail); }
            choice(p, Action::Hint(at, h.way, (book.hint + 1) % 3), ["Hint", "More help", "Hide hints"][book.hint as usize]);
        } else {
            p.say("div", &[], "Face a discovered feature for hints.");
        }
        p.el("section", &[], |p| {
            p.say("h3", &[], "My quest marks");
            p.say("div", &[], "Gold marks are yours. Trace follows past steps, even if a door has since closed. Notes clear on reload.");
            let label = match book.marks.iter().find(|m| m.0 == at) {
                None => "Mark this square",
                Some((_, false)) => "Mark solved",
                Some((_, true)) => "Remove mark",
            };
            choice(p, Action::Mark(at), label);
            for &((f, n), done) in book.marks.iter().rev() {
                p.say("div", &[], &format!("L{} ({}, {}), {}", f + 1, n % 32, n / 32,
                    if done { "Solved" } else { "Revisit" }));
                if !done {
                    let selected = book.trace == Some((f, n));
                    let route = watch.walk.backtrack(at, (f, n));
                    if selected || route.is_some() {
                        choice(p, Action::Trace(at, (f, n)), if selected { "Stop tracing" } else { "Trace on Map" });
                    }
                    if let Some(steps) = route {
                        p.say("div", &["better"], &format!("Retrace: {steps}"));
                    } else if selected {
                        p.say("div", &[], if at == (f, n) { "At your mark" } else { "No continuous trail" });
                    }
                }
            }
        });
        landmarks(p, watch, at);
        if !watch.walk.finds.is_empty() {
            p.say("h3", &[], "Last seen on the ground");
            p.say("div", &[], "Items may have moved. Locate replaces your active trace.");
            for item in watch.walk.finds.iter().rev() {
                p.say("div", &[], &format!("{}, L{} ({}, {})", item.name, item.level,
                    item.square % 32, item.square / 32));
                if item.level == level + 1 {
                    p.button(&[], Act::Do(Ask::Locate(item.clone())), |p| p.text("Locate on Map"));
                }
                if let Some(steps) = watch.walk.backtrack(at, (item.level - 1, item.square)) {
                    p.say("div", &["better"], &format!("Past steps in reverse: {steps}"));
                }
            }
        }
    });
}
