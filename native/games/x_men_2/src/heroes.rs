// SPDX-License-Identifier: GPL-3.0-only
//! What each hero can do, side by side for the choice before a stage, and one by one with their moves.
//!
//! The figures are the game's own. The harm of a plain blow and of a power is from the hero's record (Tbl_...CharRecord:
//! bytes 0 to 3 in the air, 4 to 7 on the ground; the plain blow, then the power under and from eight bars of health) or
//! from the power's own routine, and each was seen on the running game as it reached a target. Speed is the record's top
//! walking speed, jump the height measured with C held and the second jump included; both as a share of the best hero's.

use crate::a5;
use crate::status::{health_bars, Status, CHARACTERS, HEALTH_BARS, SCENE};
use shared::comparetable::{CompareCell, CompareRow, CompareTable};
use shared::Bytes;

/// The row of portraits at the choice, an address in the cartridge, and the two there are: seven and six.
const ROW: i32 = a5(0x3b30);
const ROWS: [u32; 2] = [0x06_825c, 0x06_826c];
/// Player 1's cursor, an object; the hero under it at +$3C.
const CURSOR: i32 = a5(0x3b28);
/// How many heroes there are to choose from: seven once Magneto has joined.
const COUNT: i32 = a5(0x3b0e);
const MAGNETO: i32 = 6;
/// The health carried from one part to the next. A stage begins with at least `LEAST` (Players_PlaceAtStart).
const CARRIED: i32 = a5(0x3b94);
const LEAST: i32 = 0x700;
/// The numbers of the scenes with a choice: Cerebro's screens between the stages, and the one after a lost life.
const CEREBRO: [i32; 6] = [a5(0x3b7a), a5(0x3b7c), MAGNETO_JOINS, a5(0x3b80), a5(0x3b82), a5(0x3b84)];
const AFTER_A_LIFE: i32 = a5(0x3b88);
/// g_ScnCerebroBaniMaza: after it Magneto can be chosen.
const MAGNETO_JOINS: i32 = a5(0x3b7e);

/// From so many bars every power has its stronger form.
pub const STRONG_BARS: i32 = 8;

pub struct Move {
    /// {A}, {B} and {C} stand for what the player presses for them.
    keys: &'static str,
    does: &'static str,
    /// Of one hit, under eight bars and from eight.
    harm: Option<[i32; 2]>,
}

pub struct Hero {
    blow: i32,
    /// The most that one hit of the power does, under eight bars and from eight.
    power: [i32; 2],
    name: &'static str,
    tells: &'static [&'static str],
    speed: i32,
    jump: i32,
    climb: &'static str,
    moves: &'static [Move],
}

const JUMP: Move = Move { keys: "{C}, again in the air", does: "Second jump", harm: None };
const HOLD: Move = Move { keys: "At a wall in the air", does: "{B} holds on, {C} leaps off", harm: None };
const CLIMB: Move =
    Move { keys: "{B} at a wall in the air", does: "Holds on. Up and Down climb. Ceilings too, with Up held", harm: None };

