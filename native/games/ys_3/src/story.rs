// SPDX-License-Identifier: GPL-3.0-only
//! The story as goals to follow, in the order the game's own flags are set, told in our words; with what is easily
//! missed. It holds spoilers, down to the last fight. Every flag is one the program sets as the step is done ($E2E7 to
//! $E2F3), or the byte of a thing given then ($E2B6 on). Both copies of the game use the same ones.

use crate::areas::{area_name, flag, has, names_of, place_of, route, Chest, Names, Way, CRYSTAL};

pub struct Goal {
    aim: String,
    how: Vec<String>,
    /// Where it is done.
    at: i32,
    done: fn(&[u8]) -> bool,
}

/// The main road. `t` names the things as the cartridge does.
pub fn goals_of(t: &[String]) -> Vec<Goal> {
    let n: &Names = names_of(t);
    vec![
        Goal {
            aim: format!("Look round {}", n.town),
            how: vec!["Spend your gold on a sword, armor and a shield, and put them on under EQUIPMENT in the Start menu.".into(), "Then walk back to the right end of the street, where people bring news.".into()],
            at: 1,
            done: |r| flag(r, 0xe2e7, 1),
        },
        Goal {
            aim: "Find the hurt miner".into(),
            how: vec![format!("{} sits in a cave past the plank stairs and gives you a key.", n.miner)],
            at: 27,
            done: |r| has(r, 25),
        },
        Goal {
            aim: format!("Beat {} in the storehouse", n.duran),
            how: vec!["Its door is at the top of the shaft, on the right.".into(), format!("The {} lies there once {} is beaten. Put it on.", t[1], n.duran)],
            at: 26,
            done: |r| has(r, 1),
        },
        Goal {
            aim: "Reach the trapped mayor".into(),
            how: vec!["Go by the miner's cave, down the waterfall and on.".into(), format!("A guardian waits in the hall before {}. Beat it and speak to the mayor.", n.mayor)],
            at: 13,
            done: |r| flag(r, 0xe2ec, 0),
        },
        Goal {
            aim: "Hear the story at the lodge".into(),
            how: vec!["Cross the bridge back into town. The lodge is the last house on the left.".into()],
            at: 32,
            done: |r| flag(r, 0xe2e7, 2),
        },
        Goal {
            aim: format!("Search the {}", n.ruin),
            how: vec!["Choose the ruin at the bridge.".into(), "Go through the candle halls, over the broken wall and down the slope, until you hear voices below.".into()],
            at: 43,
            done: |r| flag(r, 0xe2ed, 2) || has(r, 27),
        },
        Goal {
            aim: format!("Beat {}, the dragon of the lava", n.dragon),
            how: vec!["You have been thrown into the lava caves. Go left to the west shelf, down, then right through the deep cave.".into(), format!("The dragon leaves the {}, which calms the lava.", t[27])],
            at: 61,
            done: |r| has(r, 27),
        },
        Goal {
            aim: "Climb out to the altar".into(),
            how: vec![format!("Go back to the lava flow: the {} opens the way over it.", t[27]), "Climb up the caves behind it. Two people are at the altar.".into()],
            at: 49,
            done: |r| flag(r, 0xe2ed, 5),
        },
        Goal {
            aim: "Beat the guardian behind the altar".into(),
            how: vec!["Take the door on the right of the altar and cross the lava bridge. The guardian leaves a statue.".into()],
            at: 48,
            done: |r| flag(r, 0xe2e8, 4),
        },
        Goal {
            aim: "Go back past the altar".into(),
            how: vec!["Somebody waits for you there.".into()],
            at: 49,
            done: |r| flag(r, 0xe2ec, 6),
        },
        Goal {
            aim: format!("Speak with {}", n.mayor),
            how: vec![format!("The mayor's house is next to the lodge. You get the {} and the way through the locked door of the mine.", t[17])],
            at: 31,
            done: |r| flag(r, 0xe2ec, 2),
        },
        Goal {
            aim: "Take the statue of the old mine".into(),
            how: vec!["At the foot of the shaft, go left into the gate room. The door is open now.".into(), "Take the old shaft down, the long gallery and the caves under it to the guardian at the end.".into()],
            at: 23,
            done: |r| flag(r, 0xe2e8, 3),
        },
        Goal {
            aim: format!("Bring news to {}", n.mayor),
            how: vec!["The king himself is with the mayor. You get a letter for a hermit in the mountains.".into()],
            at: 31,
            done: |r| flag(r, 0xe2e7, 3),
        },
        Goal {
            aim: format!("Find the hermit of {}", n.mountain),
            how: vec!["Climb the snow slopes and go through the ice cave. The cabin stands by the frozen falls.".into(), format!("You get the {}. Put it on.", t[3])],
            at: 71,
            done: |r| flag(r, 0xe2ef, 5),
        },
        Goal {
            aim: "Beat the guardian of the summit".into(),
            how: vec!["Go right past the stone statue and climb the ridge.".into(), format!("The guardian leaves the {}.", t[29])],
            at: 76,
            done: |r| flag(r, 0xe2e8, 2),
        },
        Goal {
            aim: "Free the stone statue".into(),
            how: vec![format!("Carry the {} down to the statue on the cliff, at the left of that place.", t[29])],
            at: 72,
            done: |r| flag(r, 0xe2ef, 3),
        },
        Goal {
            aim: "Take the statue of the ice cave".into(),
            how: vec!["The way down by the freed statue leads into the second ice cave. Its guardian is at the right end.".into()],
            at: 79,
            done: |r| flag(r, 0xe2e8, 1),
        },
        Goal {
            aim: "Leave the ice cave".into(),
            how: vec!["Go left. The way out shuts before you, and a friend comes to help.".into()],
            at: 78,
            done: |r| flag(r, 0xe2f1, 4),
        },
        Goal {
            aim: "See what befell the town".into(),
            how: vec![format!("Go home. You are given the {}.", t[18])],
            at: 1,
            done: |r| flag(r, 0xe2e7, 4),
        },
        Goal {
            aim: "Win the red bracelet".into(),
            how: vec![format!("Choose {} at the bridge. At the fork past the fourth hall take the stairs up.", n.castle), format!("The guardian of the upper halls leaves the {}.", t[30])],
            at: 99,
            done: |r| flag(r, 0xe2e8, 0),
        },
        Goal {
            aim: "Beat the guardian of the castle yard".into(),
            how: vec![format!("Go back to the fork and on to the right: the {} puts out the beam.", t[30])],
            at: 103,
            done: |r| flag(r, 0xe2e9, 7),
        },
        Goal {
            aim: format!("Follow {} into the chapel", n.merland),
            how: vec!["He opens a way down. It is a trap, but the only way on.".into()],
            at: 104,
            done: |r| flag(r, 0xe2f0, 3),
        },
        Goal {
            aim: "Win the key of the dungeon".into(),
            how: vec!["Go down the stairs and on past the plants. A guardian holds the key.".into()],
            at: 111,
            done: |r| flag(r, 0xe2e9, 6),
        },
        Goal {
            aim: "Free the prisoners".into(),
            how: vec!["The door to the cells is in the hall with the plants, near its right end.".into(), format!("Speak to them: you get the {} and a herb.", t[32])],
            at: 109,
            done: |r| has(r, 32),
        },
        Goal {
            aim: format!("Climb the clock tower and beat {}", n.merland),
            how: vec![format!("The {} opens the beam past the key guardian's room.", t[32]), format!("The {} and the {} lie in the tower. Put the sword on.", t[19], t[4])],
            at: 118,
            done: |r| flag(r, 0xe2e9, 5),
        },
        Goal {
            aim: "Go home and see the mayor".into(),
            how: vec![format!("Hear out {}, then speak with your friend and {}. You get the {}.", n.king, n.mayor, t[24])],
            at: 31,
            done: |r| flag(r, 0xe2e7, 5),
        },
        Goal {
            aim: format!("Open the door of {}", n.island),
            how: vec![format!("Choose the island at the bridge. The {} opens the door.", t[33])],
            at: 122,
            done: |r| flag(r, 0xe2f2, 6),
        },
        Goal {
            aim: "Cross the dark caves to the last halls".into(),
            how: vec![format!("Choose the {} on the Items line of EQUIPMENT: it lights the caves.", t[24]), "In the red halls the last servant bars the way.".into()],
            at: 130,
            done: |r| flag(r, 0xe2e9, 4),
        },
        Goal {
            aim: format!("Beat {}", n.demon),
            how: vec!["Climb the moving steps to the end.".into(), "Strike the arm that throws lightning first; until then the body takes no harm.".into()],
            at: 133,
            done: |r| flag(r, 0xe2e9, 3),
        },
    ]
}

