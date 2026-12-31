// SPDX-License-Identifier: GPL-3.0-only
//! SPOILERS: this file tells the whole way through the game.
//!
//! What to do next, from the game's own records, to the very end; how to do it; and what is easily missed on the way.
//!
//! The records, read in the cartridge's code and in the disassembly SITDDISASM:
//! - $FF1600: bit 0 Milo has joined, 1 Pyra, 5 Dai walks with the party;
//! - $FF1607: bit 4 the princess is home, 7 Dark Sol is beaten;
//! - $FF1608: bits 0 to 3 the trials of Strength, Courage, Truth and Wisdom, each at its cave's altar;
//! - $FF1609: bit 0 the spirit of the Fairy Fountain is awake;
//! - $FF1613: bit 2 Dai is home;
//! - $FF163D: bit 2 the Dark Knight is beaten;
//! - $FF163F: bit 0 the princess is free, 1 the Kaiser Krab is beaten, 2 the Tortolyde, 6 the False Idol stands in its niche;
//! - what the party carries, and the squares walked on each floor ($FF1900).
//!
//! The order is that of the RPGClassics walkthrough; the squares are from the cartridge's floors.

use crate::panels::{Guide, PARTY_FLAGS, VISITED_RAM, VISITED_STRIDE};
use shared::Bytes;

pub const TRIALS: i32 = 0x1608;
const BAGS: i32 = 0x16ea;
pub struct Item {
    pub dwarf: i32,
    pub rune: i32,
    pub idol: i32,
    pub cell: i32,
    pub rope: i32,
    pub ore: i32,
    pub orb: i32,
    pub vial: i32,
}
pub const ITEM: Item = Item {
    dwarf: 0x5f,
    rune: 0x60,
    idol: 0x61,
    cell: 0x62,
    rope: 0x63,
    ore: 0x65,
    orb: 0x70,
    vial: 0x71,
};
const TRIAL_NAMES: [&str; 4] = ["Strength", "Courage", "Truth", "Wisdom"];

/// Floor, x and y.
pub type Place = [i32; 3];

pub fn flag(ram: &[u8], at: i32, bit: i32) -> bool {
    ram.u8(at) >> bit & 1 != 0
}

/// In anyone's bag: eight places of two bytes for each of three.
pub fn carries(ram: &[u8], id: i32) -> bool {
    (0..24).any(|i| ram.u8(BAGS + i * 2 + 1) & 0x7f == id)
}

/// Some square of the floor has been walked.
pub fn reached(ram: &[u8], floor: i32) -> bool {
    (0..VISITED_STRIDE).any(|i| ram.u8(VISITED_RAM + floor * VISITED_STRIDE + i) != 0)
}

fn joined(ram: &[u8]) -> i32 {
    ram.u8(PARTY_FLAGS) & 3
}

fn trial(ram: &[u8], bit: i32) -> bool {
    flag(ram, TRIALS, bit)
}

fn any_trial(ram: &[u8]) -> bool {
    ram.u8(TRIALS) & 0x0f != 0
}

pub struct Goal {
    pub line: &'static str,
    /// How, a line each.
    pub how: &'static [&'static str],
    /// Where on the floors; the labyrinth's way out for what is done in town.
    pub at: &'static [Place],
    done: fn(&[u8]) -> bool,
}