/// By `CHARACTERS`.
pub static HEROES: [Hero; 7] = [
    Hero {
        blow: 4,
        power: [8, 8],
        name: "stamp",
        tells: &[
            "8 to all beside him. From 8 bars it reaches farther and waves of 2 run both ways.",
            "Holds on to walls and leaps off them.",
        ],
        speed: 86,
        jump: 75,
        climb: "Hold",
        moves: &[
            Move { keys: "{B}", does: "Fist, also in the air", harm: Some([4, 4]) },
            Move { keys: "Down + {B} in the air", does: "Dives straight down, once a jump", harm: Some([4, 4]) },
            Move { keys: "{A}", does: "Stamps: harms all beside him", harm: Some([8, 8]) },
            Move { keys: "{A} from 8 bars", does: "The stamp also sends waves both ways", harm: Some([2, 2]) },
            Move { keys: "{A} in the air", does: "Spins, once a jump", harm: Some([4, 4]) },
            HOLD,
        ],
    },
    Hero {
        blow: 2,
        power: [2, 4],
        name: "eye beam",
        tells: &[
            "1 at a tap, 2 with the power bar full. From 8 bars 2 and 4.",
            "Goes through every foe as far as the next wall.",
        ],
        speed: 84,
        jump: 62,
        climb: "No",
        moves: &[
            Move { keys: "{B}", does: "Punch, also in the air", harm: Some([2, 2]) },
            Move { keys: "Tap {A}", does: "Beam through all foes up to a wall", harm: Some([1, 2]) },
            Move { keys: "Hold {A}, let go when the bar is full", does: "Stronger beam", harm: Some([2, 4]) },
            Move { keys: "Up or Down as you let go of {A}", does: "Aims the beam", harm: None },
        ],
    },
    Hero {
        blow: 2,
        power: [2, 4],
        name: "cards",
        tells: &["At a tap 1 card of 1, with the power bar full 2 of 2. From 8 bars 2 of 2, then 3 of 4."],
        speed: 92,
        jump: 62,
        climb: "No",
        moves: &[
            Move { keys: "{B}", does: "Staff", harm: Some([2, 2]) },
            Move { keys: "{B} in the air", does: "Flying kick, once a jump", harm: Some([2, 2]) },
            Move { keys: "Tap {A}", does: "1 card, 2 from 8 bars. Harm of each:", harm: Some([1, 2]) },
            Move { keys: "Hold {A}, let go when the bar is full", does: "2 cards, 3 from 8 bars. Harm of each:", harm: Some([2, 4]) },
            Move { keys: "Up or Down as you let go of {A}", does: "Aims the cards", harm: None },
        ],
    },
    Hero {
        blow: 2,
        power: [1, 4],
        name: "teleport",
        tells: &["Harms those where he comes out. The longer you hold, the farther he goes.", "Climbs walls and ceilings."],
        speed: 100,
        jump: 82,
        climb: "Yes",
        moves: &[
            Move { keys: "{B}", does: "Blow", harm: Some([2, 2]) },
            Move { keys: "{B} + Left or Right in the air", does: "Flying kick that way, once a jump", harm: Some([2, 2]) },
            Move { keys: "Down + {B} in the air", does: "Dive kick, once a jump", harm: Some([2, 2]) },
            Move { keys: "Hold {A}, point, let go", does: "Teleports. A longer hold goes farther", harm: Some([1, 4]) },
            JUMP,
            CLIMB,
        ],
    },
    Hero {
        blow: 2,
        power: [2, 4],
        name: "psychic blade",
        tells: &[
            "Only living foes feel it, machines do not. It can hit three times.",
            "Holds on to walls and leaps off them.",
        ],
        speed: 87,
        jump: 99,
        climb: "Hold",
        moves: &[
            Move { keys: "{B}", does: "Sword, also in the air", harm: Some([2, 2]) },
            Move { keys: "{A}", does: "Blade: up to 3 hits, living foes only", harm: Some([2, 4]) },
            Move { keys: "Down + {A}", does: "The same blade, crouched", harm: Some([2, 4]) },
            Move { keys: "{A} + Left or Right in the air", does: "Dashes that way with the blade", harm: Some([2, 4]) },
            JUMP,
            HOLD,
        ],
    },
    Hero {
        blow: 2,
        power: [2, 8],
        name: "claw leap",
        tells: &["Under 3 bars he heals by himself: a bar every 15 seconds, up to 3.", "Climbs walls and ceilings."],
        speed: 98,
        jump: 90,
        climb: "Yes",
        moves: &[
            Move { keys: "{B}", does: "Claws, also in the air", harm: Some([2, 2]) },
            Move { keys: "Down + {B} in the air", does: "Dives straight down, once a jump", harm: Some([2, 2]) },
            Move { keys: "{A}", does: "Leaps forward with a slash", harm: Some([2, 8]) },
            Move { keys: "{A} in the air", does: "Lunges straight ahead", harm: Some([2, 8]) },
            JUMP,
            CLIMB,
        ],
    },
    Hero {
        blow: 1,
        power: [2, 4],
        name: "flux bomb",
        tells: &[
            "Bursts a way off and harms all around it. The plain blow is a bolt that flies far.",
            "Floats in the air.",
        ],
        speed: 68,
        jump: 100,
        climb: "No",
        moves: &[
            Move { keys: "{B}", does: "Bolt. Hold to stand and aim it", harm: Some([1, 1]) },
            Move { keys: "{A}", does: "Bomb that bursts a way off", harm: Some([2, 4]) },
            Move { keys: "Up or Down + {A}", does: "Throws the bomb slantwise", harm: Some([2, 4]) },
            Move { keys: "{A} in the air", does: "Floats. {A} again: falls", harm: None },
            Move { keys: "Hold {C}", does: "Jumps higher and falls slowly", harm: None },
        ],
    },
];

/// Which hero the pages speak of.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Choice {
    pub hero: i32,
    /// How many there are to choose from.
    pub count: i32,
    /// The health they have or start with, in bars; 0 when it is not known.
    pub bars: i32,
}
say::fields!(Choice { hero, count, bars });

