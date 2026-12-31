// SPDX-License-Identifier: GPL-3.0-only
//! The moves of the fighter in the ring, from the command lists the game itself reads.
//!
//! For a fight the game loads PLYR.CO at $14000 of Program RAM. $1539A picks a fighter's routine by the word at +$4C of the
//! fighter's record, and the first `lea` of that routine names the list: pointers to commands, closed by a negative one.
//! A command is its cost, a place in the pad's history, a kind ($15A7E jumps by it), the kind's own words and the move.
//! Directions are turned round for a fighter who faces left ($15A00), so 8 is towards the opponent and 4 is away.

use shared::pages::{BUTTONS, UNASSIGNED};
use shared::Bytes;
use std::cell::Cell;

/// Player one ($1520C) and player two ($1504A).
const RECORDS: [i32; 2] = [0x2_e188, 0x2_e330];
const ROUTINES: i32 = 0x1_53a0;
const PROGRAM: std::ops::Range<i32> = 0x1_4000..0x1_b000;
/// A full meter: $140BE sets it, $1419A holds it there.
const FULL: i32 = 52;

#[derive(Clone, Copy, PartialEq)]
pub struct Fighter {
    pub id: i32,
    pub strength: i32,
}

/// The fighters that people play. A fighter the computer steers has a word at +$12A ($15214 then takes its pad from elsewhere).
pub fn people(ram: &[u8]) -> [Option<Fighter>; 2] {
    // The menus' program takes the same place, so what these addresses hold is only a fight while the routines stand here.
    if ram.u32(ROUTINES) != 0x1_5454 || ram.u32(ROUTINES - 0x10) != 0x3029_004c || ram.u32(ROUTINES - 0xc) != 0x0440_0002 {
        return [None; 2];
    }
    RECORDS.map(|at| {
        let fighter = Fighter { id: ram.u16(at + 0x4c), strength: ram.s16(at + 0x148) };
        let sound = (2..2 + FIGHTERS.len() as i32).contains(&fighter.id) && (0..=FULL).contains(&fighter.strength);
        (sound && ram.u16(at + 0x12a) == 0).then_some(fighter)
    })
}

#[derive(Debug, PartialEq)]
pub struct Move {
    /// The finishing move is the only one with a name here.
    pub name: &'static str,
    pub how: String,
    pub cost: i32,
    /// Its buttons are of the second set, which Start switches to.
    pub second: bool,
}

pub fn name(id: i32) -> &'static str {
    FIGHTERS.get(id as usize - 2).copied().unwrap_or("")
}

/// `own` is what the player calls A, B, C and Start.
pub fn moves(ram: &[u8], id: i32, own: &[String; 4]) -> Vec<Move> {
    let routine = ram.address(ROUTINES + 4 * (id - 2));
    let Some(list) = (0..0x40).step_by(2).map(|n| routine.wrapping_add(n)).find(|&at| PROGRAM.contains(&at) && ram.u16(at) == 0x45f9) else {
        return Vec::new();
    };
    let list = ram.address(list + 2);
    let mut all: Vec<Move> = Vec::new();
    for n in 0..24 {
        let at = ram.address(list + 4 * n);
        if !PROGRAM.contains(&at) {
            break;
        }
        let Some((how, second, number)) = command(ram, at, own) else { continue };
        let name = if number == VENDETTA { "Vendetta" } else { "" };
        let next = Move { name, how, cost: ram.u16(at), second };
        // Some lists hold one command twice.
        if !all.contains(&next) {
            all.push(next);
        }
    }
    all
}

/// The finishing move that every one of the larger lists ends with.
const VENDETTA: i32 = 0x3c;