/// In story order; the first whose `done` is false is the goal.
pub static GOALS: &[Goal] = &[
    Goal {
        line: "Grow to about level 8 on Labyrinth Level 1 and beat the Kaiser Krab at (11, 18) for the Royal Tiara.",
        how: &[
            "Alone, stay near the way out: go home to rest at the tavern before hit points run low.",
            "Buy the best weapon and armor you can carry; bring herbs.",
            "The Krab has about 50 hit points and hits hard: come with full hit points.",
        ],
        at: &[[0, 11, 18]],
        done: |ram| flag(ram, 0x163f, 1) || joined(ram) != 0 || any_trial(ram),
    },
    Goal {
        line: "Show the Royal Tiara at the castle.",
        how: &[
            "Leave the labyrinth and speak to the king.",
        ],
        at: &[[0, 16, 30]],
        done: |ram| joined(ram) != 0 || any_trial(ram),
    },
    Goal {
        line: "Take Pyra from the tavern and Milo from the shrine, then get the Dwarf's Key from the minister.",
        how: &[
            "Talk to both until they join, then go back to the castle.",
            "Milo heals, Pyra casts harm: buy both armor first.",
        ],
        at: &[[0, 16, 30]],
        done: |ram| (joined(ram) == 3 && carries(ram, ITEM.dwarf)) || any_trial(ram),
    },
    Goal {
        line: "Trial of Strength: the Cave of Strength's stairs are at (28, 26) on Level 1.",
        how: &[
            "The Dwarf's Key opens the door at (22, 28) on the way.",
            "Inside, reach the altar at (18, 3) and step up to it.",
        ],
        at: &[[9, 18, 3]],
        done: |ram| trial(ram, 0),
    },
    Goal {
        line: "Trial of Courage: beat the Tortolyde at (28, 15) in the Cave of Courage for the Orb of Truth.",
        how: &[
            "The Trial of Strength opened the wall at (29, 24) on Level 1; the stairs are at (18, 22).",
            "The Orb of Truth shows walls that are not there: keep it.",
        ],
        at: &[[11, 28, 15]],
        done: |ram| flag(ram, 0x163f, 2) || trial(ram, 1),
    },
    Goal {
        line: "Trial of Courage: go on to the altar at (5, 26) in the Cave of Courage.",
        how: &[
            "The way on is where the Tortolyde stood.",
        ],
        at: &[[11, 5, 26]],
        done: |ram| trial(ram, 1),
    },
    Goal {
        line: "Trial of Truth: fetch the False Idol from the chest at (26, 19) in the Cave of Truth.",
        how: &[
            "The Orb of Truth opens the wall at (16, 19) on Level 1: a Grimwall fights for it.",
            "The cave's stairs are at (28, 1) on Level 1.",
        ],
        at: &[[8, 26, 19]],
        done: |ram| carries(ram, ITEM.idol) || flag(ram, 0x163f, 6) || trial(ram, 2),
    },
    Goal {
        line: "Trial of Truth: set the False Idol in the niche at (17, 4).",
        how: &[
            "Stand at (17, 5) facing north and use the False Idol: the way behind opens.",
        ],
        at: &[[8, 17, 5]],
        done: |ram| flag(ram, 0x163f, 6) || trial(ram, 2),
    },
    Goal {
        line: "Trial of Truth: take the Rune Key at (21, 7) and reach the altar at (26, 4).",
        how: &[
            "The princess you meet at (23, 9) is not the princess: it is a Doppler and fights",
            "Do not leave without the Rune Key.",
        ],
        at: &[[8, 23, 9], [8, 26, 4]],
        done: |ram| trial(ram, 2),
    },
    Goal {
        line: "Trial of Wisdom: reach the altar at (20, 13) in the Cave of Wisdom.",
        how: &[
            "The Rune Key opens the door at (8, 12) on Level 1, on the way to the stairs at (6, 8).",
            "The cave is full of holes to its lower level: follow the map.",
        ],
        at: &[[5, 20, 13]],
        done: |ram| trial(ram, 3),
    },
    Goal {
        line: "All four trials passed: the altar at (12, 11) on Level 1 now takes you to Level 2.",
        how: &[
            "Rest at the tavern and visit the castle first: the Medallion you get there goes back to any Gold Fountain found.",
            "The smith now makes pieces of Mithril Ore: see Orders.",
        ],
        at: &[[1, 13, 11]],
        done: |ram| reached(ram, 1),
    },
    Goal {
        line: "Level 2: find its Gold Fountain at (24, 21), then take the stairs at (21, 21) to Level 3.",
        how: &[
            "Drink from the Gold Fountain once: the Medallion can bring you back to it.",
        ],
        at: &[[2, 21, 21]],
        done: |ram| reached(ram, 2),
    },
    Goal {
        line: "Level 3: get the Mystic Rope at (1, 28).",
        how: &[
            "The rope climbs where a hole is overhead: most of Level 4 is reached that way.",
            "A Cyblok bars the way at (13, 17).",
        ],
        at: &[[2, 1, 28]],
        done: |ram| carries(ram, ITEM.rope) || reached(ram, 3),
    },
    Goal {
        line: "Level 3: climb to Level 4 with the Mystic Rope.",
        how: &[
            "Stand under a hole and use the rope: the map marks these squares",
        ],
        at: &[[3, 17, 25]],
        done: |ram| reached(ram, 3),
    },
    Goal {
        line: "Level 4: get the Cell Key at (9, 13).",
        how: &[
            "Two chests there hold foes: open the one at (9, 13).",
        ],
        at: &[[3, 9, 13]],
        done: |ram| carries(ram, ITEM.cell) || flag(ram, 0x163f, 0),
    },
    Goal {
        line: "Level 4: beat the Dark Knight at (7, 14) and free Princess Jessa from the cell at (5, 14).",
        how: &[
            "Come with full hit points and magic points.",
            "Then stand at (5, 15), face north and open the cell with the Cell Key.",
        ],
        at: &[[3, 5, 15]],
        done: |ram| flag(ram, 0x163f, 0),
    },
    Goal {
        line: "Take Princess Jessa home to the castle.",
        how: &[
            "Egress or an Angel Feather leaves the labyrinth at once, and a Magic Ring is your thanks",
        ],
        at: &[[0, 16, 30]],
        done: |ram| flag(ram, 0x1607, 4),
    },
    Goal {
        line: "Get the Vial of Tears at the castle.",
        how: &[
            "Ask everyone in the castle for news of the princess, then see her.",
            "Keep a free place in a bag for it.",
        ],
        at: &[[0, 16, 30]],
        done: |ram| carries(ram, ITEM.vial) || flag(ram, 0x1609, 0) || flag(ram, 0x1607, 7),
    },
    Goal {
        line: "Level 5: use the Vial of Tears at the Fairy Fountain, (4, 26).",
        how: &[
            "Stand at (3, 26) facing east and use the Vial.",
            "Without it Dark Sol's spells do double harm.",
        ],
        at: &[[4, 3, 26]],
        done: |ram| flag(ram, 0x1609, 0) || flag(ram, 0x1607, 7),
    },
    Goal {
        line: "Level 5: beat Dark Sol at (15, 11).",
        how: &[
            "Two fights in a row: 1500 hit points, then 2500, and the second gets 100 back each round.",
            "Go home once more for herbs if you need them.",
        ],
        at: &[[4, 15, 12]],
        done: |ram| flag(ram, 0x1607, 7),
    },
    Goal {
        line: "Dark Sol is beaten: go to the castle and see the king.",
        how: &[
            "Nothing is left to do.",
        ],
        at: &[[0, 16, 30]],
        done: |_| false,
    },
];