/// The hero under the cursor, while one is to be chosen.
pub fn choice(ram: &[u8]) -> Option<Choice> {
    let scene = ram.u16(SCENE);
    let between = CEREBRO.iter().any(|&at| ram.u8(at) == scene);
    if !between && ram.u8(AFTER_A_LIFE) != scene || !ROWS.contains(&ram.u32(ROW)) {
        return None;
    }
    let (count, cursor) = (ram.u16(COUNT), ram.u32(CURSOR));
    if ![MAGNETO, MAGNETO + 1].contains(&count) || cursor >> 16 != 0xff {
        return None;
    }
    // Before the cursor stands on a hero it has no such number.
    let hero = ram.u8((cursor as i32 + 0x3c) & 0xffff);
    let bars = if between { health_bars(ram.u16(CARRIED).max(LEAST)) } else { 0 };
    (hero < count).then_some(Choice { hero, count, bars })
}

/// The hero being played.
pub fn in_stage(ram: &[u8], status: &Status) -> Option<Choice> {
    let hero = CHARACTERS.iter().position(|name| *name == status.character).filter(|_| status.on)? as i32;
    let joined = hero == MAGNETO || ram.u16(SCENE) > ram.u8(MAGNETO_JOINS);
    Some(Choice { hero, count: MAGNETO + joined as i32, bars: status.health })
}

/// Show both values for comparisons and while the next life's health is unknown.
fn harm([low, high]: [i32; 2], bars: i32) -> String {
    match bars {
        0 if low != high => format!("{low}/{high}"),
        STRONG_BARS.. => high.to_string(),
        _ => low.to_string(),
    }
}

/// All heroes beside each other, the one of the choice marked and told of in words.
pub fn compare(at: &Choice, starting: bool) -> CompareTable {
    let now = &HEROES[at.hero as usize];
    let row = |(i, h): (usize, &Hero)| {
        let cells = [h.blow.to_string(), harm(h.power, 0), h.speed.to_string(), h.jump.to_string(), h.climb.into()];
        CompareRow {
            label: CHARACTERS[i].into(),
            on: Some(i as i32 == at.hero),
            cells: cells.map(|after| CompareCell { after, ..CompareCell::default() }).into(),
            ..CompareRow::default()
        }
    };
    CompareTable {
        title: "Heroes".into(),
        sub: "Power at 1-7 / 8-9 health bars. Max per hit, no cost. Best walk and jump 100.".into(),
        price: match at.bars {
            0 => String::new(),
            bars if starting => format!("Start at {bars}/{HEALTH_BARS}"),
            bars => format!("Health {bars} of {HEALTH_BARS}"),
        },
        layout: "many",
        heads: ["Hit", "Power", "Walk", "Jump", "Climb"].map(String::from).into(),
        rows: HEROES.iter().enumerate().take(at.count as usize).map(row).collect(),
        verdict: format!("{}: {}", CHARACTERS[at.hero as usize], now.name),
        notes: now.tells.iter().map(|t| t.to_string()).collect(),
        ..CompareTable::default()
    }
}

/// A hero's moves and the harm per hit at the indicated health.
pub fn moves(at: &Choice, buttons: &[String]) -> Vec<(String, String, String)> {
    let named = |words: &str| ["{A}", "{B}", "{C}"].iter().zip(buttons).fold(words.to_string(), |s, (sign, name)| s.replace(sign, name));
    let one = |m: &Move| (named(m.keys), named(m.does), m.harm.map_or(String::new(), |pair| harm(pair, at.bars)));
    HEROES[at.hero as usize].moves.iter().map(one).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_moves_name_the_buttons_in_use_and_the_harm_of_now() {
        let cyclops = Choice { hero: 1, count: 6, bars: 8 };
        let list = moves(&cyclops, &["X", "Y", "Z"].map(String::from));
        assert_eq!(list[1], ("Tap X".into(), "Beam through all foes up to a wall".into(), "2".into()));
        assert_eq!(moves(&Choice { bars: 7, ..cyclops }, &["A", "B", "C"].map(String::from))[1].2, "1");
        assert_eq!(compare(&cyclops, false).rows.len(), 6);
    }

    #[test]
    fn unknown_health_keeps_both_beam_values_and_one_punch_value() {
        let cyclops = Choice { hero: 1, count: 6, bars: 0 };
        let list = moves(&cyclops, &["A", "B", "C"].map(String::from));
        assert_eq!(list[0].2, "2");
        assert_eq!(list[1].2, "1/2");
        assert_eq!(list[2].2, "2/4");
        assert!(compare(&cyclops, true).price.is_empty());
    }
}