/// How to do the command at `at`, whether its buttons are of the second set, and the number of its move.
fn command(ram: &[u8], at: i32, own: &[String; 4]) -> Option<(String, bool, i32)> {
    let word = |n: i32| ram.u16(at + 6 + 2 * n);
    let second = Cell::new(false);
    let buttons = |set: i32| {
        let (words, of_second) = buttons(set, own);
        second.set(of_second);
        words
    };
    let longer = |frames: i32| if frames >= 15 { " longer" } else { "" };
    let (how, number) = match ram.u16(at + 4) {
        0 => (format!("Hold back{}, then forward + {}", longer(word(0)), buttons(word(1))), word(2)),
        4 => (format!("Hold down{}, then up + {}", longer(word(0)), buttons(word(1))), word(2)),
        8 => (format!("Hold {}{}", buttons(word(0)), longer(word(1))), word(2)),
        12 => (format!("Roll down to forward, then {}", buttons(word(0))), word(1)),
        16 => (format!("Roll down to back, then {}", buttons(word(0))), word(1)),
        20 => (format!("Roll back, down, forward, then {}", buttons(word(0))), word(1)),
        24 => (format!("Press {}", buttons(word(0))), word(1)),
        28 => (format!("Forward + {}", buttons(word(0))), word(1)),
        32 => (format!("Hold {}{}, then let go", buttons(word(0)), longer(word(1))), word(2)),
        // One step after the other, closed by a zero. $15EB6 to $15EDE ask for a dizzy opponent with little health left, in the
        // round that wins the match.
        36 => {
            let steps: Vec<i32> = (0..8).map(word).take_while(|&step| step != 0).collect();
            let said: Vec<(Option<bool>, String)> = steps
                .iter()
                .map(|&step| {
                    if step & 0x8000 != 0 {
                        return (None, way(step & 15).to_owned());
                    }
                    let words = buttons(step);
                    (Some(second.get()), words)
                })
                .collect();
            // Of the second set only if every button is; a mixture says which step is.
            let all = said.iter().any(|s| s.0.is_some()) && said.iter().all(|s| s.0 != Some(false));
            second.set(all);
            let how = said.into_iter().map(|(of, words)| if of == Some(true) && !all { words + " (second set)" } else { words });
            (how.collect::<Vec<_>>().join(", "), word(steps.len() as i32 + 1))
        }
        _ => return None,
    };
    Some((how, second.get(), number))
}

fn way(way: i32) -> &'static str {
    match way {
        1 => "up",
        2 => "down",
        4 => "back",
        8 => "forward",
        _ => "?",
    }
}

/// A set of buttons in the player's own names. With the top bit any one of them will do ($15B20), without it all are pressed.
///
/// The app gives this game a three-button pad, so its X, Y and Z are never buttons here: Start switches A, B and C to the
/// second set. In the game's default layout A is then X, B is Y and C is Z (the table at $6614 of SUB.BIN, used at $6506 for
/// player one and $65B0 for player two).
///
/// Also says whether they are of the second set; the words do not.
pub fn buttons(set: i32, own: &[String; 4]) -> (String, bool) {
    let any = set & 0x8000 != 0;
    // The places in `own` of the A, B and C that give these bits.
    let places = |bits: [i32; 3]| -> Vec<usize> { (0..3).filter(|&n| set & bits[n] != 0).collect() };
    let first = places([0x40, 0x10, 0x20]);
    let second = places([0x400, 0x200, 0x100]);
    if second.is_empty() || any && !first.is_empty() {
        return (named(&first, any, own), false);
    }
    if !first.is_empty() {
        let switch = if own[3] == UNASSIGNED { format!(" (MD Start: {UNASSIGNED})") } else { String::new() };
        return (format!("buttons of both sets at once{switch}"), false);
    }
    (named(&second, any, own), true)
}

/// A, B and C as the player has them.
pub fn three(own: &[String; 4]) -> String {
    [0, 1, 2].map(|n| label(n, own)).join(", ")
}

fn label(n: usize, own: &[String; 4]) -> String {
    if own[n] == UNASSIGNED { format!("(MD {}: {UNASSIGNED})", BUTTONS[n]) } else { own[n].clone() }
}

/// Any or all of A, B and C, by their places in `own`. One that nothing presses is left out where another will do.
fn named(which: &[usize], any: bool, own: &[String; 4]) -> String {
    let spare = any && which.iter().any(|&n| own[n] != UNASSIGNED);
    let names: Vec<String> = which.iter().filter(|&&n| !spare || own[n] != UNASSIGNED).map(|&n| label(n, own)).collect();
    match names.split_last() {
        Some((last, rest)) if any && !rest.is_empty() => format!("{} or {last}", rest.join(", ")),
        _ => names.join(" + "),
    }
}

/// The fighters by number, from 2, in the order of the game's own list of names.
static FIGHTERS: [&str; 24] = [
    "Shadow", "Larcen", "RAX", "Slash", "Trident", "Midknight", "Xavier", "Blade",
    "Jetta", "Eternal Champion", "Crispy", "Slither", "Riptide", "Ramses III", "Thanatos", "Hooter",
    "Zuni", "Chin Wo", "Yappy", "Raven", "Senator", "Blast", "Dawson", "Dark Champion",
];

#[cfg(test)]
mod tests {
    use super::*;