fn goal_number(ram: &[u8]) -> usize {
    GOALS.iter().position(|g| !(g.done)(ram)).unwrap_or(GOALS.len() - 1)
}

pub fn read_goal(ram: &[u8]) -> &'static str {
    GOALS[goal_number(ram)].line
}

/// Where the goal is, for the way on the map.
pub fn goal_places(ram: &[u8]) -> &'static [Place] {
    GOALS[goal_number(ram)].at
}

#[derive(Clone, Debug, PartialEq)]
pub struct Trial {
    pub name: &'static str,
    pub passed: bool,
}
say::fields!(Trial { name, passed });

/// Things easily missed on one floor.
#[derive(Clone, Debug, PartialEq)]
pub struct Missed {
    pub place: String,
    pub things: Vec<String>,
}
say::fields!(Missed { place, things });

#[derive(Clone, Debug, PartialEq)]
pub struct StoryView {
    pub line: &'static str,
    pub how: &'static [&'static str],
    /// How much of the way is done, of how much.
    pub step: i32,
    pub steps: i32,
    pub trials: Vec<Trial>,
    /// Floor by floor.
    pub missed: Vec<Missed>,
    /// Asked for, and the chests cannot be looked into on this copy.
    pub unread: bool,
}
say::fields!(StoryView { line, how, step, steps, trials, missed, unread });

/// Only what the player has asked for: the goal, how to reach it, what is easily missed. A trial is named once it is
/// passed. `left` finds the rare pieces still in their chests, none for a cartridge whose tables are not known.
pub fn story(ram: &[u8], asked: Guide, left: impl FnOnce() -> Option<Vec<Missed>>) -> StoryView {
    let number = goal_number(ram);
    let trials = (0..).zip(TRIAL_NAMES).map(|(bit, name)| Trial { name, passed: trial(ram, bit) });
    let mut missed = Vec::new();
    let mut unread = false;
    if asked.missed {
        // Dai can be met from the Trial of Wisdom's cave on.
        if reached(ram, 5) && !flag(ram, PARTY_FLAGS, 5) && !flag(ram, 0x1613, 2) {
            missed.push(Missed { place: "Cave of Wisdom".into(), things: vec!["Dai is lost near (9, 27): bring Dai home for a map".into()] });
        }
        match left() {
            Some(found) => missed.extend(found),
            None => unread = true,
        }
    }
    let goal = asked.goal;
    StoryView {
        line: if goal { GOALS[number].line } else { "" },
        how: if goal && asked.how { GOALS[number].how } else { &[] },
        step: if goal { number as i32 } else { 0 },
        steps: if goal { GOALS.len() as i32 - 1 } else { 0 },
        trials: trials.filter(|t| goal || t.passed).collect(),
        missed,
        unread,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unknown_tables_give_no_all_clear() {
        let mut ram = vec![0; 0x10000];
        // The Trial of Wisdom's cave has been walked, so Dai can be met.
        ram[(VISITED_RAM + 5 * VISITED_STRIDE) as usize] = 1;
        let asked = Guide { missed: true, ..Guide::default() };
        let unknown = story(&ram, asked, || None);
        assert!(unknown.unread);
        assert_eq!(unknown.missed.len(), 1);
        let known = story(&ram, asked, || Some(Vec::new()));
        assert!(!known.unread);
        assert_eq!(known.missed.len(), 1);
        ram[0x1613] = 1 << 2;
        let clear = story(&ram, asked, || Some(Vec::new()));
        assert!(!clear.unread && clear.missed.is_empty());
    }
}