/// Things beside the road: the goal from which each can be had, the last before it may be gone, and a word where the
/// place is not enough.
struct Aside {
    thing: i32,
    from: usize,
    until: usize,
    area: Option<i32>,
    note: &'static str,
}

const fn aside(thing: i32, from: usize, until: usize, note: &'static str) -> Aside {
    Aside { thing, from, until, area: None, note }
}

/// Never gone.
const ON: usize = usize::MAX;

const ASIDE: [Aside; 11] = [
    aside(26, 1, 23, "for the old woman in town"),
    aside(15, 1, ON, ""),
    Aside { area: Some(30), ..aside(16, 1, 23, "bring her the pendant") },
    aside(11, 5, ON, ""),
    aside(CRYSTAL, 11, ON, "for the medicine shop, which then sells serum"),
    aside(28, 11, ON, ""),
    aside(7, 11, ON, ""),
    aside(14, 19, 24, ""),
    aside(9, 20, 24, ""),
    aside(19, 24, 24, ""),
    aside(4, 24, 24, ""),
];

#[derive(Clone, Debug, PartialEq)]
pub struct Missed {
    pub name: String,
    pub r#where: String,
}
say::fields!(Missed { name, r#where });

#[derive(Clone, Debug, PartialEq)]
pub struct Story {
    pub done: usize,
    pub total: usize,
    pub aim: String,
    pub how: Vec<String>,
    /// The area to go to by name; none while Adol is there or no way is open.
    pub way: Option<String>,
    pub next: Option<Way>,
    pub missed: Vec<Missed>,
}
say::fields!(Story { done, total, aim, how, way, next, missed });

/// What a cartridge tells the story with.
pub struct Told<'a> {
    pub goals: &'a [Goal],
    pub things: &'a [String],
    pub crystal: &'a str,
    pub ways: &'a [Vec<Way>],
    pub chests: &'a [Chest],
}

pub fn story_now(told: &Told, ram: &[u8], area: Option<i32>) -> Story {
    let Told { goals, things, crystal, ways, chests } = *told;
    let names = names_of(things);
    // The road has one order: the furthest step done says all before it are.
    let step = goals.iter().rposition(|g| (g.done)(ram)).map_or(0, |at| at + 1);
    let goal = goals.get(step);
    let missed = ASIDE
        .iter()
        .filter(|a| step >= a.from && step <= a.until.min(goals.len()) && !has(ram, a.thing))
        .filter_map(|a| {
            let at = a.area.or_else(|| chests.iter().rev().find(|c| c.thing == a.thing).map(|c| c.area))?;
            let place = format!("{}, {}", place_of(at, names), area_name(at).to_lowercase());
            let name = if a.thing == CRYSTAL { crystal.to_string() } else { things[a.thing as usize].clone() };
            let r#where = if a.note.is_empty() { place } else { format!("{place}: {}", a.note) };
            Some(Missed { name, r#where })
        })
        .collect();
    let mut how = goal.map_or_else(Vec::new, |g| g.how.clone());
    // The miner stays the goal even when Adol doubles back through the tunnels.
    if goal.is_some_and(|g| g.at == 27) && area.is_some_and(|a| place_of(a, names) == names.town) {
        how.insert(0, "Leave town by the bridge at its right end and choose the mine.".into());
    }
    let way = goal.zip(area).and_then(|(goal, area)| route(ways, ram, area, goal.at));
    let said = |(next, steps): (Way, i32)| {
        let far = if steps == 1 { "One exit to go.".to_string() } else { format!("{steps} exits in all.") };
        format!("{} is next. {far}", area_name(next.to))
    };
    Story {
        done: step,
        total: goals.len(),
        aim: goal.map_or_else(|| "The story is told".into(), |g| g.aim.clone()),
        how,
        way: way.map(said),
        next: way.map(|w| w.0),
        missed,
    }
}

impl Story {
    /// Only name a letter that the Map actually shows. In the mine a folded tunnel
    /// or a close view of the shaft can put the exit outside the current view.
    pub fn mark_exit(&mut self, mark: &str) {
        let (Some(next), Some(way)) = (self.next, &mut self.way) else { return };
        let side = match (next.from, next.to) {
            (3, 2) => " at the left end",
            (3, 4) => " at the right end",
            (4, 3) => " at the top left",
            (4, 14) => " at the bottom left",
            (4, 24) => " at the top right",
            (4, 5) => " at the bottom right",
            _ => "",
        };
        way.insert_str(0, &format!("Take exit {mark}{side}. "));
    }
}

#[test]
fn directions_to_leave_town_only_appear_in_town() {
    let things = vec![String::new(); 36];
    let goals = goals_of(&things);
    let told = Told { goals: &goals, things: &things, crystal: "", ways: &[], chests: &[] };
    let mut ram = vec![0; 0x10000];
    ram[0xe2e7] = 1 << 1; // Mine on the travel map, no key yet.
    let hints = |area| story_now(&told, &ram, area).how;
    let town = hints(Some(1));
    assert!(town[0].contains("bridge"));
    for area in [Some(4), Some(3), Some(5), None] {
        assert_eq!(hints(area), town[1..]);
    }
}