    fn put(ram: &mut [u8], at: i32, words: &[u16]) {
        for (n, word) in words.iter().enumerate() {
            ram[at as usize + 2 * n..][..2].copy_from_slice(&word.to_be_bytes());
        }
    }

    /// Program RAM with one made-up list for the first fighter.
    fn fight(commands: &[&[u16]]) -> Vec<u8> {
        let mut ram = vec![0; 0x8_0000];
        put(&mut ram, ROUTINES - 0x10, &[0x3029, 0x004c, 0x0440, 0x0002]);
        put(&mut ram, ROUTINES, &[1, 0x5454]);
        put(&mut ram, 0x1_545a, &[0x45f9, 1, 0x6000]);
        for (n, command) in commands.iter().enumerate() {
            let at = 0x1_6100 + 0x40 * n as i32;
            put(&mut ram, 0x1_6000 + 4 * n as i32, &[1, at as u16]);
            put(&mut ram, at, command);
        }
        put(&mut ram, 0x1_6000 + 4 * commands.len() as i32, &[0xffff, 0xffff]);
        ram
    }

    #[test]
    fn commands_are_put_into_words() {
        let ram = fight(&[
            &[15, 4, 24, 0x70, 0x2e],
            &[10, 6, 0, 4, 0x8600, 0x2f],
            &[50, 2, 8, 30, 0, 0],
            &[0, 22, 36, 0x8002, 0x8004, 0x20, 0, 0x3c],
            &[15, 4, 24, 0x70, 0x2e],
            &[0, 0, 40],
        ]);
        let made = moves(&ram, 2, &["Y", "B", "A", "Start"].map(String::from));
        let said: Vec<_> = made.iter().map(|m| (m.name, m.how.as_str(), m.cost)).collect();
        assert_eq!(said[0], ("", "Press Y + B + A", 15));
        assert_eq!(said[1], ("", "Hold back, then forward + Y or B", 10));
        assert_eq!(said[3], ("Vendetta", "down, back, A", 0));
        assert_eq!(said.len(), 4, "a command that comes twice is shown once, and an unknown kind not at all");
        assert_eq!(made.iter().map(|m| m.second).collect::<Vec<_>>(), [false, true, false, false]);
    }

    #[test]
    fn steps_of_one_set_need_no_words_for_it() {
        let ram = fight(&[&[0, 0, 36, 0x8002, 0x400, 0x200, 0, 1], &[0, 0, 36, 0x40, 0x400, 0, 2]]);
        let made = moves(&ram, 2, &["Y", "B", "A", "Start"].map(String::from));
        assert_eq!((made[0].how.as_str(), made[0].second), ("down, Y, B", true));
        assert_eq!((made[1].how.as_str(), made[1].second), ("Y, Y (second set)", false));
    }

    #[test]
    fn buttons_have_the_players_names_and_cleared_ones_say_so() {
        let own = ["Y", "Unassigned", "A", "Unassigned"].map(String::from);
        let words = |set| buttons(set, &own).0;
        assert_eq!(words(0x70), "Y + (MD B: Unassigned) + A");
        assert_eq!(words(0x8070), "Y or A", "any one will do, so the cleared one is not needed");
        assert_eq!(words(0x8010), "(MD B: Unassigned)");
        assert_eq!(words(0x8440), "Y", "one of either set will do");
        assert_eq!(buttons(0x600, &own), ("Y + (MD B: Unassigned)".to_string(), true));
        let own = ["Z", "X", "C", "Enter"].map(String::from);
        assert_eq!([0x400, 0x200, 0x100].map(|set| buttons(set, &own).0), ["Z", "X", "C"]);
        assert_eq!(buttons(0x700, &own), ("Z + X + C".to_string(), true));
        assert_eq!(buttons(0x8700, &own), ("Z, X or C".to_string(), true));
        assert_eq!(buttons(0x440, &own), ("buttons of both sets at once".to_string(), false));
    }

    #[test]
    fn only_people_in_a_fight_have_moves() {
        let mut ram = fight(&[]);
        put(&mut ram, RECORDS[0] + 0x4c, &[2]);
        put(&mut ram, RECORDS[0] + 0x148, &[52]);
        put(&mut ram, RECORDS[1] + 0x4c, &[7]);
        put(&mut ram, RECORDS[1] + 0x12a, &[1]);
        assert!(people(&ram) == [Some(Fighter { id: 2, strength: 52 }), None], "the computer's fighter is left out");
        put(&mut ram, ROUTINES, &[0, 0]);
        assert!(people(&ram) == [None; 2], "another program stands there");
        assert!(people(&[]) == [None; 2]);
    }
}
